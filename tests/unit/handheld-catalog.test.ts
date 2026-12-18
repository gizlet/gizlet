import assert from "node:assert/strict";
import test from "node:test";
import { findHandheld, handheldCatalog, handheldData, handheldImage, IMAGE_DECKS, SUPPORTED } from "../../src/devices.ts";
import type { OsReleaseSet } from "../../src/os-release.ts";

test("handheldCatalog returns supported and catalog handhelds with metadata", () => {
  const list = handheldCatalog();
  assert.ok(list.length > 500);
  // Every catalog ID is unique (no duplicates when moving devices into SUPPORTED).
  assert.equal(new Set(list.map((h) => h.id)).size, list.length);
  const supported = list.filter((h) => h.supported);
  assert.equal(supported.length, SUPPORTED.length);
  assert.equal(SUPPORTED.length, 15);
  for (const id of ["r36s", "r36max2", "k36", "rg40xxh", "rg-35xx-pro", "trimui-brick-pro"]) {
    const entry = list.find((h) => h.id === id);
    assert.ok(entry, `missing ${id}`);
    assert.equal(entry.supported, true);
    assert.equal(entry.tracked, true);
  }
  // Every supported handheld appears in at least one OS image deck card.
  const deckIds = new Set(IMAGE_DECKS.flatMap((d) => d.cards.map((c) => c.id)));
  for (const h of SUPPORTED) assert.ok(deckIds.has(h.id), `${h.id} missing from IMAGE_DECKS`);
  const r36h = list.find((h) => h.id === "r36h");
  assert.ok(r36h);
  assert.equal(r36h.supported, false);
  assert.equal(r36h.tracked, true);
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
  assert.equal(handheldData("r36max2", r36sOnly)?.release, null);
  assert.deepEqual(handheldData("k36", r36sOnly)?.downloads, []);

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
});
