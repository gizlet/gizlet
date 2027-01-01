//! Authoritative wire types for `GET /api/v1/asset-rules` and `/summary`.

use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::collections::BTreeMap;

pub const ROM_RULES_SCHEMA: u32 = 1;

fn is_zero_u64(v: &u64) -> bool {
    *v == 0
}

fn default_true() -> bool {
    true
}

fn default_one_u32() -> u32 {
    1
}

fn default_one_u64() -> u64 {
    1
}

fn null_as_empty<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    Ok(Option::<String>::deserialize(deserializer)?.unwrap_or_default())
}

/// Whether an asset slot binds a directory or a single file.
#[derive(
    Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize,
)]
#[serde(rename_all = "lowercase")]
pub enum AssetKind {
    #[default]
    Dir,
    File,
}

impl AssetKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Dir => "dir",
            Self::File => "file",
        }
    }

    pub fn is_dir(&self) -> bool {
        matches!(self, Self::Dir)
    }
}

/// Either a single JSON string or a JSON array of strings (`detect[].checks[].equals` / `contains`).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct StringOrVec(pub Vec<String>);

impl StringOrVec {
    pub fn as_slice(&self) -> &[String] {
        &self.0
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl Serialize for StringOrVec {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        if self.0.len() == 1 {
            serializer.serialize_str(&self.0[0])
        } else {
            self.0.serialize(serializer)
        }
    }
}

impl<'de> Deserialize<'de> for StringOrVec {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(untagged)]
        enum OneOrMany {
            One(String),
            Many(Vec<String>),
        }
        match Option::<OneOrMany>::deserialize(deserializer)? {
            None => Ok(Self(Vec::new())),
            Some(OneOrMany::One(s)) => Ok(Self(vec![s])),
            Some(OneOrMany::Many(v)) => Ok(Self(v)),
        }
    }
}

/// One constant-cost read-only check inside a `[[assets.detect]]` rule.
/// Matches `gizlet/gizlet/src/schema.ts` and `gizlet/os` Schema 5 `manifest.json` field-for-field.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct DetectCheck {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub min_bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub offset: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub equals: Option<StringOrVec>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contains: Option<StringOrVec>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub head_bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub zip_entries: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub head_sha256: Vec<String>,
}

/// One declarative local detection rule for a Schema 5 asset slot.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct DetectRule {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub steam_app_id: Option<u64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub dirs: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub exclude: Vec<String>,
    #[serde(
        default,
        deserialize_with = "null_as_empty",
        skip_serializing_if = "String::is_empty"
    )]
    pub root: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub extensions: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sha256: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub checks: Vec<DetectCheck>,
}

impl DetectRule {
    /// True when this rule requires a cryptographic hash (`sha256` or `checks[].head_sha256`).
    pub fn has_hash_check(&self) -> bool {
        !self.sha256.is_empty() || self.checks.iter().any(|c| !c.head_sha256.is_empty())
    }
}

/// One asset-slot rule synchronized from `GET /api/v1/asset-rules` or `spec/generic_rules.json`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RomRuleEntry {
    pub repo: String,
    pub id: String,
    #[serde(default)]
    pub platform: Option<String>,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub names: BTreeMap<String, String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub device_icon_url: Option<String>,
    #[serde(default)]
    pub runner: Option<String>,
    /// Canonical Gizlet runtime ID (e.g. `io.gizlet.runtime-rag`) for direct
    /// `Kind::Runtime` installation without hidden `io.gizlet.platform.*` apps.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub runner_id: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub runtimes: Vec<String>,
    #[serde(default)]
    pub args: Vec<String>,
    #[serde(default)]
    pub entry: Option<String>,
    #[serde(default)]
    pub can_direct_launch: bool,
    pub asset: String,
    #[serde(default)]
    pub kind: AssetKind,
    #[serde(default, deserialize_with = "null_as_empty")]
    pub mount: String,
    #[serde(default = "default_true")]
    pub required: bool,
    #[serde(default)]
    pub download: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub generic: bool,
    #[serde(default, skip_serializing_if = "is_zero_u64")]
    pub downloads: u64,
    #[serde(default, skip_serializing_if = "is_zero_u64")]
    pub fame: u64,
    #[serde(default)]
    pub detect: Vec<DetectRule>,
}

impl RomRuleEntry {
    pub fn name_for(&self, lang: &str) -> &str {
        if let Some(exact) = self.names.get(lang).filter(|s| !s.trim().is_empty()) {
            return exact;
        }
        let lower = lang.to_ascii_lowercase();
        for (k, v) in &self.names {
            if !v.trim().is_empty() && k.to_ascii_lowercase() == lower {
                return v;
            }
        }
        if let Some(prefix) = lower.split(['-', '_']).next() {
            for (k, v) in &self.names {
                if !v.trim().is_empty() && k.to_ascii_lowercase().starts_with(prefix) {
                    return v;
                }
            }
        }
        if !self.name.trim().is_empty() {
            &self.name
        } else {
            &self.id
        }
    }

    /// True if this slot is a shared BIOS slot rather than a game's primary ROM content.
    pub fn is_bios_slot(&self) -> bool {
        self.asset.eq_ignore_ascii_case("bios")
            || self.mount.to_ascii_lowercase().starts_with("bios/")
    }
}

/// Tombstone entry from `GET /api/v1/asset-rules`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RomRuleDelete {
    pub repo: String,
    pub asset: String,
}

/// One page returned by `GET /api/v1/asset-rules?since=<rev>&limit=<n>`.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct AssetRuleDiffPage {
    #[serde(default = "default_one_u32")]
    pub schema: u32,
    #[serde(default = "default_one_u64")]
    pub epoch: u64,
    #[serde(default)]
    pub since: u64,
    #[serde(default)]
    pub rev: u64,
    #[serde(default)]
    pub latest_rev: Option<u64>,
    #[serde(default)]
    pub reset: bool,
    #[serde(default)]
    pub has_more: bool,
    #[serde(default)]
    pub next_since: Option<u64>,
    #[serde(default, alias = "upserts")]
    pub entries: Vec<RomRuleEntry>,
    #[serde(default, alias = "deletes")]
    pub deleted: Vec<RomRuleDelete>,
}

/// Per-platform rule counts and latest revision returned by `GET /api/v1/asset-rules/summary`.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct AssetRulePlatformSummary {
    pub platform: String,
    #[serde(default)]
    pub rule_count: usize,
    #[serde(default)]
    pub generic_count: usize,
    #[serde(default)]
    pub latest_rev: u64,
}

/// Top-level payload returned by `GET /api/v1/asset-rules/summary`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct AssetRulesSummary {
    #[serde(default = "default_one_u32")]
    pub schema: u32,
    #[serde(default = "default_one_u64")]
    pub epoch: u64,
    #[serde(default)]
    pub latest_rev: u64,
    #[serde(default)]
    pub platforms: Vec<AssetRulePlatformSummary>,
}

impl Default for AssetRulesSummary {
    fn default() -> Self {
        Self {
            schema: ROM_RULES_SCHEMA,
            epoch: 1,
            latest_rev: 0,
            platforms: Vec::new(),
        }
    }
}

/// Metadata for one local platform shard inside `rom-rules/index.json`.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct RomRuleShardMeta {
    #[serde(default)]
    pub rev: u64,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub entry_count: usize,
    #[serde(default)]
    pub includes_generic: bool,
}

/// Index file for sharded per-platform rule caches (`rom-rules/index.json`).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct RomRulesIndex {
    #[serde(default = "default_one_u32")]
    pub schema: u32,
    #[serde(default = "default_one_u64")]
    pub epoch: u64,
    #[serde(default)]
    pub rev: u64,
    #[serde(default)]
    pub global_complete_rev: u64,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub shards: BTreeMap<String, RomRuleShardMeta>,
}

impl Default for RomRulesIndex {
    fn default() -> Self {
        Self {
            schema: ROM_RULES_SCHEMA,
            epoch: 1,
            rev: 0,
            global_complete_rev: 0,
            updated_at: String::new(),
            shards: BTreeMap::new(),
        }
    }
}
