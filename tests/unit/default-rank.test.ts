import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { DEFAULT_RANK_WEIGHTS, defaultScore, featured, listGizlets, summary } from "../../src/db.ts";
import type { Env } from "../../src/env.ts";
import { createTestPg, testEnv } from "./pg-test.ts";

const DAY = 86_400_000;

function makeEnv(pool: Pool): Env {
  return testEnv(pool) as unknown as Env;
}

async function insertGizlet(
  pool: Pool,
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
  const createdTs = new Date(createdAt);
  const updatedTs = new Date(updatedAt);
  await pool.query(
    `INSERT INTO gizlets (
       repo, owner, name_repo, app_id, name, kind, category, latest_tag, stable_tag, version,
       visibility, visibility_locked, publish, marks, score, flame, fame_base, created_at, updated_at, checked_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'v1.0.0', 'v1.0.0', '1.0.0', $8, true, true, $9::text[], $10, $11, $11, $12, $13, $13)`,
    [
      repo,
      owner!,
      nameRepo!,
      `io.test.${nameRepo}`,
      name,
      kind,
      category,
      visibility,
      marks,
      score,
      flame,
      createdTs,
      updatedTs,
    ],
  );
  await pool.query(
    `INSERT INTO releases (repo, tag, version, status, warnings, spec_json, published_at, updated_at)
     VALUES ($1, 'v1.0.0', '1.0.0', 'ready', '[]'::jsonb, '{"id":"x","name":"x","version":"1.0.0","packages":[]}'::jsonb, $2, $2)`,
    [repo, updatedTs],
  );
  for (const mark of marks) {
    await pool.query(`INSERT INTO marks (repo, mark, created_at) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [repo, mark, updatedTs]);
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
  const db = await createTestPg();
  try {
    const now = Date.now();
    const env = makeEnv(db.pool);

    // Old modest-Fame app (flame=85, 40d old): ~29.8 + 4.5 + 0.6 = 34.9
    await insertGizlet(db.pool, { repo: "github.com/test/old-mid", name: "Old Mid", flame: 85, createdAt: now - 40 * DAY, updatedAt: now - 40 * DAY });
    // Brand-new listed app (flame=50, 0d old): 20.0 + 30.0 + 8.0 = 58.0
    await insertGizlet(db.pool, { repo: "github.com/test/brand-new", name: "Brand New", flame: 50, createdAt: now, updatedAt: now });
    // Old high-Fame classic (flame=500, 40d old): 71.4 + 4.5 + 0.6 = 76.5
    await insertGizlet(db.pool, { repo: "github.com/test/classic", name: "Classic", flame: 500, createdAt: now - 40 * DAY, updatedAt: now - 40 * DAY });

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
  } finally {
    await db.close();
  }
});

test("featured() ranks listed gizlets directly by default order and listGizlets treats mark=awesome as a compatible no-op", async () => {
  const db = await createTestPg();
  try {
    const now = Date.now();
    const env = makeEnv(db.pool);

    await insertGizlet(db.pool, { repo: "github.com/test/regular-old", name: "Regular Old", flame: 80, createdAt: now - 30 * DAY, updatedAt: now - 30 * DAY });
    await insertGizlet(db.pool, { repo: "github.com/test/regular-new", name: "Regular New", flame: 50, createdAt: now, updatedAt: now });
    await insertGizlet(db.pool, { repo: "github.com/test/classic", name: "Classic", flame: 500, createdAt: now - 45 * DAY, updatedAt: now - 45 * DAY });
    await insertGizlet(db.pool, {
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
  } finally {
    await db.close();
  }
});

test("featured() queries games and apps separately so high-Fame games never starve the apps section", async () => {
  const db = await createTestPg();
  try {
    const now = Date.now();
    const env = makeEnv(db.pool);

    for (let i = 0; i < 52; i++) {
      await insertGizlet(db.pool, {
        repo: `github.com/test/game-${String(i).padStart(2, "0")}`,
        name: `Game ${i}`,
        category: "game",
        flame: 500 + i,
        createdAt: now - 5 * DAY,
        updatedAt: now - 5 * DAY,
      });
    }
    await insertGizlet(db.pool, {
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
  } finally {
    await db.close();
  }
});

test("Postgres schema matches defaultScore in gizlet_rank_score(), omits legacy collections tables, and cascades deleted_gizlets", async () => {
  const db = await createTestPg();
  try {
    const now = 1_800_000_000_000;
    const { rows: [scoreRow] } = await db.pool.query<{ s: number }>(
      "SELECT gizlet_rank_score($1::bigint, $2::timestamptz, $3::timestamptz, $4::timestamptz) AS s",
      [250, new Date(now - 7 * DAY), new Date(now - 3 * DAY), new Date(now)],
    );
    assert.ok(Math.abs(scoreRow!.s - defaultScore(250, now - 7 * DAY, now - 3 * DAY, now)) < 1e-9);

    const tables = (
      await db.pool.query<{ table_name: string }>(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
      )
    ).rows.map((r) => r.table_name);
    assert.ok(!tables.includes("collections"), "collections should not exist");
    assert.ok(!tables.includes("collection_items"), "collection_items should not exist");
    assert.ok(tables.includes("blog_featured"), "blog_featured must remain intact");

    // Trigger remove_gizlet_all fires cleanly on INSERT INTO deleted_gizlets and cascades marks.
    await insertGizlet(db.pool, {
      repo: "github.com/test/from-collection",
      name: "From Collection",
      flame: 60,
      score: 45,
      marks: ["scanned"],
      createdAt: now,
      updatedAt: now,
    });
    await db.pool.query("INSERT INTO deleted_gizlets (repo, purged_at) VALUES ('github.com/test/from-collection', $1)", [new Date(now)]);
    assert.equal(
      (await db.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM gizlets WHERE repo = 'github.com/test/from-collection'")).rows[0]!.n,
      0,
    );
    assert.equal(
      (await db.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM marks WHERE repo = 'github.com/test/from-collection'")).rows[0]!.n,
      0,
    );

    // Trigger also tombstones hosted_gizlets and clears github_repository_id when deleted directly.
    await db.pool.query(
      `INSERT INTO hosted_gizlets (repo, owner, slug, app_id, name, repository_id, version, github_repository_id, created_at)
       VALUES ('gizlet.io/test/zombie', 'test', 'zombie', 'io.test.zombie', 'Zombie', 900001, '0.1.0', 777001, $1)`,
      [new Date(now)],
    );
    await db.pool.query("INSERT INTO deleted_gizlets (repo, purged_at) VALUES ('gizlet.io/test/zombie', $1)", [new Date(now)]);
    const { rows: [hostedRow] } = await db.pool.query<{ deleted_at: Date | null; github_repository_id: number | null }>(
      "SELECT deleted_at, github_repository_id FROM hosted_gizlets WHERE repo = 'gizlet.io/test/zombie'",
    );
    assert.ok(hostedRow?.deleted_at !== null, "hosted_gizlets.deleted_at must be set on delete");
    assert.equal(hostedRow?.github_repository_id, null, "github_repository_id must be cleared on delete");
  } finally {
    await db.close();
  }
});
