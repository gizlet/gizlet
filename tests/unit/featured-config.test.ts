import assert from "node:assert/strict";
import test from "node:test";
import { featured } from "../../src/db.ts";
import { handheldCatalog } from "../../src/devices.ts";
import { parseFeaturedConfig } from "../../src/featured-config.ts";
import { d1, migrated } from "./d1-sqlite.ts";

const picks = { id: "picks", title: "Picks", repos: ["Gizlet/Browser", "https://github.com/gizlet/browser", "gizlet/little-prince"] };

test("featured configuration keeps order and normalizes repository keys", () => {
  assert.deepEqual(parseFeaturedConfig(), []);
  assert.deepEqual(parseFeaturedConfig("[]"), []);
  const [collection] = parseFeaturedConfig(JSON.stringify([picks]));
  assert.deepEqual(collection?.repos, ["github.com/gizlet/browser", "github.com/gizlet/little-prince"]);
  assert.equal(collection?.layout, "row");
});

test("featured configuration rejects invalid JSON and conflicting collections", () => {
  assert.throws(() => parseFeaturedConfig("{"), /not valid JSON/);
  assert.throws(() => parseFeaturedConfig(JSON.stringify([{ ...picks, titles: { en: 1 } }])), /titles/);
  assert.throws(() => parseFeaturedConfig(JSON.stringify([{ ...picks, id: "new" }])), /reserved id/);
  assert.throws(() => parseFeaturedConfig(JSON.stringify([picks, picks])), /duplicate/);
  assert.throws(() => parseFeaturedConfig(JSON.stringify([{ ...picks, layout: "hero" }, { ...picks, id: "other", layout: "hero" }])), /only one hero/);
  assert.throws(() => parseFeaturedConfig(JSON.stringify([{ ...picks, title: "精".repeat(1800) }])), /5 KB/);
});

test("featured() prefers D1 collections over FEATURED_JSON and falls back when empty", async () => {
  const db = migrated();
  const now = Date.now();
  const insertGizlet = (repo: string, name: string) => {
    const [, owner, nameRepo] = repo.split("/");
    db.prepare(
      `INSERT INTO gizlets (repo, owner, name_repo, app_id, name, latest_tag, stable_tag, version, visibility, visibility_locked, publish, created_at, updated_at, checked_at)
       VALUES (?, ?, ?, ?, ?, 'v1.0.0', 'v1.0.0', '1.0.0', 'listed', 1, 1, ?, ?, ?)`,
    ).run(repo, owner!, nameRepo!, nameRepo!, name, now, now, now);
    db.prepare(
      `INSERT INTO releases (repo, tag, version, status, spec_json, published_at, updated_at)
       VALUES (?, 'v1.0.0', '1.0.0', 'ready', '{"id":"x","name":"x","version":"1.0.0","packages":[]}', ?, ?)`,
    ).run(repo, now, now);
  };
  insertGizlet("github.com/gizlet/alpha", "Alpha");
  insertGizlet("github.com/gizlet/beta", "Beta");

  const env = {
    DB: d1(db),
    SITE_ORIGIN: "https://gizlet.io",
    DL_ORIGIN: "https://gizlet.io/assets",
    FEATURED_JSON: JSON.stringify([{ id: "hero", title: "Env Hero", layout: "hero", repos: ["gizlet/alpha"] }]),
  } as never;

  const fallback = await featured(env);
  assert.deepEqual(fallback.hero.map((g) => g.repo), ["github.com/gizlet/alpha"]);

  db.prepare(`INSERT INTO collections (id, title, titles, layout, position) VALUES ('hero', 'D1 Hero', '{}', 'hero', 0), ('picks', 'D1 Picks', '{"zh-CN":"精选"}', 'row', 1)`).run();
  db.prepare(`INSERT INTO collection_items (collection_id, repo, position) VALUES ('hero', 'github.com/gizlet/beta', 0), ('picks', 'github.com/gizlet/alpha', 0)`).run();

  const live = await featured(env);
  assert.deepEqual(live.hero.map((g) => g.repo), ["github.com/gizlet/beta"]);
  const picksSection = live.sections.find((s) => s.id === "picks");
  assert.ok(picksSection);
  assert.equal(picksSection.title, "D1 Picks");
  assert.deepEqual(picksSection.titles, { "zh-CN": "精选" });
  assert.deepEqual(picksSection.gizlets.map((g) => g.repo), ["github.com/gizlet/alpha"]);
});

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
