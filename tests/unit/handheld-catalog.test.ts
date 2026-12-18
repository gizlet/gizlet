import assert from "node:assert/strict";
import test from "node:test";
import { handheldCatalog, IMAGE_DECKS, SUPPORTED } from "../../src/devices.ts";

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
