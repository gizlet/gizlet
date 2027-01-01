//! Pure in-memory global 1-to-1 ROM catalog projection engine (T#329).
//!
//! Prevents ROM hacks sharing a base header code (e.g. GBA Pokemon `BPRE`/`BPEE`)
//! or unhashed colliding catalog rules from:
//! 1. Making extra ROM hacks silently vanish from "My ROMs", or
//! 2. Sharing the same `app_id` and overwriting each other's `saves/game.srm`.
//!
//! Enforces zero negative rules:
//! - Automatic rules project 1-to-1 across all storage cards with three
//!   built-in anti-collision defenses (A: explicit hack shield, B: multi-file
//!   header ambiguity spillover, C: multi-rule single-file collision spillover).
//! - Unmatched or spilled ROMs may attach via pure positive `additional_bindings`
//!   ONLY to unclaimed Store shells on the same platform.

use crate::overrides::AdditionalBinding;
use crate::rules::{AssetKind, RomRuleEntry};
use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

/// Filename/entry keywords indicating a ROM hack, trainer, or cheat build.
/// Shared with `gizlet/os` so ranking and Defense A agree everywhere.
pub const HACK_MARKERS: &[&str] = &[
    "修改版",
    "修改",
    "改版",
    "无敌",
    "无限",
    "加强版",
    "人物加强",
    "爆魂",
    "金手指",
    "作弊",
    "不减血",
    "不减",
    "一击必杀",
    "满钱",
    "全屏攻击",
    "变态版",
    "玛利亚之章",
    "mariarenard",
    "hack",
    "cheat",
    "trainer",
    "[h",
    "[t",
    "[b",
    "(beta",
    "(proto",
];

/// Returns `1` when `path` or `zip_entry` carries an explicit hack/cheat marker, else `0`.
pub fn hack_penalty(path: &str, zip_entry: Option<&str>) -> u8 {
    let path_lower = path.to_ascii_lowercase();
    let entry_lower = zip_entry.map(str::to_ascii_lowercase).unwrap_or_default();
    if HACK_MARKERS
        .iter()
        .any(|pat| path_lower.contains(pat) || entry_lower.contains(pat))
    {
        1
    } else {
        0
    }
}

/// True when `slot` is the game's primary ROM content file slot subject to
/// global 1-to-1 exclusive ownership (as opposed to shared `bios` slots or
/// directory-based `AssetKind::Dir` games).
pub fn is_primary_content_slot(slot: &RomRuleEntry, all_game_slots: &[RomRuleEntry]) -> bool {
    if slot.kind != AssetKind::File || slot.is_bios_slot() {
        return false;
    }
    if slot.asset.eq_ignore_ascii_case("rom") {
        return true;
    }
    if !slot.mount.is_empty() && slot.entry.as_deref() == Some(slot.mount.as_str()) {
        return true;
    }
    let non_bios_required_files: Vec<&RomRuleEntry> = all_game_slots
        .iter()
        .filter(|s| s.kind == AssetKind::File && s.required && !s.is_bios_slot())
        .collect();
    non_bios_required_files.len() == 1 && non_bios_required_files[0].asset == slot.asset
}

/// One exact-rule candidate hit for a primary content file slot on a storage card.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExactCandidate {
    pub game_id: String,
    pub game_repo: String,
    pub slot_name: String,
    pub volume_key: String,
    pub display_path: String,
    pub root: String,
    pub zip_entry: Option<String>,
    pub zip_entry_b64: Option<String>,
    /// Canonical file key from [`crate::overrides::rom_file_key`].
    pub file_key: String,
    /// True when this exact `game_id` is already installed and its primary slot
    /// binding points at this exact file (sticky affinity preserves pre-OTA saves).
    pub already_bound: bool,
    /// True when matched via `sha256` or `head_sha256` rather than header/offset only.
    pub hash_verified: bool,
    /// `0` for clean/original names, `1` for explicit hack/cheat markers.
    pub hack_penalty: u8,
    /// True when filename tokens match the game's localized titles.
    pub title_affinity: bool,
    pub online: bool,
    pub card_order: usize,
    pub rule_index: usize,
}

impl ExactCandidate {
    /// Total deterministic priority key (smaller is better).
    fn rank_key(&self) -> impl Ord + '_ {
        (
            !self.already_bound,
            !self.hash_verified,
            self.hack_penalty,
            !self.title_affinity,
            !self.online,
            self.card_order,
            self.rule_index,
            self.game_repo.as_str(),
            self.game_id.as_str(),
            self.volume_key.as_str(),
            self.display_path.as_str(),
            self.zip_entry.as_deref().unwrap_or(""),
        )
    }

    fn has_strong_evidence(&self) -> bool {
        self.already_bound || self.hash_verified || self.title_affinity
    }
}

/// One candidate user-added positive binding (`overrides.additional_bindings`)
/// whose local file is present on a known storage card.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct AdditionalCandidate {
    pub file_key: String,
    pub binding: AdditionalBinding,
    pub slot_name: String,
    pub volume_key: String,
    pub display_path: String,
    pub zip_entry: Option<String>,
    pub zip_entry_b64: Option<String>,
    pub online: bool,
    pub card_order: usize,
}

/// Winning automatic 1-to-1 primary match for one Store game shell.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExactWinner {
    pub primary: ExactCandidate,
    /// Additional verified copies of the exact same ROM on other storage cards
    /// (only populated when BOTH primary and extra copy are `hash_verified`).
    pub extra_verified_copies: Vec<ExactCandidate>,
}

/// Output of the global 1-to-1 projection across all storage cards.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct ProjectionOutcome {
    /// `game_id -> ExactWinner` for automatically matched primary-slot games.
    pub exact_winners: BTreeMap<String, ExactWinner>,
    /// `game_id -> AdditionalCandidate` for pure positive user-added bindings.
    pub additional_winners: BTreeMap<String, AdditionalCandidate>,
    /// Every local `file_key` claimed by an exact winner or an additional winner.
    /// Any file NOT in this set remains free to appear as its own `io.gizlet.rom.<plat>.<h12>`.
    pub claimed_file_keys: HashSet<String>,
    /// Subset of input exact-candidate `file_key`s that were NOT claimed (blocked
    /// by Defense A/B/C or lost 1-to-1) and therefore spill over to generic direct launch.
    pub spilled_file_keys: HashSet<String>,
    /// All Store `game_id`s occupied by automatic exact matches (cannot be stolen
    /// by `additional_bindings` or offered in `Page::RomMatchPicker`).
    pub auto_occupied_game_ids: HashSet<String>,
    /// All Store `game_id`s occupied by either automatic matches or active additional bindings.
    pub occupied_game_ids: HashSet<String>,
}

/// Runs global 1-to-1 projection over all primary-slot exact candidates across all cards,
/// then applies pure positive `additional_bindings` to remaining unmatched files and
/// unclaimed Store shells.
pub fn project_exact_matches(
    candidates: &[ExactCandidate],
    additional_candidates: &[AdditionalCandidate],
) -> ProjectionOutcome {
    let mut outcome = ProjectionOutcome::default();

    let all_exact_files: HashSet<String> = candidates.iter().map(|c| c.file_key.clone()).collect();

    // Defense A: Explicit hack filenames without cryptographic hash verification or
    // existing installed binding never hijack an official original shell.
    let post_a: Vec<&ExactCandidate> = candidates
        .iter()
        .filter(|c| c.already_bound || c.hash_verified || c.hack_penalty == 0)
        .collect();

    // Evaluate Defense B & Defense C simultaneously on `post_a` so neither drop
    // order can accidentally mask a collision in the other dimension.
    let mut by_file: HashMap<&str, Vec<&ExactCandidate>> = HashMap::new();
    let mut by_game: HashMap<&str, Vec<&ExactCandidate>> = HashMap::new();
    for &c in &post_a {
        by_file.entry(c.file_key.as_str()).or_default().push(c);
        by_game.entry(c.game_id.as_str()).or_default().push(c);
    }

    // Defense C: One file hits >= 2 distinct game shells with NO binding/hash/title
    // evidence on any of them -> refuse hijack, spill cleanly to generic direct launch.
    let ambiguous_files: HashSet<&str> = by_file
        .iter()
        .filter_map(|(&fk, list)| {
            let distinct_games: HashSet<&str> = list.iter().map(|c| c.game_id.as_str()).collect();
            if distinct_games.len() >= 2 && list.iter().all(|c| !c.has_strong_evidence()) {
                Some(fk)
            } else {
                None
            }
        })
        .collect();

    // Defense B: One shell hits >= 2 distinct files with NO binding/hash/title
    // evidence on any of them -> all spill cleanly to isolated synthetic IDs.
    let ambiguous_games: HashSet<&str> = by_game
        .iter()
        .filter_map(|(&gid, list)| {
            let distinct_files: HashSet<&str> = list.iter().map(|c| c.file_key.as_str()).collect();
            if distinct_files.len() >= 2 && list.iter().all(|c| !c.has_strong_evidence()) {
                Some(gid)
            } else {
                None
            }
        })
        .collect();

    let mut surviving: Vec<&ExactCandidate> = post_a
        .into_iter()
        .filter(|c| {
            !ambiguous_files.contains(c.file_key.as_str())
                && !ambiguous_games.contains(c.game_id.as_str())
        })
        .collect();

    surviving.sort_by(|a, b| a.rank_key().cmp(&b.rank_key()));

    // Global 1-to-1 greedy projection.
    for c in surviving {
        if outcome.claimed_file_keys.contains(&c.file_key) {
            continue;
        }
        if let Some(winner) = outcome.exact_winners.get_mut(&c.game_id) {
            // Only fold a second file under the same Store shell when BOTH are
            // cryptographically hash-verified copies on DIFFERENT storage cards.
            if winner.primary.hash_verified
                && c.hash_verified
                && winner.primary.volume_key != c.volume_key
                && !winner
                    .extra_verified_copies
                    .iter()
                    .any(|e| e.volume_key == c.volume_key)
            {
                outcome.claimed_file_keys.insert(c.file_key.clone());
                winner.extra_verified_copies.push(c.clone());
            }
            continue;
        }
        outcome.claimed_file_keys.insert(c.file_key.clone());
        outcome.auto_occupied_game_ids.insert(c.game_id.clone());
        outcome.occupied_game_ids.insert(c.game_id.clone());
        outcome.exact_winners.insert(
            c.game_id.clone(),
            ExactWinner {
                primary: c.clone(),
                extra_verified_copies: Vec::new(),
            },
        );
    }

    // Pure positive additional bindings: ONLY attach unclaimed files to unclaimed shells.
    let mut sorted_add: Vec<&AdditionalCandidate> = additional_candidates.iter().collect();
    sorted_add.sort_by(|a, b| {
        a.file_key
            .cmp(&b.file_key)
            .then_with(|| a.binding.id.cmp(&b.binding.id))
            .then_with(|| a.card_order.cmp(&b.card_order))
    });
    for a in sorted_add {
        if outcome.claimed_file_keys.contains(&a.file_key) {
            continue;
        }
        if outcome.occupied_game_ids.contains(&a.binding.id) {
            continue;
        }
        outcome.claimed_file_keys.insert(a.file_key.clone());
        outcome.occupied_game_ids.insert(a.binding.id.clone());
        outcome
            .additional_winners
            .insert(a.binding.id.clone(), a.clone());
    }

    for fk in all_exact_files {
        if !outcome.claimed_file_keys.contains(&fk) {
            outcome.spilled_file_keys.insert(fk);
        }
    }

    outcome
}

/// One candidate Store shell presented in `Page::RomMatchPicker` for an unmatched ROM.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PickerShellCandidate {
    pub repo: String,
    pub id: String,
    pub platform: String,
    pub display_name: String,
    pub name: String,
    pub names: BTreeMap<String, String>,
    pub primary_slot: String,
    pub recommended: bool,
    pub installed: bool,
    pub fame: u64,
    pub downloads: u64,
}

/// Filters all Store rules to same-platform single-ROM file shells that are NOT
/// currently occupied by an automatic match (or another active additional binding,
/// except optionally `current_target_id` if replacing an existing additional binding).
pub fn filter_unclaimed_picker_shells<F>(
    rules: &[RomRuleEntry],
    canonical_platform: &str,
    occupied_game_ids: &HashSet<String>,
    current_target_id: Option<&str>,
    installed_ids: &HashSet<String>,
    lang: &str,
    is_recommended: F,
) -> Vec<PickerShellCandidate>
where
    F: Fn(&RomRuleEntry) -> bool,
{
    let mut by_game_repo: BTreeMap<(&str, String), Vec<&RomRuleEntry>> = BTreeMap::new();
    for r in rules {
        if r.generic {
            continue;
        }
        let Some(p) = r.platform.as_deref() else {
            continue;
        };
        if !p.eq_ignore_ascii_case(canonical_platform) {
            continue;
        }
        by_game_repo
            .entry((r.id.as_str(), r.repo.to_ascii_lowercase()))
            .or_default()
            .push(r);
    }

    let mut seen_ids: HashSet<String> = HashSet::new();
    let mut out = Vec::new();
    for ((gid, _), slots) in by_game_repo {
        if occupied_game_ids.contains(gid) && current_target_id != Some(gid) {
            continue;
        }
        let owned: Vec<RomRuleEntry> = slots.iter().map(|s| (*s).clone()).collect();
        let primary_slots: Vec<&RomRuleEntry> = slots
            .iter()
            .copied()
            .filter(|s| is_primary_content_slot(s, &owned))
            .collect();
        if primary_slots.len() != 1 {
            continue;
        }
        // Only offer shells whose required non-BIOS content is this single ROM file.
        let extra_required = slots.iter().any(|s| {
            s.required && !s.download && !s.is_bios_slot() && s.asset != primary_slots[0].asset
        });
        if extra_required {
            continue;
        }
        if !seen_ids.insert(gid.to_string()) {
            continue;
        }
        let primary = primary_slots[0];
        let recommended = is_recommended(primary);
        out.push(PickerShellCandidate {
            repo: primary.repo.clone(),
            id: primary.id.clone(),
            platform: canonical_platform.to_string(),
            display_name: primary.name_for(lang).to_string(),
            name: primary.name.clone(),
            names: primary.names.clone(),
            primary_slot: primary.asset.clone(),
            recommended,
            installed: installed_ids.contains(&primary.id),
            fame: primary.fame,
            downloads: primary.downloads,
        });
    }

    out.sort_by(|a, b| {
        b.recommended
            .cmp(&a.recommended)
            .then_with(|| b.installed.cmp(&a.installed))
            .then_with(|| b.fame.cmp(&a.fame))
            .then_with(|| b.downloads.cmp(&a.downloads))
            .then_with(|| {
                a.display_name
                    .to_lowercase()
                    .cmp(&b.display_name.to_lowercase())
            })
            .then_with(|| a.id.cmp(&b.id))
    });
    out
}

/// Deduplicated sorted list of distinct game IDs that would collide on the same
/// volume/file in tests or diagnostics.
pub fn distinct_spilled_files(outcome: &ProjectionOutcome) -> BTreeSet<String> {
    outcome.spilled_file_keys.iter().cloned().collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::overrides::rom_file_key;

    fn cand(
        game_id: &str,
        vol: &str,
        path: &str,
        already_bound: bool,
        hash_verified: bool,
        title_affinity: bool,
    ) -> ExactCandidate {
        ExactCandidate {
            game_id: game_id.into(),
            game_repo: format!("gizlet.io/idy/{game_id}"),
            slot_name: "rom".into(),
            volume_key: vol.into(),
            display_path: path.into(),
            root: String::new(),
            zip_entry: None,
            zip_entry_b64: None,
            file_key: rom_file_key(vol, path, None, None),
            already_bound,
            hash_verified,
            hack_penalty: hack_penalty(path, None),
            title_affinity,
            online: true,
            card_order: 0,
            rule_index: 0,
        }
    }

    #[test]
    fn scenario_1_original_plus_hacks_keeps_original_and_spills_all_hacks() {
        let orig = cand(
            "io.gizlet.gba.firered",
            "uuid:tf2",
            "roms/gba/口袋妖怪-火红.gba",
            false,
            false,
            true,
        );
        let ash = cand(
            "io.gizlet.gba.firered",
            "uuid:tf2",
            "roms/gba/圣灰最终汉化版.zip",
            false,
            false,
            false,
        );
        let rad = cand(
            "io.gizlet.gba.firered",
            "uuid:tf2",
            "roms/gba/口袋妖怪-激进红.gba",
            false,
            false,
            false,
        );

        let out = project_exact_matches(&[ash.clone(), rad.clone(), orig.clone()], &[]);
        assert_eq!(
            out.exact_winners["io.gizlet.gba.firered"]
                .primary
                .display_path,
            orig.display_path
        );
        assert!(out.claimed_file_keys.contains(&orig.file_key));
        assert!(out.spilled_file_keys.contains(&ash.file_key));
        assert!(out.spilled_file_keys.contains(&rad.file_key));
        assert!(!out.claimed_file_keys.contains(&ash.file_key));
        assert!(!out.claimed_file_keys.contains(&rad.file_key));
    }

    #[test]
    fn scenario_2_defense_b_spills_multiple_hacks_when_no_original_present() {
        let ash = cand(
            "io.gizlet.gba.firered",
            "uuid:tf2",
            "roms/gba/圣灰最终汉化版.zip",
            false,
            false,
            false,
        );
        let rad = cand(
            "io.gizlet.gba.firered",
            "uuid:tf2",
            "roms/gba/激进红4.1汉化.gba",
            false,
            false,
            false,
        );

        let out = project_exact_matches(&[ash.clone(), rad.clone()], &[]);
        assert!(out.exact_winners.is_empty());
        assert!(out.spilled_file_keys.contains(&ash.file_key));
        assert!(out.spilled_file_keys.contains(&rad.file_key));
    }

    #[test]
    fn scenario_3_cross_card_same_header_unverified_does_not_fold_while_verified_folds() {
        let tf1 = cand(
            "io.gizlet.gba.firered",
            "uuid:tf1",
            "roms/gba/口袋妖怪-火红.gba",
            false,
            false,
            true,
        );
        let mut tf2 = cand(
            "io.gizlet.gba.firered",
            "uuid:tf2",
            "roms/gba/圣灰.zip",
            false,
            false,
            false,
        );
        tf2.card_order = 1;

        let out = project_exact_matches(&[tf1.clone(), tf2.clone()], &[]);
        assert_eq!(
            out.exact_winners["io.gizlet.gba.firered"]
                .primary
                .volume_key,
            "uuid:tf1"
        );
        assert!(out.exact_winners["io.gizlet.gba.firered"]
            .extra_verified_copies
            .is_empty());
        assert!(out.spilled_file_keys.contains(&tf2.file_key));

        // Genuine hash-verified copies on TF1 and TF2 DO fold cleanly.
        let v1 = cand(
            "io.gizlet.gba.firered",
            "uuid:tf1",
            "roms/gba/firered.gba",
            false,
            true,
            true,
        );
        let mut v2 = cand(
            "io.gizlet.gba.firered",
            "uuid:tf2",
            "roms/gba/firered.gba",
            false,
            true,
            true,
        );
        v2.card_order = 1;
        let out_v = project_exact_matches(&[v1.clone(), v2.clone()], &[]);
        assert_eq!(
            out_v.exact_winners["io.gizlet.gba.firered"]
                .extra_verified_copies
                .len(),
            1
        );
        assert!(out_v.spilled_file_keys.is_empty());
    }

    #[test]
    fn scenario_4_defense_c_blocks_dual_dirty_rules_hijacking_single_file() {
        let r1 = cand(
            "io.gizlet.gba.fe-zombie",
            "uuid:tf1",
            "roms/gba/东方人形剧.zip",
            false,
            false,
            false,
        );
        let r2 = cand(
            "io.gizlet.gba.fe-ice",
            "uuid:tf1",
            "roms/gba/东方人形剧.zip",
            false,
            false,
            false,
        );

        let out = project_exact_matches(&[r1.clone(), r2], &[]);
        assert!(out.exact_winners.is_empty());
        assert!(out.spilled_file_keys.contains(&r1.file_key));
    }

    #[test]
    fn scenario_5_sticky_already_bound_preserves_pre_ota_save_against_new_rom() {
        let bound_old = cand(
            "io.gizlet.gba.firered",
            "uuid:tf2",
            "roms/gba/圣灰改版.zip",
            true,
            false,
            false,
        );
        let new_orig = cand(
            "io.gizlet.gba.firered",
            "uuid:tf2",
            "roms/gba/口袋妖怪-火红.gba",
            false,
            true,
            true,
        );

        let out = project_exact_matches(&[new_orig.clone(), bound_old.clone()], &[]);
        assert_eq!(
            out.exact_winners["io.gizlet.gba.firered"]
                .primary
                .display_path,
            bound_old.display_path
        );
        assert!(out.spilled_file_keys.contains(&new_orig.file_key));
    }

    #[test]
    fn defense_a_blocks_unhashed_explicit_hack_even_when_alone() {
        let hack = cand(
            "io.gizlet.gba.firered",
            "uuid:tf2",
            "roms/gba/火红无敌改版.gba",
            false,
            false,
            true,
        );
        let out = project_exact_matches(std::slice::from_ref(&hack), &[]);
        assert!(out.exact_winners.is_empty());
        assert!(out.spilled_file_keys.contains(&hack.file_key));
    }

    #[test]
    fn additional_binding_attaches_only_unmatched_file_to_unclaimed_shell() {
        let orig = cand(
            "io.gizlet.gba.firered",
            "uuid:tf2",
            "roms/gba/口袋妖怪-火红.gba",
            false,
            true,
            true,
        );
        let fk_unmatched = rom_file_key("uuid:tf2", "roms/gba/0042_晓月.gba", None, None);

        // Attempt 1: try to steal already-claimed FireRed shell -> rejected!
        let steal = AdditionalCandidate {
            file_key: fk_unmatched.clone(),
            binding: AdditionalBinding {
                repo: "gizlet.io/idy/gba-firered".into(),
                id: "io.gizlet.gba.firered".into(),
                volume_key: Some("uuid:tf2".into()),
                display_path: Some("roms/gba/0042_晓月.gba".into()),
                zip_entry: None,
                zip_entry_b64: None,
            },
            slot_name: "rom".into(),
            volume_key: "uuid:tf2".into(),
            display_path: "roms/gba/0042_晓月.gba".into(),
            zip_entry: None,
            zip_entry_b64: None,
            online: true,
            card_order: 0,
        };
        let out_steal = project_exact_matches(std::slice::from_ref(&orig), &[steal]);
        assert!(out_steal.additional_winners.is_empty());

        // Attempt 2: bind to unclaimed Aria of Sorrow shell -> succeeds!
        let valid = AdditionalCandidate {
            file_key: fk_unmatched.clone(),
            binding: AdditionalBinding {
                repo: "gizlet.io/idy/gba-aria".into(),
                id: "io.gizlet.gba.aria".into(),
                volume_key: Some("uuid:tf2".into()),
                display_path: Some("roms/gba/0042_晓月.gba".into()),
                zip_entry: None,
                zip_entry_b64: None,
            },
            slot_name: "rom".into(),
            volume_key: "uuid:tf2".into(),
            display_path: "roms/gba/0042_晓月.gba".into(),
            zip_entry: None,
            zip_entry_b64: None,
            online: true,
            card_order: 0,
        };
        let out_ok = project_exact_matches(&[orig], &[valid]);
        assert!(out_ok.additional_winners.contains_key("io.gizlet.gba.aria"));
        assert!(out_ok.claimed_file_keys.contains(&fk_unmatched));
    }
}
