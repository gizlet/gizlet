//! Shared Gizlet ROM catalog engine, co-located with the `gizlet.io` API producer.
//!
//! Single source of truth for:
//! - [`platforms`]: 36-platform catalog (`spec/platforms.json`), alias resolution,
//!   folder hints, arcade stem preservation, and declarative battery-save import policies.
//! - [`generic`]: 32+ shared-runtime generic ROM descriptors (`spec/generic_rules.json`)
//!   with explicit `runner_id` (`io.gizlet.runtime-*`) for direct `Kind::Runtime` installation.
//! - [`rules`]: Authoritative wire types for `GET /api/v1/asset-rules` and `/summary`.
//! - [`overrides`]: Pure positive per-ROM persistence (`additional_bindings`, `titles`,
//!   `custom_covers`, and orthogonal `manual_games`) with zero negative/exclude rules.
//! - [`matcher`]: Pure in-memory global 1-to-1 projection with 3 anti-collision defenses,
//!   sticky affinity ranking, unclaimed Store shell picker filtering, and positive binding.
//! - [`media`]: Local ROM boxart & preview video discovery across Pegasus / Tianma G,
//!   EmulationStation, ArkOS / Batocera / Miyoo, ES-DE, and sibling file conventions.
//! - [`saves`]: Declarative battery-save discovery and atomic conflict-safe importer.

pub mod generic;
pub mod matcher;
pub mod media;
pub mod overrides;
pub mod platforms;
pub mod rules;
pub mod saves;

#[cfg(test)]
mod contract_tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn spec_platforms_and_generic_rules_are_mutually_consistent() {
        let reg = platforms::PlatformRegistry::default_builtin();
        assert_eq!(reg.entries().len(), 36);

        let generic = generic::builtin_generic_rules();
        assert_eq!(generic.len(), 32);

        let mut seen_platforms = HashSet::new();
        for desc in generic {
            let plat = desc
                .platform
                .as_deref()
                .expect("every generic descriptor must declare platform");
            assert!(
                seen_platforms.insert(plat.to_string()),
                "duplicate generic descriptor platform: {plat}"
            );
            assert!(
                reg.resolve(plat).is_some(),
                "generic descriptor platform {plat:?} missing from spec/platforms.json"
            );
            let runner = desc
                .runner
                .as_deref()
                .expect("every generic descriptor must declare runner");
            let runner_id = desc
                .runner_id
                .as_deref()
                .expect("every generic descriptor must declare runner_id");
            assert!(
                runner.starts_with("github.com/gizlet/runtime-"),
                "unexpected runner repo {runner:?}"
            );
            assert!(
                runner_id.starts_with("io.gizlet.runtime-"),
                "unexpected runner_id {runner_id:?}"
            );
            assert!(
                desc.can_direct_launch,
                "generic descriptor {plat} must allow direct launch"
            );
            assert!(
                !desc.detect.is_empty(),
                "generic descriptor {plat} must have detect rules"
            );
        }
    }

    #[test]
    fn save_import_policies_cover_verified_platforms_and_exclude_heterogeneous_ones() {
        let reg = platforms::PlatformRegistry::default_builtin();
        let gb = reg.save_import_policy("gb").expect("gb policy");
        assert_eq!(gb.extensions, vec![".srm", ".sav"]);
        assert_eq!(gb.companion_extensions, vec![".rtc"]);
        assert_eq!(gb.target_ext, ".srm");

        let gba = reg.save_import_policy("gba").expect("gba policy");
        assert_eq!(gba.companion_extensions, vec![".rtc"]);

        let nds = reg.save_import_policy("nds").expect("nds policy");
        assert_eq!(nds.extensions, vec![".srm", ".sav"]);
        assert!(!nds.extensions.iter().any(|e| e == ".dsv"));

        for srm_only in ["psx", "n64", "fbneo", "neogeo", "mame"] {
            let pol = reg
                .save_import_policy(srm_only)
                .unwrap_or_else(|| panic!("{srm_only} should support .srm import"));
            assert_eq!(
                pol.extensions,
                vec![".srm"],
                "{srm_only} must accept .srm only"
            );
        }

        for skipped in [
            "native",
            "port",
            "portmaster",
            "psp",
            "dc",
            "naomi",
            "atomiswave",
            "saturn",
            "dos",
            "j2me",
            "openbor",
            "easyrpg",
        ] {
            assert!(
                reg.save_import_policy(skipped).is_none(),
                "{skipped} must skip .srm battery save import"
            );
        }
    }

    #[test]
    fn api_detect_rule_roundtrips_without_losing_schema5_fields() {
        let payload = serde_json::json!({
            "steam_app_id": 220,
            "dirs": ["hl2"],
            "files": ["hl2/gameinfo.txt"],
            "exclude": ["hl2/demo.txt"],
            "root": "hl2",
            "extensions": [".gba"],
            "sha256": ["a".repeat(64)],
            "checks": [{
                "file": "hl2/gameinfo.txt",
                "min_bytes": 1024,
                "max_bytes": 33554432,
                "offset": 172,
                "equals": ["BPRE", "BPRJ"],
                "contains": "GameInfo",
                "head_bytes": 4096,
                "zip_entries": ["rom.bin"],
                "head_sha256": ["b".repeat(64)]
            }]
        });
        let parsed: rules::DetectRule = serde_json::from_value(payload.clone()).unwrap();
        assert_eq!(parsed.steam_app_id, Some(220));
        assert!(parsed.has_hash_check());
        let chk = &parsed.checks[0];
        assert_eq!(chk.file.as_deref(), Some("hl2/gameinfo.txt"));
        assert_eq!(chk.min_bytes, Some(1024));
        assert_eq!(chk.max_bytes, Some(33_554_432));
        assert_eq!(chk.offset, Some(172));
        assert_eq!(chk.head_bytes, Some(4096));
        assert_eq!(chk.equals.as_ref().unwrap().as_slice(), &["BPRE", "BPRJ"]);
        assert_eq!(chk.contains.as_ref().unwrap().as_slice(), &["GameInfo"]);
        assert_eq!(serde_json::to_value(&parsed).unwrap(), payload);
    }
}
