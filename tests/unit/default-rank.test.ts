import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { DEFAULT_RANK_WEIGHTS, defaultScore, featured, listGizlets, summary } from "../../src/db.ts";
import { applyMigration, d1, MIGRATIONS, migrated } from "./d1-sqlite.ts";

const DAY = 86_400_000;

function makeEnv(db: DatabaseSync) {
  return {
    DB: d1(db),
    SITE_ORIGIN: "https://gizlet.io",
    DL_ORIGIN: "https://gizlet.io/assets",
  } as never;
}

function insertGizlet(
  db: DatabaseSync,
  {
    repo,
    name,
    kind = "app",
    category = "game",
    visibility = "listed",
    flame = 50,
    marks = [] as string[],
    score = 45,
    createdAt,
    updatedAt,
  }: {
    repo: string;
    name: string;
    kind?: string;
    category?: string;
    visibility?: string;
    flame?: number;
    marks?: string[];
    score?: number;
    createdAt: number;
    updatedAt: number;
  },
) {
  const [, owner, nameRepo] = repo.split("/");
  db.prepare(
    `INSERT INTO gizlets (
       repo, owner, name_repo, app_id, name, kind, category, latest_tag, stable_tag, version,
       visibility, visibility_locked, publish, marks, score, flame, fame_base, created_at, updated_at, checked_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'v1.0.0', 'v1.0.0', '1.0.0', ?, 1, 1, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    repo,
    owner!,
    nameRepo!,
    `io.test.${nameRepo}`,
    name,
    kind,
    category,
    visibility,
    JSON.stringify(marks),
    score,
    flame,
    flame,
    createdAt,
    updatedAt,
    updatedAt,
  );
  db.prepare(
    `INSERT INTO releases (repo, tag, version, status, warnings, spec_json, published_at, updated_at)
     VALUES (?, 'v1.0.0', '1.0.0', 'ready', '[]', '{"id":"x","name":"x","version":"1.0.0","packages":[]}', ?, ?)`,
  ).run(repo, updatedAt, updatedAt);
  for (const mark of marks) {
    db.prepare(`INSERT OR IGNORE INTO marks (repo, mark, created_at) VALUES (?, ?, ?)`).run(repo, mark, updatedAt);
  }
}

test("defaultScore matches weights, half-lives, saturation, and clamps future timestamps", () => {
  const now = 1_800_000_000_000;
  // Zero flame, day 0: 0 + 30 + 8 = 38
  assert.equal(defaultScore(0, now, now, now), DEFAULT_RANK_WEIGHTS.newMax + DEFAULT_RANK_WEIGHTS.updateMax);
  // Future timestamps clamp to 0 age
  assert.equal(defaultScore(0, now + 5 * DAY, now + 2 * DAY, now), 38);
  // Negative flame clamps to 0
  assert.equal(defaultScore(-10, now, now, now), 38);
  // Fame K=200 hits half of fameMax (50)
  const atK = defaultScore(200, now - 10_000 * DAY, now - 10_000 * DAY, now);
  assert.ok(Math.abs(atK - 50) < 0.1, `expected ~50, got ${atK}`);
  // Half-lives: 7 days for created_at (15), 3 days for updated_at (4)
  const half = defaultScore(0, now - 7 * DAY, now - 3 * DAY, now);
  assert.ok(Math.abs(half - 19) < 1e-9, `expected 19, got ${half}`);
  // Strictly monotonic in flame at equal ages
  assert.ok(defaultScore(2000, now - 30 * DAY, now - 30 * DAY, now) > defaultScore(500, now - 30 * DAY, now - 30 * DAY, now));
});

test("listGizlets defaults to default ranking, preserves explicit sort=fame, and exposes created_at", async () => {
  const db = migrated();
  const now = Date.now();
  const env = makeEnv(db);

  // Old modest-Fame app (flame=85, 40d old): ~29.8 + 4.5 + 0.6 = 34.9
  insertGizlet(db, { repo: "github.com/test/old-mid", name: "Old Mid", flame: 85, createdAt: now - 40 * DAY, updatedAt: now - 40 * DAY });
  // Brand-new listed app (flame=50, 0d old): 20.0 + 30.0 + 8.0 = 58.0
  insertGizlet(db, { repo: "github.com/test/brand-new", name: "Brand New", flame: 50, createdAt: now, updatedAt: now });
  // Old high-Fame classic (flame=500, 40d old): 71.4 + 4.5 + 0.6 = 76.5
  insertGizlet(db, { repo: "github.com/test/classic", name: "Classic", flame: 500, createdAt: now - 40 * DAY, updatedAt: now - 40 * DAY });

  const byDefault = await listGizlets(env, { limit: 10, offset: 0 });
  const byExplicitDefault = await listGizlets(env, { sort: "default", limit: 10, offset: 0 });
  assert.deepEqual(
    byDefault.map((g) => g.repo),
    ["github.com/test/classic", "github.com/test/brand-new", "github.com/test/old-mid"],
  );
  assert.deepEqual(
    byExplicitDefault.map((g) => g.repo),
    byDefault.map((g) => g.repo),
  );

  // Explicit sort=fame ranks strictly by cumulative Fame descending
  const byFame = await listGizlets(env, { sort: "fame", limit: 10, offset: 0 });
  assert.deepEqual(
    byFame.map((g) => g.repo),
    ["github.com/test/classic", "github.com/test/old-mid", "github.com/test/brand-new"],
  );

  // summary() exposes ISO created_at matching gizlets.created_at
  const card = summary(env, byDefault[1]!);
  assert.equal(card.created_at, new Date(byDefault[1]!.created_at).toISOString());
  db.close();
});

test("featured() ranks listed gizlets directly by default order and listGizlets treats mark=awesome as a compatible no-op", async () => {
  const db = migrated();
  const now = Date.now();
  const env = makeEnv(db);

  insertGizlet(db, { repo: "github.com/test/regular-old", name: "Regular Old", flame: 80, createdAt: now - 30 * DAY, updatedAt: now - 30 * DAY });
  insertGizlet(db, { repo: "github.com/test/regular-new", name: "Regular New", flame: 50, createdAt: now, updatedAt: now });
  insertGizlet(db, { repo: "github.com/test/classic", name: "Classic", flame: 500, createdAt: now - 45 * DAY, updatedAt: now - 45 * DAY });
  insertGizlet(db, {
    repo: "github.com/test/unlisted",
    name: "Published Only",
    visibility: "published",
    flame: 9999,
    createdAt: now,
    updatedAt: now,
  });

  const res = await featured(env);
  const expected = ["github.com/test/classic", "github.com/test/regular-new", "github.com/test/regular-old"];
  assert.deepEqual(
    res.hero.map((g) => g.repo),
    expected,
  );
  assert.equal(res.sections.find((s) => s.id === "staff-picks"), undefined);
  const featuredSection = res.sections.find((s) => s.id === "featured");
  assert.ok(featuredSection);
  assert.deepEqual(
    featuredSection.gizlets.map((g) => g.repo),
    expected,
  );

  // Backwards-compatible mark=awesome returns the exact same default-ranked listed gizlets.
  const legacyAwesome = await listGizlets(env, { mark: "awesome", limit: 10, offset: 0 });
  assert.deepEqual(
    legacyAwesome.map((g) => g.repo),
    expected,
  );
  db.close();
});

test("featured() queries games and apps separately so high-Fame games never starve the apps section", async () => {
  const db = migrated();
  const now = Date.now();
  const env = makeEnv(db);

  for (let i = 0; i < 52; i++) {
    insertGizlet(db, {
      repo: `github.com/test/game-${String(i).padStart(2, "0")}`,
      name: `Game ${i}`,
      category: "game",
      flame: 500 + i,
      createdAt: now - 5 * DAY,
      updatedAt: now - 5 * DAY,
    });
  }
  insertGizlet(db, {
    repo: "github.com/test/utility-app",
    name: "Utility App",
    category: "app",
    flame: 50,
    createdAt: now - 30 * DAY,
    updatedAt: now - 30 * DAY,
  });

  const res = await featured(env);
  const games = res.sections.find((s) => s.id === "games");
  const apps = res.sections.find((s) => s.id === "apps");
  assert.equal(games?.gizlets.length, 24);
  assert.deepEqual(apps?.gizlets.map((g) => g.repo), ["github.com/test/utility-app"]);
  db.close();
});

test("migration 0055 migrates featured gizlets to awesome, credits the started season only, and retains legacy tables for zero-downtime deploy", () => {
  const m0055 = MIGRATIONS.find((f) => f.startsWith("0055_"));
  assert.ok(m0055, "0055 migration must exist");
  const db = migrated(m0055);

  const now = Date.now();
  // Schedule a future season (started_at in the future, unsettled): 0055 must still credit season 0.
  db.prepare(`INSERT INTO seasons (number, started_at, tiers) VALUES (1, ?, '[0,100,300,800,2000,5000,10000]')`).run(now + 10 * DAY);

  // Seed two of the four known FEATURED_JSON repos, one extra repo via legacy collection_items,
  // and one repo that is already awesome (must stay idempotent).
  insertGizlet(db, { repo: "github.com/gizlet/overeaten", name: "Overeaten", flame: 123, score: 50, marks: [], createdAt: now, updatedAt: now });
  insertGizlet(db, { repo: "github.com/li3g/little-prince", name: "The Little Prince", flame: 119, score: 50, marks: ["scanned"], createdAt: now, updatedAt: now });
  insertGizlet(db, { repo: "github.com/test/from-collection", name: "From Collection", flame: 60, score: 45, marks: [], createdAt: now, updatedAt: now });
  insertGizlet(db, { repo: "github.com/test/already-awesome", name: "Already Awesome", flame: 191, score: 60, marks: ["awesome"], createdAt: now, updatedAt: now });
  db.prepare(`INSERT INTO fame_records (key, season, kind, repo, owner, user_id, user_points, gizlet_points, event_id, day, created_at) VALUES ('github.com/test/already-awesome:awesome', 0, 'awesome', 'github.com/test/already-awesome', 'test', NULL, 0, 100, NULL, '2026-12-11', ?)`).run(now);
  db.prepare(`INSERT INTO collections (id, title, titles, layout, position) VALUES ('hero', 'Hero', '{}', 'hero', 0)`).run();
  db.prepare(`INSERT INTO collection_items (collection_id, repo, position) VALUES ('hero', 'github.com/test/from-collection', 0)`).run();

  // Apply 0055
  applyMigration(db, m0055);

  // Legacy tables are retained during this deploy so the running Worker never errors before rollout;
  // blog_featured is always preserved.
  const tables = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all().map((r) => String(r.name));
  assert.ok(tables.includes("collections"));
  assert.ok(tables.includes("collection_items"));
  assert.ok(tables.includes("blog_featured"));

  // Migrated rows got awesome mark, score +10, preserved scanned, and +100 Fame in season 0 (not future season 1).
  const overeaten = db.prepare(`SELECT marks, score, flame FROM gizlets WHERE repo = 'github.com/gizlet/overeaten'`).get() as { marks: string; score: number; flame: number };
  assert.equal(overeaten.marks, '["awesome"]');
  assert.equal(overeaten.score, 60);
  assert.equal(overeaten.flame, 223);
  const overeatenRecord = db.prepare(`SELECT season, gizlet_points FROM fame_records WHERE key = 'github.com/gizlet/overeaten:awesome'`).get() as { season: number; gizlet_points: number };
  assert.deepEqual({ ...overeatenRecord }, { season: 0, gizlet_points: 100 });

  const prince = db.prepare(`SELECT marks, score, flame FROM gizlets WHERE repo = 'github.com/li3g/little-prince'`).get() as { marks: string; score: number; flame: number };
  assert.equal(prince.marks, '["awesome","scanned"]');
  assert.equal(prince.score, 60);
  assert.equal(prince.flame, 219);

  const fromCol = db.prepare(`SELECT marks, score, flame FROM gizlets WHERE repo = 'github.com/test/from-collection'`).get() as { marks: string; score: number; flame: number };
  assert.equal(fromCol.marks, '["awesome"]');
  assert.equal(fromCol.score, 55);
  assert.equal(fromCol.flame, 160);

  // Already-awesome row was not double-scored
  const already = db.prepare(`SELECT marks, score FROM gizlets WHERE repo = 'github.com/test/already-awesome'`).get() as { marks: string; score: number };
  assert.equal(already.marks, '["awesome"]');
  assert.equal(already.score, 60);

  // Applying 0056 drops legacy collections/collection_items, preserves blog_featured,
  // and keeps the remove_gizlet trigger working without referencing collection_items.
  const m0056 = MIGRATIONS.find((f) => f.startsWith("0056_"));
  assert.ok(m0056, "0056 migration must exist");
  applyMigration(db, m0056);

  const tablesAfter = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all().map((r) => String(r.name));
  assert.ok(!tablesAfter.includes("collections"), "collections should be dropped");
  assert.ok(!tablesAfter.includes("collection_items"), "collection_items should be dropped");
  assert.ok(tablesAfter.includes("blog_featured"), "blog_featured must remain intact");

  // Trigger remove_gizlet fires cleanly on INSERT INTO deleted_gizlets
  db.prepare(`INSERT INTO deleted_gizlets (repo, purged_at) VALUES ('github.com/test/from-collection', ?)`).run(now);
  assert.equal(
    db.prepare(`SELECT count(*) AS n FROM gizlets WHERE repo = 'github.com/test/from-collection'`).get()?.n,
    0,
  );
  assert.equal(
    db.prepare(`SELECT count(*) AS n FROM marks WHERE repo = 'github.com/test/from-collection'`).get()?.n,
    0,
  );

  // Applying 0058 removes all awesome marks, strips "awesome" from gizlets.marks (preserving "scanned"),
  // rebalances score (ratings +5 for unrated, awesome -10), and preserves historical fame_records.
  const m0058 = MIGRATIONS.find((f) => f.startsWith("0058_"));
  assert.ok(m0058, "0058 migration must exist");
  insertGizlet(db, { repo: "github.com/test/plain", name: "Plain", flame: 50, score: 35, marks: [], createdAt: now, updatedAt: now });
  applyMigration(db, m0058);

  assert.equal(db.prepare(`SELECT count(*) AS n FROM marks WHERE mark = 'awesome'`).get()?.n, 0);
  const ovAfter = db.prepare(`SELECT marks, score, flame FROM gizlets WHERE repo = 'github.com/gizlet/overeaten'`).get() as { marks: string; score: number; flame: number };
  assert.equal(ovAfter.marks, "[]");
  assert.equal(ovAfter.score, 55); // 60 + 5 (unrated ratings weight) - 10 (awesome removed)
  assert.equal(ovAfter.flame, 223); // Historical Fame preserved
  const prAfter = db.prepare(`SELECT marks, score FROM gizlets WHERE repo = 'github.com/li3g/little-prince'`).get() as { marks: string; score: number };
  assert.equal(prAfter.marks, '["scanned"]');
  assert.equal(prAfter.score, 55);
  const plainAfter = db.prepare(`SELECT marks, score FROM gizlets WHERE repo = 'github.com/test/plain'`).get() as { marks: string; score: number };
  assert.equal(plainAfter.marks, "[]");
  assert.equal(plainAfter.score, 40); // 35 + 5 (unrated ratings weight)
  const keptRecord = db.prepare(`SELECT gizlet_points FROM fame_records WHERE key = 'github.com/gizlet/overeaten:awesome'`).get() as { gizlet_points: number } | undefined;
  assert.equal(keptRecord?.gizlet_points, 100);
  db.close();
});
