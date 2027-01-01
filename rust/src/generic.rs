//! Generic emulator descriptors (`spec/generic_rules.json`).
//!
//! Drives automatic generic ROM discovery, direct `Kind::Runtime` installation
//! (retiring hidden `io.gizlet.platform.*` dummy apps), and the orthogonal
//! "Manual Add" tab's emulator runtime picker and extension filter.

use crate::platforms::PlatformRegistry;
use crate::rules::RomRuleEntry;
use std::sync::LazyLock;

const BUILTIN_GENERIC_RULES_JSON: &str = include_str!("../../spec/generic_rules.json");

static BUILTIN_GENERIC_RULES: LazyLock<Vec<RomRuleEntry>> = LazyLock::new(|| {
    serde_json::from_str::<Vec<RomRuleEntry>>(BUILTIN_GENERIC_RULES_JSON)
        .expect("spec/generic_rules.json must be valid JSON matching Vec<RomRuleEntry>")
});

/// Compiled-in 32+ generic emulator descriptors from `spec/generic_rules.json`.
pub fn builtin_generic_rules() -> &'static [RomRuleEntry] {
    BUILTIN_GENERIC_RULES.as_slice()
}

/// Looks up the built-in generic descriptor for `platform` (case-insensitive).
pub fn generic_rule_for_platform(platform: &str) -> Option<&'static RomRuleEntry> {
    let needle = platform.trim();
    if needle.is_empty() {
        return None;
    }
    BUILTIN_GENERIC_RULES.iter().find(|r| {
        r.platform
            .as_deref()
            .is_some_and(|p| p.eq_ignore_ascii_case(needle))
    })
}

/// Resolves the canonical `Kind::Runtime` package ID (e.g. `io.gizlet.runtime-rag`)
/// for a runner repository string (e.g. `github.com/gizlet/runtime-rag`).
pub fn runtime_id_for_runner(runner: &str) -> Option<String> {
    let trimmed = runner.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Some(found) = BUILTIN_GENERIC_RULES.iter().find(|r| {
        r.runner
            .as_deref()
            .is_some_and(|spec| spec.eq_ignore_ascii_case(trimmed))
    }) {
        if let Some(id) = found.runner_id.as_deref().filter(|s| !s.trim().is_empty()) {
            return Some(id.to_string());
        }
    }
    if trimmed.starts_with("io.gizlet.") {
        return Some(trimmed.to_ascii_lowercase());
    }
    let tail = trimmed.rsplit('/').next()?;
    if tail.starts_with("runtime-") {
        return Some(format!("io.gizlet.{}", tail.to_ascii_lowercase()));
    }
    None
}

/// All file extensions directly accepted by a generic descriptor (lowercased, deduplicated).
pub fn descriptor_extensions(desc: &RomRuleEntry) -> Vec<String> {
    let mut out = Vec::new();
    for rule in &desc.detect {
        for ext in &rule.extensions {
            let low = ext.trim().to_ascii_lowercase();
            if !low.is_empty() && !out.contains(&low) {
                out.push(low);
            }
        }
    }
    out
}

/// True when `rel_path` matches any extension declared by `desc` (or `.zip` when
/// `allow_transparent_zip` is true for non-arcade single-ROM consoles), respecting `exclude`.
pub fn file_matches_descriptor(
    rel_path: &str,
    desc: &RomRuleEntry,
    allow_transparent_zip: bool,
) -> bool {
    let rel_lower = rel_path.replace('\\', "/").to_ascii_lowercase();
    let fname_lower = rel_lower.rsplit('/').next().unwrap_or(&rel_lower);
    let is_zip = fname_lower.ends_with(".zip");

    for rule in &desc.detect {
        if rule.extensions.is_empty() {
            continue;
        }
        let excluded = rule.exclude.iter().any(|ex| {
            let ex_l = ex.replace('\\', "/").to_ascii_lowercase();
            if ex_l.contains('/') {
                rel_lower == ex_l || rel_lower.ends_with(&format!("/{ex_l}"))
            } else {
                fname_lower == ex_l
            }
        });
        if excluded {
            continue;
        }
        let direct = rule
            .extensions
            .iter()
            .any(|e| rel_lower.ends_with(&e.to_ascii_lowercase()));
        if direct || (allow_transparent_zip && is_zip) {
            return true;
        }
    }
    false
}

/// Builds a human-readable summary of a descriptor's emulator core and supported extensions
/// (e.g. `runtime-rag · mgba · .gba/.zip`), sorted in canonical platform order.
pub fn descriptor_runtime_label(desc: &RomRuleEntry) -> String {
    let rt_name = desc
        .runner
        .as_deref()
        .map(|r| r.rsplit('/').next().unwrap_or(r))
        .unwrap_or("runtime");
    let core = desc
        .args
        .windows(2)
        .find(|w| w[0] == "--core")
        .map(|w| w[1].as_str());
    let exts = descriptor_extensions(desc);
    let ext_preview: String = exts.iter().take(3).cloned().collect::<Vec<_>>().join("/");
    match (core, ext_preview.is_empty()) {
        (Some(c), false) => format!("{rt_name} · {c} · {ext_preview}"),
        (Some(c), true) => format!("{rt_name} · {c}"),
        (None, false) => format!("{rt_name} · {ext_preview}"),
        (None, true) => rt_name.to_string(),
    }
}

/// Returns descriptors sorted with already-installed runtimes first, then canonical platform order.
pub fn sorted_manual_descriptors<'a, F>(
    registry: &PlatformRegistry,
    is_runtime_installed: F,
) -> Vec<&'a RomRuleEntry>
where
    F: Fn(&RomRuleEntry) -> bool,
{
    let mut items: Vec<&RomRuleEntry> = BUILTIN_GENERIC_RULES.iter().collect();
    items.sort_by(|a, b| {
        let a_inst = is_runtime_installed(a);
        let b_inst = is_runtime_installed(b);
        b_inst
            .cmp(&a_inst)
            .then_with(|| {
                let ao = a
                    .platform
                    .as_deref()
                    .map_or(usize::MAX, |p| registry.sort_order(p));
                let bo = b
                    .platform
                    .as_deref()
                    .map_or(usize::MAX, |p| registry.sort_order(p));
                ao.cmp(&bo)
            })
            .then_with(|| a.platform.cmp(&b.platform))
    });
    items
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_all_known_runtime_ids_and_extension_filters() {
        assert_eq!(
            runtime_id_for_runner("github.com/gizlet/runtime-rag").as_deref(),
            Some("io.gizlet.runtime-rag")
        );
        assert_eq!(
            runtime_id_for_runner("github.com/gizlet/runtime-nds").as_deref(),
            Some("io.gizlet.runtime-nds")
        );
        assert_eq!(
            runtime_id_for_runner("github.com/gizlet/runtime-custom").as_deref(),
            Some("io.gizlet.runtime-custom")
        );

        let gba = generic_rule_for_platform("gba").expect("gba descriptor");
        assert!(file_matches_descriptor("roms/gba/ashgray.gba", gba, true));
        assert!(file_matches_descriptor("roms/gba/ashgray.zip", gba, true));
        assert!(!file_matches_descriptor("roms/gba/readme.txt", gba, true));

        let nes = generic_rule_for_platform("nes").expect("nes descriptor");
        assert!(file_matches_descriptor("roms/nes/mario.nes", nes, true));
        assert!(!file_matches_descriptor("roms/nes/disksys.rom", nes, true));
    }
}
