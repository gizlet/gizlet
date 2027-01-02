//! Pure local ROM boxart & preview video discovery engine.
//!
//! Discovers user-supplied covers and preview videos directly on mounted
//! storage volumes without extra directory walks, supporting:
//! 1. Pegasus / Tianma G manifests (`metadata.pegasus.txt` > `metadata.txt`)
//! 2. EmulationStation manifests (`gamelist.xml`, full XML entity decoding)
//! 3. Tianma G directory convention (`<rom_dir>/media/<stem>/{boxfront,...}.*`)
//! 4. Same-directory sibling files (`<rom_dir>/<stem>.*`, avoiding `.p8.png`)
//! 5. ES / ArkOS / Batocera / Miyoo subdirectories under `<rom_dir>`
//! 6. ES-DE / volume-level media directories (`downloaded_media/`, `media/`, `imgs/`)
//!
//! Security guarantees:
//! - All manifest reads use `open_file_contained_nofollow` (`O_NOFOLLOW` on every
//!   component) and are bounded to [`MAX_MANIFEST_BYTES`] (16 MiB).
//! - All resolved relative paths are normalized and prevented from escaping `vol_root`.
//! - Only image formats natively decoded by Gizlet OS (`PNG / JPG / JPEG / BMP`,
//!   excluding `.p8.png` cartridges) and video formats supported by Runtime 1 GStreamer
//!   (`MP4 / M4V / MKV / WebM`) are matched.

use crate::platforms::PlatformRegistry;
use crate::saves::{is_dir_contained_without_symlinks, read_contained_nofollow, rom_filename_stem};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Hard size limit for a single `metadata(.pegasus).txt` or `gamelist.xml` manifest (16 MiB).
pub const MAX_MANIFEST_BYTES: u64 = 16 * 1024 * 1024;

/// Supported local cover image extensions in priority order (matching raylib / `image_size`).
pub const IMAGE_EXTENSIONS: &[&str] = &[".png", ".jpg", ".jpeg", ".bmp"];

/// Supported local preview video extensions in priority order (matching Runtime 1 GStreamer).
pub const VIDEO_EXTENSIONS: &[&str] = &[".mp4", ".m4v", ".mkv", ".webm"];

/// Pegasus / Tianma G image asset key priority groups (lower rank = higher priority).
const PEGASUS_COVER_RANKS: &[&[&str]] = &[
    &["boxfront", "box_front", "box-front"],
    &["cover", "boxfull", "box_full", "poster", "tile"],
    &["cartridge", "disc", "cart"],
    &["screenshot", "screenshots", "titlescreen", "logo"],
];

/// Tianma G `<rom_dir>/media/<stem>/<name>.<ext>` filename priority order.
const TIANMA_COVER_NAMES: &[&str] = &[
    "boxfront",
    "box_front",
    "cover",
    "front",
    "cartridge",
    "disc",
    "tile",
    "screenshot",
    "titlescreen",
    "logo",
];

/// ES / ArkOS / Batocera / Miyoo `<rom_dir>/images/<stem><suffix>.<ext>` suffixes.
const ES_IMAGE_SUFFIXES: &[&str] = &["-boxart", "-thumb", "-image", ""];

/// Subdirectories under `<rom_dir>/` that store `<stem>.<ext>` covers directly.
const LOCAL_COVER_SUBDIRS: &[&str] = &["boxart", "covers", "imgs"];

/// Subdirectories under `<rom_dir>/media/` that store `<stem>.<ext>` covers directly.
const LOCAL_MEDIA_COVER_SUBDIRS: &[&str] = &[
    "box2dfront",
    "box3d",
    "covers",
    "images",
    "miximages",
    "screenshots",
];

/// Subdirectories under `{downloaded_media,media}/<sys>/` for ES-DE / volume-level covers.
const VOLUME_MEDIA_COVER_SUBDIRS: &[&str] = &[
    "covers",
    "box2dfront",
    "3dboxes",
    "box3d",
    "images",
    "miximages",
    "screenshots",
];

/// Resolved local cover and preview video paths (volume-relative POSIX paths).
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ResolvedLocalMedia {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cover_rel: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub video_rel: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title_hint: Option<String>,
}

impl ResolvedLocalMedia {
    pub fn is_empty(&self) -> bool {
        self.cover_rel.is_none() && self.video_rel.is_none() && self.title_hint.is_none()
    }

    pub fn has_media(&self) -> bool {
        self.cover_rel.is_some() || self.video_rel.is_some()
    }
}

/// Normalizes a volume-relative path to canonical forward-slash POSIX form.
/// Rejects empty strings, leading slashes, Windows drive letters, NUL/control bytes,
/// and any `..` traversal above root.
pub fn normalize_rel_path(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.bytes().any(|b| b < 0x20 || b == 0x7f) {
        return None;
    }
    if trimmed.starts_with('/') || trimmed.starts_with('\\') {
        return None;
    }
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return None;
    }
    let mut parts: Vec<&str> = Vec::new();
    for seg in trimmed.split(['/', '\\']) {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." {
            return None;
        }
        parts.push(seg);
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

/// Resolves `rel_ref` (which may contain `./` or bounded `../`) relative to `base_dir`
/// inside the storage volume root. Returns `None` if it attempts to escape above root.
pub fn resolve_manifest_rel_path(base_dir: &str, rel_ref: &str) -> Option<String> {
    let trimmed = rel_ref.trim();
    if trimmed.is_empty() || trimmed.bytes().any(|b| b < 0x20 || b == 0x7f) {
        return None;
    }
    if trimmed.starts_with('/') || trimmed.starts_with('\\') {
        return None;
    }
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        return None;
    }
    let mut parts: Vec<&str> = Vec::new();
    if !base_dir.is_empty() {
        for seg in base_dir.split(['/', '\\']) {
            if seg.is_empty() || seg == "." {
                continue;
            }
            if seg == ".." {
                return None;
            }
            parts.push(seg);
        }
    }
    for seg in trimmed.split(['/', '\\']) {
        if seg.is_empty() || seg == "." {
            continue;
        }
        if seg == ".." {
            parts.pop()?;
        } else {
            parts.push(seg);
        }
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

/// True when `path` has a supported boxart image extension and is not a PICO-8 `.p8.png` cart.
pub fn is_supported_cover_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".p8.png") {
        return false;
    }
    IMAGE_EXTENSIONS.iter().any(|ext| lower.ends_with(ext))
}

/// True when `path` has a supported preview video extension.
pub fn is_supported_video_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    VIDEO_EXTENSIONS.iter().any(|ext| lower.ends_with(ext))
}

fn dir_of_rel(rel: &str) -> &str {
    match rel.rfind('/') {
        Some(idx) => &rel[..idx],
        None => "",
    }
}

fn join_rel(dir: &str, tail: &str) -> String {
    if dir.is_empty() {
        tail.to_string()
    } else {
        format!("{dir}/{tail}")
    }
}

#[derive(Clone, Debug, Default)]
struct ManifestGameMedia {
    title: Option<String>,
    /// Candidate covers as `(priority_rank, lower_rel_path)` — lower rank wins.
    covers: Vec<(u8, String)>,
    videos: Vec<String>,
}

/// Fast in-memory index over one mounted storage volume's existing file list and
/// discovered Pegasus / EmulationStation manifests.
#[derive(Clone, Debug, Default)]
pub struct VolumeMediaIndex {
    /// Lowercase volume-relative POSIX path -> exact on-disk volume-relative POSIX path.
    files_lower: HashMap<String, String>,
    /// Pegasus manifest entries (`metadata.pegasus.txt` takes priority over `metadata.txt`).
    /// Shared via `Arc` so multi-file `files:` blocks never duplicate metadata in memory.
    pegasus_by_rom: HashMap<String, Arc<ManifestGameMedia>>,
    /// EmulationStation `gamelist.xml` entries.
    es_by_rom: HashMap<String, Arc<ManifestGameMedia>>,
}

impl VolumeMediaIndex {
    /// Builds a [`VolumeMediaIndex`] from an already-scanned list of regular volume-relative paths.
    ///
    /// Performs ZERO extra directory walks; only reads discovered `metadata.pegasus.txt`,
    /// `metadata.txt`, and `gamelist.xml` files under `vol_root` with `O_NOFOLLOW` containment.
    pub fn from_rel_paths<S: AsRef<str>>(vol_root: &Path, rel_paths: &[S]) -> Self {
        let mut idx = Self::default();
        let mut pegasus_primary: Vec<String> = Vec::new();
        let mut pegasus_fallback: Vec<String> = Vec::new();
        let mut es_manifests: Vec<String> = Vec::new();

        for raw in rel_paths {
            let Some(norm) = normalize_rel_path(raw.as_ref()) else {
                continue;
            };
            let lower = norm.to_ascii_lowercase();
            let fname = lower.rsplit('/').next().unwrap_or(&lower);
            if fname == "metadata.pegasus.txt" {
                pegasus_primary.push(norm.clone());
            } else if fname == "metadata.txt" {
                pegasus_fallback.push(norm.clone());
            } else if fname == "gamelist.xml" {
                es_manifests.push(norm.clone());
            }
            idx.files_lower.entry(lower).or_insert(norm);
        }

        // Sort deterministically; parse fallback `metadata.txt` first so `metadata.pegasus.txt`
        // overrides it for the same ROM path.
        pegasus_fallback.sort();
        pegasus_primary.sort();
        es_manifests.sort();

        for rel in pegasus_fallback.into_iter().chain(pegasus_primary) {
            if let Ok(bytes) =
                read_contained_nofollow(vol_root, &vol_root.join(&rel), MAX_MANIFEST_BYTES)
            {
                let text = String::from_utf8_lossy(&bytes);
                let base_dir = dir_of_rel(&rel);
                for (rom_key, entry) in parse_pegasus_metadata(&text, base_dir) {
                    if idx.files_lower.contains_key(&rom_key) {
                        idx.pegasus_by_rom.insert(rom_key, entry);
                    }
                }
            }
        }

        for rel in es_manifests {
            if let Ok(bytes) =
                read_contained_nofollow(vol_root, &vol_root.join(&rel), MAX_MANIFEST_BYTES)
            {
                let text = String::from_utf8_lossy(&bytes);
                let base_dir = dir_of_rel(&rel);
                for (rom_key, entry) in parse_es_gamelist(&text, base_dir) {
                    if idx.files_lower.contains_key(&rom_key) {
                        idx.es_by_rom.insert(rom_key, entry);
                    }
                }
            }
        }

        idx
    }

    pub fn file_count(&self) -> usize {
        self.files_lower.len()
    }

    fn lookup_cover(&self, lower_rel: &str, rom_lower: &str) -> Option<String> {
        if lower_rel == rom_lower || !is_supported_cover_path(lower_rel) {
            return None;
        }
        self.files_lower.get(lower_rel).cloned()
    }

    fn lookup_video(&self, lower_rel: &str, rom_lower: &str) -> Option<String> {
        if lower_rel == rom_lower || !is_supported_video_path(lower_rel) {
            return None;
        }
        self.files_lower.get(lower_rel).cloned()
    }

    fn resolve_manifest_media(
        &self,
        entry: &ManifestGameMedia,
        rom_lower: &str,
    ) -> (Option<String>, Option<String>, Option<String>) {
        let mut sorted_covers = entry.covers.clone();
        sorted_covers.sort_by_key(|(rank, _)| *rank);
        let cover = sorted_covers
            .into_iter()
            .find_map(|(_, rel)| self.lookup_cover(&rel, rom_lower));
        let video = entry
            .videos
            .iter()
            .find_map(|rel| self.lookup_video(rel, rom_lower));
        (cover, video, entry.title.clone())
    }

    /// Resolves local boxart cover, preview video, and optional manifest title for one ROM.
    ///
    /// Cover and video are resolved independently through the 6-tier priority chain so a
    /// manifest supplying only video still falls back cleanly to convention folders for cover.
    pub fn resolve_rom(
        &self,
        rom_rel_path: &str,
        zip_entry: Option<&str>,
        platform: Option<&str>,
        registry: &PlatformRegistry,
    ) -> ResolvedLocalMedia {
        let Some(norm_rom) = normalize_rel_path(rom_rel_path) else {
            return ResolvedLocalMedia::default();
        };
        let rom_lower = norm_rom.to_ascii_lowercase();
        let rom_dir_lower = dir_of_rel(&rom_lower);

        let mut out = ResolvedLocalMedia::default();

        // Tier 1: Pegasus / Tianma G manifest (`metadata.pegasus.txt` > `metadata.txt`).
        if let Some(entry) = self.pegasus_by_rom.get(&rom_lower) {
            let (c, v, t) = self.resolve_manifest_media(entry, &rom_lower);
            if out.cover_rel.is_none() {
                out.cover_rel = c;
            }
            if out.video_rel.is_none() {
                out.video_rel = v;
            }
            if out.title_hint.is_none() {
                out.title_hint = t;
            }
        }

        // Tier 2: EmulationStation `gamelist.xml`.
        if out.cover_rel.is_none() || out.video_rel.is_none() || out.title_hint.is_none() {
            if let Some(entry) = self.es_by_rom.get(&rom_lower) {
                let (c, v, t) = self.resolve_manifest_media(entry, &rom_lower);
                if out.cover_rel.is_none() {
                    out.cover_rel = c;
                }
                if out.video_rel.is_none() {
                    out.video_rel = v;
                }
                if out.title_hint.is_none() {
                    out.title_hint = t;
                }
            }
        }

        if out.cover_rel.is_some() && out.video_rel.is_some() {
            return out;
        }

        // Candidate stems: outer ROM stem first, inner ZIP entry stem as secondary fallback.
        let mut stems: Vec<String> = Vec::new();
        if let Some(s) = rom_filename_stem(&norm_rom) {
            stems.push(s.to_ascii_lowercase());
        }
        if let Some(ze) = zip_entry {
            if let Some(s) = rom_filename_stem(ze) {
                let sl = s.to_ascii_lowercase();
                if !stems.contains(&sl) {
                    stems.push(sl);
                }
            }
        }
        if stems.is_empty() {
            return out;
        }

        // Tier 3: Tianma G convention `<rom_dir>/media/<stem>/...`.
        if out.cover_rel.is_none() {
            't3_cover: for stem in &stems {
                for name in TIANMA_COVER_NAMES {
                    for ext in IMAGE_EXTENSIONS {
                        let cand = join_rel(rom_dir_lower, &format!("media/{stem}/{name}{ext}"));
                        if let Some(hit) = self.lookup_cover(&cand, &rom_lower) {
                            out.cover_rel = Some(hit);
                            break 't3_cover;
                        }
                    }
                }
            }
        }
        if out.video_rel.is_none() {
            't3_video: for stem in &stems {
                for name in ["video", stem.as_str()] {
                    for ext in VIDEO_EXTENSIONS {
                        let cand = join_rel(rom_dir_lower, &format!("media/{stem}/{name}{ext}"));
                        if let Some(hit) = self.lookup_video(&cand, &rom_lower) {
                            out.video_rel = Some(hit);
                            break 't3_video;
                        }
                    }
                }
            }
        }

        // Tier 4: Same-directory sibling `<rom_dir>/<stem>.<ext>`.
        if out.cover_rel.is_none() {
            't4_cover: for stem in &stems {
                for ext in IMAGE_EXTENSIONS {
                    let cand = join_rel(rom_dir_lower, &format!("{stem}{ext}"));
                    if let Some(hit) = self.lookup_cover(&cand, &rom_lower) {
                        out.cover_rel = Some(hit);
                        break 't4_cover;
                    }
                }
            }
        }
        if out.video_rel.is_none() {
            't4_video: for stem in &stems {
                for ext in VIDEO_EXTENSIONS {
                    let cand = join_rel(rom_dir_lower, &format!("{stem}{ext}"));
                    if let Some(hit) = self.lookup_video(&cand, &rom_lower) {
                        out.video_rel = Some(hit);
                        break 't4_video;
                    }
                }
            }
        }

        // Tier 5: ES / ArkOS / Batocera / Miyoo subdirectories under `<rom_dir>`.
        if out.cover_rel.is_none() {
            't5_cover: for stem in &stems {
                for suffix in ES_IMAGE_SUFFIXES {
                    for ext in IMAGE_EXTENSIONS {
                        let cand = join_rel(rom_dir_lower, &format!("images/{stem}{suffix}{ext}"));
                        if let Some(hit) = self.lookup_cover(&cand, &rom_lower) {
                            out.cover_rel = Some(hit);
                            break 't5_cover;
                        }
                    }
                }
                for subdir in LOCAL_COVER_SUBDIRS {
                    for ext in IMAGE_EXTENSIONS {
                        let cand = join_rel(rom_dir_lower, &format!("{subdir}/{stem}{ext}"));
                        if let Some(hit) = self.lookup_cover(&cand, &rom_lower) {
                            out.cover_rel = Some(hit);
                            break 't5_cover;
                        }
                    }
                }
                for subdir in LOCAL_MEDIA_COVER_SUBDIRS {
                    for ext in IMAGE_EXTENSIONS {
                        let cand = join_rel(rom_dir_lower, &format!("media/{subdir}/{stem}{ext}"));
                        if let Some(hit) = self.lookup_cover(&cand, &rom_lower) {
                            out.cover_rel = Some(hit);
                            break 't5_cover;
                        }
                    }
                }
            }
        }
        if out.video_rel.is_none() {
            't5_video: for stem in &stems {
                for prefix in ["videos", "media/videos"] {
                    for suffix in ["-video", ""] {
                        for ext in VIDEO_EXTENSIONS {
                            let cand =
                                join_rel(rom_dir_lower, &format!("{prefix}/{stem}{suffix}{ext}"));
                            if let Some(hit) = self.lookup_video(&cand, &rom_lower) {
                                out.video_rel = Some(hit);
                                break 't5_video;
                            }
                        }
                    }
                }
                for ext in VIDEO_EXTENSIONS {
                    let cand = join_rel(rom_dir_lower, &format!("images/{stem}-video{ext}"));
                    if let Some(hit) = self.lookup_video(&cand, &rom_lower) {
                        out.video_rel = Some(hit);
                        break 't5_video;
                    }
                }
            }
        }

        if out.cover_rel.is_some() && out.video_rel.is_some() {
            return out;
        }

        // Tier 6: ES-DE / volume-level media directories.
        let sys_names = candidate_system_names(rom_dir_lower, platform, registry);
        let mut bases: Vec<&str> = Vec::new();
        let parent_parent = dir_of_rel(rom_dir_lower);
        if !parent_parent.is_empty() {
            bases.push(parent_parent);
        }
        bases.push("");

        if out.cover_rel.is_none() {
            't6_cover: for stem in &stems {
                for base in &bases {
                    for root_name in ["downloaded_media", "media"] {
                        for sys in &sys_names {
                            for subdir in VOLUME_MEDIA_COVER_SUBDIRS {
                                for ext in IMAGE_EXTENSIONS {
                                    let cand = join_rel(
                                        base,
                                        &format!("{root_name}/{sys}/{subdir}/{stem}{ext}"),
                                    );
                                    if let Some(hit) = self.lookup_cover(&cand, &rom_lower) {
                                        out.cover_rel = Some(hit);
                                        break 't6_cover;
                                    }
                                }
                            }
                        }
                    }
                }
                for sys in &sys_names {
                    for ext in IMAGE_EXTENSIONS {
                        let cand = format!("imgs/{sys}/{stem}{ext}");
                        if let Some(hit) = self.lookup_cover(&cand, &rom_lower) {
                            out.cover_rel = Some(hit);
                            break 't6_cover;
                        }
                    }
                }
            }
        }

        if out.video_rel.is_none() {
            't6_video: for stem in &stems {
                for base in &bases {
                    for root_name in ["downloaded_media", "media"] {
                        for sys in &sys_names {
                            for ext in VIDEO_EXTENSIONS {
                                let cand = join_rel(
                                    base,
                                    &format!("{root_name}/{sys}/videos/{stem}{ext}"),
                                );
                                if let Some(hit) = self.lookup_video(&cand, &rom_lower) {
                                    out.video_rel = Some(hit);
                                    break 't6_video;
                                }
                            }
                        }
                    }
                }
            }
        }

        out
    }
}

/// On-demand per-directory media cache for resolving a single ROM (e.g. a manually added ROM)
/// without holding a full `VolumeFileIndex`.
#[derive(Default)]
pub struct MediaDirCache {
    dirs: HashMap<PathBuf, Vec<String>>,
}

impl MediaDirCache {
    fn collect_dir_files(
        &mut self,
        vol_root: &Path,
        rel_dir: &str,
        out: &mut Vec<String>,
        seen: &mut HashSet<String>,
    ) {
        let abs = if rel_dir.is_empty() {
            vol_root.to_path_buf()
        } else {
            vol_root.join(rel_dir)
        };
        let entries = self.dirs.entry(abs.clone()).or_insert_with(|| {
            let mut files = Vec::new();
            if is_dir_contained_without_symlinks(vol_root, &abs) {
                if let Ok(rd) = fs::read_dir(&abs) {
                    for ent in rd.flatten() {
                        let p = ent.path();
                        let Ok(meta) = fs::symlink_metadata(&p) else {
                            continue;
                        };
                        if meta.file_type().is_symlink() || !meta.file_type().is_file() {
                            continue;
                        }
                        if let Some(name) = ent.file_name().to_str() {
                            let rel = if rel_dir.is_empty() {
                                name.to_string()
                            } else {
                                format!("{rel_dir}/{name}")
                            };
                            files.push(rel);
                        }
                    }
                }
            }
            files
        });
        for rel in entries.iter() {
            if seen.insert(rel.to_ascii_lowercase()) {
                out.push(rel.clone());
            }
        }
    }

    /// Resolves local boxart and preview video for one ROM by inspecting only the ROM's
    /// immediate media directories and manifests.
    pub fn resolve_single_rom(
        &mut self,
        vol_root: &Path,
        rom_rel_path: &str,
        zip_entry: Option<&str>,
        platform: Option<&str>,
        registry: &PlatformRegistry,
    ) -> ResolvedLocalMedia {
        let Some(norm_rom) = normalize_rel_path(rom_rel_path) else {
            return ResolvedLocalMedia::default();
        };
        let rom_dir = dir_of_rel(&norm_rom);
        let mut rel_files = Vec::new();
        let mut seen = HashSet::new();

        // Collect `<rom_dir>` (sibling files + manifests), any ancestor manifests (e.g.
        // `roms/nes/gamelist.xml` referencing `./Translations/Game.nes`), and relevant
        // media subdirectories matching directory names case-insensitively.
        self.collect_dir_files(vol_root, rom_dir, &mut rel_files, &mut seen);
        if !rom_dir.is_empty() {
            let mut ancestor = dir_of_rel(rom_dir);
            loop {
                let anc_abs = if ancestor.is_empty() {
                    vol_root.to_path_buf()
                } else {
                    vol_root.join(ancestor)
                };
                if is_dir_contained_without_symlinks(vol_root, &anc_abs) {
                    if let Ok(rd) = fs::read_dir(&anc_abs) {
                        for ent in rd.flatten() {
                            let Ok(meta) = fs::symlink_metadata(ent.path()) else {
                                continue;
                            };
                            if meta.file_type().is_symlink() || !meta.file_type().is_file() {
                                continue;
                            }
                            let Some(name) = ent.file_name().to_str().map(str::to_string) else {
                                continue;
                            };
                            let lower = name.to_ascii_lowercase();
                            if matches!(
                                lower.as_str(),
                                "metadata.pegasus.txt" | "metadata.txt" | "gamelist.xml"
                            ) {
                                let mrel = join_rel(ancestor, &name);
                                if seen.insert(mrel.to_ascii_lowercase()) {
                                    rel_files.push(mrel);
                                }
                            }
                        }
                    }
                }
                if ancestor.is_empty() {
                    break;
                }
                ancestor = dir_of_rel(ancestor);
            }
        }
        let want_stems: Vec<String> = rom_filename_stem(&norm_rom)
            .into_iter()
            .chain(zip_entry.and_then(rom_filename_stem))
            .map(|s| s.to_ascii_lowercase())
            .collect();
        let rom_dir_abs = if rom_dir.is_empty() {
            vol_root.to_path_buf()
        } else {
            vol_root.join(rom_dir)
        };
        if is_dir_contained_without_symlinks(vol_root, &rom_dir_abs) {
            if let Ok(rd) = fs::read_dir(&rom_dir_abs) {
                for ent in rd.flatten() {
                    let Ok(meta) = fs::symlink_metadata(ent.path()) else {
                        continue;
                    };
                    if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
                        continue;
                    }
                    let Some(name) = ent.file_name().to_str().map(str::to_string) else {
                        continue;
                    };
                    let lower = name.to_ascii_lowercase();
                    if matches!(
                        lower.as_str(),
                        "images" | "videos" | "boxart" | "covers" | "imgs"
                    ) {
                        self.collect_dir_files(
                            vol_root,
                            &join_rel(rom_dir, &name),
                            &mut rel_files,
                            &mut seen,
                        );
                    } else if lower == "media" {
                        let media_rel = join_rel(rom_dir, &name);
                        self.collect_dir_files(vol_root, &media_rel, &mut rel_files, &mut seen);
                        let media_abs = vol_root.join(&media_rel);
                        if is_dir_contained_without_symlinks(vol_root, &media_abs) {
                            if let Ok(mrd) = fs::read_dir(&media_abs) {
                                for ment in mrd.flatten() {
                                    let Ok(mmeta) = fs::symlink_metadata(ment.path()) else {
                                        continue;
                                    };
                                    if mmeta.file_type().is_symlink() || !mmeta.file_type().is_dir()
                                    {
                                        continue;
                                    }
                                    let Some(mname) = ment.file_name().to_str().map(str::to_string)
                                    else {
                                        continue;
                                    };
                                    let mlower = mname.to_ascii_lowercase();
                                    if mlower == "videos"
                                        || LOCAL_MEDIA_COVER_SUBDIRS.contains(&mlower.as_str())
                                        || want_stems.iter().any(|s| s == &mlower)
                                    {
                                        self.collect_dir_files(
                                            vol_root,
                                            &join_rel(&media_rel, &mname),
                                            &mut rel_files,
                                            &mut seen,
                                        );
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Also collect Tier 6 ES-DE / volume-level media directories case-insensitively so
        // single-ROM resolution matches `VolumeMediaIndex` across all 6 tiers even on ext4.
        let rom_dir_lower = rom_dir.to_ascii_lowercase();
        let sys_names = candidate_system_names(&rom_dir_lower, platform, registry);
        let parent_parent = dir_of_rel(rom_dir);
        let mut bases: Vec<&str> = Vec::new();
        if !parent_parent.is_empty() {
            bases.push(parent_parent);
        }
        bases.push("");
        for base in bases {
            let base_abs = if base.is_empty() {
                vol_root.to_path_buf()
            } else {
                vol_root.join(base)
            };
            if !is_dir_contained_without_symlinks(vol_root, &base_abs) {
                continue;
            }
            let Ok(base_rd) = fs::read_dir(&base_abs) else {
                continue;
            };
            for root_ent in base_rd.flatten() {
                let Ok(rmeta) = fs::symlink_metadata(root_ent.path()) else {
                    continue;
                };
                if rmeta.file_type().is_symlink() || !rmeta.file_type().is_dir() {
                    continue;
                }
                let Some(root_name) = root_ent.file_name().to_str().map(str::to_string) else {
                    continue;
                };
                let root_lower = root_name.to_ascii_lowercase();
                if matches!(root_lower.as_str(), "downloaded_media" | "media") {
                    let root_rel = join_rel(base, &root_name);
                    let root_abs = vol_root.join(&root_rel);
                    if !is_dir_contained_without_symlinks(vol_root, &root_abs) {
                        continue;
                    }
                    let Ok(rd) = fs::read_dir(&root_abs) else {
                        continue;
                    };
                    for ent in rd.flatten() {
                        let Ok(meta) = fs::symlink_metadata(ent.path()) else {
                            continue;
                        };
                        if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
                            continue;
                        }
                        let Some(sys_dir) = ent.file_name().to_str().map(str::to_string) else {
                            continue;
                        };
                        if !sys_names.iter().any(|s| s == &sys_dir.to_ascii_lowercase()) {
                            continue;
                        }
                        let sys_rel = join_rel(&root_rel, &sys_dir);
                        let sys_abs = vol_root.join(&sys_rel);
                        if !is_dir_contained_without_symlinks(vol_root, &sys_abs) {
                            continue;
                        }
                        let Ok(srd) = fs::read_dir(&sys_abs) else {
                            continue;
                        };
                        for sent in srd.flatten() {
                            let Ok(smeta) = fs::symlink_metadata(sent.path()) else {
                                continue;
                            };
                            if smeta.file_type().is_symlink() || !smeta.file_type().is_dir() {
                                continue;
                            }
                            let Some(sub_name) = sent.file_name().to_str().map(str::to_string)
                            else {
                                continue;
                            };
                            let sub_lower = sub_name.to_ascii_lowercase();
                            if sub_lower == "videos"
                                || VOLUME_MEDIA_COVER_SUBDIRS.contains(&sub_lower.as_str())
                            {
                                self.collect_dir_files(
                                    vol_root,
                                    &join_rel(&sys_rel, &sub_name),
                                    &mut rel_files,
                                    &mut seen,
                                );
                            }
                        }
                    }
                } else if base.is_empty() && root_lower == "imgs" {
                    let imgs_abs = vol_root.join(&root_name);
                    if !is_dir_contained_without_symlinks(vol_root, &imgs_abs) {
                        continue;
                    }
                    let Ok(rd) = fs::read_dir(&imgs_abs) else {
                        continue;
                    };
                    for ent in rd.flatten() {
                        let Ok(meta) = fs::symlink_metadata(ent.path()) else {
                            continue;
                        };
                        if meta.file_type().is_symlink() || !meta.file_type().is_dir() {
                            continue;
                        }
                        let Some(sys_dir) = ent.file_name().to_str().map(str::to_string) else {
                            continue;
                        };
                        if sys_names.iter().any(|s| s == &sys_dir.to_ascii_lowercase()) {
                            self.collect_dir_files(
                                vol_root,
                                &format!("{root_name}/{sys_dir}"),
                                &mut rel_files,
                                &mut seen,
                            );
                        }
                    }
                }
            }
        }

        // Resolve any manifest-referenced asset paths (even outside conventional folders,
        // such as `media/SMW/boxFront.jpg` for `Super Mario World.sfc`) with strict containment
        // so single-ROM resolution matches `VolumeMediaIndex` 100%.
        let rom_lower = norm_rom.to_ascii_lowercase();
        let manifest_files: Vec<String> = rel_files
            .iter()
            .filter(|r| {
                let fname = r.rsplit('/').next().unwrap_or(r).to_ascii_lowercase();
                matches!(
                    fname.as_str(),
                    "metadata.pegasus.txt" | "metadata.txt" | "gamelist.xml"
                )
            })
            .cloned()
            .collect();
        let mut manifest_asset_refs: Vec<String> = Vec::new();
        for mrel in &manifest_files {
            if let Ok(bytes) =
                read_contained_nofollow(vol_root, &vol_root.join(mrel), MAX_MANIFEST_BYTES)
            {
                let text = String::from_utf8_lossy(&bytes);
                let base_dir = dir_of_rel(mrel);
                let fname = mrel.rsplit('/').next().unwrap_or(mrel).to_ascii_lowercase();
                let entries = if fname == "gamelist.xml" {
                    parse_es_gamelist(&text, base_dir)
                } else {
                    parse_pegasus_metadata(&text, base_dir)
                };
                for (k, entry) in entries {
                    if k == rom_lower {
                        for (_, c) in &entry.covers {
                            manifest_asset_refs.push(c.clone());
                        }
                        for v in &entry.videos {
                            manifest_asset_refs.push(v.clone());
                        }
                    }
                }
            }
        }
        for lower_ref in manifest_asset_refs {
            if seen.contains(&lower_ref) {
                continue;
            }
            if let Some(exact_rel) = resolve_case_insensitive_file_contained(vol_root, &lower_ref) {
                if seen.insert(exact_rel.to_ascii_lowercase()) {
                    rel_files.push(exact_rel);
                }
            }
        }

        let idx = VolumeMediaIndex::from_rel_paths(vol_root, &rel_files);
        idx.resolve_rom(&norm_rom, zip_entry, platform, registry)
    }
}

/// Resolves a normalized lowercase volume-relative path to its exact on-disk relative path
/// strictly beneath `vol_root`, matching each path segment case-insensitively and rejecting
/// symlinks at every component.
fn resolve_case_insensitive_file_contained(vol_root: &Path, lower_rel: &str) -> Option<String> {
    let segs: Vec<&str> = lower_rel.split('/').filter(|s| !s.is_empty()).collect();
    if segs.is_empty() {
        return None;
    }
    let mut cur_abs = vol_root.to_path_buf();
    let mut cur_rel_parts: Vec<String> = Vec::with_capacity(segs.len());
    for (i, want_lower) in segs.iter().enumerate() {
        let is_last = i + 1 == segs.len();
        if !is_dir_contained_without_symlinks(vol_root, &cur_abs) {
            return None;
        }
        let rd = fs::read_dir(&cur_abs).ok()?;
        let mut found: Option<String> = None;
        for ent in rd.flatten() {
            let Some(name) = ent.file_name().to_str().map(str::to_string) else {
                continue;
            };
            if name.to_ascii_lowercase() != *want_lower {
                continue;
            }
            let Ok(meta) = fs::symlink_metadata(ent.path()) else {
                continue;
            };
            if meta.file_type().is_symlink() {
                return None;
            }
            if is_last {
                if !meta.file_type().is_file() {
                    return None;
                }
            } else if !meta.file_type().is_dir() {
                return None;
            }
            found = Some(name);
            break;
        }
        let exact = found?;
        cur_abs.push(&exact);
        cur_rel_parts.push(exact);
    }
    Some(cur_rel_parts.join("/"))
}

fn candidate_system_names(
    rom_dir_lower: &str,
    platform: Option<&str>,
    registry: &PlatformRegistry,
) -> Vec<String> {
    let mut out = Vec::new();
    let mut push = |raw: &str| {
        let s = raw.trim().to_ascii_lowercase();
        if !s.is_empty() && !s.contains('/') && !out.contains(&s) {
            out.push(s);
        }
    };
    if let Some(parent_name) = rom_dir_lower.rsplit('/').next() {
        push(parent_name);
    }
    if let Some(plat) = platform {
        if let Some(entry) = registry.resolve(plat) {
            push(&entry.id);
            for h in &entry.folder_hints {
                push(h);
            }
            for a in &entry.aliases {
                push(a);
            }
        } else {
            push(plat);
        }
    }
    out
}

fn pegasus_cover_rank(asset_key_lower: &str) -> Option<u8> {
    for (rank, keys) in PEGASUS_COVER_RANKS.iter().enumerate() {
        if keys.contains(&asset_key_lower) {
            return Some(rank as u8);
        }
    }
    None
}

/// Parses a Pegasus Frontend / Tianma G `metadata(.pegasus).txt` manifest.
fn parse_pegasus_metadata(text: &str, base_dir: &str) -> Vec<(String, Arc<ManifestGameMedia>)> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut results: Vec<(String, Arc<ManifestGameMedia>)> = Vec::new();

    #[derive(Clone, Copy, PartialEq, Eq)]
    enum MultiKey {
        None,
        Files,
        Cover(u8),
        Video,
    }

    let mut in_game = false;
    let mut files: Vec<String> = Vec::new();
    let mut cur = ManifestGameMedia::default();
    let mut multi = MultiKey::None;

    let flush = |in_game: &mut bool,
                 files: &mut Vec<String>,
                 cur: &mut ManifestGameMedia,
                 out: &mut Vec<(String, Arc<ManifestGameMedia>)>| {
        if *in_game && !files.is_empty() {
            let shared = Arc::new(std::mem::take(cur));
            for rom_rel in files.drain(..) {
                out.push((rom_rel, Arc::clone(&shared)));
            }
        } else {
            files.clear();
            *cur = ManifestGameMedia::default();
        }
        *in_game = false;
    };

    for raw_line in text.lines() {
        let line = raw_line.trim_end_matches('\r');
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }

        // Indented continuation line belongs to the active multi-line key.
        if line.starts_with(' ') || line.starts_with('\t') {
            if !in_game {
                continue;
            }
            if trimmed == "." {
                continue;
            }
            match multi {
                MultiKey::Files => {
                    if let Some(rel) = resolve_manifest_rel_path(base_dir, trimmed) {
                        files.push(rel.to_ascii_lowercase());
                    }
                }
                MultiKey::Cover(rank) => {
                    if let Some(rel) = resolve_manifest_rel_path(base_dir, trimmed) {
                        cur.covers.push((rank, rel.to_ascii_lowercase()));
                    }
                }
                MultiKey::Video => {
                    if let Some(rel) = resolve_manifest_rel_path(base_dir, trimmed) {
                        cur.videos.push(rel.to_ascii_lowercase());
                    }
                }
                MultiKey::None => {}
            }
            continue;
        }

        let Some((raw_key, raw_val)) = line.split_once(':') else {
            multi = MultiKey::None;
            continue;
        };
        let key = raw_key.trim().to_ascii_lowercase();
        let val = raw_val.trim();

        if key == "game" {
            flush(&mut in_game, &mut files, &mut cur, &mut results);
            in_game = true;
            if !val.is_empty() {
                cur.title = Some(val.to_string());
            }
            multi = MultiKey::None;
            continue;
        }
        if key == "collection" {
            flush(&mut in_game, &mut files, &mut cur, &mut results);
            multi = MultiKey::None;
            continue;
        }
        if !in_game {
            multi = MultiKey::None;
            continue;
        }

        if key == "file" || key == "files" {
            multi = MultiKey::Files;
            if !val.is_empty() {
                if let Some(rel) = resolve_manifest_rel_path(base_dir, val) {
                    files.push(rel.to_ascii_lowercase());
                }
            }
        } else if let Some(asset_key) = key
            .strip_prefix("assets.")
            .or_else(|| key.strip_prefix("asset."))
        {
            if asset_key == "video" || asset_key == "videos" {
                multi = MultiKey::Video;
                if !val.is_empty() {
                    if let Some(rel) = resolve_manifest_rel_path(base_dir, val) {
                        cur.videos.push(rel.to_ascii_lowercase());
                    }
                }
            } else if let Some(rank) = pegasus_cover_rank(asset_key) {
                multi = MultiKey::Cover(rank);
                if !val.is_empty() {
                    if let Some(rel) = resolve_manifest_rel_path(base_dir, val) {
                        cur.covers.push((rank, rel.to_ascii_lowercase()));
                    }
                }
            } else {
                multi = MultiKey::None;
            }
        } else {
            multi = MultiKey::None;
        }
    }

    flush(&mut in_game, &mut files, &mut cur, &mut results);
    results
}

/// Decodes XML character entities (`&amp;`, `&lt;`, `&gt;`, `&quot;`, `&apos;`, `&#NNN;`, `&#xHHH;`).
/// Preserves `<![CDATA[...]]>` payloads verbatim without entity decoding per the XML spec.
fn unescape_xml(raw: &str) -> String {
    let trimmed = raw.trim();
    if let Some(cdata) = trimmed
        .strip_prefix("<![CDATA[")
        .and_then(|s| s.strip_suffix("]]>"))
    {
        return cdata.to_string();
    }
    let inner = trimmed;
    if !inner.contains('&') {
        return inner.to_string();
    }
    let mut out = String::with_capacity(inner.len());
    let mut rest = inner;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        let after = &rest[amp + 1..];
        let Some(semi) = after.find(';') else {
            out.push('&');
            rest = after;
            continue;
        };
        let entity = &after[..semi];
        let decoded = match entity {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                u32::from_str_radix(&entity[2..], 16)
                    .ok()
                    .and_then(char::from_u32)
            }
            _ if entity.starts_with('#') => {
                entity[1..].parse::<u32>().ok().and_then(char::from_u32)
            }
            _ => None,
        };
        if let Some(ch) = decoded {
            out.push(ch);
            rest = &after[semi + 1..];
        } else {
            out.push('&');
            rest = after;
        }
    }
    out.push_str(rest);
    out
}

/// Strips XML comments (`<!-- ... -->`) outside `<![CDATA[...]]>` blocks in a single O(N) pass
/// so commented-out metadata or `<game>` elements are never interpreted as active markup.
fn strip_xml_comments(input: &str) -> String {
    if !input.contains("<!--") {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    let mut copy_start = 0;
    while i < input.len() {
        let Some(rel) = input[i..].find("<!") else {
            break;
        };
        let pos = i + rel;
        if input[pos..].starts_with("<![CDATA[") {
            i = input[pos + 9..]
                .find("]]>")
                .map(|r| pos + 9 + r + 3)
                .unwrap_or(input.len());
        } else if input[pos..].starts_with("<!--") {
            out.push_str(&input[copy_start..pos]);
            if let Some(rel_end) = input[pos + 4..].find("-->") {
                i = pos + 4 + rel_end + 3;
                copy_start = i;
            } else {
                copy_start = input.len();
                break;
            }
        } else {
            i = pos + 2;
        }
    }
    out.push_str(&input[copy_start..]);
    out
}

/// Finds a `<`-prefixed `needle` in `haystack_lower[from..]` while skipping over any
/// `<![cdata[...]]>` sections in a single strictly O(N) forward scan.
fn find_outside_cdata(haystack_lower: &str, from: usize, needle: &str) -> Option<usize> {
    debug_assert!(needle.starts_with('<'));
    let mut pos = from;
    while pos < haystack_lower.len() {
        let rel = haystack_lower[pos..].find('<')?;
        let idx = pos + rel;
        if haystack_lower[idx..].starts_with("<![cdata[") {
            let end = haystack_lower[idx + 9..]
                .find("]]>")
                .map(|r| idx + 9 + r + 3)?;
            pos = end;
        } else if haystack_lower[idx..].starts_with(needle) {
            return Some(idx);
        } else {
            pos = idx + 1;
        }
    }
    None
}

/// Extracts the inner text of the first `<tag>...</tag>` inside `block` (case-insensitive tag).
fn extract_xml_tag(block: &str, block_lower: &str, tag: &str) -> Option<String> {
    let open_prefix = format!("<{tag}");
    let close_pat = format!("</{tag}>");
    let mut pos = 0;
    while let Some(start) = find_outside_cdata(block_lower, pos, &open_prefix) {
        let after_name = start + open_prefix.len();
        let next_byte = block_lower.as_bytes().get(after_name).copied();
        if !matches!(next_byte, Some(b'>' | b' ' | b'\t' | b'\r' | b'\n' | b'/')) {
            pos = after_name;
            continue;
        }
        let open_end = block_lower[after_name..].find('>')? + after_name;
        if block_lower.as_bytes().get(open_end.saturating_sub(1)) == Some(&b'/') {
            pos = open_end + 1;
            continue; // self-closing empty tag
        }
        let content_start = open_end + 1;
        let close_pos = find_outside_cdata(block_lower, content_start, &close_pat)?;
        let content = &block[content_start..close_pos];
        let decoded = unescape_xml(content);
        let trimmed = decoded.trim();
        return (!trimmed.is_empty()).then(|| trimmed.to_string());
    }
    None
}

/// Parses an EmulationStation `gamelist.xml` manifest without external XML crates.
fn parse_es_gamelist(text: &str, base_dir: &str) -> Vec<(String, Arc<ManifestGameMedia>)> {
    let stripped = strip_xml_comments(text.strip_prefix('\u{feff}').unwrap_or(text));
    let text = stripped.as_str();
    // Keep ASCII-only lowercasing so byte indices remain 1:1 with `text` for UTF-8 slicing.
    let lower = text.to_ascii_lowercase();
    let mut out = Vec::new();
    let mut cursor = 0;

    while let Some(start) = find_outside_cdata(&lower, cursor, "<game") {
        let after = start + 5;
        let next_b = lower.as_bytes().get(after).copied();
        if !matches!(next_b, Some(b'>' | b' ' | b'\t' | b'\r' | b'\n')) {
            cursor = after;
            continue;
        }
        let Some(open_end_rel) = lower[after..].find('>') else {
            break;
        };
        let open_end = after + open_end_rel;
        let body_start = open_end + 1;
        if lower.as_bytes().get(open_end.saturating_sub(1)) == Some(&b'/') {
            cursor = body_start;
            continue;
        }
        let Some(body_end) = find_outside_cdata(&lower, body_start, "</game>") else {
            break;
        };
        let block = &text[body_start..body_end];
        let block_lower = &lower[body_start..body_end];
        cursor = body_end + "</game>".len();

        let Some(path_val) = extract_xml_tag(block, block_lower, "path") else {
            continue;
        };
        let Some(rom_rel) = resolve_manifest_rel_path(base_dir, &path_val) else {
            continue;
        };

        let mut media = ManifestGameMedia {
            title: extract_xml_tag(block, block_lower, "name"),
            covers: Vec::new(),
            videos: Vec::new(),
        };

        for (rank, tag) in [
            (0u8, "boxart"),
            (1u8, "thumbnail"),
            (2u8, "image"),
            (3u8, "marquee"),
        ] {
            if let Some(val) = extract_xml_tag(block, block_lower, tag) {
                if let Some(rel) = resolve_manifest_rel_path(base_dir, &val) {
                    media.covers.push((rank, rel.to_ascii_lowercase()));
                }
            }
        }
        if let Some(val) = extract_xml_tag(block, block_lower, "video") {
            if let Some(rel) = resolve_manifest_rel_path(base_dir, &val) {
                media.videos.push(rel.to_ascii_lowercase());
            }
        }

        out.push((rom_rel.to_ascii_lowercase(), Arc::new(media)));
    }

    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_SEQ: AtomicU64 = AtomicU64::new(1);

    fn temp_vol(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "gizlet-rom-media-test-{name}-{}-{}",
            std::process::id(),
            TEST_SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn write_file(root: &Path, rel: &str, bytes: &[u8]) {
        let p = root.join(rel);
        if let Some(parent) = p.parent() {
            fs::create_dir_all(parent).unwrap();
        }
        fs::write(p, bytes).unwrap();
    }

    #[test]
    fn resolves_pegasus_tianma_manifest_and_falls_back_cleanly() {
        let vol = temp_vol("pegasus");
        write_file(
            &vol,
            "roms/snes/metadata.pegasus.txt",
            br#"collection: Super Nintendo
game: Super Mario World (ZH)
file: ./Super Mario World.sfc
assets.boxFront: media/SMW/boxFront.jpg
assets.video: media/SMW/preview.mp4

game: WebP Only Fallback
file: Chrono.sfc
assets.boxFront: media/Chrono/boxFront.webp
assets.screenshot: media/Chrono/shot.png
"#,
        );
        let rels = vec![
            "roms/snes/metadata.pegasus.txt",
            "roms/snes/Super Mario World.sfc",
            "roms/snes/media/SMW/boxFront.jpg",
            "roms/snes/media/SMW/preview.mp4",
            "roms/snes/Chrono.sfc",
            "roms/snes/media/Chrono/boxFront.webp",
            "roms/snes/media/Chrono/shot.png",
        ];
        let idx = VolumeMediaIndex::from_rel_paths(&vol, &rels);
        let reg = PlatformRegistry::default_builtin();

        let smw = idx.resolve_rom("roms/snes/Super Mario World.sfc", None, Some("snes"), &reg);
        assert_eq!(
            smw.cover_rel.as_deref(),
            Some("roms/snes/media/SMW/boxFront.jpg")
        );
        assert_eq!(
            smw.video_rel.as_deref(),
            Some("roms/snes/media/SMW/preview.mp4")
        );
        assert_eq!(smw.title_hint.as_deref(), Some("Super Mario World (ZH)"));

        // Unsupported `.webp` must be skipped in favor of valid `.png` screenshot.
        let ct = idx.resolve_rom("roms/snes/Chrono.sfc", None, Some("snes"), &reg);
        assert_eq!(
            ct.cover_rel.as_deref(),
            Some("roms/snes/media/Chrono/shot.png")
        );

        let _ = fs::remove_dir_all(&vol);
    }

    #[test]
    fn resolves_es_gamelist_xml_with_entities_and_priority() {
        let vol = temp_vol("es");
        write_file(
            &vol,
            "roms/gba/gamelist.xml",
            br#"<?xml version="1.0"?>
<gameList>
  <game>
    <path>./Mario &amp; Luigi &#x2014; Superstar.gba</path>
    <name>Mario &amp; Luigi</name>
    <image>./images/ml-image.png</image>
    <boxart>./images/ml-boxart.jpg</boxart>
    <video>./videos/ml.mp4</video>
  </game>
</gameList>
"#,
        );
        let rels = vec![
            "roms/gba/gamelist.xml",
            "roms/gba/Mario & Luigi \u{2014} Superstar.gba",
            "roms/gba/images/ml-image.png",
            "roms/gba/images/ml-boxart.jpg",
            "roms/gba/videos/ml.mp4",
        ];
        let idx = VolumeMediaIndex::from_rel_paths(&vol, &rels);
        let reg = PlatformRegistry::default_builtin();

        let ml = idx.resolve_rom(
            "roms/gba/Mario & Luigi \u{2014} Superstar.gba",
            None,
            Some("gba"),
            &reg,
        );
        assert_eq!(
            ml.cover_rel.as_deref(),
            Some("roms/gba/images/ml-boxart.jpg")
        );
        assert_eq!(ml.video_rel.as_deref(), Some("roms/gba/videos/ml.mp4"));
        assert_eq!(ml.title_hint.as_deref(), Some("Mario & Luigi"));

        let _ = fs::remove_dir_all(&vol);
    }

    #[test]
    fn resolves_conventions_zip_fallback_esde_and_avoids_p8_png_collision() {
        let vol = temp_vol("conv");
        let rels = vec![
            // Tier 3 Tianma G convention
            "roms/sfc/Contra.sfc",
            "roms/sfc/media/Contra/boxFront.png",
            "roms/sfc/media/Contra/video.mp4",
            // Tier 4 sibling + ZIP inner stem fallback
            "roms/gba/pack01.zip",
            "roms/gba/Pokemon AshGray.jpg",
            // Tier 5 ES images/ & videos/
            "roms/psx/Castlevania.chd",
            "roms/psx/images/Castlevania-boxart.png",
            "roms/psx/videos/Castlevania-video.mkv",
            // Tier 6 ES-DE downloaded_media
            "Roms/n64/Zelda.z64",
            "Roms/downloaded_media/n64/covers/Zelda.png",
            "Roms/downloaded_media/n64/videos/Zelda.webm",
            // PICO-8 cart must NEVER match itself as cover
            "roms/pico8/Celeste.p8.png",
        ];
        let idx = VolumeMediaIndex::from_rel_paths(&vol, &rels);
        let reg = PlatformRegistry::default_builtin();

        let contra = idx.resolve_rom("roms/sfc/Contra.sfc", None, Some("snes"), &reg);
        assert_eq!(
            contra.cover_rel.as_deref(),
            Some("roms/sfc/media/Contra/boxFront.png")
        );
        assert_eq!(
            contra.video_rel.as_deref(),
            Some("roms/sfc/media/Contra/video.mp4")
        );

        let zip_rom = idx.resolve_rom(
            "roms/gba/pack01.zip",
            Some("Pokemon AshGray.gba"),
            Some("gba"),
            &reg,
        );
        assert_eq!(
            zip_rom.cover_rel.as_deref(),
            Some("roms/gba/Pokemon AshGray.jpg")
        );

        let psx = idx.resolve_rom("roms/psx/Castlevania.chd", None, Some("psx"), &reg);
        assert_eq!(
            psx.cover_rel.as_deref(),
            Some("roms/psx/images/Castlevania-boxart.png")
        );
        assert_eq!(
            psx.video_rel.as_deref(),
            Some("roms/psx/videos/Castlevania-video.mkv")
        );

        let n64 = idx.resolve_rom("Roms/n64/Zelda.z64", None, Some("n64"), &reg);
        assert_eq!(
            n64.cover_rel.as_deref(),
            Some("Roms/downloaded_media/n64/covers/Zelda.png")
        );
        assert_eq!(
            n64.video_rel.as_deref(),
            Some("Roms/downloaded_media/n64/videos/Zelda.webm")
        );

        let pico = idx.resolve_rom("roms/pico8/Celeste.p8.png", None, Some("pico8"), &reg);
        assert!(pico.cover_rel.is_none());

        let _ = fs::remove_dir_all(&vol);
    }

    #[test]
    fn manifest_path_traversal_cannot_escape_volume_root() {
        assert_eq!(
            resolve_manifest_rel_path("roms/snes", "../media/smw.png").as_deref(),
            Some("roms/media/smw.png")
        );
        assert!(resolve_manifest_rel_path("roms/snes", "../../../etc/passwd").is_none());
        assert!(resolve_manifest_rel_path("roms/snes", "/etc/passwd").is_none());
        assert!(normalize_rel_path("..\\evil.png").is_none());
        assert!(normalize_rel_path("C:\\evil.png").is_none());
    }

    #[cfg(unix)]
    #[test]
    fn symlinked_manifest_is_rejected_without_reading() {
        use std::os::unix::fs::symlink;
        let vol = temp_vol("symlink");
        let outside = temp_vol("outside");
        write_file(
            &outside,
            "secret.txt",
            b"game: Secret\nfile: a.gba\nassets.boxFront: a.png\n",
        );
        fs::create_dir_all(vol.join("roms/gba")).unwrap();
        symlink(
            outside.join("secret.txt"),
            vol.join("roms/gba/metadata.pegasus.txt"),
        )
        .unwrap();
        let rels = vec![
            "roms/gba/metadata.pegasus.txt",
            "roms/gba/a.gba",
            "roms/gba/a.png",
        ];
        let idx = VolumeMediaIndex::from_rel_paths(&vol, &rels);
        // Symlinked manifest must be ignored (so title_hint is None), while regular sibling cover still works.
        let reg = PlatformRegistry::default_builtin();
        let res = idx.resolve_rom("roms/gba/a.gba", None, Some("gba"), &reg);
        assert!(res.title_hint.is_none());
        assert_eq!(res.cover_rel.as_deref(), Some("roms/gba/a.png"));

        let _ = fs::remove_dir_all(&vol);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn pegasus_multiline_files_and_primary_override_plus_media_dir_cache() {
        let vol = temp_vol("multiline-cache");
        write_file(
            &vol,
            "roms/psx/metadata.txt",
            b"game: Old Title\nfile: FF7 Disc 1.chd\nassets.boxFront: media/old.png\n",
        );
        write_file(
            &vol,
            "roms/psx/metadata.pegasus.txt",
            b"\xef\xbb\xbfgame: Final Fantasy VII\nfiles:\n  FF7 Disc 1.chd\n  FF7 Disc 2.chd\nassets.boxFront:\n  media/ff7-box.jpg\nassets.video:\n  media/ff7.mp4\n",
        );
        write_file(&vol, "roms/psx/FF7 Disc 1.chd", b"disc1");
        write_file(&vol, "roms/psx/FF7 Disc 2.chd", b"disc2");
        write_file(&vol, "roms/psx/media/old.png", b"old");
        write_file(&vol, "roms/psx/media/ff7-box.jpg", b"new");
        write_file(&vol, "roms/psx/media/ff7.mp4", b"vid");
        write_file(&vol, "roms/gba/Minish.gba", b"rom");
        write_file(&vol, "roms/downloaded_media/gba/covers/Minish.png", b"cov");

        let reg = PlatformRegistry::default_builtin();
        let mut cache = MediaDirCache::default();
        let d2 = cache.resolve_single_rom(&vol, "roms/psx/FF7 Disc 2.chd", None, Some("psx"), &reg);
        // `metadata.pegasus.txt` wins over `metadata.txt`, and multi-line `files:` covers Disc 2.
        assert_eq!(d2.title_hint.as_deref(), Some("Final Fantasy VII"));
        assert_eq!(d2.cover_rel.as_deref(), Some("roms/psx/media/ff7-box.jpg"));
        assert_eq!(d2.video_rel.as_deref(), Some("roms/psx/media/ff7.mp4"));

        // Tier 6 ES-DE downloaded_media also works via `MediaDirCache`.
        let gba = cache.resolve_single_rom(&vol, "roms/gba/Minish.gba", None, Some("gba"), &reg);
        assert_eq!(
            gba.cover_rel.as_deref(),
            Some("roms/downloaded_media/gba/covers/Minish.png")
        );

        let _ = fs::remove_dir_all(&vol);
    }

    #[test]
    fn es_gamelist_handles_cdata_decimal_entities_and_self_closing_tags() {
        let vol = temp_vol("es-edge");
        write_file(
            &vol,
            "roms/nes/gamelist.xml",
            br#"<gameList>
  <game/>
  <game>
    <path>./Rock &#38; Roll.nes</path>
    <video/>
    <video>./videos/rr.mp4</video>
    <boxart>./images/rr.png</boxart>
  </game>
  <game>
    <path><![CDATA[./Literal &#38; CDATA.nes]]></path>
    <boxart><![CDATA[./images/literal.png]]></boxart>
  </game>
</gameList>"#,
        );
        let rels = vec![
            "roms/nes/gamelist.xml",
            "roms/nes/Rock & Roll.nes",
            "roms/nes/images/rr.png",
            "roms/nes/videos/rr.mp4",
            "roms/nes/Literal &#38; CDATA.nes",
            "roms/nes/images/literal.png",
        ];
        let idx = VolumeMediaIndex::from_rel_paths(&vol, &rels);
        let reg = PlatformRegistry::default_builtin();
        let rr = idx.resolve_rom("roms/nes/Rock & Roll.nes", None, Some("nes"), &reg);
        assert_eq!(rr.cover_rel.as_deref(), Some("roms/nes/images/rr.png"));
        assert_eq!(rr.video_rel.as_deref(), Some("roms/nes/videos/rr.mp4"));

        // CDATA contents must remain literal without decoding `&#38;`.
        let lit = idx.resolve_rom("roms/nes/Literal &#38; CDATA.nes", None, Some("nes"), &reg);
        assert_eq!(
            lit.cover_rel.as_deref(),
            Some("roms/nes/images/literal.png")
        );
        let _ = fs::remove_dir_all(&vol);
    }

    #[test]
    fn single_rom_cache_matches_volume_index_for_non_conventional_manifest_paths() {
        let vol = temp_vol("parity");
        write_file(
            &vol,
            "roms/snes/metadata.pegasus.txt",
            b"game: Super Mario World\nfile: Super Mario World.sfc\nassets.boxFront: media/SMW/boxFront.jpg\nassets.video: ../shared_vids/SMW.mp4\n",
        );
        write_file(&vol, "roms/snes/Super Mario World.sfc", b"rom");
        write_file(&vol, "roms/snes/media/SMW/boxFront.jpg", b"jpg");
        write_file(&vol, "roms/shared_vids/SMW.mp4", b"mp4");

        let rels = vec![
            "roms/snes/metadata.pegasus.txt",
            "roms/snes/Super Mario World.sfc",
            "roms/snes/media/SMW/boxFront.jpg",
            "roms/shared_vids/SMW.mp4",
        ];
        let reg = PlatformRegistry::default_builtin();
        let full = VolumeMediaIndex::from_rel_paths(&vol, &rels).resolve_rom(
            "roms/snes/Super Mario World.sfc",
            None,
            Some("snes"),
            &reg,
        );
        let mut cache = MediaDirCache::default();
        let single = cache.resolve_single_rom(
            &vol,
            "roms/snes/Super Mario World.sfc",
            None,
            Some("snes"),
            &reg,
        );
        assert_eq!(single, full);
        assert_eq!(
            single.cover_rel.as_deref(),
            Some("roms/snes/media/SMW/boxFront.jpg")
        );
        assert_eq!(
            single.video_rel.as_deref(),
            Some("roms/shared_vids/SMW.mp4")
        );

        // Mixed-case Tier 6 ES-DE volume media directories must also match identically.
        write_file(&vol, "roms/gba/Metroid.gba", b"rom");
        write_file(&vol, "Downloaded_Media/GBA/Covers/Metroid.png", b"png");
        let rels_t6 = vec![
            "roms/gba/Metroid.gba",
            "Downloaded_Media/GBA/Covers/Metroid.png",
        ];
        let full_t6 = VolumeMediaIndex::from_rel_paths(&vol, &rels_t6).resolve_rom(
            "roms/gba/Metroid.gba",
            None,
            Some("gba"),
            &reg,
        );
        let single_t6 =
            cache.resolve_single_rom(&vol, "roms/gba/Metroid.gba", None, Some("gba"), &reg);
        assert_eq!(single_t6, full_t6);
        assert_eq!(
            single_t6.cover_rel.as_deref(),
            Some("Downloaded_Media/GBA/Covers/Metroid.png")
        );

        // Ancestor manifest (`roms/nes/gamelist.xml`) referencing a nested subfolder ROM.
        write_file(
            &vol,
            "roms/nes/gamelist.xml",
            b"<gameList><game><path>./Translations/SubGame.nes</path><name>SubGame ZH</name><boxart>./art/sub.png</boxart></game></gameList>",
        );
        write_file(&vol, "roms/nes/Translations/SubGame.nes", b"rom");
        write_file(&vol, "roms/nes/art/sub.png", b"png");
        let rels_sub = vec![
            "roms/nes/gamelist.xml",
            "roms/nes/Translations/SubGame.nes",
            "roms/nes/art/sub.png",
        ];
        let full_sub = VolumeMediaIndex::from_rel_paths(&vol, &rels_sub).resolve_rom(
            "roms/nes/Translations/SubGame.nes",
            None,
            Some("nes"),
            &reg,
        );
        let single_sub = cache.resolve_single_rom(
            &vol,
            "roms/nes/Translations/SubGame.nes",
            None,
            Some("nes"),
            &reg,
        );
        assert_eq!(single_sub, full_sub);
        assert_eq!(
            single_sub.cover_rel.as_deref(),
            Some("roms/nes/art/sub.png")
        );
        assert_eq!(single_sub.title_hint.as_deref(), Some("SubGame ZH"));
        let _ = fs::remove_dir_all(&vol);
    }

    #[test]
    fn es_gamelist_parses_large_manifest_in_linear_time() {
        let mut xml = String::from("<gameList>\n");
        for i in 0..5000 {
            xml.push_str(&format!(
                "<game><path>./g{i}.nes</path><desc><![CDATA[Desc {i} <!-- kept -->]]></desc><boxart>./images/g{i}.png</boxart></game>\n"
            ));
        }
        xml.push_str("<!-- footer comment after 5000 CDATA entries -->\n</gameList>\n");
        let parsed = parse_es_gamelist(&xml, "roms/nes");
        assert_eq!(parsed.len(), 5000);
        assert_eq!(parsed[4999].0, "roms/nes/g4999.nes");

        // Many adjacent CDATA blocks inside one `<game>` must also parse in linear time.
        let mut many_cdata = String::from("<gameList><game><path>./cd.nes</path><desc>");
        for _ in 0..5000 {
            many_cdata.push_str("<![CDATA[chunk </game>]]>");
        }
        many_cdata.push_str("</desc><boxart>./images/cd.png</boxart></game></gameList>");
        let parsed_cd = parse_es_gamelist(&many_cdata, "roms/nes");
        assert_eq!(parsed_cd.len(), 1);
        assert_eq!(
            parsed_cd[0].1.covers.first().map(|(_, p)| p.as_str()),
            Some("roms/nes/images/cd.png")
        );
    }

    #[test]
    fn es_gamelist_ignores_xml_comments_and_cdata_markup() {
        let vol = temp_vol("es-comments");
        write_file(
            &vol,
            "roms/nes/gamelist.xml",
            br#"<gameList>
  <!--
  <game>
    <path>./Mega.nes</path>
    <boxart>./images/stale.png</boxart>
  </game>
  -->
  <game>
    <path>./Mega.nes</path>
    <desc><![CDATA[Fake </game> tag and <!-- not a comment --> inside CDATA]]></desc>
    <!-- <boxart>./images/stale.png</boxart> -->
    <boxart>./images/real.png</boxart>
  </game>
</gameList>"#,
        );
        let rels = vec![
            "roms/nes/gamelist.xml",
            "roms/nes/Mega.nes",
            "roms/nes/images/stale.png",
            "roms/nes/images/real.png",
        ];
        let idx = VolumeMediaIndex::from_rel_paths(&vol, &rels);
        let reg = PlatformRegistry::default_builtin();
        let mega = idx.resolve_rom("roms/nes/Mega.nes", None, Some("nes"), &reg);
        assert_eq!(mega.cover_rel.as_deref(), Some("roms/nes/images/real.png"));
        let _ = fs::remove_dir_all(&vol);
    }
}
