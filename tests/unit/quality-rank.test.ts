import assert from "node:assert/strict";
import test from "node:test";
import type { Pool } from "pg";
import { encodeListCursor, listGizlets, qualityFactor, summary } from "../../src/db.ts";
import type { Env } from "../../src/env.ts";
import { createTestPg, testEnv } from "./pg-test.ts";

const TARGET = "aarch64-unknown-linux-gnu";
const DAY = 86_400_000;

function env(pool: Pool, quality = "1"): Env {
  return testEnv(pool, { QUALITY_RANK: quality }) as unknown as Env;
}

async function addItem(pool: Pool, repo: string, flame = 100) {
  const owner = repo.split("/")[1]!;
  const nameRepo = repo.split("/")[2]!;
  const now = new Date(Date.now() - 30 * DAY);
  await pool.query(
    `INSERT INTO gizlets (
       repo, owner, name_repo, app_id, name, kind, category, latest_tag, stable_tag, version,
       visibility, visibility_locked, publish, marks, score, flame, fame_base, created_at, updated_at, checked_at
     ) VALUES ($1, $2, $3, $4, $5, 'app', 'game', 'v1', 'v1', '1.0.0', 'listed', true, true, '{}', 0, $6, $6, $7, $7, $7)`,
    [repo, owner, nameRepo, `io.test.${nameRepo}`, nameRepo, flame, now],
  );
  await pool.query(
    `INSERT INTO releases (repo, tag, version, status, warnings, spec_json, mirrored, published_at, updated_at)
     VALUES ($1, 'v1', '1.0.0', 'ready', '[]'::jsonb, '{}'::jsonb, true, $2, $2)`,
    [repo, now],
  );
}

async function addPackage(pool: Pool, repo: string, file: string, target = TARGET, tier = "lite", sha = file.padEnd(64, "0")) {
  await pool.query(
    `INSERT INTO packages (repo, tag, file, target, tier, entry, size, sha256, object, revision)
     VALUES ($1, 'v1', $2, $3, $4, 'bin/app', 1, $5, 'object', 1)`,
    [repo, file, target, tier, sha],
  );
  return sha;
}

async function score(pool: Pool, repo: string, file: string, sha: string, points: number, tag = "v1", revision = 1, tier = "lite") {
  const job = `${repo.split("/").at(-1)}-${tag}-${revision}-${file}`;
  await pool.query(
    `INSERT INTO gizlet_review_jobs (id, repo, tag, revision, file, target, tier, sha256, source, status, finished_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'auto', 'complete', now())`,
    [job, repo, tag, revision, file, TARGET, tier, sha],
  );
  await pool.query(
    `INSERT INTO gizlet_reviews (job_id, score, grade, summary, findings)
     VALUES ($1, $2, 'C', 'test', '[]'::jsonb)`,
    [job, points],
  );
}

async function addReleasePackage(
  pool: Pool,
  repo: string,
  { tag, version, file, target = TARGET, tier = "lite", sha = file.padEnd(64, "0"), revision = 1, source = "github", publishedAt = new Date() }:
    { tag: string; version: string; file: string; target?: string; tier?: string; sha?: string; revision?: number; source?: string; publishedAt?: Date },
) {
  await pool.query(
    `INSERT INTO releases (repo, tag, version, status, warnings, spec_json, mirrored, published_at, updated_at, revision, source)
     VALUES ($1, $2, $3, 'ready', '[]'::jsonb, '{}'::jsonb, true, $4, $4, $5, $6)`,
    [repo, tag, version, publishedAt, revision, source],
  );
  await pool.query(
    `INSERT INTO packages (repo, tag, file, target, tier, entry, size, sha256, object, revision)
     VALUES ($1, $2, $3, $4, $5, 'bin/app', 1, $6, 'object', $7)`,
    [repo, tag, file, target, tier, sha, revision],
  );
  return sha;
}

test("qualityFactor keeps unrated packages neutral and clamps scores", () => {
  assert.equal(qualityFactor(null), 1);
  assert.equal(qualityFactor(undefined), 1);
  assert.equal(qualityFactor(0), 0.5);
  assert.equal(qualityFactor(70), 0.85);
  assert.equal(qualityFactor(100), 1);
  assert.equal(qualityFactor(200), 1);
});

test("quality sort uses the selected package and leaves selection and marks unchanged", async () => {
  const db = await createTestPg();
  try {
    await addItem(db.pool, "github.com/test/low");
    await addItem(db.pool, "github.com/test/high");
    const lowSha = await addPackage(db.pool, "github.com/test/low", "low-aarch64.gzl");
    const highSha = await addPackage(db.pool, "github.com/test/high", "high-aarch64.gzl");
    await score(db.pool, "github.com/test/low", "low-aarch64.gzl", lowSha, 20);
    await score(db.pool, "github.com/test/high", "high-aarch64.gzl", highSha, 90);

    const e = env(db.pool);
    // Default weighted_mean_fill_missing (0.2 / 0.4 / 0.4, missing_score = 50):
    // high: round(90*0.2 + 50*0.4 + 50*0.4) = 58 -> factor 0.5 + 0.5 * 58/100 = 0.79
    // low:  round(20*0.2 + 50*0.4 + 50*0.4) = 44 -> factor 0.5 + 0.5 * 44/100 = 0.72
    const quality = await listGizlets(e, { target: TARGET, tier: "lite", sort: "quality", limit: 10, offset: 0 });
    assert.deepEqual(quality.map((g) => g.repo), ["github.com/test/high", "github.com/test/low"]);
    assert.equal(quality[0]!.quality_score, 58);
    assert.equal(quality[0]!.quality_factor, 0.79);
    assert.equal(summary(e, quality[0]!).quality_factor, 0.79);
    const qualityCursor = encodeListCursor("quality", quality[0]!, 1);
    const qualityNext = await listGizlets(e, { target: TARGET, tier: "lite", sort: "quality", limit: 10, cursor: qualityCursor });
    assert.deepEqual(qualityNext.map((g) => g.repo), ["github.com/test/low"]);

    const disabledEnv = env(db.pool, "0");
    const disabled = await listGizlets(disabledEnv, { target: TARGET, tier: "lite", sort: "quality", limit: 10, offset: 0 });
    const ordinary = await listGizlets(disabledEnv, { target: TARGET, tier: "lite", sort: "default", limit: 10, offset: 0 });
    assert.deepEqual(disabled.map((g) => g.repo), ordinary.map((g) => g.repo));
    const disabledCursor = encodeListCursor("quality", disabled[0]!, 1);
    const disabledNext = await listGizlets(disabledEnv, { target: TARGET, tier: "lite", sort: "quality", limit: 10, cursor: disabledCursor });
    assert.deepEqual(disabledNext.map((g) => g.repo), ordinary.slice(1).map((g) => g.repo));
  } finally {
    await db.close();
  }
});

test("unqualified quality ranking prefers ARM64 Lite in the current release", async () => {
  const db = await createTestPg();
  try {
    await addItem(db.pool, "github.com/test/multi");
    const armSha = await addPackage(db.pool, "github.com/test/multi", "arm.gzl", TARGET, "lite", "a".repeat(64));
    const webSha = await addPackage(db.pool, "github.com/test/multi", "web.gzl", "wasm32-unknown-emscripten", "full", "b".repeat(64));
    await score(db.pool, "github.com/test/multi", "arm.gzl", armSha, 40);
    await score(db.pool, "github.com/test/multi", "web.gzl", webSha, 90);
    const rows = await listGizlets(env(db.pool), { sort: "default", limit: 10, offset: 0, scope: "web" });
    // arm (firefly 40 only): round(40*0.2 + 50*0.4 + 50*0.4) = 48 -> factor 0.74
    assert.equal(rows[0]!.quality_score, 48);
    assert.equal(rows[0]!.quality_factor, 0.74);
  } finally {
    await db.close();
  }
});

test("pending current packages retain the prior factor for the same channel target and tier", async () => {
  const db = await createTestPg();
  try {
    const repo = "github.com/test/pending";
    await addItem(db.pool, repo);
    const oldSha = await addPackage(db.pool, repo, "old.gzl");
    await score(db.pool, repo, "old.gzl", oldSha, 20);
    const next = new Date(Date.now() - 10 * DAY);
    await db.pool.query(
      `INSERT INTO releases (repo, tag, version, status, warnings, spec_json, mirrored, published_at, updated_at)
       VALUES ($1, 'v2', '2.0.0', 'ready', '[]'::jsonb, '{}'::jsonb, true, $2, $2)`,
      [repo, next],
    );
    await db.pool.query(
      `INSERT INTO packages (repo, tag, file, target, tier, entry, size, sha256, object, revision)
       VALUES ($1, 'v2', 'new.gzl', $2, 'lite', 'bin/app', 1, $3, 'object', 1)`,
      [repo, TARGET, "n".repeat(64)],
    );
    await db.pool.query("UPDATE gizlets SET latest_tag = 'v2', version = '2.0.0' WHERE repo = $1", [repo]);
    const rows = await listGizlets(env(db.pool), { scope: "web", sort: "default", limit: 10, offset: 0 });
    const current = rows.find((g) => g.repo === repo)!;
    // old (firefly 20 only): composite 44 -> factor 0.72
    assert.equal(current.quality_score, null);
    assert.equal(current.quality_factor, 0.72);
    assert.equal(current.quality_pending, true);
  } finally {
    await db.close();
  }
});

test("stable quality falls back through previous and eligible GitHub stable releases without using dev scores", async () => {
  const db = await createTestPg();
  try {
    const previousRepo = "github.com/test/stable-previous";
    await addItem(db.pool, previousRepo);
    const previousSha = await addPackage(db.pool, previousRepo, "previous.gzl");
    await score(db.pool, previousRepo, "previous.gzl", previousSha, 40);
    await addReleasePackage(db.pool, previousRepo, {
      tag: "v2", version: "2.0.0", file: "other.gzl", target: "x86_64-unknown-linux-gnu",
      publishedAt: new Date(Date.now() - 10 * DAY),
    });
    await db.pool.query(
      `UPDATE gizlets SET latest_tag = 'v2', stable_tag = 'v2', previous_stable_tag = 'v1', version = '2.0.0',
       install_matrix = ARRAY[$2]::text[] WHERE repo = $1`,
      [previousRepo, `s:${TARGET}:lite:0`],
    );
    const previousRows = await listGizlets(env(db.pool), {
      scope: "web", channel: "stable", target: TARGET, tier: "lite", sort: "default", limit: 10, offset: 0,
    });
    // firefly 40 only -> composite 48
    assert.equal(previousRows.find((g) => g.repo === previousRepo)!.quality_score, 48);

    const eligibleRepo = "github.com/test/stable-github";
    await addItem(db.pool, eligibleRepo);
    await addPackage(db.pool, eligibleRepo, "old-other.gzl", "x86_64-unknown-linux-gnu");
    await addReleasePackage(db.pool, eligibleRepo, {
      tag: "v2", version: "2.0.0", file: "stable-other.gzl", target: "x86_64-unknown-linux-gnu",
      publishedAt: new Date(Date.now() - 20 * DAY),
    });
    const genericSha = await addReleasePackage(db.pool, eligibleRepo, {
      tag: "v3", version: "3.0.0", file: "generic.gzl", publishedAt: new Date(Date.now() - 10 * DAY),
    });
    await score(db.pool, eligibleRepo, "generic.gzl", genericSha, 80, "v3");
    const devSha = await addReleasePackage(db.pool, eligibleRepo, {
      tag: "v4-dev.1", version: "4.0.0-dev.1", file: "dev.gzl", publishedAt: new Date(Date.now() - 5 * DAY),
    });
    await score(db.pool, eligibleRepo, "dev.gzl", devSha, 20, "v4-dev.1");
    await db.pool.query(
      `UPDATE gizlets SET latest_tag = 'v4-dev.1', stable_tag = 'v2', previous_stable_tag = 'v1', version = '4.0.0-dev.1',
       install_matrix = ARRAY[$2, $3]::text[] WHERE repo = $1`,
      [eligibleRepo, `s:${TARGET}:lite:0`, `d:${TARGET}:lite:0`],
    );
    const stableRows = await listGizlets(env(db.pool), {
      scope: "web", channel: "stable", target: TARGET, tier: "lite", sort: "default", limit: 10, offset: 0,
    });
    const stableCurrent = stableRows.find((g) => g.repo === eligibleRepo)!;
    // firefly 80 only -> round(80*0.2 + 50*0.4 + 50*0.4) = 56
    assert.equal(stableCurrent.quality_score, 56);
    const devRows = await listGizlets(env(db.pool), {
      scope: "web", channel: "dev", target: TARGET, tier: "lite", sort: "default", limit: 10, offset: 0,
    });
    // firefly 20 only -> composite 44
    assert.equal(devRows.find((g) => g.repo === eligibleRepo)!.quality_score, 44);
  } finally {
    await db.close();
  }
});

test("a promoted hosted prerelease with build metadata does not break stable ranking", async (t) => {
  const db = await createTestPg();
  t.after(() => db.close());
  const repo = "gizlet.io/test/promoted";
  await addItem(db.pool, repo);
  const tag = "v1.2.3-dev.17+build.4";
  const sha = await addReleasePackage(db.pool, repo, { tag, version: tag.slice(1), file: "promoted.gzl", source: "uploaded" });
  await score(db.pool, repo, "promoted.gzl", sha, 70, tag);
  await db.pool.query("UPDATE gizlets SET latest_tag = $2, stable_tag = $2, previous_stable_tag = 'v1' WHERE repo = $1", [repo, tag]);
  const rows = await listGizlets(env(db.pool), { channel: "stable", target: TARGET, tier: "lite", sort: "default", limit: 10, offset: 0 });
  // firefly 70 only -> round(70*0.2 + 50*0.4 + 50*0.4) = 54
  assert.equal(rows.find(g => g.repo === repo)?.quality_score, 54);
});

test("same-tag republishing keeps the old factor when the release revision changes", async () => {
  const db = await createTestPg();
  try {
    const repo = "github.com/test/revision";
    await addItem(db.pool, repo);
    const oldSha = await addPackage(db.pool, repo, "old-revision.gzl");
    await score(db.pool, repo, "old-revision.gzl", oldSha, 30);
    await db.pool.query("DELETE FROM packages WHERE repo = $1 AND tag = 'v1'", [repo]);
    await db.pool.query("UPDATE releases SET revision = 2, published_at = now(), updated_at = now() WHERE repo = $1 AND tag = 'v1'", [repo]);
    await db.pool.query(
      `INSERT INTO packages (repo, tag, file, target, tier, entry, size, sha256, object, revision)
       VALUES ($1, 'v1', 'new-revision.gzl', $2, 'lite', 'bin/app', 1, $3, 'object', 2)`,
      [repo, TARGET, "r".repeat(64)],
    );
    const rows = await listGizlets(env(db.pool), {
      scope: "web", channel: "stable", target: TARGET, tier: "lite", sort: "default", limit: 10, offset: 0,
    });
    const current = rows.find((g) => g.repo === repo)!;
    // firefly 30 only -> round(30*0.2 + 50*0.4 + 50*0.4) = 46 -> factor 0.73
    assert.equal(current.quality_score, null);
    assert.equal(current.quality_factor, 0.73);
    assert.equal(current.quality_pending, true);
  } finally {
    await db.close();
  }
});
test("a dry run never changes the live listing's state, score, or rank", async (t) => {
  const db = await createTestPg();
  t.after(() => db.close());
  const repo = "github.com/test/dry";
  await addItem(db.pool, repo);
  const hash = await addPackage(db.pool, repo, "dry.gzl");
  await score(db.pool, repo, "dry.gzl", hash, 70);
  const e = env(db.pool);
  const read = async () => (await listGizlets(e, { sort: "default", limit: 1, offset: 0 }))[0]!;
  const before = await read();
  // firefly 70 only -> composite 54
  assert.equal(before.quality_score, 54);
  const { rows: [trial] } = await db.pool.query(`SELECT quality_enqueue($1,'v1',1,'dry.gzl',$2,'staff',true) AS id`, [repo, hash]);
  assert.ok(trial.id);
  for (const state of ["queued", "running", "complete"]) {
    if (state === "complete") await db.pool.query(`INSERT INTO gizlet_reviews(job_id,score,grade,summary,findings) VALUES ($1,100,'A+','trial','[]')`, [trial.id]);
    await db.pool.query('UPDATE gizlet_review_jobs SET status=$2 WHERE id=$1',[trial.id,state]);
    assert.deepEqual(await read(), before);
  }
});

test("weighted_mean_fill_missing ranks Deep AI + Device Perf above Firefly-only, drops bad Deep AI, and supports renorm fallback", async (t) => {
  const db = await createTestPg();
  t.after(() => db.close());
  const addScored = async (
    repo: string,
    scores: { firefly?: number; deep_ai?: number; device_perf?: number },
  ) => {
    await addItem(db.pool, repo, 200);
    const sha = await addPackage(db.pool, repo, `${repo.split("/").at(-1)}.gzl`);
    for (const [track, pts] of Object.entries(scores)) {
      if (pts === undefined) continue;
      const jobId = `${repo.split("/").at(-1)}-${track}`;
      await db.pool.query(
        `INSERT INTO gizlet_review_jobs (id, repo, tag, revision, file, target, tier, sha256, source, track, status, finished_at)
         VALUES ($1, $2, 'v1', 1, $3, $4, 'lite', $5, 'manual', $6, 'complete', now())`,
        [jobId, repo, `${repo.split("/").at(-1)}.gzl`, TARGET, sha, track],
      );
      await db.pool.query(
        `INSERT INTO gizlet_reviews (job_id, score, grade, summary, findings)
         VALUES ($1, $2, 'C', 'test', '[]'::jsonb)`,
        [jobId, pts],
      );
    }
  };

  await addScored("github.com/test/full-great", { firefly: 95, deep_ai: 90, device_perf: 95 }); // 93
  await addScored("github.com/test/deep-great", { firefly: 95, deep_ai: 90 });                  // 75
  await addScored("github.com/test/firefly-only", { firefly: 100 });                            // 60
  await addScored("github.com/test/unrated", {});                                               // null (factor 0.75)
  await addScored("github.com/test/deep-bad", { firefly: 95, deep_ai: 20 });                    // 47 (factor 0.735)

  const e = env(db.pool);
  const byDefault = await listGizlets(e, { scope: "web", sort: "default", limit: 10, offset: 0 });
  assert.deepEqual(byDefault.map((g) => g.repo), [
    "github.com/test/full-great",
    "github.com/test/deep-great",
    "github.com/test/firefly-only",
    "github.com/test/unrated",
    "github.com/test/deep-bad",
  ]);
  assert.equal(byDefault[0]!.quality_score, 93);
  assert.equal(byDefault[1]!.quality_score, 75);
  assert.equal(byDefault[2]!.quality_score, 60);
  assert.equal(byDefault[3]!.quality_score, null);
  assert.equal(byDefault[3]!.quality_factor, 0.75);
  assert.equal(byDefault[4]!.quality_score, 47);

  // Non-cached fallback path (custom target filter) must match unrated_factor = 0.75 too.
  const fallback = await listGizlets(e, { scope: "web", target: TARGET, tier: "lite", sort: "default", limit: 10, offset: 0 });
  assert.deepEqual(fallback.map((g) => g.repo), byDefault.map((g) => g.repo));
  assert.equal(fallback.find((g) => g.repo === "github.com/test/unrated")!.quality_factor, 0.75);

  // Switching to weighted_mean_renorm restores legacy normalization over completed tracks only.
  await db.pool.query(`UPDATE quality_formula_config SET mode = 'weighted_mean_renorm' WHERE id = 1`);
  await db.pool.query(`SELECT refresh_all_gizlet_quality_ranks()`);
  const renorm = await listGizlets(e, { scope: "web", sort: "quality", limit: 10, offset: 0 });
  assert.equal(renorm.find((g) => g.repo === "github.com/test/firefly-only")!.quality_score, 100);
  assert.equal(renorm.find((g) => g.repo === "github.com/test/deep-great")!.quality_score, 92);
  assert.equal(renorm.find((g) => g.repo === "github.com/test/unrated")!.quality_score, null);
  assert.equal(renorm.find((g) => g.repo === "github.com/test/unrated")!.quality_factor, 1);

  // Zero missing_score mode (all missing_score = 0) works cleanly via weighted_mean_fill_missing.
  await db.pool.query(`UPDATE quality_tracks SET missing_score = 0`);
  await db.pool.query(`UPDATE quality_formula_config SET mode = 'weighted_mean_fill_missing' WHERE id = 1`);
  await db.pool.query(`SELECT refresh_all_gizlet_quality_ranks()`);
  const zeroMissing = await listGizlets(e, { scope: "web", sort: "quality", limit: 10, offset: 0 });
  assert.equal(zeroMissing.find((g) => g.repo === "github.com/test/firefly-only")!.quality_score, 20);
  assert.equal(zeroMissing.find((g) => g.repo === "github.com/test/deep-great")!.quality_score, 55);
  assert.equal(zeroMissing.find((g) => g.repo === "github.com/test/unrated")!.quality_score, null);
  assert.equal(zeroMissing.find((g) => g.repo === "github.com/test/unrated")!.quality_factor, 0.5);
});
