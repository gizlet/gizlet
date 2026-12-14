import assert from "node:assert/strict";
import test from "node:test";
import { handheldCatalog } from "../../src/devices.ts";

test("handheldCatalog returns supported and catalog handhelds with metadata", () => {
  const list = handheldCatalog();
  assert.ok(list.length > 500);
  const r36s = list.find((h) => h.id === "r36s");
  assert.ok(r36s);
  assert.equal(r36s.supported, true);
  assert.equal(r36s.tracked, true);
  const r36h = list.find((h) => h.id === "r36h");
  assert.ok(r36h);
  assert.equal(r36h.supported, false);
  assert.equal(r36h.tracked, true);
});
