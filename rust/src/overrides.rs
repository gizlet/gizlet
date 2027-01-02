//! Pure positive per-ROM overrides (`device/store/rom-overrides.json`, schema v1).
//!
//! Design invariant: ZERO negative/exclude rules.
//! - `additional_bindings`: pure positive attachment of an unmatched local ROM
//!   file to an unclaimed Store shell on the same platform. Removing a binding
//!   simply deletes the entry.
//! - `titles`: optional user-entered display titles keyed by canonical `RomFileKey`.
//! - `custom_covers`: optional user-selected local cover image paths keyed by `RomFileKey`.
//! - `manual_games`: completely orthogonal user-created ROM entries in the
//!   dedicated "Manual Add" tab (`io.gizlet.manual.<plat>.<hash12>`), never
//!   interfering with automatic scanning.

use base64::Engine as _;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fmt::Write as _;

pub const ROM_OVERRIDES_SCHEMA: u32 = 1;

fn default_schema() -> u32 {
    ROM_OVERRIDES_SCHEMA
}

/// Normalizes a platform slug into an app-ID-safe lowercase segment.
pub fn normalize_platform_segment(platform: &str) -> String {
    let seg: String = platform
        .bytes()
        .map(|b| {
            if b.is_ascii_lowercase() || b.is_ascii_digit() || matches!(b, b'-' | b'_') {
                b as char
            } else if b.is_ascii_uppercase() {
                b.to_ascii_lowercase() as char
            } else {
                '_'
            }
        })
        .collect();
    if seg.is_empty() {
        "rom".into()
    } else {
        seg
    }
}

/// Canonical anchor for legacy `generic_rom_synthetic_id()` compatibility:
/// decodes `zip_entry_b64` via `from_utf8_lossy` so existing GBK / Shift-JIS /
/// 0x7075 entries keep their exact pre-OTA synthetic IDs and per-profile saves.
pub fn legacy_zip_entry_anchor(
    zip_entry: Option<&str>,
    zip_entry_b64: Option<&str>,
) -> Option<String> {
    let raw_entry_lossy = zip_entry_b64
        .and_then(|b64| base64::engine::general_purpose::STANDARD.decode(b64).ok())
        .map(|raw| String::from_utf8_lossy(&raw).into_owned());
    raw_entry_lossy
        .or_else(|| zip_entry.map(str::to_string))
        .map(|s| s.replace('\\', "/").to_ascii_lowercase())
}

/// Lossless canonical anchor for a `.zip` member name used by `rom_file_key()`
/// and `manual_rom_synthetic_id()`.
///
/// - When `zip_entry_b64` decodes to valid UTF-8, normalizes `\` -> `/` and ASCII lowercase.
/// - When `zip_entry_b64` contains non-UTF-8 bytes (e.g. GBK/Shift-JIS), preserves the
///   exact raw bytes losslessly as `raw:<hex>` (never lowercasing or rewriting bytes that
///   may be multibyte trail bytes such as `0x41..=0x5A` or `0x5C` in GBK/Shift-JIS).
pub fn canonical_zip_entry_anchor(
    zip_entry: Option<&str>,
    zip_entry_b64: Option<&str>,
) -> Option<String> {
    if let Some(raw) =
        zip_entry_b64.and_then(|b64| base64::engine::general_purpose::STANDARD.decode(b64).ok())
    {
        if let Ok(utf8) = std::str::from_utf8(&raw) {
            return Some(utf8.replace('\\', "/").to_ascii_lowercase());
        }
        let mut hex = String::with_capacity(4 + raw.len() * 2);
        hex.push_str("raw:");
        for b in raw {
            let _ = write!(&mut hex, "{b:02x}");
        }
        return Some(hex);
    }
    zip_entry.map(|s| s.replace('\\', "/").to_ascii_lowercase())
}

/// Canonical persistence key identifying one local ROM file (or single-ROM ZIP member)
/// on a specific storage volume: `"<vol_lower>\0<rel_posix_lower>\0<zip_anchor>"`.
pub fn rom_file_key(
    volume_key: &str,
    display_path: &str,
    zip_entry: Option<&str>,
    zip_entry_b64: Option<&str>,
) -> String {
    let vol_norm = volume_key.trim().to_ascii_lowercase();
    let rel_norm = display_path.replace('\\', "/").to_ascii_lowercase();
    let entry_norm = canonical_zip_entry_anchor(zip_entry, zip_entry_b64).unwrap_or_default();
    format!("{vol_norm}\0{rel_norm}\0{entry_norm}")
}

/// Derives a clean default display title from a relative ROM path.
pub fn generic_rom_title(display_path: &str) -> String {
    let fname = display_path
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(display_path);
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
    let cleaned: String = stem
        .replace('_', " ")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    if cleaned.is_empty() {
        fname.to_string()
    } else {
        cleaned
    }
}

/// Deterministic synthetic app ID for an auto-discovered or collision-spilled
/// generic ROM: `io.gizlet.rom.<plat>.<hash12>`.
///
/// Byte-for-byte compatible with legacy `gizlet/os` generic synthetic IDs so
/// existing per-profile saves are preserved seamlessly across OTA updates.
pub fn generic_rom_synthetic_id(
    platform: &str,
    volume_key: &str,
    display_path: &str,
    zip_entry: Option<&str>,
    zip_entry_b64: Option<&str>,
) -> String {
    let plat_seg = normalize_platform_segment(platform);
    let vol_norm = volume_key.trim().to_ascii_lowercase();
    let rel_norm = display_path.replace('\\', "/").to_ascii_lowercase();
    let entry_id_key = legacy_zip_entry_anchor(zip_entry, zip_entry_b64);
    let key = match entry_id_key {
        Some(ze) => format!("{plat_seg}\0{vol_norm}\0{rel_norm}\0{ze}"),
        None => format!("{plat_seg}\0{vol_norm}\0{rel_norm}"),
    };
    let digest = Sha256::digest(key.as_bytes());
    let mut hash_hex = String::with_capacity(12);
    for b in &digest[..6] {
        let _ = write!(&mut hash_hex, "{b:02x}");
    }
    format!("io.gizlet.rom.{plat_seg}.{hash_hex}")
}

/// Deterministic synthetic app ID in the exclusive manual-tab namespace:
/// `io.gizlet.manual.<plat>.<hash12>`.
///
/// Completely disjoint from both official Store IDs and automatic `io.gizlet.rom.*`
/// spillover IDs so manually created games and future automatic scans coexist cleanly.
pub fn manual_rom_synthetic_id(
    platform: &str,
    runner: &str,
    args: &[String],
    volume_key: &str,
    display_path: &str,
    zip_entry: Option<&str>,
    zip_entry_b64: Option<&str>,
) -> String {
    let plat_seg = normalize_platform_segment(platform);
    let runner_norm = runner.trim().to_ascii_lowercase();
    let args_norm = args.join("\x1f").to_ascii_lowercase();
    let file_key = rom_file_key(volume_key, display_path, zip_entry, zip_entry_b64);
    let key = format!("manual\0{plat_seg}\0{runner_norm}\0{args_norm}\0{file_key}");
    let digest = Sha256::digest(key.as_bytes());
    let mut hash_hex = String::with_capacity(12);
    for b in &digest[..6] {
        let _ = write!(&mut hash_hex, "{b:02x}");
    }
    format!("io.gizlet.manual.{plat_seg}.{hash_hex}")
}

/// Pure positive binding attaching one unmatched local ROM file to an unclaimed Store shell.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct AdditionalBinding {
    pub repo: String,
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub volume_key: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zip_entry: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zip_entry_b64: Option<String>,
}

/// User-created local ROM entry belonging exclusively to the dedicated "Manual Add" tab.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ManualRomEntry {
    pub id: String,
    pub platform: String,
    pub runner: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub runner_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub args: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entry: Option<String>,
    pub volume_key: String,
    pub display_path: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zip_entry: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub zip_entry_b64: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
}

impl ManualRomEntry {
    pub fn file_key(&self) -> String {
        rom_file_key(
            &self.volume_key,
            &self.display_path,
            self.zip_entry.as_deref(),
            self.zip_entry_b64.as_deref(),
        )
    }

    pub fn display_title(&self) -> String {
        self.title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| generic_rom_title(&self.display_path))
    }
}

/// User-selected local boxart cover image for a ROM file, stored relative to its volume root.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct CustomCoverRef {
    pub volume_key: String,
    pub rel_path: String,
}

/// Persisted `device/store/rom-overrides.json` (schema v1).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RomOverridesFile {
    #[serde(default = "default_schema")]
    pub schema: u32,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub additional_bindings: BTreeMap<String, AdditionalBinding>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub titles: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub custom_covers: BTreeMap<String, CustomCoverRef>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub manual_games: Vec<ManualRomEntry>,
}

impl Default for RomOverridesFile {
    fn default() -> Self {
        Self {
            schema: ROM_OVERRIDES_SCHEMA,
            additional_bindings: BTreeMap::new(),
            titles: BTreeMap::new(),
            custom_covers: BTreeMap::new(),
            manual_games: Vec::new(),
        }
    }
}

impl RomOverridesFile {
    pub fn from_json_bytes(bytes: &[u8]) -> Option<Self> {
        let parsed = serde_json::from_slice::<Self>(bytes).ok()?;
        if parsed.schema == ROM_OVERRIDES_SCHEMA {
            Some(parsed)
        } else {
            None
        }
    }

    pub fn to_json_bytes(&self) -> Result<Vec<u8>, serde_json::Error> {
        serde_json::to_vec_pretty(self)
    }

    /// Attaches `file_key` to an unclaimed Store shell `(repo, id)` with its exact source metadata.
    /// Maintains 1-to-1 among additional bindings by evicting any older
    /// additional binding that pointed to the same target `id`.
    pub fn set_additional_binding(&mut self, file_key: String, binding: AdditionalBinding) {
        let target_id = binding.id.clone();
        self.additional_bindings
            .retain(|k, v| k == &file_key || !v.id.eq_ignore_ascii_case(&target_id));
        self.additional_bindings.insert(file_key, binding);
    }

    /// Finds the active additional binding targeting `game_id` (case-insensitive), returning `(file_key, binding)`.
    pub fn additional_binding_for_game(&self, game_id: &str) -> Option<(&str, &AdditionalBinding)> {
        self.additional_bindings
            .iter()
            .find(|(_, v)| v.id.eq_ignore_ascii_case(game_id))
            .map(|(k, v)| (k.as_str(), v))
    }

    pub fn remove_additional_binding(&mut self, file_key: &str) -> Option<AdditionalBinding> {
        self.additional_bindings.remove(file_key)
    }

    pub fn remove_additional_binding_by_id(&mut self, game_id: &str) -> Option<String> {
        let key = self
            .additional_bindings
            .iter()
            .find(|(_, v)| v.id.eq_ignore_ascii_case(game_id))
            .map(|(k, _)| k.clone())?;
        self.additional_bindings.remove(&key);
        Some(key)
    }

    pub fn additional_binding_for(&self, file_key: &str) -> Option<&AdditionalBinding> {
        self.additional_bindings.get(file_key)
    }

    /// Sets or clears (when trimmed empty) a custom display title for `file_key`.
    pub fn set_title(&mut self, file_key: String, title: String) {
        let trimmed = title.trim();
        if trimmed.is_empty() {
            self.titles.remove(&file_key);
        } else {
            self.titles.insert(file_key, trimmed.to_string());
        }
    }

    pub fn title_for(&self, file_key: &str) -> Option<&str> {
        self.titles
            .get(file_key)
            .map(String::as_str)
            .filter(|s| !s.trim().is_empty())
    }

    /// Sets or clears (when `rel_path` is empty/unsafe) a user-picked local cover for `file_key`.
    pub fn set_custom_cover(&mut self, file_key: String, cover: CustomCoverRef) -> bool {
        let vol = cover.volume_key.trim();
        let Some(rel) = crate::media::normalize_rel_path(&cover.rel_path) else {
            return false;
        };
        if vol.is_empty() {
            return false;
        }
        self.custom_covers.insert(
            file_key,
            CustomCoverRef {
                volume_key: vol.to_string(),
                rel_path: rel,
            },
        );
        true
    }

    pub fn remove_custom_cover(&mut self, file_key: &str) -> Option<CustomCoverRef> {
        self.custom_covers.remove(file_key)
    }

    pub fn custom_cover_for(&self, file_key: &str) -> Option<&CustomCoverRef> {
        self.custom_covers
            .get(file_key)
            .filter(|c| !c.volume_key.trim().is_empty() && !c.rel_path.trim().is_empty())
    }

    /// Inserts or updates a manual game entry (deduplicated by `id`).
    pub fn upsert_manual_game(&mut self, entry: ManualRomEntry) -> &ManualRomEntry {
        if let Some(pos) = self.manual_games.iter().position(|g| g.id == entry.id) {
            self.manual_games[pos] = entry;
            &self.manual_games[pos]
        } else {
            self.manual_games.push(entry);
            self.manual_games.last().unwrap()
        }
    }

    pub fn remove_manual_game(&mut self, id: &str) -> Option<ManualRomEntry> {
        let pos = self.manual_games.iter().position(|g| g.id == id)?;
        Some(self.manual_games.remove(pos))
    }

    pub fn manual_game(&self, id: &str) -> Option<&ManualRomEntry> {
        self.manual_games.iter().find(|g| g.id == id)
    }

    pub fn set_manual_title(&mut self, id: &str, title: String) -> bool {
        let Some(entry) = self.manual_games.iter_mut().find(|g| g.id == id) else {
            return false;
        };
        let trimmed = title.trim();
        entry.title = (!trimmed.is_empty()).then(|| trimmed.to_string());
        true
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rom_file_key_and_synthetic_ids_anchor_to_raw_zip_bytes() {
        let raw_gbk = vec![0xc9u8, 0xa5, b'.', b'g', b'b', b'a'];
        let b64 = base64::engine::general_purpose::STANDARD.encode(&raw_gbk);
        let k1 = rom_file_key(
            "uuid:6B27-56B2",
            "roms\\gba\\pack.zip",
            Some("圣.gba"),
            Some(&b64),
        );
        let k2 = rom_file_key(
            "uuid:6b27-56b2",
            "roms/gba/pack.zip",
            Some("renamed_display.gba"),
            Some(&b64),
        );
        assert_eq!(k1, k2);

        let id1 = generic_rom_synthetic_id(
            "GBA",
            "uuid:6B27-56B2",
            "roms/gba/pack.zip",
            Some("圣.gba"),
            Some(&b64),
        );
        let id2 = generic_rom_synthetic_id(
            "gba",
            "uuid:6b27-56b2",
            "roms/gba/pack.zip",
            Some("other.gba"),
            Some(&b64),
        );
        assert_eq!(id1, id2);
        assert!(id1.starts_with("io.gizlet.rom.gba."));
        assert_eq!(id1.len(), "io.gizlet.rom.gba.".len() + 12);

        let mid = manual_rom_synthetic_id(
            "gba",
            "github.com/gizlet/runtime-rag",
            &["--core".into(), "mgba".into()],
            "uuid:6b27-56b2",
            "roms/gba/pack.zip",
            Some("圣.gba"),
            Some(&b64),
        );
        assert!(mid.starts_with("io.gizlet.manual.gba."));
        assert_ne!(id1, mid);

        // Distinct non-UTF-8 raw ZIP entry names must never collide in rom_file_key or manual IDs.
        let raw_a = base64::engine::general_purpose::STANDARD
            .encode([0xb0u8, 0xa1, b'.', b'g', b'b', b'a']);
        let raw_b = base64::engine::general_purpose::STANDARD
            .encode([0xb0u8, 0xa2, b'.', b'g', b'b', b'a']);
        let ka = rom_file_key(
            "uuid:6b27-56b2",
            "roms/gba/pack.zip",
            Some("a.gba"),
            Some(&raw_a),
        );
        let kb = rom_file_key(
            "uuid:6b27-56b2",
            "roms/gba/pack.zip",
            Some("b.gba"),
            Some(&raw_b),
        );
        assert_ne!(ka, kb);
        let ma = manual_rom_synthetic_id(
            "gba",
            "github.com/gizlet/runtime-rag",
            &[],
            "uuid:6b27-56b2",
            "roms/gba/pack.zip",
            Some("a.gba"),
            Some(&raw_a),
        );
        let mb = manual_rom_synthetic_id(
            "gba",
            "github.com/gizlet/runtime-rag",
            &[],
            "uuid:6b27-56b2",
            "roms/gba/pack.zip",
            Some("b.gba"),
            Some(&raw_b),
        );
        assert_ne!(ma, mb);

        // GBK/Shift-JIS multibyte trail bytes in the ASCII uppercase/backslash range
        // (e.g. `B0 41` = `癆` vs `B0 61` = `癮`) must NOT be lowercased or rewritten.
        let gbk_upper_trail = base64::engine::general_purpose::STANDARD
            .encode([0xb0u8, 0x41, b'.', b'g', b'b', b'a']);
        let gbk_lower_trail = base64::engine::general_purpose::STANDARD
            .encode([0xb0u8, 0x61, b'.', b'g', b'b', b'a']);
        let k_gbk_a = rom_file_key(
            "uuid:6b27-56b2",
            "roms/gba/pack.zip",
            None,
            Some(&gbk_upper_trail),
        );
        let k_gbk_b = rom_file_key(
            "uuid:6b27-56b2",
            "roms/gba/pack.zip",
            None,
            Some(&gbk_lower_trail),
        );
        assert_ne!(k_gbk_a, k_gbk_b);
        assert!(k_gbk_a.ends_with("raw:b0412e676261"));
        assert!(k_gbk_b.ends_with("raw:b0612e676261"));
        let m_gbk_a = manual_rom_synthetic_id(
            "gba",
            "github.com/gizlet/runtime-rag",
            &[],
            "uuid:6b27-56b2",
            "roms/gba/pack.zip",
            None,
            Some(&gbk_upper_trail),
        );
        let m_gbk_b = manual_rom_synthetic_id(
            "gba",
            "github.com/gizlet/runtime-rag",
            &[],
            "uuid:6b27-56b2",
            "roms/gba/pack.zip",
            None,
            Some(&gbk_lower_trail),
        );
        assert_ne!(m_gbk_a, m_gbk_b);
    }

    #[test]
    fn additional_bindings_stay_one_to_one_and_roundtrip_json() {
        let mut ov = RomOverridesFile::default();
        ov.set_additional_binding(
            "k1".into(),
            AdditionalBinding {
                repo: "gizlet.io/idy/gba-a".into(),
                id: "io.gizlet.gba.a".into(),
                volume_key: Some("uuid:tf2".into()),
                display_path: Some("roms/gba/a1.gba".into()),
                zip_entry: None,
                zip_entry_b64: None,
            },
        );
        ov.set_additional_binding(
            "k2".into(),
            AdditionalBinding {
                repo: "gizlet.io/idy/gba-a".into(),
                id: "io.gizlet.gba.a".into(),
                volume_key: Some("uuid:tf2".into()),
                display_path: Some("roms/gba/a2.gba".into()),
                zip_entry: None,
                zip_entry_b64: None,
            },
        );
        assert_eq!(ov.additional_bindings.len(), 1);
        assert!(ov.additional_binding_for("k1").is_none());
        assert_eq!(
            ov.additional_binding_for("k2").unwrap().id,
            "io.gizlet.gba.a"
        );
        assert_eq!(
            ov.additional_binding_for_game("io.gizlet.gba.a")
                .and_then(|(_, b)| b.display_path.as_deref()),
            Some("roms/gba/a2.gba")
        );

        ov.set_title("k2".into(), "  Custom Title  ".into());
        assert_eq!(ov.title_for("k2"), Some("Custom Title"));

        assert!(ov.set_custom_cover(
            "k2".into(),
            CustomCoverRef {
                volume_key: "uuid:tf2".into(),
                rel_path: "./roms\\gba\\media\\a2\\boxFront.png".into(),
            }
        ));
        assert!(!ov.set_custom_cover(
            "k2".into(),
            CustomCoverRef {
                volume_key: "uuid:tf2".into(),
                rel_path: "../etc/passwd".into(),
            }
        ));
        assert_eq!(
            ov.custom_cover_for("k2"),
            Some(&CustomCoverRef {
                volume_key: "uuid:tf2".into(),
                rel_path: "roms/gba/media/a2/boxFront.png".into(),
            })
        );

        let bytes = ov.to_json_bytes().unwrap();
        let reloaded = RomOverridesFile::from_json_bytes(&bytes).unwrap();
        assert_eq!(ov, reloaded);

        // Legacy v1 JSON without `custom_covers` must still load cleanly.
        let legacy = br#"{"schema":1,"titles":{"k2":"Old"}}"#;
        let parsed_legacy = RomOverridesFile::from_json_bytes(legacy).unwrap();
        assert!(parsed_legacy.custom_covers.is_empty());
        assert_eq!(parsed_legacy.title_for("k2"), Some("Old"));

        assert!(ov.remove_custom_cover("k2").is_some());
        assert!(ov.custom_cover_for("k2").is_none());
    }
}
