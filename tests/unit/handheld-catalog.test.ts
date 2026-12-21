import assert from "node:assert/strict";
import test from "node:test";
import catalogData from "../../src/handheld-catalog.json" with { type: "json" };
import {
  classifySocGroup,
  findHandheld,
  handheldCatalog,
  handheldData,
  handheldImage,
  IMAGE_DECKS,
  installData,
  listHandhelds,
  parseSocGroup,
  SOC_GROUPS,
  socGroupOf,
  SUPPORTED,
  type CatalogEntry,
} from "../../src/devices.ts";
import type { OsReleaseSet } from "../../src/os-release.ts";

test("handheldCatalog returns supported and catalog handhelds with normalized metadata and SoC groups", () => {
  const list = handheldCatalog();
  assert.ok(list.length > 500);
  // Every catalog ID is unique (no duplicates when moving devices into SUPPORTED).
  assert.equal(new Set(list.map((h) => h.id)).size, list.length);
  const supported = list.filter((h) => h.supported);
  assert.equal(supported.length, SUPPORTED.length);
  assert.equal(SUPPORTED.length, 22);
  for (const id of ["r36s", "r36max2", "k36", "rgb20s", "rgb10x", "rg353v", "rg-353vs", "rg-353m", "rg-353p", "rg-353ps", "rg40xxh", "rg-35xx-pro", "trimui-brick-pro"]) {
    const entry = list.find((h) => h.id === id);
    assert.ok(entry, `missing ${id}`);
    assert.equal(entry.supported, true);
    assert.equal(entry.tracked, true);
  }
  // Every supported handheld appears in at least one OS image deck card and its SoC group matches its OS deck.
  const deckIds = new Set(IMAGE_DECKS.flatMap((d) => d.cards.map((c) => c.id)));
  for (const h of SUPPORTED) {
    assert.ok(deckIds.has(h.id), `${h.id} missing from IMAGE_DECKS`);
    assert.equal(socGroupOf(h), h.deck, `${h.id} socGroup must match OS deck ${h.deck}`);
    const catEntry = list.find((c) => c.id === h.id);
    assert.equal(catEntry?.soc_group, h.deck);
  }
  const r36h = list.find((h) => h.id === "r36h");
  assert.ok(r36h);
  assert.equal(r36h.supported, false);
  assert.equal(r36h.tracked, true);
  assert.equal(r36h.soc_group, "rk3326");
});

test("handheld-catalog.json is normalized, deduplicated, and deterministically grouped by SoC", () => {
  const entries = catalogData as CatalogEntry[];
  const validGroups = new Set<string>(SOC_GROUPS.map((g) => g.id));
  const makersByKey = new Map<string, Set<string>>();
  for (const entry of entries) {
    assert.ok(entry.socGroup && validGroups.has(entry.socGroup), `invalid socGroup on ${entry.id}: ${entry.socGroup}`);
    assert.equal(entry.socGroup, classifySocGroup(entry.soc), `socGroup drift on ${entry.id} (${entry.soc})`);
    // No CJK or stray non-ASCII characters (other than × in screen dimensions).
    for (const [field, value] of [
      ["name", entry.name],
      ["maker", entry.maker ?? ""],
      ["soc", entry.soc ?? ""],
      ["screen", entry.screen ?? ""],
    ] as const) {
      assert.doesNotMatch(value, /[^\x20-\x7E×]/, `non-ASCII in ${entry.id}.${field}: ${value}`);
    }
    if (entry.maker) {
      const key = entry.maker.toLowerCase().replace(/[^a-z0-9]/g, "");
      let set = makersByKey.get(key);
      if (!set) {
        set = new Set();
        makersByKey.set(key, set);
      }
      set.add(entry.maker);
    }
  }
  for (const [key, variants] of makersByKey) {
    assert.equal(variants.size, 1, `maker casing split for ${key}: ${[...variants].join(", ")}`);
  }
  // Exact-duplicate wiki:* IDs are consolidated into canonical entries with wiki links and aliases preserved.
  const byId = new Map(entries.map((e) => [e.id, e]));
  for (const removed of [
    "wiki:SJGAM_M18_/_R43_Pro_/_Xiaobawang_Q7",
    "wiki:GameForce_Chi",
    "wiki:My_Mini_Game_Console",
    "wiki:BOYHOM_M17",
    "wiki:Miyoo_Flip_V2",
    "wiki:Anbernic_RG_ARC",
  ]) {
    assert.equal(byId.has(removed), false, `duplicate ${removed} should be merged`);
  }
  assert.equal(byId.get("gameforce")?.name, "GameForce Chi");
  assert.equal(byId.get("gameforce")?.wiki, "GameForce_Chi");
  assert.equal(byId.get("gameforce")?.socGroup, "rk3326");
  assert.equal(byId.get("m18-r43-pro")?.wiki, "SJGAM_M18_/_R43_Pro_/_Xiaobawang_Q7");
  assert.equal(byId.get("rg-arc-d")?.wiki, "Anbernic_RG_ARC");
  assert.equal(byId.get("rg-arc-s")?.wiki, "Anbernic_RG_ARC");
  assert.equal(byId.get("powkiddy-rgb10-max-2")?.aliases, undefined);
});

test("SoC grouping filters catalog and prioritizes Gizlet OS image platforms", () => {
  assert.equal(parseSocGroup("rk3326"), "rk3326");
  assert.equal(parseSocGroup("H700"), "h700");
  assert.equal(parseSocGroup("unknown-chip"), undefined);

  const emptyWants = new Map<string, number>();
  const emptyPorts = new Map();
  const unpickedAll = listHandhelds("unpicked", {}, emptyWants, emptyPorts);
  assert.ok(unpickedAll.socGroups.length >= 10);
  // First SoC group in unpicked is rk3326 (matching Gizlet OS RK3326 image order).
  assert.equal(unpickedAll.socGroups[0]?.id, "rk3326");
  assert.equal(unpickedAll.socGroups[0]?.osDeck, "rk3326");
  assert.equal(socGroupOf(unpickedAll.rows[0]!), "rk3326");

  const rk3326Only = listHandhelds("unpicked", { soc: "rk3326" }, emptyWants, emptyPorts);
  assert.ok(rk3326Only.total > 40);
  for (const row of rk3326Only.rows) assert.equal(socGroupOf(row), "rk3326");

  // Aliases remain searchable after deduplication and normalization.
  const byAlias = listHandhelds("unpicked", { q: "Xiaobawang Q7" }, emptyWants, emptyPorts);
  assert.equal(byAlias.rows.some((r) => r.id === "m18-r43-pro"), true);

  const page = installData({ status: "unpicked", soc: "rk3566" }, emptyWants, emptyPorts);
  assert.equal(page.soc, "rk3566");
  assert.ok(page.rows.length > 0);
  assert.ok(page.rows.every((r) => r.socGroup === "rk3566"));
});

test("legacy gameconsole.r36s and gameconsole.r36 manifests stay scoped to compatible RK3326 devices", () => {
  const r36sOnly: OsReleaseSet = {
    tag: "v0.4.49",
    boards: {
      "gameconsole.r36s": {
        tag: "v0.4.49",
        board: "gameconsole.r36s",
        image: "https://gizlet.io/assets/releases/v0.4.49/boards/gameconsole/r36s/gizlet-os-r36s.img.gz",
        filename: "gizlet-os-r36s.img.gz",
        checksum: "https://gizlet.io/assets/releases/v0.4.49/boards/gameconsole/r36s/SHA256SUMS",
      },
    },
  };
  assert.ok(handheldImage(findHandheld("r36s")!, r36sOnly));
  assert.equal(handheldImage(findHandheld("r36max2")!, r36sOnly), null);
  assert.equal(handheldImage(findHandheld("k36")!, r36sOnly), null);
  assert.equal(handheldImage(findHandheld("rgb20s")!, r36sOnly), null);
  assert.equal(handheldImage(findHandheld("rgb10x")!, r36sOnly), null);
  assert.equal(handheldData("r36max2", r36sOnly)?.release, null);
  assert.deepEqual(handheldData("k36", r36sOnly)?.downloads, []);
  assert.deepEqual(handheldData("rgb20s", r36sOnly)?.downloads, []);
  assert.deepEqual(handheldData("rgb10x", r36sOnly)?.downloads, []);

  const r36Family: OsReleaseSet = {
    tag: "v0.7.3",
    boards: {
      "gameconsole.r36": {
        tag: "v0.7.3",
        board: "gameconsole.r36",
        image: "https://gizlet.io/assets/releases/v0.7.3/boards/gameconsole/r36/gizlet-os-r36.img.gz",
        filename: "gizlet-os-r36.img.gz",
        checksum: "https://gizlet.io/assets/releases/v0.7.3/boards/gameconsole/r36/SHA256SUMS",
      },
    },
  };
  assert.ok(handheldImage(findHandheld("r36s")!, r36Family));
  assert.ok(handheldImage(findHandheld("r36max2")!, r36Family));
  assert.equal(handheldImage(findHandheld("k36")!, r36Family), null);
  assert.equal(handheldImage(findHandheld("rgb20s")!, r36Family), null);
  assert.equal(handheldImage(findHandheld("rgb10x")!, r36Family), null);
});
