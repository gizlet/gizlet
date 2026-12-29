/**
 * Durable malware scan queue orchestration for `.gzl` / `.gzla` release packages.
 * The companion `gizlet-scanner` Worker (Cloudflare Containers) claims jobs through the
 * `ScanCallback` Service Binding RPC, streams package bytes directly from R2 in 32 MiB ranges,
 * and reports structured verdicts back here. `gizlet` stays the sole owner of release state.
 */
import type { Env, MirrorJob, ScanJobMessage } from "./env.ts";
import { pgWrite, queryAll, queryOne, withTransaction } from "./pg.ts";
import { dispatchQuality } from "./quality-jobs.ts";
import { rescore } from "./score.ts";

export interface ScanDeps {
  reportInfected(
    env: Env,
    job: MirrorJob,
    report: string,
    error: string,
    onlySha256s?: readonly string[],
  ): Promise<boolean>;
  settle(env: Env, job: MirrorJob, status: "ready" | "failed"): Promise<void>;
  setStatus(
    env: Env,
    job: MirrorJob,
    status: "pending" | "mirroring" | "checking" | "scanning" | "quarantined" | "ready" | "failed",
    error: string | null,
    warnings?: string[],
    mirrored?: boolean,
  ): Promise<boolean>;
}

export type ScanVerdict = "clean" | "review" | "infected";
export type ScanMode = "shadow" | "enforce";

export interface ScanFinding {
  package_file: string;
  package_sha256: string;
  engine: "clamav" | "yara-high" | "yara-heuristic";
  rule: string;
  severity: "high" | "review";
  inner_path: string;
  inner_sha256: string;
}

export interface ScanReport {
  engine: string;
  defs_version: string;
  duration_ms: number;
  files_scanned: number;
  squashfs_unpacked: number;
  findings: ScanFinding[];
  scanned_at: string;
  cached?: boolean;
}

export interface ScanCompletion {
  job_id: string;
  repo: string;
  tag: string;
  revision: number;
  verdict: ScanVerdict;
  report: ScanReport;
  package_verdicts?: Array<{ sha256: string; verdict: ScanVerdict; report: ScanReport }>;
}

export interface ClaimedScanPackage {
  file: string;
  object: string;
  sha256: string;
  size: number;
  target: string;
}

export interface ClaimedScanJob {
  id: string;
  repo: string;
  tag: string;
  revision: number;
  mode: ScanMode;
  attempt: number;
  packages: ClaimedScanPackage[];
}

const MAX_SCAN_ATTEMPTS = 5;
const SCAN_LEASE_INTERVAL = "20 minutes";
const SCAN_REQUEUE_INTERVAL = "45 minutes";
const SCAN_REQUEUE_LIMIT = 200;
const SCAN_BATCH_SIZE = 100;
const CACHE_TTL_INTERVAL = "7 days";

async function markScanDispatched(env: Env, id: string): Promise<void> {
  await pgWrite(env)
    .query("UPDATE scan_jobs SET dispatched_at = now() WHERE id = $1 AND status IN ('queued', 'retry')", [id])
    .catch(() => {});
}

async function sendScanBatch(env: Env, jobs: ScanJobMessage[]): Promise<number> {
  if (!jobs.length || !env.SCAN) return 0;
  let sent = 0;
  for (let i = 0; i < jobs.length; i += SCAN_BATCH_SIZE) {
    const chunk = jobs.slice(i, i + SCAN_BATCH_SIZE);
    try {
      if (typeof env.SCAN.sendBatch === "function") {
        await env.SCAN.sendBatch(chunk.map((body) => ({ body })));
      } else {
        for (const job of chunk) {
          await env.SCAN.send(job);
        }
      }
      sent += chunk.length;
    } catch (err) {
      const remainingIds = jobs.slice(i).map((job) => job.id);
      await pgWrite(env)
        .query("UPDATE scan_jobs SET dispatched_at = NULL WHERE id = ANY($1::text[]) AND status IN ('queued', 'retry')", [remainingIds])
        .catch(() => {});
      throw err;
    }
  }
  return sent;
}

function safeCode(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_.:-]/g, "_").slice(0, 120) || "scan_failed";
}

function scanModeOf(env: Pick<Env, "SCAN_MODE">): ScanMode {
  return env.SCAN_MODE === "enforce" ? "enforce" : "shadow";
}

async function listRevisionArtifacts(env: Env, job: MirrorJob): Promise<ClaimedScanPackage[]> {
  const db = pgWrite(env);
  const [pkgs, assets] = await Promise.all([
    queryAll<{ file: string; object: string; sha256: string; size: string | number; target: string }>(
      db,
      `SELECT file, object, sha256, size, target
         FROM packages
        WHERE repo = $1 AND tag = $2 AND revision = $3
          AND object IS NOT NULL AND sha256 IS NOT NULL AND size IS NOT NULL
        ORDER BY file ASC`,
      [job.repo, job.tag, job.revision],
    ),
    queryAll<{ file: string; object: string; sha256: string; size: string | number }>(
      db,
      `SELECT file, object, sha256, size
         FROM release_assets
        WHERE repo = $1 AND tag = $2 AND revision = $3
          AND download = true AND object IS NOT NULL AND sha256 IS NOT NULL AND size IS NOT NULL
        ORDER BY file ASC`,
      [job.repo, job.tag, job.revision],
    ),
  ]);
  const out: ClaimedScanPackage[] = pkgs.map((p) => ({
    file: p.file,
    object: p.object,
    sha256: p.sha256,
    size: Number(p.size),
    target: p.target,
  }));
  for (const a of assets) {
    out.push({
      file: a.file,
      object: a.object,
      sha256: a.sha256,
      size: Number(a.size),
      target: "asset",
    });
  }
  return out;
}

async function cachedVerdict(
  env: Env,
  artifacts: ClaimedScanPackage[],
): Promise<{ verdict: ScanVerdict; report: ScanReport; infectedShas: string[] } | null> {
  if (!artifacts.length) return null;
  const shas = [...new Set(artifacts.map((a) => a.sha256))];
  const rows = await queryAll<{
    sha256: string;
    verdict: ScanVerdict;
    defs_version: string;
    engine: string;
    report_json: ScanReport | string;
    scanned_at: Date | string;
  }>(
    pgWrite(env),
    `SELECT sha256, verdict, defs_version, engine, report_json, scanned_at
       FROM package_scans
      WHERE sha256 = ANY($1::text[])
        AND defs_version <> 'bootstrap-baseline'
        AND scanned_at >= now() - interval '${CACHE_TTL_INTERVAL}'
        AND (verdict <> 'clean' OR NOT EXISTS (SELECT 1 FROM infected i WHERE i.sha256 = package_scans.sha256))`,
    [shas],
  );
  if (rows.length !== shas.length) return null;

  let worst: ScanVerdict = "clean";
  const findings: ScanFinding[] = [];
  const infectedShas: string[] = [];
  let filesScanned = 0;
  let squashfsUnpacked = 0;
  let defsVersion = rows[0]!.defs_version;
  let engine = rows[0]!.engine;
  for (const row of rows) {
    if (row.verdict === "infected") {
      worst = "infected";
      infectedShas.push(row.sha256.toLowerCase());
    } else if (row.verdict === "review" && worst === "clean") worst = "review";
    const parsed = typeof row.report_json === "string" ? (JSON.parse(row.report_json) as Partial<ScanReport>) : row.report_json;
    if (Array.isArray(parsed?.findings)) findings.push(...parsed.findings);
    filesScanned += Number(parsed?.files_scanned ?? 0);
    squashfsUnpacked += Number(parsed?.squashfs_unpacked ?? 0);
    if (row.defs_version) defsVersion = row.defs_version;
    if (row.engine) engine = row.engine;
  }
  return {
    verdict: worst,
    infectedShas,
    report: {
      engine,
      defs_version: defsVersion,
      duration_ms: 0,
      files_scanned: filesScanned,
      squashfs_unpacked: squashfsUnpacked,
      findings,
      scanned_at: new Date().toISOString(),
      cached: true,
    },
  };
}

/**
 * Enqueue a durable scan job for one release revision and push it to `gizlet-scan`.
 * Returns the job ID (or null if skipped / queue unbound).
 */
export async function enqueueScanJob(
  env: Env,
  job: MirrorJob,
  mode: ScanMode = scanModeOf(env),
  dispatch = true,
): Promise<string | null> {
  const row = await withTransaction(env, async (tx) => {
    const rel = await queryOne<{ status: string }>(
      tx,
      "SELECT status FROM releases WHERE repo = $1 AND tag = $2 AND revision = $3 FOR SHARE",
      [job.repo, job.tag, job.revision],
    );
    if (!rel || rel.status === "failed") return null;
    const inserted = await queryOne<{ id: string }>(
      tx,
      `INSERT INTO scan_jobs (repo, tag, revision, mode, status, stage)
       VALUES ($1, $2, $3, $4, 'queued', 'queued')
       ON CONFLICT (repo, tag, revision) WHERE status IN ('queued', 'running', 'retry')
       DO UPDATE SET id = scan_jobs.id
       RETURNING id`,
      [job.repo, job.tag, job.revision, mode],
    );
    if (inserted) {
      await tx.query(
        "UPDATE releases SET scan_queued_at = now() WHERE repo = $1 AND tag = $2 AND revision = $3",
        [job.repo, job.tag, job.revision],
      );
    }
    return inserted?.id ?? null;
  });
  if (!row) return null;
  if (dispatch && env.SCAN) {
    await env.SCAN.send({ id: row, repo: job.repo, tag: job.tag, revision: job.revision });
    await markScanDispatched(env, row);
  }
  return row;
}

/**
 * Called by `mirrorRelease` after `checkPackage` passes.
 * - In `enforce` mode: checks the SHA-256 cache; settles immediately on hit, or transitions to
 *   `scanning` and pushes to `gizlet-scan`.
 * - In `shadow` mode: settles `ready` immediately (zero publication block), checks cache, or
 *   queues a background shadow scan.
 */
export async function handlePostCheckScan(
  env: Env,
  job: MirrorJob,
  warnings: string[],
  deps: ScanDeps,
): Promise<"ready" | "scanning" | "quarantined" | "failed"> {
  const mode = scanModeOf(env);
  const artifacts = await listRevisionArtifacts(env, job);
  const hit = await cachedVerdict(env, artifacts);

  if (hit) {
    if (hit.verdict === "infected") {
      const reportJson = JSON.stringify(hit.report);
      await deps.reportInfected(env, job, reportJson, `malware scan failed (${hit.report.engine})`, hit.infectedShas);
      return "failed";
    }
    if (hit.verdict === "clean") {
      const ok = await deps.setStatus(env, job, "ready", null, warnings, true);
      if (!ok) return "failed";
      await pgWrite(env).query(
        "UPDATE releases SET scan = 'clean', scan_report = $1::jsonb WHERE repo = $2 AND tag = $3 AND revision = $4",
        [JSON.stringify(hit.report), job.repo, job.tag, job.revision],
      );
      await deps.settle(env, job, "ready");
      await rescore(env, job.repo);
      return "ready";
    }
    // cached 'review'
    if (mode === "enforce") {
      await deps.setStatus(env, job, "quarantined", "awaiting security review", warnings, true);
      await pgWrite(env).query(
        "UPDATE releases SET scan = 'review', scan_report = $1::jsonb WHERE repo = $2 AND tag = $3 AND revision = $4",
        [JSON.stringify(hit.report), job.repo, job.tag, job.revision],
      );
      return "quarantined";
    }
  }

  if (mode === "enforce" && env.SCAN) {
    // Transition release -> 'scanning' and persist the durable scan_jobs row atomically
    // in one transaction (matching global lock order: release:ptr -> gizlets -> releases -> scan_jobs).
    const jobId = await withTransaction(env, async (tx) => {
      await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`release:ptr:${job.repo}`]);
      await tx.query("SELECT 1 FROM gizlets WHERE repo = $1 FOR NO KEY UPDATE", [job.repo]);
      const upd = await tx.query(
        `UPDATE releases
            SET status = 'scanning', error = NULL, warnings = $1::jsonb, mirrored = true,
                scan_queued_at = now(), updated_at = now()
          WHERE repo = $2 AND tag = $3 AND revision = $4 AND status <> 'failed'`,
        [JSON.stringify(warnings), job.repo, job.tag, job.revision],
      );
      if (!upd.rowCount) return null;
      const inserted = await queryOne<{ id: string }>(
        tx,
        `INSERT INTO scan_jobs (repo, tag, revision, mode, status, stage)
         VALUES ($1, $2, $3, 'enforce', 'queued', 'queued')
         ON CONFLICT (repo, tag, revision) WHERE status IN ('queued', 'running', 'retry')
         DO UPDATE SET id = scan_jobs.id
         RETURNING id`,
        [job.repo, job.tag, job.revision],
      );
      return inserted?.id ?? null;
    });
    if (!jobId) return "failed";
    await env.SCAN.send({ id: jobId, repo: job.repo, tag: job.tag, revision: job.revision })
      .then(() => markScanDispatched(env, jobId))
      .catch(() => {
        console.error("enforce scan dispatch deferred to requeueStuckScans");
      });
    return "scanning";
  }

  // Shadow mode (or queue unbound): persist the scan job before marking the release ready so
  // DB failures retry mirror handling instead of silently leaving a published release unscanned.
  let shadowJobId: string | null = null;
  if (env.SCAN && artifacts.length > 0) {
    shadowJobId = await enqueueScanJob(env, job, "shadow", false);
  }
  const ok = await deps.setStatus(env, job, "ready", null, warnings, true);
  if (!ok) {
    if (shadowJobId) {
      await pgWrite(env)
        .query(
          "UPDATE scan_jobs SET status = 'stale', stage = 'stale', error = 'release_not_ready', finished_at = now(), updated_at = now() WHERE id = $1 AND status = 'queued'",
          [shadowJobId],
        )
        .catch(() => {});
    }
    return "failed";
  }
  await deps.settle(env, job, "ready");
  if (env.SCAN && shadowJobId) {
    await env.SCAN.send({ id: shadowJobId, repo: job.repo, tag: job.tag, revision: job.revision })
      .then(() => markScanDispatched(env, shadowJobId!))
      .catch(() => {
        console.error("shadow scan dispatch deferred to requeueStuckScans");
      });
  }
  return "ready";
}

/**
 * RPC invoked by `gizlet-scanner` before feeding a container.
 * Uses `FOR UPDATE SKIP LOCKED` and grants a 20-minute lease.
 */
export async function claimScanJob(
  env: Env,
  id: string,
  workerId: string,
  defsVersion: string | null,
  deps?: Pick<ScanDeps, "reportInfected" | "settle">,
): Promise<ClaimedScanJob | null> {
  const claimed = await withTransaction(env, async (tx) => {
    const job = await queryOne<{
      id: string;
      repo: string;
      tag: string;
      revision: number;
      mode: ScanMode;
      attempts: number;
    }>(
      tx,
      `SELECT id, repo, tag, revision, mode, attempts
         FROM scan_jobs
        WHERE id = $1 AND status IN ('queued', 'retry') AND available_at <= now()
        FOR UPDATE SKIP LOCKED`,
      [id],
    );
    if (!job) return null;
    const rel = await queryOne<{ status: string; scan: string | null }>(
      tx,
      "SELECT status, scan FROM releases WHERE repo = $1 AND tag = $2 AND revision = $3 FOR SHARE",
      [job.repo, job.tag, job.revision],
    );
    if (!rel || rel.status === "failed") {
      await tx.query(
        `UPDATE scan_jobs
            SET status = 'stale', stage = 'stale', error = 'release_changed',
                worker_id = NULL, lease_expires_at = NULL, updated_at = now(), finished_at = now()
          WHERE id = $1`,
        [id],
      );
      return null;
    }
    const nextAttempt = job.attempts + 1;
    await tx.query(
      `UPDATE scan_jobs
          SET status = 'running', stage = 'scanning', attempts = $2,
              worker_id = $3, defs_version = $4,
              lease_expires_at = now() + interval '${SCAN_LEASE_INTERVAL}',
              dispatched_at = NULL,
              started_at = COALESCE(started_at, now()), updated_at = now(), error = NULL
        WHERE id = $1`,
      [id, nextAttempt, workerId.slice(0, 120), defsVersion?.slice(0, 120) ?? null],
    );
    await tx.query(
      "UPDATE releases SET scan_attempts = GREATEST(scan_attempts, $2) WHERE repo = $1 AND tag = $3 AND revision = $4",
      [job.repo, nextAttempt, job.tag, job.revision],
    );
    return { ...job, attempt: nextAttempt, releaseScan: rel.scan };
  });
  if (!claimed) return null;
  try {
    const allArtifacts = await listRevisionArtifacts(env, claimed);
    if (!allArtifacts.length) {
      await markScanJobRetry(env, claimed.id, "no_artifacts", false, deps);
      return null;
    }

    // Deduplicate identical hashes within the revision, and for first-time scans (releases.scan IS NULL)
    // skip individual artifacts (such as unchanged shared `.gzla` asset packs or platform `.gzl` blobs)
    // that already have a fresh, non-infected `clean` verdict in `package_scans`. Manual rescans of
    // already-scanned releases (`releases.scan IS NOT NULL`) always scan every artifact fresh.
    const dedupedAll: ClaimedScanPackage[] = [];
    const seenAll = new Set<string>();
    for (const art of allArtifacts) {
      const sha = art.sha256.toLowerCase();
      if (seenAll.has(sha)) continue;
      seenAll.add(sha);
      dedupedAll.push(art);
    }

    let packages = dedupedAll;
    if (claimed.releaseScan === null) {
      const shas = [...seenAll];
      const cachedRows = await queryAll<{
        sha256: string;
        defs_version: string;
        engine: string;
        report_json: ScanReport | string;
      }>(
        pgWrite(env),
        `SELECT ps.sha256, ps.defs_version, ps.engine, ps.report_json
           FROM package_scans ps
          WHERE ps.sha256 = ANY($1::text[])
            AND ps.verdict = 'clean'
            AND ps.defs_version <> 'bootstrap-baseline'
            AND ps.scanned_at >= now() - interval '${CACHE_TTL_INTERVAL}'
            AND NOT EXISTS (SELECT 1 FROM infected i WHERE i.sha256 = ps.sha256)`,
        [shas],
      );
      if (cachedRows.length > 0) {
        const cachedClean = new Map(cachedRows.map((r) => [r.sha256.toLowerCase(), r]));
        const uncached = dedupedAll.filter((art) => !cachedClean.has(art.sha256.toLowerCase()));
        if (uncached.length > 0) {
          packages = uncached;
        } else if (deps) {
          // Every artifact hit a fresh clean verdict since the job was queued: settle directly.
          let filesScanned = 0;
          let squashfsUnpacked = 0;
          let cachedDefs = cachedRows[0]!.defs_version;
          let cachedEngine = cachedRows[0]!.engine;
          for (const row of cachedRows) {
            const parsed =
              typeof row.report_json === "string"
                ? (JSON.parse(row.report_json) as Partial<ScanReport>)
                : row.report_json;
            filesScanned += Number(parsed?.files_scanned ?? 0);
            squashfsUnpacked += Number(parsed?.squashfs_unpacked ?? 0);
            if (row.defs_version) cachedDefs = row.defs_version;
            if (row.engine) cachedEngine = row.engine;
          }
          const done = await completeScan(
            env,
            {
              job_id: claimed.id,
              repo: claimed.repo,
              tag: claimed.tag,
              revision: claimed.revision,
              verdict: "clean",
              report: {
                engine: cachedEngine,
                defs_version: cachedDefs,
                duration_ms: 0,
                files_scanned: filesScanned,
                squashfs_unpacked: squashfsUnpacked,
                findings: [],
                scanned_at: new Date().toISOString(),
                cached: true,
              },
              package_verdicts: [],
            },
            deps,
          );
          if (done.applied || done.reason === "stale") {
            return null;
          }
        }
      }
    }

    return {
      id: claimed.id,
      repo: claimed.repo,
      tag: claimed.tag,
      revision: claimed.revision,
      mode: claimed.mode,
      attempt: claimed.attempt,
      packages,
    };
  } catch (err) {
    await markScanJobRetry(env, claimed.id, "claim_prepare_failed", true, deps).catch(() => {});
    throw err;
  }
}

/** Mark a running scan job as retryable or permanently failed, clearing its lease and settling failed scanning releases. */
export async function markScanJobRetry(
  env: Env,
  id: string,
  error: string,
  retryable: boolean,
  deps?: Pick<ScanDeps, "settle">,
): Promise<boolean> {
  const code = safeCode(error);
  const res = await withTransaction(env, async (tx) => {
    const job = await queryOne<{ attempts: number; repo: string; tag: string; revision: number }>(
      tx,
      "SELECT attempts, repo, tag, revision FROM scan_jobs WHERE id = $1 AND status IN ('queued', 'running', 'retry') FOR UPDATE",
      [id],
    );
    if (!job) return { retry: false, failedTarget: null as MirrorJob | null };
    const retry = retryable && job.attempts < MAX_SCAN_ATTEMPTS;
    const delaySec = Math.min(60 * Math.max(1, job.attempts), 600);
    await tx.query(
      `UPDATE scan_jobs
          SET status = $2, stage = $2, error = $3,
              worker_id = NULL, lease_expires_at = NULL,
              dispatched_at = CASE WHEN $2 = 'retry' THEN now() ELSE NULL END,
              updated_at = now(),
              available_at = now() + ($4 * interval '1 second'),
              finished_at = CASE WHEN $2 = 'failed' THEN now() END
        WHERE id = $1`,
      [id, retry ? "retry" : "failed", code, retry ? delaySec : 0],
    );
    let failedTarget: MirrorJob | null = null;
    if (!retry) {
      const upd = await tx.query(
        `UPDATE releases
            SET status = 'failed', error = $4, updated_at = now()
          WHERE repo = $1 AND tag = $2 AND revision = $3 AND status = 'scanning'`,
        [job.repo, job.tag, job.revision, `scan_failed: ${code}`],
      );
      if (upd.rowCount) {
        failedTarget = { repo: job.repo, tag: job.tag, revision: job.revision };
      }
    }
    return { retry, failedTarget };
  });
  if (res.failedTarget && deps) {
    await deps.settle(env, res.failedTarget, "failed").catch((err) => {
      console.error("failed scan settle deferred", res.failedTarget, err);
    });
  }
  return res.retry;
}

/**
 * Commit a scanner verdict atomically against release revision freshness.
 * Infected verdicts always quarantine via `reportInfected()`, even in shadow mode.
 * Review verdicts quarantine only in enforce mode (or while `releases.status === 'scanning'`),
 * and never pollute the global `infected` hash table.
 */
export async function completeScan(
  env: Env,
  input: ScanCompletion,
  deps: Pick<ScanDeps, "reportInfected" | "settle">,
): Promise<{ applied: boolean; reason?: string }> {
  const target: MirrorJob = { repo: input.repo, tag: input.tag, revision: input.revision };
  const reportJson = JSON.stringify(input.report);
  const nextJobStatus =
    input.verdict === "clean" ? "complete" : input.verdict === "review" ? "quarantined" : "infected";

  // For infected verdicts, persist confirmed quarantine FIRST before transitioning `scan_jobs`
  // to terminal `'infected'`, so a transient DB/R2 error leaves the job retryable.
  if (input.verdict === "infected") {
    const check = await queryOne<{ status: string }>(
      pgWrite(env),
      "SELECT status FROM releases WHERE repo = $1 AND tag = $2 AND revision = $3",
      [input.repo, input.tag, input.revision],
    );
    if (!check || check.status === "failed") {
      await pgWrite(env).query(
        `UPDATE scan_jobs
            SET status = 'stale', stage = 'stale', error = 'release_changed',
                lease_expires_at = NULL, finished_at = now(), updated_at = now()
          WHERE id = $1 AND status IN ('queued', 'running', 'retry')`,
        [input.job_id],
      );
      return { applied: false, reason: "stale" };
    }
    const infectedShas = [
      ...new Set(
        (input.package_verdicts ?? [])
          .filter((entry) => entry.verdict === "infected" && /^[0-9a-f]{64}$/i.test(entry.sha256))
          .map((entry) => entry.sha256.toLowerCase()),
      ),
    ];
    const fallbackShas =
      infectedShas.length > 0
        ? infectedShas
        : [
            ...new Set(
              input.report.findings
                .filter((f) => f.severity === "high" && /^[0-9a-f]{64}$/i.test(f.package_sha256))
                .map((f) => f.package_sha256.toLowerCase()),
            ),
          ];
    const firstRule = input.report.findings[0]?.rule;
    const errText = `malware scan failed (${input.report.engine})${firstRule ? `: ${firstRule}` : ""}`;
    // If reportInfected throws, scan_jobs stays running/retryable and the queue retries delivery.
    await deps.reportInfected(env, target, reportJson, errText, fallbackShas);

    await withTransaction(env, async (tx) => {
      for (const entry of input.package_verdicts ?? []) {
        if (!/^[0-9a-f]{64}$/i.test(entry.sha256)) continue;
        await tx.query(
          `INSERT INTO package_scans (sha256, verdict, defs_version, engine, report_json, scanned_at)
           VALUES ($1, $2, $3, $4, $5::jsonb, now())
           ON CONFLICT (sha256) DO UPDATE SET
             verdict = EXCLUDED.verdict,
             defs_version = EXCLUDED.defs_version,
             engine = EXCLUDED.engine,
             report_json = EXCLUDED.report_json,
             scanned_at = now()`,
          [
            entry.sha256.toLowerCase(),
            entry.verdict,
            input.report.defs_version.slice(0, 120),
            input.report.engine.slice(0, 100),
            JSON.stringify(entry.report),
          ],
        );
      }
      await tx.query(
        `UPDATE scan_jobs
            SET status = 'infected', stage = 'infected', defs_version = $2, report_json = $3::jsonb,
                error = NULL, lease_expires_at = NULL, finished_at = now(), updated_at = now()
          WHERE id = $1`,
        [input.job_id, input.report.defs_version.slice(0, 120), reportJson],
      );
    });
    return { applied: true };
  }

  const outcome = await withTransaction(env, async (tx) => {
    // Global lock order: infected:global -> release:ptr:<repo> -> gizlets (parent) -> releases -> scan_jobs.
    if (input.verdict === "clean") {
      await tx.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('infected:global', 0))");
    }
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`release:ptr:${input.repo}`]);
    await tx.query("SELECT 1 FROM gizlets WHERE repo = $1 FOR NO KEY UPDATE", [input.repo]);
    const rel = await queryOne<{ status: string; warnings: unknown }>(
      tx,
      "SELECT status, warnings FROM releases WHERE repo = $1 AND tag = $2 AND revision = $3 FOR UPDATE",
      [input.repo, input.tag, input.revision],
    );
    const job = await queryOne<{ mode: ScanMode }>(
      tx,
      "SELECT mode FROM scan_jobs WHERE id = $1 FOR UPDATE",
      [input.job_id],
    );
    if (!rel || rel.status === "failed") {
      if (job) {
        await tx.query(
          `UPDATE scan_jobs
              SET status = 'stale', stage = 'stale', error = 'release_changed',
                  lease_expires_at = NULL, finished_at = now(), updated_at = now()
            WHERE id = $1`,
          [input.job_id],
        );
      }
      return { applied: false as const, reason: "stale" };
    }

    const entries = input.package_verdicts ?? [];
    for (const entry of entries) {
      if (!/^[0-9a-f]{64}$/i.test(entry.sha256)) continue;
      await tx.query(
        `INSERT INTO package_scans (sha256, verdict, defs_version, engine, report_json, scanned_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, now())
         ON CONFLICT (sha256) DO UPDATE SET
           verdict = EXCLUDED.verdict,
           defs_version = EXCLUDED.defs_version,
           engine = EXCLUDED.engine,
           report_json = EXCLUDED.report_json,
           scanned_at = now()`,
        [
          entry.sha256.toLowerCase(),
          entry.verdict,
          input.report.defs_version.slice(0, 120),
          input.report.engine.slice(0, 100),
          JSON.stringify(entry.report),
        ],
      );
    }

    if (job) {
      await tx.query(
        `UPDATE scan_jobs
            SET status = $2, stage = $2, defs_version = $3, report_json = $4::jsonb,
                error = NULL, lease_expires_at = NULL, finished_at = now(), updated_at = now()
          WHERE id = $1`,
        [input.job_id, nextJobStatus, input.report.defs_version.slice(0, 120), reportJson],
      );
    }

    const mode: ScanMode = job?.mode ?? scanModeOf(env);
    let becameReady = false;
    if (input.verdict === "clean") {
      const cleanUpd = await tx.query(
        `UPDATE releases
            SET scan = 'clean', scan_report = $1::jsonb,
                status = CASE WHEN status = 'scanning' THEN 'ready' ELSE status END,
                error = CASE WHEN status = 'scanning' THEN NULL ELSE error END,
                updated_at = now()
          WHERE repo = $2 AND tag = $3 AND revision = $4
            AND NOT EXISTS (
              SELECT 1 FROM packages p JOIN infected i ON i.sha256 = p.sha256
               WHERE p.repo = $2 AND p.tag = $3 AND p.revision = $4
              UNION ALL
              SELECT 1 FROM release_assets a JOIN infected i ON i.sha256 = a.sha256
               WHERE a.repo = $2 AND a.tag = $3 AND a.revision = $4 AND a.sha256 IS NOT NULL
              UNION ALL
              SELECT 1 FROM package_lineage l JOIN infected i ON i.sha256 = l.source_sha256
               WHERE l.repo = $2 AND l.tag = $3
            )`,
        [reportJson, input.repo, input.tag, input.revision],
      );
      if (!cleanUpd.rowCount) {
        return { applied: false as const, reason: "infected_conflict" };
      }
      becameReady = rel.status === "scanning";
    } else if (input.verdict === "review") {
      await tx.query(
        `UPDATE releases
            SET scan = 'review', scan_report = $1::jsonb,
                status = CASE WHEN status = 'scanning' OR $5 = 'enforce' THEN 'quarantined' ELSE status END,
                error = CASE WHEN status = 'scanning' OR $5 = 'enforce' THEN 'awaiting security review' ELSE error END,
                updated_at = now()
          WHERE repo = $2 AND tag = $3 AND revision = $4`,
        [reportJson, input.repo, input.tag, input.revision, mode],
      );
    }
    return { applied: true as const, becameReady };
  });

  if (!outcome.applied) return outcome;

  if (input.verdict === "clean") {
    if (outcome.becameReady) {
      try {
        await deps.settle(env, target, "ready");
      } catch (err) {
        console.error("clean scan settle failed; enqueueing mirror recovery", target, err);
        if (env.MIRROR) {
          await env.MIRROR.send(target);
        } else {
          throw err;
        }
      }
      // Enforce-mode releases transition to 'ready' here (triggering quality_ready), so push
      // Firefly scoring immediately instead of waiting for the 30-minute outbox cron.
      await dispatchQuality(env, target).catch((err) => {
        console.error("clean scan quality dispatch deferred", target, err);
      });
    }
    await rescore(env, target.repo).catch((err) => {
      console.error("clean scan rescore deferred", target, err);
    });
  }
  return { applied: true };
}

/** Reclaim expired `scan_jobs` leases, fail and settle exhausted enforce-mode releases, and re-dispatch pending jobs. */
export async function requeueStuckScans(env: Env, deps?: Pick<ScanDeps, "settle">): Promise<number> {
  const db = pgWrite(env);
  const exhausted = await queryAll<{ repo: string; tag: string; revision: number }>(
    db,
    `UPDATE scan_jobs
        SET status = CASE WHEN attempts >= $1 THEN 'failed' ELSE 'retry' END,
            stage = 'lease_expired',
            error = 'lease_expired',
            worker_id = NULL,
            lease_expires_at = NULL,
            dispatched_at = NULL,
            updated_at = now(),
            available_at = now(),
            finished_at = CASE WHEN attempts >= $1 THEN now() END
      WHERE status = 'running'
        AND COALESCE(lease_expires_at, updated_at + interval '${SCAN_LEASE_INTERVAL}') < now()
      RETURNING repo, tag, revision`,
    [MAX_SCAN_ATTEMPTS],
  );
  for (const row of exhausted) {
    const failedRel = await db.query(
      `UPDATE releases r
          SET status = 'failed', error = 'scan_failed: lease_expired', updated_at = now()
        WHERE r.repo = $1 AND r.tag = $2 AND r.revision = $3 AND r.status = 'scanning'
          AND EXISTS (
            SELECT 1 FROM scan_jobs j
             WHERE j.repo = r.repo AND j.tag = r.tag AND j.revision = r.revision
               AND j.status = 'failed' AND j.error = 'lease_expired'
               AND NOT EXISTS (
                 SELECT 1 FROM scan_jobs active
                  WHERE active.repo = r.repo AND active.tag = r.tag AND active.revision = r.revision
                    AND active.status IN ('queued', 'running', 'retry', 'complete')
               )
          )`,
      [row.repo, row.tag, row.revision],
    );
    if (failedRel.rowCount && deps) {
      await deps.settle(env, row, "failed").catch((err) => {
        console.error("exhausted scan settle deferred", row, err);
      });
    }
  }
  if (!env.SCAN) return 0;
  const pending = await queryAll<ScanJobMessage>(
    db,
    `WITH picked AS (
       SELECT id
         FROM scan_jobs
        WHERE status IN ('queued', 'retry')
          AND available_at <= now()
          AND (
            (dispatched_at IS NULL AND (stage = 'lease_expired' OR created_at <= now() - interval '1 minute'))
            OR dispatched_at <= now() - interval '${SCAN_REQUEUE_INTERVAL}'
          )
        ORDER BY seq ASC
        LIMIT ${SCAN_REQUEUE_LIMIT}
        FOR UPDATE SKIP LOCKED
     )
     UPDATE scan_jobs j
        SET dispatched_at = now()
       FROM picked
      WHERE j.id = picked.id
     RETURNING j.id, j.repo, j.tag, j.revision`,
  );
  return sendScanBatch(env, pending);
}
