// Postgres scaling guarantees: keyset cursor pagination, advisory-locked comment rate limits,
// 16-shard hot download counters + flush/rescore, mv_explore_facets refresh & parity, and
// mv_fame_leaderboard refresh & parity.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Pool } from "pg";
import { publishedPost } from "../../src/blog.ts";
import { addComment, deleteComment } from "../../src/community.ts";
import { fameLeaderboard } from "../../src/contributors.ts";
import { claimLink } from "../../src/links.ts";
import {
  encodeListCursor,
  exploreFacets,
  exploreTotal,
  getGizlet,
  gizletDetail,
  listGizlets,
  parseCursorOffset,
  type ListSort,
} from "../../src/db.ts";
import type { Env } from "../../src/env.ts";
import { flushDownloadsAndRankings } from "../../src/maintenance.ts";
import { markExploreFacetsDirty, refreshFameLeaderboardView, refreshMaterializedViewsIfDirty } from "../../src/pg.ts";
import { rescore } from "../../src/score.ts";
import { createTestPg, seedUser, testEnv } from "./pg-test.ts";

const DAY = 86_400_000;

async function seedCatalogGizlet(
  pool: Pool,
  opts: {
    repo: string;
    name?: string;
    kind?: "app" | "service" | "runtime";
    category?: string;
    platform?: string | null;
    tags?: string[];
    visibility?: "listed" | "published" | "unpublished" | "blocked";
    publish?: boolean;
    flame?: number;
    downloads?: number;
    likes?: number;
    comments?: number;
    createdAt: number;
    updatedAt: number;
  },
) {
  const [, owner, nameRepo] = opts.repo.split("/");
  await pool.query(
    `INSERT INTO gizlets (
       repo, owner, name_repo, app_id, name, kind, category, platform, tags,
       latest_tag, stable_tag, version, visibility, publish,
       flame, fame_base, downloads, like_count, comment_count,
       created_at, updated_at, checked_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9::text[],
       'v1.0.0', 'v1.0.0', '1.0.0', $10, $11,
       $12, $12, $13, $14, $15,
       $16, $17, $17
     )`,
    [
      opts.repo,
      owner!,
      nameRepo!,
      `dev.${owner}.${nameRepo}`,
      opts.name ?? nameRepo!,
      opts.kind ?? "app",
      opts.category ?? "game",
      opts.platform ?? null,
      opts.tags ?? [],
      opts.visibility ?? "listed",
      opts.publish ?? true,
      opts.flame ?? 0,
      opts.downloads ?? 0,
      opts.likes ?? 0,
      opts.comments ?? 0,
      new Date(opts.createdAt),
      new Date(opts.updatedAt),
    ],
  );
  await pool.query(
    `INSERT INTO releases (repo, tag, version, status, warnings, spec_json, published_at, updated_at)
     VALUES ($1, 'v1.0.0', '1.0.0', 'ready', '[]'::jsonb, '{}'::jsonb, $2, $2)`,
    [opts.repo, new Date(opts.updatedAt)],
  );
}

test("opaque base64url keyset cursor paginates default, updated, downloads, likes without duplicates or skips, plus legacy numeric cursor fallback", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    const env = testEnv(pool) as unknown as Env;
    const base = 1_800_000_000_000;

    // 11 gizlets with deliberate ties on flame/rank_score, updated_at, downloads, and like_count/comment_count.
    const specs = [
      { slug: "g01", flame: 200, dl: 500, likes: 10, comments: 5, c: base - 2 * DAY, u: base - 1 * DAY },
      { slug: "g02", flame: 200, dl: 500, likes: 10, comments: 5, c: base - 2 * DAY, u: base - 1 * DAY }, // exact tie with g01 -> repo ASC breaks it
      { slug: "g03", flame: 200, dl: 500, likes: 10, comments: 2, c: base - 2 * DAY, u: base - 2 * DAY },
      { slug: "g04", flame: 150, dl: 300, likes: 10, comments: 2, c: base - 5 * DAY, u: base - 1 * DAY },
      { slug: "g05", flame: 150, dl: 300, likes: 8, comments: 9, c: base - 5 * DAY, u: base - 3 * DAY },
      { slug: "g06", flame: 90, dl: 300, likes: 8, comments: 1, c: base - 1 * DAY, u: base - 1 * DAY },
      { slug: "g07", flame: 90, dl: 100, likes: 8, comments: 1, c: base - 1 * DAY, u: base - 1 * DAY },
      { slug: "g08", flame: 40, dl: 50, likes: 3, comments: 0, c: base - 10 * DAY, u: base - 4 * DAY },
      { slug: "g09", flame: 40, dl: 50, likes: 3, comments: 0, c: base - 10 * DAY, u: base - 4 * DAY },
      { slug: "g10", flame: 10, dl: 0, likes: 0, comments: 0, c: base - 20 * DAY, u: base - 5 * DAY },
      { slug: "g11", flame: 0, dl: 0, likes: 0, comments: 0, c: base - 30 * DAY, u: base - 6 * DAY },
    ];
    for (const s of specs) {
      await seedCatalogGizlet(pool, {
        repo: `github.com/org/${s.slug}`,
        flame: s.flame,
        downloads: s.dl,
        likes: s.likes,
        comments: s.comments,
        createdAt: s.c,
        updatedAt: s.u,
      });
    }
    // Align rank_score to a single reference timestamp so tied items truly tie in rank_score.
    await pool.query("UPDATE gizlets SET rank_score = gizlet_rank_score(flame, created_at, updated_at, $1)", [new Date(base)]);

    for (const sort of ["default", "updated", "downloads", "likes", "fame", "comments"] as const satisfies readonly ListSort[]) {
      const full = (await listGizlets(env, { scope: "web", sort, limit: 50 })).map((r) => r.repo);
      assert.equal(full.length, 11, sort);

      const walked: string[] = [];
      let cursor: string | undefined;
      let offset = 0;
      for (let guard = 0; guard < 10; guard++) {
        const page = await listGizlets(env, { scope: "web", sort, limit: 3, cursor });
        if (!page.length) break;
        walked.push(...page.map((r) => r.repo));
        offset += page.length;
        cursor = encodeListCursor(sort, page[page.length - 1]!, offset);
        assert.equal(/^\d+$/.test(cursor), false, `${sort} cursor must be opaque base64url`);
        if (page.length < 3) break;
      }
      assert.deepEqual(walked, full, `keyset walk mismatch for sort=${sort}`);
    }

    // Legacy numeric cursor fallback & bounds clamping.
    const fullDefault = (await listGizlets(env, { scope: "web", sort: "default", limit: 50 })).map((r) => r.repo);
    const legacyPage2 = (await listGizlets(env, { scope: "web", sort: "default", limit: 3, cursor: "3" })).map((r) => r.repo);
    assert.deepEqual(legacyPage2, fullDefault.slice(3, 6));
    assert.equal(parseCursorOffset("3"), 3);
    assert.equal(parseCursorOffset("99999"), 2000);
    assert.equal(parseCursorOffset("not-a-number"), 0);

    // Mismatched-sort or malformed opaque cursor falls back cleanly to start of list.
    const firstPage = await listGizlets(env, { scope: "web", sort: "updated", limit: 3 });
    const updatedCursor = encodeListCursor("updated", firstPage[2]!, 3);
    const mismatched = (await listGizlets(env, { scope: "web", sort: "downloads", limit: 3, cursor: updatedCursor })).map((r) => r.repo);
    const downloadsFirst = (await listGizlets(env, { scope: "web", sort: "downloads", limit: 3 })).map((r) => r.repo);
    assert.deepEqual(mismatched, downloadsFirst);
  } finally {
    await db.close();
  }
});

test("atomic pg_advisory_xact_lock comment rate-limiting blocks concurrent burst overflow", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    await seedUser(pool, "commenter");
    await seedCatalogGizlet(pool, {
      repo: "github.com/org/chatty",
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
    const env = testEnv(pool) as unknown as Env;

    // BURST.max is 8 comments per 10 minutes; launch 14 concurrent posts from the same user.
    const results = await Promise.all(
      Array.from({ length: 14 }, (_, i) =>
        addComment(env, {
          repo: "github.com/org/chatty",
          userId: "commenter",
          name: "Commenter",
          image: null,
          github: null,
          developer: false,
          body: `Concurrent comment #${i}`,
          parentId: null,
        }),
      ),
    );
    const ok = results.filter((r) => "comment" in r);
    const limited = results.filter((r) => "problem" in r && r.problem === "rate_limited");
    assert.equal(ok.length, 8, "at most BURST.max (8) concurrent comments may succeed");
    assert.equal(limited.length, 6, "remaining 6 concurrent comments must be rate_limited");

    const row = (await getGizlet(env, "github.com/org/chatty"))!;
    assert.equal(row.comment_count, 8);

    // Deleting a comment atomically decrements comment_count without underflow.
    const firstId = ok[0]!.comment.id;
    assert.ok(await deleteComment(env, firstId, "commenter"));
    assert.equal((await getGizlet(env, "github.com/org/chatty"))!.comment_count, 7);
  } finally {
    await db.close();
  }
});

test("16-shard download_counters sum live in gizletDetail/rescore and flush atomically via flushDownloadsAndRankings", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    const repo = "github.com/org/popular";
    const now = Date.now();
    await seedCatalogGizlet(pool, {
      repo,
      downloads: 100,
      flame: 50,
      createdAt: now - 10 * DAY,
      updatedAt: now - 5 * DAY,
    });
    const env = testEnv(pool) as unknown as Env;

    // Record 48 concurrent downloads spread across all 16 shards (0..15, 3 each).
    await Promise.all(
      Array.from({ length: 48 }, (_, i) =>
        pool.query(
          `INSERT INTO download_counters (repo, shard, delta) VALUES ($1, $2, 1)
           ON CONFLICT (repo, shard) DO UPDATE SET delta = download_counters.delta + 1`,
          [repo, i % 16],
        ),
      ),
    );

    const shardRows = Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM download_counters WHERE repo = $1", [repo])).rows[0]!.n);
    assert.equal(shardRows, 16);

    // Before flush: gizlets.downloads still holds 100, while gizletDetail adds live shard sum (148).
    const beforeRow = (await getGizlet(env, repo))!;
    assert.equal(beforeRow.downloads, 100);
    const detailBefore = await gizletDetail(env, beforeRow);
    assert.equal(detailBefore.downloads, 148);

    // rescore() also accounts for live un-flushed download_counters.
    await rescore(env, repo);
    const scoreBeforeFlush = (await getGizlet(env, repo))!.score;
    assert.ok(scoreBeforeFlush > 40, `expected download points in score, got ${scoreBeforeFlush}`);

    // flushDownloadsAndRankings atomically drains download_counters into gizlets.downloads and refreshes rank_score.
    await flushDownloadsAndRankings(env, true);
    const remainingShards = Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM download_counters WHERE repo = $1", [repo])).rows[0]!.n);
    assert.equal(remainingShards, 0);
    const afterRow = (await getGizlet(env, repo))!;
    assert.equal(afterRow.downloads, 148);
    const detailAfter = await gizletDetail(env, afterRow);
    assert.equal(detailAfter.downloads, 148);

    // Rescoring after flush produces the exact same score (no double counting).
    await rescore(env, repo);
    assert.equal((await getGizlet(env, repo))!.score, scoreBeforeFlush);
  } finally {
    await db.close();
  }
});

test("mv_explore_facets watermark refresh matches live exploreTotal and exploreFacets", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    const now = Date.now();
    await seedCatalogGizlet(pool, { repo: "github.com/org/g1", category: "game", platform: "native", tags: ["arcade", "roguelike", "dungeon"], visibility: "listed", createdAt: now, updatedAt: now });
    await seedCatalogGizlet(pool, { repo: "github.com/org/g2", category: "game", platform: "nes", tags: ["puzzle"], visibility: "published", createdAt: now, updatedAt: now });
    await seedCatalogGizlet(pool, { repo: "github.com/org/a1", category: "app", platform: null, tags: ["utility"], visibility: "listed", createdAt: now, updatedAt: now });
    await seedCatalogGizlet(pool, { repo: "github.com/org/a2", category: "learning", platform: "native", tags: ["utility"], visibility: "listed", createdAt: now, updatedAt: now });
    await seedCatalogGizlet(pool, { repo: "github.com/org/s1", kind: "service", category: "app", tags: ["network"], visibility: "listed", createdAt: now, updatedAt: now });
    await seedCatalogGizlet(pool, { repo: "github.com/org/rt1", kind: "runtime", visibility: "listed", createdAt: now, updatedAt: now });
    await seedCatalogGizlet(pool, { repo: "github.com/org/hidden", visibility: "listed", publish: false, createdAt: now, updatedAt: now });

    const prodEnv = testEnv(pool, { DEV_HOST_OVERRIDE: "0" }) as unknown as Env;
    const devEnv = testEnv(pool, { DEV_HOST_OVERRIDE: "1" }) as unknown as Env;

    // Mark dirty in prod mode (does not synchronously refresh) then run watermark-gated cron refresh.
    await markExploreFacetsDirty(prodEnv);
    const beforeRefresh = (
      await pool.query<{ updated_at: Date }>("SELECT updated_at FROM system_state WHERE key = 'explore_facets_refreshed'")
    ).rows[0]!.updated_at.getTime();
    assert.equal(beforeRefresh, 0);

    await refreshMaterializedViewsIfDirty(prodEnv);
    const afterRefresh = (
      await pool.query<{ updated_at: Date }>("SELECT updated_at FROM system_state WHERE key = 'explore_facets_refreshed'")
    ).rows[0]!.updated_at.getTime();
    assert.ok(afterRefresh > 0);

    // Calling refresh again when clean is a no-op (watermark does not advance).
    await new Promise((r) => setTimeout(r, 15));
    await refreshMaterializedViewsIfDirty(prodEnv);
    const afterSecond = (
      await pool.query<{ updated_at: Date }>("SELECT updated_at FROM system_state WHERE key = 'explore_facets_refreshed'")
    ).rows[0]!.updated_at.getTime();
    assert.equal(afterSecond, afterRefresh);

    // MV-backed prod path matches live SQL dev path identically.
    assert.equal(await exploreTotal(prodEnv), 5);
    assert.equal(await exploreTotal(prodEnv), await exploreTotal(devEnv));

    const sortKey = (b: { kind: string; category: string; platform: string; tag: string }) =>
      `${b.kind}|${b.category}|${b.platform}|${b.tag}`;
    const mvFacets = (await exploreFacets(prodEnv, {})).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    const liveFacets = (await exploreFacets(devEnv, {})).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    assert.deepEqual(mvFacets, liveFacets);
    // Legacy synonymous tags ('roguelike', 'dungeon') on one gizlet must count once under 'rpg'.
    const rpgBucket = mvFacets.find((b) => b.kind === "app" && b.category === "game" && b.platform === "native" && b.tag === "rpg");
    assert.equal(rpgBucket?.total_count, 1);
    assert.equal(rpgBucket?.listed_count, 1);

    // Search query `q` bypasses MV and filters via search_text in both prod and dev modes.
    const searched = await exploreFacets(prodEnv, { q: "g2" });
    assert.equal(searched.filter((b) => b.tag === "").reduce((s, b) => s + b.total_count, 0), 1);
  } finally {
    await db.close();
  }
});

test("mv_fame_leaderboard refresh matches live fameLeaderboard across season and total scopes", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    const now = Date.now();
    await seedUser(pool, { id: "u-dev", name: "Alice Dev", handle: "alice-dev", githubLogin: "alice-dev", githubId: "101", createdAt: 10 });
    await seedUser(pool, { id: "u-host", name: "Bob Host", handle: "bob-host", createdAt: 20 });
    await seedUser(pool, { id: "u-fan", name: "Carol Fan", handle: "carol-fan", createdAt: 30 });
    await seedUser(pool, { id: "u-nohandle", name: "Hidden", handle: null, createdAt: 5 });

    await seedCatalogGizlet(pool, { repo: "github.com/alice-dev/game", visibility: "listed", createdAt: now, updatedAt: now });
    await seedCatalogGizlet(pool, { repo: "gizlet.io/bob-host/app", visibility: "listed", createdAt: now, updatedAt: now });
    await pool.query(
      `INSERT INTO hosted_gizlets (repo, owner_user_id, owner, slug, app_id, name, repository_id, version, created_at)
       VALUES ('gizlet.io/bob-host/app', 'u-host', 'bob-host', 'app', 'io.gizlet.app', 'App', 1000001, '1.0.0', now())`,
    );

    await db.pglite.exec(`
      INSERT INTO fame_records (key, season, kind, repo, owner, user_id, user_points, gizlet_points, day, created_at) VALUES
        ('r1', 0, 'list', 'github.com/alice-dev/game', 'alice-dev', NULL, 0, 50, '2026-12-18', now()),
        ('r2', 0, 'like', 'github.com/alice-dev/game', 'alice-dev', 'u-fan', 1, 5, '2026-12-18', now()),
        ('r3', 0, 'list', 'gizlet.io/bob-host/app', 'bob-host', NULL, 0, 50, '2026-12-18', now()),
        ('r4', 0, 'like', 'gizlet.io/bob-host/app', 'bob-host', 'u-nohandle', 999, 5, '2026-12-18', now()),
        ('r5', 0, 'comment', 'github.com/alice-dev/game', 'alice-dev', 'u-fan', 2, 10, '2026-12-18', now());
    `);

    const prodEnv = testEnv(pool, { DEV_HOST_OVERRIDE: "0" }) as unknown as Env;
    const devEnv = testEnv(pool, { DEV_HOST_OVERRIDE: "1" }) as unknown as Env;

    await refreshFameLeaderboardView(prodEnv);
    const refreshed = (
      await pool.query<{ updated_at: Date }>("SELECT updated_at FROM system_state WHERE key = 'fame_leaderboard_refreshed'")
    ).rows[0]!.updated_at.getTime();
    assert.ok(refreshed > 0);

    for (const scope of ["season", "total"] as const) {
      const mvBoard = await fameLeaderboard(prodEnv, pool, scope);
      const liveBoard = await fameLeaderboard(devEnv, pool, scope);
      assert.deepEqual(mvBoard, liveBoard, `mv_fame_leaderboard mismatch for scope=${scope}`);
      assert.deepEqual(
        mvBoard.users.map(({ rank, handle, fame, gizlets, verified }) => ({ rank, handle, fame, gizlets, verified })),
        [
          { rank: 1, handle: "alice-dev", fame: 65, gizlets: 1, verified: true },
          { rank: 2, handle: "bob-host", fame: 55, gizlets: 1, verified: false },
          { rank: 3, handle: "carol-fan", fame: 3, gizlets: 0, verified: false },
        ],
      );
    }
  } finally {
    await db.close();
  }
});

test("seeded blog posts populate published source-locale copy and concurrent link claims serialize per gizlet", async () => {
  const db = await createTestPg();
  try {
    const env = testEnv(db.pool) as unknown as Env;
    const enPost = await publishedPost(env, "earn-fame", "en");
    assert.ok(enPost && enPost.title.length > 0 && enPost.body.length > 0, "expected non-empty source-locale en post");
    const zhPost = await publishedPost(env, "flash-gizlet-os-r36s", "zh-CN");
    assert.ok(zhPost && zhPost.title.length > 0 && zhPost.body.length > 0, "expected non-empty source-locale zh-CN post");

    await seedUser(db.pool, "u1");
    await seedCatalogGizlet(db.pool, { repo: "github.com/org/link-race", visibility: "listed", createdAt: Date.now(), updatedAt: Date.now() });
    const g = { repo: "github.com/org/link-race", repository_id: 9001 };
    const [r1, r2] = await Promise.all([
      claimLink(env, g, "alpha-link", "u1"),
      claimLink(env, g, "beta-link", "u1"),
    ]);
    assert.equal(r1.ok, true);
    assert.equal(r2.ok, true);
    const active = (
      await db.pool.query<{ id: string }>("SELECT id FROM links WHERE expires_at IS NULL AND repo = $1", [g.repo])
    ).rows;
    assert.equal(active.length, 1, "expected exactly one active short link after concurrent claims");
  } finally {
    await db.close();
  }
});
