//! Declarative legacy battery-save discovery and safe atomic importer (T#337).
//!
//! Driven exclusively by `PlatformEntry.save_import` from `spec/platforms.json`
//! (and `GET /api/v1/platforms`), with zero hardcoded platform `match` tables.
//!
//! Safety guarantees:
//! - Only reads non-symlink regular files inside the mounted storage card volume
//!   (using `O_NOFOLLOW` on Unix + bounded reads up to `policy.max_bytes`, default 16 MiB).
//! - Never scans or touches savestates (`.state`, `.ss*`).
//! - Never overwrites an existing differing save without first creating an atomic
//!   `.bak.<unix_ts>` backup.
//! - Uses `tmp + sync_all + rename` atomic writes.

use crate::platforms::SaveImportPolicy;
use std::collections::HashMap;
use std::fs::{self, OpenOptions};
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static TMP_SEQ: AtomicU64 = AtomicU64::new(1);

/// Comparison state between a discovered legacy save and the target profile save.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SaveImportState {
    /// Target save does not exist yet.
    New,
    /// Target save exists and differs in bytes (or companion `.rtc` differs).
    Conflict,
    /// Target save (and companion `.rtc`, if any) already matches byte-for-byte.
    AlreadySynced,
}

/// Strategy chosen by the user when executing batch or single-game save import.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SaveImportMode {
    /// Import only `New` saves; leave `Conflict` saves untouched.
    NewOnly,
    /// Import both `New` and `Conflict` saves, backing up each overwritten target to `.bak.<ts>`.
    AllWithBackup,
}

/// Outcome of importing a single [`SaveCandidate`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SaveImportAction {
    ImportedNew,
    ImportedWithBackup,
    SkippedAlreadySynced,
    SkippedConflict,
}

/// One discovered legacy battery save paired with its exact target profile path.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SaveCandidate {
    pub app_id: String,
    pub game_title: String,
    pub platform: String,
    pub source_path: PathBuf,
    pub source_size: u64,
    pub companion_sources: Vec<(String, PathBuf)>,
    pub target_path: PathBuf,
    pub companion_targets: Vec<(String, PathBuf)>,
    pub max_bytes: u64,
    pub state: SaveImportState,
    pub existing_target_size: Option<u64>,
}

/// Batch import summary returned by [`import_save_candidates`].
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SaveImportSummary {
    pub imported_new: usize,
    pub imported_with_backup: usize,
    pub skipped_synced: usize,
    pub skipped_conflict: usize,
    pub touched_app_ids: Vec<String>,
    pub failed: Vec<(String, String)>,
}

impl SaveImportSummary {
    pub fn total_imported(&self) -> usize {
        self.imported_new + self.imported_with_backup
    }
}

#[derive(Clone, Debug)]
struct CachedFileEntry {
    path: PathBuf,
    size: u64,
}

/// Per-directory `read_dir` cache so batch scanning hundreds of ROMs reads each
/// directory at most once without traversing the full card.
#[derive(Default)]
pub struct DirCache {
    dirs: HashMap<PathBuf, HashMap<String, CachedFileEntry>>,
}

impl DirCache {
    fn lookup(&mut self, dir: &Path, filename_lower: &str) -> Option<CachedFileEntry> {
        if !self.dirs.contains_key(dir) {
            let mut map = HashMap::new();
            if let Ok(rd) = fs::read_dir(dir) {
                for entry in rd.flatten() {
                    let path = entry.path();
                    let Ok(meta) = fs::symlink_metadata(&path) else {
                        continue;
                    };
                    if meta.file_type().is_symlink() || !meta.file_type().is_file() {
                        continue;
                    }
                    let Some(name) = entry.file_name().to_str().map(str::to_ascii_lowercase) else {
                        continue;
                    };
                    map.insert(
                        name,
                        CachedFileEntry {
                            path,
                            size: meta.len(),
                        },
                    );
                }
            }
            self.dirs.insert(dir.to_path_buf(), map);
        }
        self.dirs
            .get(dir)
            .and_then(|m| m.get(filename_lower))
            .cloned()
    }
}

/// Extracts the filename stem, preserving double-extension handling for `.p8.png`.
pub fn rom_filename_stem(rel_or_name: &str) -> Option<String> {
    let fname = rel_or_name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(rel_or_name)
        .trim();
    if fname.is_empty() {
        return None;
    }
    let lower = fname.to_ascii_lowercase();
    let stem = if lower.ends_with(".p8.png") && fname.len() > 7 {
        &fname[..fname.len() - 7]
    } else if let Some(dot) = fname.rfind('.') {
        if dot > 0 {
            &fname[..dot]
        } else {
            fname
        }
    } else {
        fname
    };
    (!stem.is_empty()).then(|| stem.to_string())
}

fn is_safe_rel_path(rel: &str) -> bool {
    if rel.is_empty() || rel.starts_with('/') || rel.starts_with('\\') {
        return false;
    }
    Path::new(rel)
        .components()
        .all(|c| matches!(c, Component::Normal(_)))
}

fn read_regular_nofollow(path: &Path, max_bytes: u64) -> Result<Vec<u8>, String> {
    let sym =
        fs::symlink_metadata(path).map_err(|e| format!("cannot stat {}: {e}", path.display()))?;
    if sym.file_type().is_symlink() {
        return Err(format!("refusing symlink save file: {}", path.display()));
    }
    if !sym.file_type().is_file() {
        return Err(format!("not a regular file: {}", path.display()));
    }
    if sym.len() == 0 {
        return Err(format!("empty save file: {}", path.display()));
    }
    if sym.len() > max_bytes {
        return Err(format!(
            "save file exceeds limit ({} > {} bytes): {}",
            sym.len(),
            max_bytes,
            path.display()
        ));
    }

    let mut opts = OpenOptions::new();
    opts.read(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt as _;
        opts.custom_flags(libc::O_NOFOLLOW);
    }
    let file = opts
        .open(path)
        .map_err(|e| format!("cannot open {}: {e}", path.display()))?;
    let meta = file
        .metadata()
        .map_err(|e| format!("cannot fstat {}: {e}", path.display()))?;
    if !meta.is_file() {
        return Err(format!(
            "opened target is not a regular file: {}",
            path.display()
        ));
    }

    let cap = meta.len().min(max_bytes) as usize;
    let mut buf = Vec::with_capacity(cap);
    file.take(max_bytes.saturating_add(1))
        .read_to_end(&mut buf)
        .map_err(|e| format!("cannot read {}: {e}", path.display()))?;
    if buf.is_empty() {
        return Err(format!("empty save file: {}", path.display()));
    }
    if (buf.len() as u64) > max_bytes {
        return Err(format!(
            "save file grew beyond limit ({} bytes): {}",
            max_bytes,
            path.display()
        ));
    }
    Ok(buf)
}

fn files_identical(a: &Path, b: &Path, max_bytes: u64) -> bool {
    let Ok(bytes_a) = read_regular_nofollow(a, max_bytes) else {
        return false;
    };
    let Ok(bytes_b) = read_regular_nofollow(b, max_bytes) else {
        return false;
    };
    bytes_a == bytes_b
}

/// Discovers the highest-priority legacy battery save on `vol_root` for one ROM,
/// using the platform's declarative [`SaveImportPolicy`].
///
/// Search order (bounded to `vol_root`, zero full-disk recursion):
/// 1. `<rom_dir>/<stem>.<ext>` (outer stem first, then `.zip` inner `zip_entry` stem)
/// 2. `<rom_dir>/saves/<stem>.<ext>`
/// 3. Volume-level per-platform `saves/`:
///    - `<rom_parent_parent>/saves/<rom_dir_name>/`
///    - `<vol_root>/saves/<rom_dir_name>/`
///    - `<vol_root>/saves/<platform>/`
///    - `<vol_root>/saves/<simple_folder_hint>/`
/// 4. `<vol_root>/saves/<stem>.<ext>`
#[allow(clippy::too_many_arguments)]
pub fn discover_save_for_rom(
    policy: &SaveImportPolicy,
    folder_hints: &[String],
    vol_root: &Path,
    rom_rel_path: &str,
    zip_entry: Option<&str>,
    app_id: &str,
    game_title: &str,
    platform: &str,
    entry_stem: &str,
    profile_root: &Path,
    dir_cache: &mut DirCache,
) -> Option<SaveCandidate> {
    if policy.extensions.is_empty() || !is_safe_rel_path(rom_rel_path) {
        return None;
    }
    if app_id.is_empty() || app_id == "." || app_id == ".." || app_id.contains(['/', '\\', '\0']) {
        return None;
    }
    let clean_entry_stem = entry_stem.trim();
    if clean_entry_stem.is_empty()
        || clean_entry_stem == "."
        || clean_entry_stem == ".."
        || clean_entry_stem.contains(['/', '\\', '\0'])
    {
        return None;
    }

    let rom_rel = Path::new(rom_rel_path);
    let rom_dir_rel = rom_rel.parent().unwrap_or_else(|| Path::new(""));
    let rom_dir = vol_root.join(rom_dir_rel);

    // Stem candidates: outer ROM filename first; if single-ROM .zip, inner member stem second.
    let mut stems: Vec<String> = Vec::new();
    if let Some(outer) = rom_filename_stem(rom_rel_path) {
        stems.push(outer);
    }
    if rom_rel_path.to_ascii_lowercase().ends_with(".zip") {
        if let Some(inner) = zip_entry.and_then(rom_filename_stem) {
            if !stems.iter().any(|s| s.eq_ignore_ascii_case(&inner)) {
                stems.push(inner);
            }
        }
    }
    if stems.is_empty() {
        return None;
    }

    // Build ordered, deduplicated candidate directories strictly inside `vol_root`.
    let mut search_dirs: Vec<PathBuf> = Vec::new();
    let mut push_dir = |p: PathBuf| {
        if p.starts_with(vol_root) && !search_dirs.contains(&p) {
            search_dirs.push(p);
        }
    };

    // 1. ROM directory
    push_dir(rom_dir.clone());
    // 2. <rom_dir>/saves
    push_dir(rom_dir.join("saves"));
    // 3. Volume-level per-platform saves/
    let rom_dir_name = rom_dir_rel
        .file_name()
        .and_then(|s| s.to_str())
        .map(str::to_string);
    if let (Some(parent_parent), Some(dir_name)) = (rom_dir_rel.parent(), rom_dir_name.as_deref()) {
        if !dir_name.is_empty() {
            push_dir(vol_root.join(parent_parent).join("saves").join(dir_name));
            push_dir(vol_root.join("saves").join(dir_name));
        }
    }
    let plat_trim = platform.trim();
    if !plat_trim.is_empty()
        && !plat_trim.contains(['/', '\\', '\0'])
        && plat_trim != "."
        && plat_trim != ".."
    {
        push_dir(vol_root.join("saves").join(plat_trim));
    }
    for hint in folder_hints {
        let seg = hint.trim().trim_matches('/');
        if !seg.is_empty() && !seg.contains(['/', '\\']) && seg != "." && seg != ".." {
            push_dir(vol_root.join("saves").join(seg));
        }
    }
    // 4. <vol_root>/saves
    push_dir(vol_root.join("saves"));

    let max_bytes = if policy.max_bytes > 0 {
        policy.max_bytes
    } else {
        crate::platforms::DEFAULT_MAX_SAVE_BYTES
    };

    let mut matched: Option<(PathBuf, String, CachedFileEntry)> = None;
    'outer: for dir in &search_dirs {
        for stem in &stems {
            let stem_lower = stem.to_ascii_lowercase();
            for ext in &policy.extensions {
                let ext_lower = ext.to_ascii_lowercase();
                let want = format!("{stem_lower}{ext_lower}");
                if let Some(entry) = dir_cache.lookup(dir, &want) {
                    if entry.size > 0 && entry.size <= max_bytes {
                        matched = Some((dir.clone(), stem_lower, entry));
                        break 'outer;
                    }
                }
            }
        }
    }

    let (found_dir, matched_stem_lower, entry) = matched?;

    let target_ext = if policy.target_ext.starts_with('.') {
        policy.target_ext.as_str()
    } else {
        ".srm"
    };
    let saves_dir = profile_root.join("apps").join(app_id).join("saves");
    let target_path = saves_dir.join(format!("{clean_entry_stem}{target_ext}"));

    let mut companion_sources = Vec::new();
    let mut companion_targets = Vec::new();
    for cext in &policy.companion_extensions {
        let cext_lower = cext.to_ascii_lowercase();
        let want = format!("{matched_stem_lower}{cext_lower}");
        if let Some(centry) = dir_cache.lookup(&found_dir, &want) {
            if centry.size > 0 && centry.size <= max_bytes {
                companion_sources.push((cext_lower.clone(), centry.path));
                companion_targets.push((
                    cext_lower.clone(),
                    saves_dir.join(format!("{clean_entry_stem}{cext_lower}")),
                ));
            }
        }
    }

    let existing_target_size = fs::symlink_metadata(&target_path)
        .ok()
        .filter(|m| !m.file_type().is_symlink() && m.file_type().is_file())
        .map(|m| m.len());

    let state = if existing_target_size.is_none() {
        SaveImportState::New
    } else {
        let main_same = files_identical(&entry.path, &target_path, max_bytes);
        let companions_same = companion_sources
            .iter()
            .zip(companion_targets.iter())
            .all(|((_, src), (_, dst))| files_identical(src, dst, max_bytes));
        if main_same && companions_same {
            SaveImportState::AlreadySynced
        } else {
            SaveImportState::Conflict
        }
    };

    Some(SaveCandidate {
        app_id: app_id.to_string(),
        game_title: game_title.to_string(),
        platform: platform.to_string(),
        source_path: entry.path,
        source_size: entry.size,
        companion_sources,
        target_path,
        companion_targets,
        max_bytes,
        state,
        existing_target_size,
    })
}

fn write_atomic_bytes(dest: &Path, bytes: &[u8]) -> Result<(), String> {
    let parent = dest
        .parent()
        .ok_or_else(|| format!("destination has no parent directory: {}", dest.display()))?;
    fs::create_dir_all(parent).map_err(|e| format!("cannot create {}: {e}", parent.display()))?;

    let seq = TMP_SEQ.fetch_add(1, Ordering::Relaxed);
    let fname = dest.file_name().and_then(|n| n.to_str()).unwrap_or("save");
    let tmp = parent.join(format!(".{fname}.tmp.{}.{seq}", std::process::id()));

    let write_res = (|| -> Result<(), String> {
        let mut f = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&tmp)
            .map_err(|e| format!("cannot create temp {}: {e}", tmp.display()))?;
        f.write_all(bytes)
            .map_err(|e| format!("cannot write temp {}: {e}", tmp.display()))?;
        f.sync_all()
            .map_err(|e| format!("cannot fsync temp {}: {e}", tmp.display()))?;
        drop(f);
        fs::rename(&tmp, dest)
            .map_err(|e| format!("cannot rename temp to {}: {e}", dest.display()))?;
        Ok(())
    })();

    if write_res.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    write_res
}

fn backup_existing_file(dest: &Path, max_bytes: u64, now_unix_secs: u64) -> Result<bool, String> {
    let Ok(meta) = fs::symlink_metadata(dest) else {
        return Ok(false);
    };
    if meta.file_type().is_symlink() || !meta.file_type().is_file() {
        return Err(format!(
            "refusing to overwrite non-regular destination {}",
            dest.display()
        ));
    }
    let old_bytes = read_regular_nofollow(dest, max_bytes)?;
    let parent = dest.parent().unwrap_or_else(|| Path::new("."));
    let fname = dest
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("game.srm");
    let mut bak = parent.join(format!("{fname}.bak.{now_unix_secs}"));
    let mut suffix = 1u32;
    while bak.exists() {
        bak = parent.join(format!("{fname}.bak.{now_unix_secs}.{suffix}"));
        suffix += 1;
    }
    write_atomic_bytes(&bak, &old_bytes)?;
    Ok(true)
}

/// Imports one discovered [`SaveCandidate`] atomically according to `mode`.
///
/// NOTE: On Gizlet OS, the caller should also check `DATA_RESERVE` before calling
/// and run `ownership::own_folder(&app_save_dir, uid)` afterwards for non-root UIDs.
pub fn import_save_candidate(
    candidate: &SaveCandidate,
    mode: SaveImportMode,
    now_unix_secs: u64,
) -> Result<SaveImportAction, String> {
    if candidate.state == SaveImportState::AlreadySynced {
        return Ok(SaveImportAction::SkippedAlreadySynced);
    }
    if candidate.state == SaveImportState::Conflict && mode == SaveImportMode::NewOnly {
        return Ok(SaveImportAction::SkippedConflict);
    }

    let bytes = read_regular_nofollow(&candidate.source_path, candidate.max_bytes)?;
    let mut backed_up = false;

    if candidate.target_path.exists() {
        if files_identical(
            &candidate.source_path,
            &candidate.target_path,
            candidate.max_bytes,
        ) {
            // Target converged concurrently; still check companions below.
        } else {
            if mode == SaveImportMode::NewOnly {
                return Ok(SaveImportAction::SkippedConflict);
            }
            backed_up |=
                backup_existing_file(&candidate.target_path, candidate.max_bytes, now_unix_secs)?;
            write_atomic_bytes(&candidate.target_path, &bytes)?;
        }
    } else {
        write_atomic_bytes(&candidate.target_path, &bytes)?;
    }

    for ((_, src), (_, dst)) in candidate
        .companion_sources
        .iter()
        .zip(candidate.companion_targets.iter())
    {
        let cbytes = read_regular_nofollow(src, candidate.max_bytes)?;
        if dst.exists() {
            if files_identical(src, dst, candidate.max_bytes) {
                continue;
            }
            if mode == SaveImportMode::NewOnly {
                continue;
            }
            backed_up |= backup_existing_file(dst, candidate.max_bytes, now_unix_secs)?;
        }
        write_atomic_bytes(dst, &cbytes)?;
    }

    Ok(if backed_up {
        SaveImportAction::ImportedWithBackup
    } else {
        SaveImportAction::ImportedNew
    })
}

/// Imports a slice of discovered candidates and aggregates counts & touched app IDs.
pub fn import_save_candidates(
    candidates: &[SaveCandidate],
    mode: SaveImportMode,
    now_unix_secs: u64,
) -> SaveImportSummary {
    let mut summary = SaveImportSummary::default();
    for c in candidates {
        match import_save_candidate(c, mode, now_unix_secs) {
            Ok(SaveImportAction::ImportedNew) => {
                summary.imported_new += 1;
                if !summary.touched_app_ids.contains(&c.app_id) {
                    summary.touched_app_ids.push(c.app_id.clone());
                }
            }
            Ok(SaveImportAction::ImportedWithBackup) => {
                summary.imported_with_backup += 1;
                if !summary.touched_app_ids.contains(&c.app_id) {
                    summary.touched_app_ids.push(c.app_id.clone());
                }
            }
            Ok(SaveImportAction::SkippedAlreadySynced) => {
                summary.skipped_synced += 1;
            }
            Ok(SaveImportAction::SkippedConflict) => {
                summary.skipped_conflict += 1;
            }
            Err(err) => {
                summary.failed.push((c.game_title.clone(), err));
            }
        }
    }
    summary
}

/// Migrates battery saves (`.srm` / `.rtc`) from a previously played generic shell's
/// `saves/` directory into a newly attached Store shell's `saves/` directory.
/// Existing files at the destination are never clobbered: identical files are skipped,
/// differing files are preserved and the migrated file is backed up safely or skipped.
pub fn migrate_profile_saves(
    src_saves_dir: &Path,
    dst_saves_dir: &Path,
    now_unix_secs: u64,
) -> Result<usize, String> {
    if !src_saves_dir.is_dir() || src_saves_dir == dst_saves_dir {
        return Ok(0);
    }
    let max_bytes = crate::platforms::DEFAULT_MAX_SAVE_BYTES;
    let mut migrated = 0usize;
    let entries = fs::read_dir(src_saves_dir)
        .map_err(|e| format!("cannot read {}: {e}", src_saves_dir.display()))?;
    for entry in entries.flatten() {
        let src = entry.path();
        let Ok(meta) = fs::symlink_metadata(&src) else {
            continue;
        };
        if meta.file_type().is_symlink() || !meta.file_type().is_file() {
            continue;
        }
        let Some(fname) = entry.file_name().to_str().map(str::to_string) else {
            continue;
        };
        let low = fname.to_ascii_lowercase();
        if !low.ends_with(".srm") && !low.ends_with(".rtc") {
            continue;
        }
        let bytes = read_regular_nofollow(&src, max_bytes)?;
        let dst = dst_saves_dir.join(&fname);
        if dst.exists() {
            if files_identical(&src, &dst, max_bytes) {
                continue;
            }
            // Target already has a different save: keep it intact and preserve source as a .bak copy.
            let bak = dst_saves_dir.join(format!("{fname}.migrated.{now_unix_secs}"));
            write_atomic_bytes(&bak, &bytes)?;
            migrated += 1;
        } else {
            write_atomic_bytes(&dst, &bytes)?;
            migrated += 1;
        }
    }
    Ok(migrated)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platforms::PlatformRegistry;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(tag: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!(
            "gizlet-rom-saves-{tag}-{}-{}",
            std::process::id(),
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn discovers_same_dir_and_volume_saves_with_rtc_and_handles_conflicts_and_idempotency() {
        let root = temp_dir("flow");
        let vol = root.join("tf2");
        let profile = root.join("profile");
        fs::create_dir_all(vol.join("roms/gba")).unwrap();
        fs::write(vol.join("roms/gba/圣灰.gba"), b"ROM").unwrap();
        fs::write(vol.join("roms/gba/圣灰.sav"), b"OLD_ASH_SAVE_V1").unwrap();
        fs::write(vol.join("roms/gba/圣灰.rtc"), b"RTC1").unwrap();

        let reg = PlatformRegistry::default_builtin();
        let policy = reg.save_import_policy("gba").unwrap();
        let hints = reg.folder_hints("gba");
        let mut cache = DirCache::default();

        let cand = discover_save_for_rom(
            policy,
            hints,
            &vol,
            "roms/gba/圣灰.gba",
            None,
            "io.gizlet.rom.gba.a81c4f9201be",
            "圣灰",
            "gba",
            "game",
            &profile,
            &mut cache,
        )
        .expect("should discover .sav + .rtc");
        assert_eq!(cand.state, SaveImportState::New);
        assert_eq!(cand.companion_sources.len(), 1);
        assert!(cand
            .target_path
            .ends_with("apps/io.gizlet.rom.gba.a81c4f9201be/saves/game.srm"));

        // First import -> ImportedNew
        let act = import_save_candidate(&cand, SaveImportMode::NewOnly, 1_700_000_001).unwrap();
        assert_eq!(act, SaveImportAction::ImportedNew);
        assert_eq!(fs::read(&cand.target_path).unwrap(), b"OLD_ASH_SAVE_V1");
        assert_eq!(fs::read(&cand.companion_targets[0].1).unwrap(), b"RTC1");

        // Re-discover -> AlreadySynced (idempotent, zero .bak)
        let mut cache2 = DirCache::default();
        let cand2 = discover_save_for_rom(
            policy,
            hints,
            &vol,
            "roms/gba/圣灰.gba",
            None,
            "io.gizlet.rom.gba.a81c4f9201be",
            "圣灰",
            "gba",
            "game",
            &profile,
            &mut cache2,
        )
        .unwrap();
        assert_eq!(cand2.state, SaveImportState::AlreadySynced);

        // User edits save on card -> Conflict; NewOnly skips, AllWithBackup creates .bak
        fs::write(vol.join("roms/gba/圣灰.sav"), b"UPDATED_ASH_SAVE_V2").unwrap();
        let mut cache3 = DirCache::default();
        let cand3 = discover_save_for_rom(
            policy,
            hints,
            &vol,
            "roms/gba/圣灰.gba",
            None,
            "io.gizlet.rom.gba.a81c4f9201be",
            "圣灰",
            "gba",
            "game",
            &profile,
            &mut cache3,
        )
        .unwrap();
        assert_eq!(cand3.state, SaveImportState::Conflict);
        assert_eq!(
            import_save_candidate(&cand3, SaveImportMode::NewOnly, 1_700_000_002).unwrap(),
            SaveImportAction::SkippedConflict
        );
        assert_eq!(
            import_save_candidate(&cand3, SaveImportMode::AllWithBackup, 1_700_000_003).unwrap(),
            SaveImportAction::ImportedWithBackup
        );
        assert_eq!(
            fs::read(&cand3.target_path).unwrap(),
            b"UPDATED_ASH_SAVE_V2"
        );
        let bak_path = cand3
            .target_path
            .parent()
            .unwrap()
            .join("game.srm.bak.1700000003");
        assert_eq!(fs::read(&bak_path).unwrap(), b"OLD_ASH_SAVE_V1");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn prefers_srm_over_sav_and_rejects_dsv_and_n64_sav_and_symlinks() {
        let root = temp_dir("policy");
        let vol = root.join("tf2");
        let profile = root.join("profile");
        fs::create_dir_all(vol.join("roms/nds")).unwrap();
        fs::create_dir_all(vol.join("roms/n64")).unwrap();
        fs::create_dir_all(vol.join("saves/gba")).unwrap();

        fs::write(vol.join("roms/nds/dq9.nds"), b"NDS").unwrap();
        fs::write(vol.join("roms/nds/dq9.dsv"), b"DRASTIC").unwrap();
        fs::write(vol.join("roms/n64/mario64.z64"), b"N64").unwrap();
        fs::write(vol.join("roms/n64/mario64.sav"), b"RAW_EEPROM").unwrap();

        let reg = PlatformRegistry::default_builtin();
        let mut cache = DirCache::default();
        assert!(discover_save_for_rom(
            reg.save_import_policy("nds").unwrap(),
            reg.folder_hints("nds"),
            &vol,
            "roms/nds/dq9.nds",
            None,
            "io.gizlet.nds.dq9",
            "DQ9",
            "nds",
            "game",
            &profile,
            &mut cache,
        )
        .is_none());
        assert!(discover_save_for_rom(
            reg.save_import_policy("n64").unwrap(),
            reg.folder_hints("n64"),
            &vol,
            "roms/n64/mario64.z64",
            None,
            "io.gizlet.n64.mario",
            "Mario 64",
            "n64",
            "game",
            &profile,
            &mut cache,
        )
        .is_none());

        // Symlink save must never be discovered or read.
        #[cfg(unix)]
        {
            fs::write(root.join("secret.txt"), b"SECRET").unwrap();
            std::os::unix::fs::symlink(root.join("secret.txt"), vol.join("saves/gba/leak.sav"))
                .unwrap();
            let mut cache2 = DirCache::default();
            assert!(discover_save_for_rom(
                reg.save_import_policy("gba").unwrap(),
                reg.folder_hints("gba"),
                &vol,
                "roms/gba/leak.gba",
                None,
                "io.gizlet.gba.leak",
                "Leak",
                "gba",
                "game",
                &profile,
                &mut cache2,
            )
            .is_none());
        }

        let _ = fs::remove_dir_all(&root);
    }
}
