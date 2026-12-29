import assert from "node:assert/strict";
import { test } from "node:test";
import type { Env, MirrorJob } from "../../src/env.ts";
import {
  claimScanJob,
  completeScan,
  enqueueScanJob,
  handlePostCheckScan,
  markScanJobRetry,
  requeueStuckScans,
  type ScanDeps,
  type ScanReport,
} from "../../src/scan-jobs.ts";
import { createTestPg, testEnv } from "./pg-test.ts";

function fakeDeps(pool: import("pg").Pool): ScanDeps {
  return {
    async setStatus(_env, job, status, error, warnings = [], mirrored = false) {
      const r = await pool.query(
        `UPDATE releases SET status = $1, error = $2, warnings = $3::jsonb, mirrored = $4, updated_at = now()
          WHERE repo = $5 AND tag = $6 AND revision = $7 AND status <> 'failed'`,
        [status, error, JSON.stringify(warnings), mirrored, job.repo, job.tag, job.revision],
      );
      return (r.rowCount ?? 0) > 0;
    },
    async settle() {},
    async reportInfected(_env, job, report, error, onlySha256s) {
      if (onlySha256s) {
        if (onlySha256s.length > 0) {
          await pool.query(
            `INSERT INTO infected (sha256, repo, tag, error, created_at)
             SELECT unnest($1::text[]), $2, $3, $4, now()
             ON CONFLICT (sha256) DO NOTHING`,
            [onlySha256s, job.repo, job.tag, error],
          );
        }
      } else {
        await pool.query(
          `INSERT INTO infected (sha256, repo, tag, error, created_at)
           SELECT sha256, $1, $2, $4, now() FROM packages WHERE repo = $1 AND tag = $2 AND revision = $3 AND sha256 IS NOT NULL
           ON CONFLICT (sha256) DO NOTHING`,
          [job.repo, job.tag, job.revision, error],
        );
      }
      const r = await pool.query(
        `UPDATE releases SET scan = 'infected', scan_report = $1::jsonb, status = 'failed', error = $2, updated_at = now()
          WHERE repo = $3 AND tag = $4 AND revision = $5`,
        [report, error, job.repo, job.tag, job.revision],
      );
      return (r.rowCount ?? 0) > 0;
    },
  };
}

const repo = "github.com/demo/game";
const tag = "v1.0.0";
const file = "game-arm64.gzl";
const digest = "a".repeat(64);

const cleanReport = (overrides: Partial<ScanReport> = {}): ScanReport => ({
  engine: "clamav+yara-x",
  defs_version: "20261223T0200Z-deadbeef",
  duration_ms: 1200,
  files_scanned: 10,
  squashfs_unpacked: 1,
  findings: [],
  scanned_at: new Date().toISOString(),
  ...overrides,
});

async function setup(t: import("node:test").TestContext, scanMode: "shadow" | "enforce" = "shadow") {
  const db = await createTestPg();
  t.after(() => db.close());
  const { pool } = db;
  const queued: Array<{ id: string; repo: string; tag: string; revision: number }> = [];
  const env = testEnv(pool, {
    SCAN_MODE: scanMode,
    SCAN: {
      send: async (msg: { id: string; repo: string; tag: string; revision: number }) => {
        queued.push(msg);
      },
    },
  }) as unknown as Env;

  await pool.query(
    `INSERT INTO gizlets(repo,owner,name_repo,app_id,name,created_at,updated_at,checked_at,latest_tag,stable_tag)
     VALUES ($1,'demo','game','io.test.game','Game',now(),now(),now(),$2,$2)`,
    [repo, tag],
  );
  await pool.query(
    `INSERT INTO releases(repo,tag,version,status,spec_json,published_at,updated_at)
     VALUES ($1,$2,'1.0.0','checking','{}'::jsonb,now(),now())`,
    [repo, tag],
  );
  await pool.query(
    `INSERT INTO packages(repo,tag,file,target,tier,entry,size,object,sha256,revision)
     VALUES ($1,$2,$3,'aarch64-unknown-linux-gnu','lite','bin/launch',2048,'r2/game',$4,1)`,
    [repo, tag, file, digest],
  );
  const job: MirrorJob = { repo, tag, revision: 1 };
  return { env, pool, queued, job };
}

test("shadow mode publishes ready immediately, queues scan, and applies clean verdict + score", async (t) => {
  const { env, pool, queued, job } = await setup(t, "shadow");
  const outcome = await handlePostCheckScan(env, job, [], fakeDeps(pool));
  assert.equal(outcome, "ready");
  assert.equal(queued.length, 1);

  const relBefore = (await pool.query("SELECT status, scan FROM releases WHERE repo = $1", [repo])).rows[0]!;
  assert.equal(relBefore.status, "ready");
  assert.equal(relBefore.scan, null);

  const claimed = await claimScanJob(env, queued[0]!.id, "cf-container:scanner-0", "20261223T0200Z-deadbeef");
  assert.ok(claimed);
  assert.equal(claimed.packages.length, 1);
  assert.equal(claimed.packages[0]!.sha256, digest);

  const done = await completeScan(env, {
    job_id: claimed.id,
    repo,
    tag,
    revision: 1,
    verdict: "clean",
    report: cleanReport(),
    package_verdicts: [{ sha256: digest, verdict: "clean", report: cleanReport() }],
  }, fakeDeps(pool));
  assert.equal(done.applied, true);

  const relAfter = (await pool.query("SELECT status, scan FROM releases WHERE repo = $1", [repo])).rows[0]!;
  assert.equal(relAfter.status, "ready");
  assert.equal(relAfter.scan, "clean");
  const gizlet = (await pool.query("SELECT marks FROM gizlets WHERE repo = $1", [repo])).rows[0]!;
  assert.deepEqual(gizlet.marks, ["scanned"]);
  const cached = (await pool.query("SELECT verdict FROM package_scans WHERE sha256 = $1", [digest])).rows[0]!;
  assert.equal(cached.verdict, "clean");
});

test("enforce mode blocks in scanning until clean, and quarantines heuristic review without poisoning infected table", async (t) => {
  const { env, pool, queued, job } = await setup(t, "enforce");
  const outcome = await handlePostCheckScan(env, job, [], fakeDeps(pool));
  assert.equal(outcome, "scanning");
  assert.equal(queued.length, 1);

  const rel = (await pool.query("SELECT status FROM releases WHERE repo = $1", [repo])).rows[0]!;
  assert.equal(rel.status, "scanning");

  const reviewReport = cleanReport({
    findings: [
      {
        package_file: file,
        package_sha256: digest,
        engine: "yara-heuristic",
        rule: "Gizlet_Linux_ReverseShell_DevTcp",
        severity: "review",
        inner_path: "bin/launch.sh",
        inner_sha256: "b".repeat(64),
      },
    ],
  });
  await completeScan(env, {
    job_id: queued[0]!.id,
    repo,
    tag,
    revision: 1,
    verdict: "review",
    report: reviewReport,
    package_verdicts: [{ sha256: digest, verdict: "review", report: reviewReport }],
  }, fakeDeps(pool));

  const relAfter = (await pool.query("SELECT status, scan FROM releases WHERE repo = $1", [repo])).rows[0]!;
  assert.equal(relAfter.status, "quarantined");
  assert.equal(relAfter.scan, "review");
  const infectedCount = Number((await pool.query("SELECT count(*) AS n FROM infected")).rows[0]!.n);
  assert.equal(infectedCount, 0);
});

test("infected verdict fails release and populates global infected table even in shadow mode", async (t) => {
  const { env, pool, queued, job } = await setup(t, "shadow");
  await handlePostCheckScan(env, job, [], fakeDeps(pool));
  const infectedReport = cleanReport({
    findings: [
      {
        package_file: file,
        package_sha256: digest,
        engine: "clamav",
        rule: "Eicar-Signature",
        severity: "high",
        inner_path: "bin/eicar",
        inner_sha256: "c".repeat(64),
      },
    ],
  });
  await completeScan(env, {
    job_id: queued[0]!.id,
    repo,
    tag,
    revision: 1,
    verdict: "infected",
    report: infectedReport,
    package_verdicts: [{ sha256: digest, verdict: "infected", report: infectedReport }],
  }, fakeDeps(pool));

  const rel = (await pool.query("SELECT status, scan FROM releases WHERE repo = $1", [repo])).rows[0]!;
  assert.equal(rel.status, "failed");
  assert.equal(rel.scan, "infected");
  const infected = (await pool.query("SELECT sha256 FROM infected WHERE sha256 = $1", [digest])).rows;
  assert.equal(infected.length, 1);
});

test("SHA-256 cache hit settles enforce mode immediately without enqueueing container work", async (t) => {
  const { env, pool, queued, job } = await setup(t, "enforce");
  await pool.query(
    `INSERT INTO package_scans(sha256, verdict, defs_version, engine, report_json, scanned_at)
     VALUES ($1, 'clean', '20261223T0200Z', 'clamav+yara-x', $2::jsonb, now())`,
    [digest, JSON.stringify(cleanReport())],
  );
  const outcome = await handlePostCheckScan(env, job, [], fakeDeps(pool));
  assert.equal(outcome, "ready");
  assert.equal(queued.length, 0);
  const rel = (await pool.query("SELECT status, scan FROM releases WHERE repo = $1", [repo])).rows[0]!;
  assert.equal(rel.status, "ready");
  assert.equal(rel.scan, "clean");
});

test("stale revision completion is rejected and expired leases are reclaimed", async (t) => {
  const { env, pool, queued, job } = await setup(t, "enforce");
  const id = await enqueueScanJob(env, job, "enforce");
  assert.ok(id);
  const claimed = await claimScanJob(env, id, "cf-container:scanner-0", "defs-1");
  assert.ok(claimed);

  await pool.query("UPDATE scan_jobs SET lease_expires_at = now() - interval '1 minute' WHERE id = $1", [id]);
  const redispatched = await requeueStuckScans(env);
  assert.equal(redispatched, 1);
  assert.equal(queued.length, 2);

  await markScanJobRetry(env, id, "temporary_error", true);
  const retryRow = (await pool.query("SELECT status, worker_id, lease_expires_at FROM scan_jobs WHERE id = $1", [id])).rows[0]!;
  assert.equal(retryRow.status, "retry");
  assert.equal(retryRow.worker_id, null);
  assert.equal(retryRow.lease_expires_at, null);

  await pool.query("UPDATE releases SET revision = 2 WHERE repo = $1", [repo]);
  const stale = await completeScan(env, {
    job_id: id,
    repo,
    tag,
    revision: 1,
    verdict: "clean",
    report: cleanReport(),
  }, fakeDeps(pool));
  assert.equal(stale.applied, false);
  assert.equal(stale.reason, "stale");
  assert.equal((await pool.query("SELECT status FROM scan_jobs WHERE id = $1", [id])).rows[0]!.status, "stale");
});

test("infected completion only blacklists infected artifacts, stays retryable on quarantine failure, and resolves terminal scan errors", async (t) => {
  const { env, pool, queued, job } = await setup(t, "shadow");
  const cleanAssetSha = "d".repeat(64);
  await pool.query(
    `INSERT INTO release_assets(repo,tag,revision,name,file,size,sha256,object,download)
     VALUES ($1,$2,1,'shared','shared.gzla',512,$3,'r2/shared',true)`,
    [repo, tag, cleanAssetSha],
  );
  await handlePostCheckScan(env, job, [], fakeDeps(pool));
  await claimScanJob(env, queued[0]!.id, "cf-container:scanner-0", "defs-1");
  const infReport = cleanReport({
    findings: [
      {
        package_file: file,
        package_sha256: digest,
        engine: "clamav",
        rule: "Eicar-Test",
        severity: "high",
        inner_path: "bin/launch",
        inner_sha256: "e".repeat(64),
      },
    ],
  });

  // Quarantine failure keeps scan_jobs running/retryable rather than terminal infected.
  await assert.rejects(
    completeScan(
      env,
      {
        job_id: queued[0]!.id,
        repo,
        tag,
        revision: 1,
        verdict: "infected",
        report: infReport,
        package_verdicts: [
          { sha256: digest, verdict: "infected", report: infReport },
          { sha256: cleanAssetSha, verdict: "clean", report: cleanReport() },
        ],
      },
      {
        ...fakeDeps(pool),
        async reportInfected() {
          throw new Error("db_down");
        },
      },
    ),
    /db_down/,
  );
  assert.equal((await pool.query("SELECT status FROM scan_jobs WHERE id = $1", [queued[0]!.id])).rows[0]!.status, "running");

  // Successful retry blacklists only the infected package hash, leaving the clean shared asset untouched.
  await completeScan(
    env,
    {
      job_id: queued[0]!.id,
      repo,
      tag,
      revision: 1,
      verdict: "infected",
      report: infReport,
      package_verdicts: [
        { sha256: digest, verdict: "infected", report: infReport },
        { sha256: cleanAssetSha, verdict: "clean", report: cleanReport() },
      ],
    },
    fakeDeps(pool),
  );
  assert.equal((await pool.query("SELECT status FROM scan_jobs WHERE id = $1", [queued[0]!.id])).rows[0]!.status, "infected");
  assert.equal((await pool.query("SELECT sha256 FROM infected WHERE sha256 = $1", [digest])).rows.length, 1);
  assert.equal((await pool.query("SELECT sha256 FROM infected WHERE sha256 = $1", [cleanAssetSha])).rows.length, 0);

  // Permanent failure transitions an enforce-mode scanning release out of scanning to failed and settles cleanup.
  const settled: Array<{ job: MirrorJob; status: string }> = [];
  const trackingSettle: ScanDeps["settle"] = async (_env, target, status) => {
    settled.push({ job: target, status });
  };
  await pool.query("UPDATE releases SET revision = 2, status = 'scanning', scan = NULL WHERE repo = $1", [repo]);
  const j2 = await enqueueScanJob(env, { repo, tag, revision: 2 }, "enforce");
  assert.ok(j2);
  await markScanJobRetry(env, j2, "sha256_mismatch", false, { settle: trackingSettle });
  const rel2 = (await pool.query("SELECT status, error FROM releases WHERE repo = $1", [repo])).rows[0]!;
  assert.equal(rel2.status, "failed");
  assert.match(String(rel2.error), /scan_failed: sha256_mismatch/);
  assert.deepEqual(settled, [{ job: { repo, tag, revision: 2 }, status: "failed" }]);

  // Lease exhaustion also transitions scanning releases to failed and settles cleanup.
  await pool.query("UPDATE releases SET revision = 3, status = 'scanning', scan = NULL WHERE repo = $1", [repo]);
  const j3 = await enqueueScanJob(env, { repo, tag, revision: 3 }, "enforce");
  assert.ok(j3);
  await pool.query(
    "UPDATE scan_jobs SET status = 'running', attempts = 5, lease_expires_at = now() - interval '1 minute' WHERE id = $1",
    [j3],
  );
  await requeueStuckScans(env, { settle: trackingSettle });
  const rel3 = (await pool.query("SELECT status, error FROM releases WHERE repo = $1", [repo])).rows[0]!;
  assert.equal(rel3.status, "failed");
  assert.match(String(rel3.error), /scan_failed: lease_expired/);
  assert.deepEqual(settled[1], { job: { repo, tag, revision: 3 }, status: "failed" });
});

test("shadow mode keeps durable scan job even if queue send fails", async (t) => {
  const { env, pool, job } = await setup(t, "shadow");
  (env as unknown as { SCAN: { send: () => Promise<void> } }).SCAN = {
    send: async () => {
      throw new Error("queue_unavailable");
    },
  };
  const outcome = await handlePostCheckScan(env, job, [], fakeDeps(pool));
  assert.equal(outcome, "ready");
  const rel = (await pool.query("SELECT status FROM releases WHERE repo = $1", [repo])).rows[0]!;
  assert.equal(rel.status, "ready");
  const jobs = (await pool.query("SELECT status, mode FROM scan_jobs WHERE repo = $1", [repo])).rows;
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]!.status, "queued");
  assert.equal(jobs[0]!.mode, "shadow");
});

test("enforce mode atomically transitions release to scanning and persists durable scan job even if queue send fails", async (t) => {
  const { env, pool, job } = await setup(t, "enforce");
  (env as unknown as { SCAN: { send: () => Promise<void> } }).SCAN = {
    send: async () => {
      throw new Error("queue_unavailable");
    },
  };
  const outcome = await handlePostCheckScan(env, job, [], fakeDeps(pool));
  assert.equal(outcome, "scanning");
  const rel = (await pool.query("SELECT status, scan_queued_at FROM releases WHERE repo = $1", [repo])).rows[0]!;
  assert.equal(rel.status, "scanning");
  assert.ok(rel.scan_queued_at);
  const jobs = (await pool.query("SELECT status, mode FROM scan_jobs WHERE repo = $1", [repo])).rows;
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]!.status, "queued");
  assert.equal(jobs[0]!.mode, "enforce");
});

test("enforce clean scan pushes Firefly quality immediately and requeueStuckScans skips freshly dispatched jobs", async (t) => {
  const { env, pool, queued, job } = await setup(t, "enforce");
  const qualityQueued: string[] = [];
  (env as unknown as { QUALITY: { sendBatch: (batch: { body: { id: string } }[]) => Promise<void> } }).QUALITY = {
    sendBatch: async (batch) => {
      qualityQueued.push(...batch.map((m) => m.body.id));
    },
  };
  await pool.query("UPDATE releases SET quality_revision = 1 WHERE repo = $1", [repo]);

  const outcome = await handlePostCheckScan(env, job, [], fakeDeps(pool));
  assert.equal(outcome, "scanning");
  assert.equal(queued.length, 1);

  // Freshly dispatched scan job must not be duplicated by requeueStuckScans.
  const dupes = await requeueStuckScans(env);
  assert.equal(dupes, 0);
  assert.equal(queued.length, 1);

  // Overdue dispatched scan job (> 45 min) is rescued.
  await pool.query("UPDATE scan_jobs SET dispatched_at = now() - interval '50 minutes' WHERE id = $1", [queued[0]!.id]);
  const rescued = await requeueStuckScans(env);
  assert.equal(rescued, 1);
  assert.equal(queued.length, 2);

  // Clean completion transitions scanning -> ready, fires quality_ready trigger, and immediately pushes QUALITY.
  const claimed = await claimScanJob(env, queued[0]!.id, "cf-container:scanner-0", "20261223T0200Z-deadbeef");
  assert.ok(claimed);
  const done = await completeScan(
    env,
    {
      job_id: claimed.id,
      repo,
      tag,
      revision: 1,
      verdict: "clean",
      report: cleanReport(),
      package_verdicts: [{ sha256: digest, verdict: "clean", report: cleanReport() }],
    },
    fakeDeps(pool),
  );
  assert.equal(done.applied, true);
  assert.equal(qualityQueued.length, 1);

  const reviewJob = (await pool.query("SELECT id, dispatched_at FROM gizlet_review_jobs WHERE id = $1", [qualityQueued[0]!])).rows[0];
  assert.ok(reviewJob?.dispatched_at, "pushed quality job should record dispatched_at");
});

test("claimScanJob skips individually cached clean artifacts, settles full late cache hits, and keeps manual rescans full", async (t) => {
  const { env, pool, queued, job } = await setup(t, "enforce");
  const sharedAssetSha = "b".repeat(64);
  const reviewAssetSha = "c".repeat(64);
  const infectedAssetSha = "d".repeat(64);
  await pool.query(
    `INSERT INTO release_assets(repo,tag,revision,name,file,size,sha256,object,download)
     VALUES ($1,$2,1,'shared','shared.gzla',4096,$3,'r2/shared',true),
            ($1,$2,1,'review-pack','review.gzla',2048,$4,'r2/review',true),
            ($1,$2,1,'tainted-pack','tainted.gzla',2048,$5,'r2/tainted',true)`,
    [repo, tag, sharedAssetSha, reviewAssetSha, infectedAssetSha],
  );
  // Pre-seed package_scans: sharedAssetSha is clean, reviewAssetSha is review, infectedAssetSha was clean
  // in package_scans but also blacklisted in infected.
  await pool.query(
    `INSERT INTO package_scans(sha256, verdict, defs_version, engine, report_json, scanned_at)
     VALUES ($1, 'clean', '20261228T0935Z-91a8df9a', 'clamav+yara-x', $4::jsonb, now()),
            ($2, 'review', '20261228T0935Z-91a8df9a', 'clamav+yara-x', $4::jsonb, now()),
            ($3, 'clean', '20261228T0935Z-91a8df9a', 'clamav+yara-x', $4::jsonb, now())`,
    [sharedAssetSha, reviewAssetSha, infectedAssetSha, JSON.stringify(cleanReport({ files_scanned: 12 }))],
  );
  await pool.query(
    `INSERT INTO infected(sha256, repo, tag, error, created_at)
     VALUES ($1, 'github.com/other/bad', 'v1.0.0', 'manual malware mark', now())`,
    [infectedAssetSha],
  );

  // Enqueue job while releases.scan IS NULL (first-time scan): only sharedAssetSha should be skipped.
  const id1 = await enqueueScanJob(env, job, "enforce");
  assert.ok(id1);
  const claimed1 = await claimScanJob(env, id1, "cf-container:scanner-0", "20261228T0935Z-91a8df9a", fakeDeps(pool));
  assert.ok(claimed1);
  const returnedShas = claimed1.packages.map((p) => p.sha256).sort();
  assert.deepEqual(returnedShas, [digest, reviewAssetSha, infectedAssetSha].sort());

  // Clean up test rows for revision 2: all artifacts become cached clean between enqueue and claim -> settles directly.
  await pool.query("DELETE FROM infected WHERE sha256 = $1", [infectedAssetSha]);
  await pool.query("UPDATE scan_jobs SET status = 'stale', stage = 'stale' WHERE id = $1", [id1]);
  await pool.query("UPDATE releases SET revision = 2, status = 'scanning', scan = NULL WHERE repo = $1", [repo]);
  await pool.query("UPDATE packages SET revision = 2 WHERE repo = $1 AND tag = $2", [repo, tag]);
  await pool.query(
    `INSERT INTO release_assets(repo,tag,revision,name,file,size,sha256,object,download)
     VALUES ($1,$2,2,'shared','shared.gzla',4096,$3,'r2/shared',true),
            ($1,$2,2,'shared-dup','shared-dup.gzla',4096,$3,'r2/shared',true)`,
    [repo, tag, sharedAssetSha],
  );
  const id2 = await enqueueScanJob(env, { repo, tag, revision: 2 }, "enforce");
  assert.ok(id2);
  // Populate package_scans for digest AFTER enqueue (simulating concurrent duplicate upload finishing first).
  await pool.query(
    `INSERT INTO package_scans(sha256, verdict, defs_version, engine, report_json, scanned_at)
     VALUES ($1, 'clean', '20261228T0935Z-91a8df9a', 'clamav+yara-x', $2::jsonb, now())`,
    [digest, JSON.stringify(cleanReport({ files_scanned: 5 }))],
  );
  let settledCount = 0;
  const claimed2 = await claimScanJob(env, id2, "cf-container:scanner-0", "20261228T0935Z-91a8df9a", {
    ...fakeDeps(pool),
    async settle() {
      settledCount++;
    },
  });
  assert.equal(claimed2, null);
  assert.equal(settledCount, 1);
  const rel2 = (await pool.query("SELECT status, scan, scan_report FROM releases WHERE repo = $1", [repo])).rows[0]!;
  assert.equal(rel2.status, "ready");
  assert.equal(rel2.scan, "clean");
  assert.equal(rel2.scan_report.cached, true);
  assert.equal(rel2.scan_report.files_scanned, 17);
  const job2 = (await pool.query("SELECT status FROM scan_jobs WHERE id = $1", [id2])).rows[0]!;
  assert.equal(job2.status, "complete");

  // Manual rescan on an already-scanned release (releases.scan = 'clean') must NOT skip cached artifacts.
  const id3 = await enqueueScanJob(env, { repo, tag, revision: 2 }, "shadow");
  assert.ok(id3);
  assert.equal(queued.length >= 3, true);
  const claimed3 = await claimScanJob(env, id3, "cf-container:scanner-0", "20261228T0935Z-91a8df9a", fakeDeps(pool));
  assert.ok(claimed3);
  assert.deepEqual(claimed3.packages.map((p) => p.sha256).sort(), [digest, sharedAssetSha].sort());
});
