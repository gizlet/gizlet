import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { appCategoryCondition, genreCondition } from "../../src/catalog-filters.ts";
import { findGenre } from "../../src/categories.ts";
import { sqlBinder } from "../../src/pg.ts";
import { storedClassification } from "../../src/schema.ts";

test("filters and returned metadata agree for rows written before the catalog backfill", async () => {
  const db = await PGlite.create();
  try {
    await db.exec("CREATE TABLE gizlets (repo text, app_id text, kind text, category text, tags text[], version text)");
    const rows = [
      ["emu", "dev.emu", "app", "app", ["utility", "retroarch"], "1"],
      ["game", "dev.game", "app", "game", ["arcade"], "1"],
      ["github.com/gizlet/browser", "io.gizlet.browser", "app", "app", ["web", "utilities", "gamepad"], "0.1.2"],
      ["reader", "dev.reader", "app", "learning", [], "1"],
      ["tool", "dev.tool", "app", "app", ["utility"], "1"],
      ["server", "dev.server", "service", "app", ["server"], "1"],
    ] as const;
    for (const [repo, id, kind, category, tags, version] of rows) {
      await db.query("INSERT INTO gizlets VALUES ($1, $2, $3, $4, $5, $6)", [repo, id, kind, category, [...tags], version]);
    }
    const listings = rows.map(([repo, id, kind, category, tags, version]) => ({
      repo, ...storedClassification({ id, kind, category, tags: [...tags], version }, repo),
    }));
    for (const key of ["app", "game", "emulator", "utility", "learning", "productivity", "arcade", "server"]) {
      const genre = findGenre(key);
      const { params, bind } = sqlBinder();
      const where = genre ? genreCondition(genre, bind) : appCategoryCondition(key, bind);
      const expected = listings.filter((listing) => genre ? listing.tags.includes(key) : listing.kind === "app" && listing.category === key);
      assert.ok(expected.length, key);
      const res = await db.query<{ repo: string }>(`SELECT repo FROM gizlets WHERE ${where} ORDER BY repo`, params);
      assert.deepEqual(res.rows.map((row) => row.repo), expected.map((listing) => listing.repo).sort(), key);
    }
  } finally {
    await db.close();
  }
});
