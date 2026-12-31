import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { featured, listGizlets } from "../../src/db.ts";
import type { Env } from "../../src/env.ts";
import { createTestPg, testEnv } from "./pg-test.ts";

const GNU = "aarch64-unknown-linux-gnu";
const MUSL = "aarch64-unknown-linux-musl";
const DAY = 86_400_000;

function env(pool: Pool): Env {
  return testEnv(pool, { QUALITY_RANK: "1" }) as unknown as Env;
}

async function seedCatalog(pool: Pool, repo: string) {
  const now = new Date(Date.now() - 30 * DAY);
  await pool.query(
    `INSERT INTO gizlets (
       repo, owner, name_repo, app_id, name, kind, category, latest_tag, stable_tag, version,
       visibility, visibility_locked, publish, awesome, marks, score, flame, fame_base, created_at, updated_at, checked_at
     ) VALUES ($1, 'test', 'rank-cache', 'io.test.rank-cache', 'Rank cache', 'app', 'game', 'v1', 'v1', '1.0.0',
       'listed', true, true, true, '{}', 0, 100, 100, $2, $2, $2)`,
    [repo, now],
  );
  await pool.query(
    `INSERT INTO releases (repo, tag, version, status, warnings, spec_json, mirrored, published_at, updated_at)
     VALUES ($1, 'v1', '1.0.0', 'ready', '[]'::jsonb, '{}'::jsonb, true, $2, $2)`,
    [repo, now],
  );
  await pool.query(
    `INSERT INTO packages (repo, tag, file, target, tier, split, entry, size, sha256, object, revision)
     VALUES ($1, 'v1', 'gnu.gzl', $2, 'lite', 2, 'bin/app', 1, $3, 'object', 1),
            ($1, 'v1', 'musl.gzl', $4, 'lite', 2, 'bin/app', 1, $5, 'object', 1)`,
    [repo, GNU, "g".repeat(64), MUSL, "m".repeat(64)],
  );
}

async function score(pool: Pool, repo: string, file: string, target: string, sha256: string, points: number, tag = "v1", revision = 1) {
  const id = `${repo.split("/").at(-1)}-${tag}-${file}-${target}`;
  await pool.query(
    `INSERT INTO gizlet_review_jobs (id, repo, tag, revision, file, target, tier, sha256, source, status, finished_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'lite', $7, 'auto', 'complete', now())`,
    [id, repo, tag, revision, file, target, sha256],
  );
  await pool.query(
    `INSERT INTO gizlet_reviews (job_id, score, grade, summary, findings)
     VALUES ($1, $2, 'C', 'test', '[]'::jsonb)`,
    [id, points],
  );
}

test("indexed quality profiles stay fresh for web, OS compat, GNU, and featured paths", async () => {
  const db = await createTestPg();
  try {
    const repo = "github.com/test/rank-cache";
    await seedCatalog(db.pool, repo);
    await score(db.pool, repo, "gnu.gzl", GNU, "g".repeat(64), 20);
    await score(db.pool, repo, "musl.gzl", MUSL, "m".repeat(64), 95);

    const cache = await db.pool.query<{
      mode: string;
      selected_file: string | null;
      selected_target: string | null;
      score: number | null;
      factor: number;
      pending: boolean;
    }>(
      `SELECT mode, selected_file, selected_target, score, factor, pending
         FROM gizlet_quality_rank WHERE repo = $1 ORDER BY mode`,
      [repo],
    );
    assert.deepEqual(cache.rows.map((row) => row.mode), [
      "os-dev-gnu-lite2", "os-dev-gnu-musl-lite2", "os-stable-gnu-lite2", "os-stable-gnu-musl-lite2", "web-dev", "web-stable",
    ]);
    for (const row of cache.rows) {
      // firefly 20 only -> round(20*0.2 + 50*0.4 + 50*0.4) = 44 -> factor 0.72
      assert.equal(row.selected_file, "gnu.gzl");
      assert.equal(row.selected_target, GNU);
      assert.equal(row.score, 44);
      assert.equal(row.factor, 0.72);
      assert.equal(row.pending, false);
    }

    const e = env(db.pool);
    const os = await listGizlets(e, {
      scope: "device", channel: "dev", target: GNU, compat: MUSL, tier: "lite", maxSplit: 2,
      sort: "default", limit: 10, offset: 0,
    });
    assert.equal(os.find((row) => row.repo === repo)?.quality_score, 44);
    assert.equal(os.find((row) => row.repo === repo)?.effective_rank_score, cache.rows[1]!.factor * os.find((row) => row.repo === repo)!.rank_score!);

    const web = await listGizlets(e, { scope: "web", channel: "stable", sort: "default", limit: 10, offset: 0 });
    assert.equal(web.find((row) => row.repo === repo)?.quality_score, 44);
    const exploreGallery = await listGizlets(e, { scope: "device", channel: "dev", awesome: true, sort: "default", limit: 10, offset: 0 });
    assert.equal(exploreGallery.find((row) => row.repo === repo)?.quality_score, 44);

    const featuredUnqualified = await featured(e, {}, "dev");
    const featuredCard = featuredUnqualified.sections.flatMap((section) => section.gizlets).find((row) => row.repo === repo);
    assert.equal(featuredCard?.quality?.score, 44);

    const v2 = new Date(Date.now() - 5 * DAY);
    await db.pool.query(
      `INSERT INTO releases (repo, tag, version, status, warnings, spec_json, mirrored, published_at, updated_at)
       VALUES ($1, 'v2', '2.0.0', 'ready', '[]'::jsonb, '{}'::jsonb, true, $2, $2)`,
      [repo, v2],
    );
    await db.pool.query(
      `INSERT INTO packages (repo, tag, file, target, tier, split, entry, size, sha256, object, revision)
       VALUES ($1, 'v2', 'gnu-v2.gzl', $2, 'lite', 2, 'bin/app', 1, $3, 'object', 1)`,
      [repo, GNU, "2".repeat(64)],
    );
    await db.pool.query("UPDATE gizlets SET latest_tag = 'v2', version = '2.0.0' WHERE repo = $1", [repo]);

    const pending = (await db.pool.query<{
      selected_tag: string | null;
      selected_file: string | null;
      score: number | null;
      factor: number;
      pending: boolean;
    }>(
      `SELECT selected_tag, selected_file, score, factor, pending
         FROM gizlet_quality_rank WHERE repo = $1 AND mode = 'os-dev-gnu-musl-lite2'`,
      [repo],
    )).rows[0]!;
    assert.deepEqual(pending, { selected_tag: "v2", selected_file: "gnu-v2.gzl", score: null, factor: 0.72, pending: true });

    await score(db.pool, repo, "gnu-v2.gzl", GNU, "2".repeat(64), 80, "v2");
    const complete = (await db.pool.query<{ score: number; factor: number; pending: boolean; effective_rank_score: number }>(
      `SELECT score, factor, pending, effective_rank_score
         FROM gizlet_quality_rank WHERE repo = $1 AND mode = 'os-dev-gnu-musl-lite2'`,
      [repo],
    )).rows[0]!;
    // firefly 80 only -> round(80*0.2 + 50*0.4 + 50*0.4) = 56 -> factor 0.78
    assert.equal(complete.score, 56);
    assert.equal(complete.factor, 0.78);
    assert.equal(complete.pending, false);
    assert.equal(complete.effective_rank_score, complete.factor * (await db.pool.query<{ rank_score: number }>("SELECT rank_score FROM gizlets WHERE repo = $1", [repo])).rows[0]!.rank_score);

    await db.pool.query("UPDATE gizlets SET rank_score = 123 WHERE repo = $1", [repo]);
    const copied = (await db.pool.query<{ rank_score: number; effective_rank_score: number }>(
      `SELECT rank_score, effective_rank_score FROM gizlet_quality_rank WHERE repo = $1 AND mode = 'os-dev-gnu-musl-lite2'`,
      [repo],
    )).rows[0]!;
    assert.equal(copied.rank_score, 123);
    assert.ok(Math.abs(copied.effective_rank_score - 123 * 0.78) < 1e-9);
  } finally {
    await db.close();
  }
});
