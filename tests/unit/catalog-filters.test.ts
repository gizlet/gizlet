import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { appCategoryCondition, genreCondition } from "../../src/catalog-filters.ts";
import { findGenre } from "../../src/categories.ts";
import { storedClassification } from "../../src/schema.ts";

test("filters and returned metadata agree for rows written before the catalog backfill", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE gizlets (repo TEXT, app_id TEXT, kind TEXT, category TEXT, tags TEXT, version TEXT)");
  const rows = [
    ["emu", "dev.emu", "app", "app", ["utility", "retroarch"], "1"],
    ["game", "dev.game", "app", "game", ["arcade"], "1"],
    ["github.com/gizlet/browser", "io.gizlet.browser", "app", "app", ["web", "utilities", "gamepad"], "0.1.2"],
    ["reader", "dev.reader", "app", "learning", [], "1"],
    ["tool", "dev.tool", "app", "app", ["utility"], "1"],
    ["server", "dev.server", "service", "app", ["server"], "1"],
  ] as const;
  for (const [repo, id, kind, category, tags, version] of rows) {
    db.prepare("INSERT INTO gizlets VALUES (?, ?, ?, ?, ?, ?)").run(repo, id, kind, category, JSON.stringify(tags), version);
  }
  const listings = rows.map(([repo, id, kind, category, tags, version]) => ({
    repo, ...storedClassification({ id, kind, category, tags: [...tags], version }, repo),
  }));
  for (const key of ["app", "game", "emulator", "utility", "learning", "productivity", "arcade", "server"]) {
    const genre = findGenre(key);
    const values: string[] = [];
    const bind = (value: unknown) => { values.push(String(value)); return "?"; };
    const where = genre ? genreCondition(genre, bind) : appCategoryCondition(key, bind);
    const expected = listings.filter((listing) => genre ? listing.tags.includes(key) : listing.kind === "app" && listing.category === key);
    assert.ok(expected.length, key);
    assert.deepEqual(db.prepare(`SELECT repo FROM gizlets WHERE ${where} ORDER BY repo`).all(...values).map((row) => row.repo),
      expected.map((listing) => listing.repo).sort(), key);
  }
  db.close();
});
