//! Runtime platform catalog (`spec/platforms.json` + `GET /api/v1/platforms`).
//!
//! Shares the exact JSON schema served by `gizlet/gizlet/src/platforms.ts`.

use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::collections::BTreeMap;
use std::sync::LazyLock;

pub const PLATFORMS_SCHEMA: u32 = 1;
pub const DEFAULT_MAX_SAVE_BYTES: u64 = 16 * 1024 * 1024;

const BUILTIN_PLATFORMS_JSON: &str = include_str!("../../spec/platforms.json");

static BUILTIN_PLATFORMS: LazyLock<Vec<PlatformEntry>> = LazyLock::new(|| {
    serde_json::from_str::<Vec<PlatformEntry>>(BUILTIN_PLATFORMS_JSON)
        .expect("spec/platforms.json must be valid JSON matching PlatformEntry")
});

/// Declarative battery-save import policy attached to a platform.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct SaveImportPolicy {
    /// Accepted source save extensions in priority order (e.g. `[".srm", ".sav"]`).
    pub extensions: Vec<String>,
    /// Optional companion file extensions in the same folder (e.g. `[".rtc"]` for GB/GBA).
    #[serde(default)]
    pub companion_extensions: Vec<String>,
    /// Target extension written under `<profile>/apps/<id>/saves/<entry_stem><target_ext>`.
    #[serde(default = "default_target_ext")]
    pub target_ext: String,
    /// Hard upper bound on regular save file size in bytes (default 16 MiB).
    #[serde(default = "default_max_save_bytes")]
    pub max_bytes: u64,
}

fn default_target_ext() -> String {
    ".srm".into()
}

fn default_max_save_bytes() -> u64 {
    DEFAULT_MAX_SAVE_BYTES
}

/// Tri-state wire representation for `PlatformEntry.save_import` so we can
/// distinguish:
/// - key absent in a legacy `/api/v1/platforms` payload (`Unspecified` -> fall back to builtin),
/// - explicit JSON `null` (`Disabled` -> server explicitly disabled battery-save import),
/// - explicit JSON object (`Policy(p)` -> server policy wins).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub enum SaveImportField {
    #[default]
    Unspecified,
    Disabled,
    Policy(SaveImportPolicy),
}

impl SaveImportField {
    pub fn is_unspecified(&self) -> bool {
        matches!(self, Self::Unspecified)
    }

    pub fn as_policy(&self) -> Option<&SaveImportPolicy> {
        match self {
            Self::Policy(p) => Some(p),
            Self::Unspecified | Self::Disabled => None,
        }
    }
}

impl Serialize for SaveImportField {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self {
            Self::Unspecified | Self::Disabled => serializer.serialize_none(),
            Self::Policy(p) => p.serialize(serializer),
        }
    }
}

impl<'de> Deserialize<'de> for SaveImportField {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        match Option::<SaveImportPolicy>::deserialize(deserializer)? {
            Some(p) => Ok(Self::Policy(p)),
            None => Ok(Self::Disabled),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlatformEntry {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub names: BTreeMap<String, String>,
    pub color: String,
    #[serde(default)]
    pub aliases: Vec<String>,
    #[serde(default)]
    pub folder_hints: Vec<String>,
    #[serde(default = "default_sort_order")]
    pub sort_order: i32,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default)]
    pub system: bool,
    /// When true, emulator cores identify the arcade ROMset driver by archive
    /// filename stem (e.g. `sfiii3.zip`, `kof97.7z`), so generic mounts keep the
    /// bound source's stem instead of `game`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub preserves_rom_stem: Option<bool>,
    /// Declarative battery-save import policy (omitted in legacy payloads -> builtin fallback).
    #[serde(default, skip_serializing_if = "SaveImportField::is_unspecified")]
    pub save_import: SaveImportField,
}

fn default_sort_order() -> i32 {
    100
}

fn default_true() -> bool {
    true
}

impl PlatformEntry {
    /// Localized display name for `lang` (e.g. `"zh-CN"`, `"en"`, `"ja"`), falling back to `name`.
    pub fn display_name(&self, lang: &str) -> &str {
        if let Some(exact) = self.names.get(lang).filter(|s| !s.trim().is_empty()) {
            return exact.as_str();
        }
        let primary = lang.split(['-', '_']).next().unwrap_or(lang);
        if let Some((_, val)) = self
            .names
            .iter()
            .find(|(k, v)| !v.trim().is_empty() && k.split(['-', '_']).next() == Some(primary))
        {
            return val.as_str();
        }
        &self.name
    }

    /// Parses `#RRGGBB` into `0xRRGGBB`.
    pub fn color_hex(&self) -> Option<u32> {
        let hex = self.color.trim().strip_prefix('#')?;
        if hex.len() != 6 || !hex.is_ascii() {
            return None;
        }
        u32::from_str_radix(hex, 16).ok()
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct PlatformsCache {
    #[serde(default = "default_schema")]
    pub schema: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub etag: Option<String>,
    pub platforms: Vec<PlatformEntry>,
}

fn default_schema() -> u32 {
    PLATFORMS_SCHEMA
}

/// Runtime registry of configured platforms, ordered by `(sort_order, id)`.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PlatformRegistry {
    entries: Vec<PlatformEntry>,
    etag: Option<String>,
}

impl Default for PlatformRegistry {
    fn default() -> Self {
        Self::default_builtin()
    }
}

impl PlatformRegistry {
    pub fn from_entries(mut entries: Vec<PlatformEntry>, etag: Option<String>) -> Self {
        entries.sort_by(|a, b| {
            a.sort_order
                .cmp(&b.sort_order)
                .then_with(|| a.id.cmp(&b.id))
        });
        Self { entries, etag }
    }

    /// Compiled-in 36-platform catalog loaded from `spec/platforms.json`.
    pub fn default_builtin() -> Self {
        Self::from_entries(BUILTIN_PLATFORMS.clone(), None)
    }

    /// Parses a persisted `PlatformsCache` JSON payload (falling back to builtin on invalid/empty input).
    pub fn from_cache_json(bytes: &[u8]) -> Option<Self> {
        let cache = serde_json::from_slice::<PlatformsCache>(bytes).ok()?;
        if cache.schema == PLATFORMS_SCHEMA && !cache.platforms.is_empty() {
            Some(Self::from_entries(cache.platforms, cache.etag))
        } else {
            None
        }
    }

    /// Serializes this registry to `PlatformsCache` JSON bytes.
    pub fn to_cache_json(&self) -> Result<Vec<u8>, serde_json::Error> {
        let cache = PlatformsCache {
            schema: PLATFORMS_SCHEMA,
            etag: self.etag.clone(),
            platforms: self.entries.clone(),
        };
        serde_json::to_vec(&cache)
    }

    pub fn etag(&self) -> Option<&str> {
        self.etag.as_deref()
    }

    pub fn entries(&self) -> &[PlatformEntry] {
        &self.entries
    }

    pub fn enabled_entries(&self) -> impl Iterator<Item = &PlatformEntry> {
        self.entries.iter().filter(|e| e.enabled)
    }

    /// Resolves a canonical platform ID or any configured alias (case-insensitive).
    pub fn resolve(&self, raw: &str) -> Option<&PlatformEntry> {
        let needle = raw.trim();
        if needle.is_empty() {
            return None;
        }
        if let Some(found) = self
            .entries
            .iter()
            .find(|e| e.id.eq_ignore_ascii_case(needle))
        {
            return Some(found);
        }
        let lower = needle.to_lowercase();
        self.entries
            .iter()
            .find(|e| e.aliases.iter().any(|a| a.to_lowercase() == lower))
    }

    pub fn canonical_id(&self, raw: &str) -> Option<&str> {
        self.resolve(raw).map(|e| e.id.as_str())
    }

    pub fn display_name(&self, key: &str, lang: &str) -> Option<&str> {
        self.resolve(key).map(|e| e.display_name(lang))
    }

    pub fn color_hex(&self, key: &str) -> Option<u32> {
        self.resolve(key).and_then(PlatformEntry::color_hex)
    }

    /// Whether emulator cores for `key` identify arcade ROMset drivers from the
    /// archive filename stem (e.g. `sfiii3.zip`, `kof97.7z`).
    pub fn preserves_rom_stem(&self, key: &str) -> bool {
        if let Some(entry) = self.resolve(key) {
            if let Some(explicit) = entry.preserves_rom_stem {
                return explicit;
            }
            return Self::builtin_entry(&entry.id)
                .and_then(|b| b.preserves_rom_stem)
                .unwrap_or(false);
        }
        Self::default_builtin()
            .resolve(key)
            .and_then(|e| e.preserves_rom_stem)
            .unwrap_or(false)
    }

    /// Effective battery-save import policy for `key`, honoring explicit server
    /// settings (`Policy` or `Disabled`) and falling back to `spec/platforms.json`
    /// when a legacy cached payload omitted `save_import`.
    pub fn save_import_policy(&self, key: &str) -> Option<&SaveImportPolicy> {
        if let Some(entry) = self.resolve(key) {
            return match &entry.save_import {
                SaveImportField::Policy(p) => Some(p),
                SaveImportField::Disabled => None,
                SaveImportField::Unspecified => {
                    Self::builtin_entry(&entry.id).and_then(|b| b.save_import.as_policy())
                }
            };
        }
        BUILTIN_PLATFORMS
            .iter()
            .find(|e| {
                e.id.eq_ignore_ascii_case(key.trim())
                    || e.aliases.iter().any(|a| a.eq_ignore_ascii_case(key.trim()))
            })
            .and_then(|b| b.save_import.as_policy())
    }

    fn builtin_entry(canonical_id: &str) -> Option<&'static PlatformEntry> {
        BUILTIN_PLATFORMS
            .iter()
            .find(|e| e.id.eq_ignore_ascii_case(canonical_id))
    }

    /// Canonical sort rank (`usize`) for My ROMs and search platform groupings.
    pub fn sort_order(&self, key: &str) -> usize {
        let Some(entry) = self.resolve(key) else {
            return usize::MAX;
        };
        self.entries
            .iter()
            .position(|e| e.id == entry.id)
            .unwrap_or(usize::MAX)
    }

    /// Folder plausibility hints for `key` (or empty slice if unknown/unconfigured).
    pub fn folder_hints(&self, key: &str) -> &[String] {
        self.resolve(key)
            .map(|e| e.folder_hints.as_slice())
            .unwrap_or(&[])
    }

    /// Whether a generic `.zip` archive path plausibly belongs to `platform` based on its
    /// configured `folder_hints`. Returns `true` when `platform` is `None`, unknown, or has no hints.
    pub fn folder_plausible(&self, platform: Option<&str>, rel_path: &str) -> bool {
        let Some(plat) = platform.map(str::trim).filter(|s| !s.is_empty()) else {
            return true;
        };
        let Some(entry) = self.resolve(plat) else {
            return true;
        };
        if entry.folder_hints.is_empty() {
            return true;
        }
        let pl = format!(
            "/{}",
            rel_path
                .trim_start_matches('/')
                .replace('\\', "/")
                .to_ascii_lowercase()
        );
        entry
            .folder_hints
            .iter()
            .any(|hint| pl.contains(&hint.to_ascii_lowercase()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_registry_loads_spec_and_resolves_aliases() {
        let reg = PlatformRegistry::default_builtin();
        assert_eq!(reg.entries().len(), 36);
        assert_eq!(reg.canonical_id("FC"), Some("nes"));
        assert_eq!(reg.canonical_id("MegaDrive"), Some("md"));
        assert_eq!(reg.canonical_id("PS1"), Some("psx"));
        assert_eq!(reg.canonical_id("java"), Some("j2me"));
        assert_eq!(reg.resolve("portmaster").map(|p| p.enabled), Some(false));
        assert_eq!(reg.resolve("native").map(|p| p.system), Some(true));
        assert_eq!(reg.resolve("port").map(|p| p.system), Some(true));
        assert_eq!(reg.color_hex("nes"), Some(0xd9484d));
        assert!(reg.sort_order("atomiswave") < reg.sort_order("fbneo"));
        assert!(reg.sort_order("easyrpg") < reg.sort_order("other"));
    }

    #[test]
    fn preserves_rom_stem_and_save_import_survive_legacy_payloads_and_honor_explicit_overrides() {
        let payload = serde_json::json!({
            "schema": 1,
            "platforms": [
                {
                    "id": "fbneo",
                    "name": "FBNeo",
                    "color": "#d9534f",
                    "aliases": ["cps2"],
                    "sort_order": 140,
                    "enabled": true
                },
                {
                    "id": "gba",
                    "name": "GBA",
                    "color": "#4b42c9",
                    "sort_order": 70,
                    "enabled": true
                },
                {
                    "id": "nes",
                    "name": "NES",
                    "color": "#d9484d",
                    "sort_order": 40,
                    "enabled": true,
                    "save_import": null
                },
                {
                    "id": "mame",
                    "name": "MAME",
                    "color": "#2b85c9",
                    "sort_order": 160,
                    "enabled": true,
                    "preserves_rom_stem": false,
                    "save_import": {
                        "extensions": [".srm", ".nv"],
                        "companion_extensions": [],
                        "target_ext": ".srm",
                        "max_bytes": 1048576
                    }
                }
            ]
        });
        let reg = PlatformRegistry::from_cache_json(&serde_json::to_vec(&payload).unwrap())
            .expect("valid cache");
        // Missing fields fall back to spec/platforms.json defaults
        assert!(reg.preserves_rom_stem("fbneo"));
        assert!(reg.preserves_rom_stem("cps2"));
        assert_eq!(
            reg.save_import_policy("gba")
                .map(|p| p.companion_extensions.clone()),
            Some(vec![".rtc".to_string()])
        );
        // Explicit null disables save import
        assert!(reg.save_import_policy("nes").is_none());
        // Explicit server overrides win
        assert!(!reg.preserves_rom_stem("mame"));
        assert_eq!(
            reg.save_import_policy("mame").map(|p| p.extensions.clone()),
            Some(vec![".srm".to_string(), ".nv".to_string()])
        );
    }
}
