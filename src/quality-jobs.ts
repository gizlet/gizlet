import { DEFAULT_FIREFLY_RULES, isFireflyRuleId, type FireflyRuleConfig } from './firefly-rules.ts';
import type { Env, MirrorJob } from './env.ts';
import { pgWrite, queryAll, queryOne, withTransaction } from './pg.ts';
import { gradeFor, judgePackage, JUDGER_NAME, JUDGER_VERSION } from './quality-judge.ts';

export interface FireflyRuleConfigResponse {
  version: number;
  updated_by: string | null;
  updated_at: string;
  rules: Array<FireflyRuleConfig & { updated_at: string }>;
}

export async function getFireflyRules(env: Env): Promise<FireflyRuleConfigResponse> {
  const db = pgWrite(env);
  const [cfg, rows] = await Promise.all([
    queryOne<{ version: number; updated_by: string | null; updated_at: Date | string }>(
      db,
      `SELECT version, updated_by, updated_at FROM firefly_scoring_config WHERE id = 1`,
    ),
    queryAll<{
      rule: string;
      category: FireflyRuleConfig['category'];
      label: string;
      description: string;
      deduction: number;
      enabled: boolean;
      params: unknown;
      sort_order: number;
      updated_at: Date | string;
    }>(db, `SELECT rule, category, label, description, deduction, enabled, params, sort_order, updated_at
              FROM firefly_rule_config ORDER BY sort_order ASC, rule ASC`),
  ]);
  const rules: Array<FireflyRuleConfig & { updated_at: string }> = rows.length
    ? rows
        .filter((r) => isFireflyRuleId(r.rule))
        .map((r) => ({
          rule: r.rule as FireflyRuleConfig['rule'],
          category: r.category,
          label: r.label,
          description: r.description,
          deduction: Number(r.deduction),
          enabled: Boolean(r.enabled),
          params: (r.params && typeof r.params === 'object' && !Array.isArray(r.params) ? r.params : {}) as Record<string, number>,
          sort_order: Number(r.sort_order),
          updated_at: new Date(r.updated_at).toISOString(),
        }))
    : DEFAULT_FIREFLY_RULES.map((r) => ({ ...r, params: { ...r.params }, updated_at: new Date(0).toISOString() }));
  return {
    version: cfg ? Number(cfg.version) : 1,
    updated_by: cfg?.updated_by ?? 'system',
    updated_at: cfg?.updated_at ? new Date(cfg.updated_at).toISOString() : new Date(0).toISOString(),
    rules,
  };
}

// Reserve a conservative budget before either inference. An interrupted attempt keeps its
// reservation so an outage or repeated delivery cannot silently reset the account budget.
const RESERVATION = 100;
const ATTEMPTS = 3;
const FIREFLY_TRACK = 'firefly';
const FIREFLY_WORKER_ID = 'cf-queue:gizlet-quality';
const DISPATCH_BATCH_SIZE = 100;
const DISPATCH_CRON_MAX_BATCHES = 5;
const DISPATCH_REQUEUE_INTERVAL = '30 minutes';
const REFILL_INFLIGHT_TARGET = 50;
export const PULL_TRACKS = ['deep_ai', 'device_perf'] as const;
export type PullTrack = (typeof PULL_TRACKS)[number];
export const QUALITY_RULE_ID_RE = /^[A-Za-z0-9_.:-]{1,64}$/;
const PULL_LEASE_INTERVAL = '30 minutes';

export function qualityPackageUrl(
  env: Pick<Env, 'DL_ORIGIN'>,
  p: { repo: string; tag: string; file: string; sha256: string },
): string {
  const dlBase = (env.DL_ORIGIN || 'https://dl.gizlet.io').replace(/\/+$/, '');
  return `${dlBase}/${p.repo}/${encodeURIComponent(p.tag)}/${p.file.split('/').map(encodeURIComponent).join('/')}?sha256=${encodeURIComponent(p.sha256)}`;
}

export function isPullTrack(value: unknown): value is PullTrack {
  return value === 'deep_ai' || value === 'device_perf';
}

export type QualityFormulaMode = 'weighted_mean_renorm' | 'weighted_mean_fill_missing';

export interface QualityTrackConfig {
  track: 'firefly' | 'deep_ai' | 'device_perf';
  label: string;
  description: string;
  mode: 'push' | 'pull';
  weight: number;
  missing_score: number;
  enabled: boolean;
  sort_order: number;
  updated_at: string;
}

export interface QualityFormulaConfig {
  version: number;
  mode: QualityFormulaMode;
  expression: string;
  rank_factor_base: number;
  rank_factor_span: number;
  updated_by: string | null;
  updated_at: string;
  tracks: QualityTrackConfig[];
}

export interface PullClaimedJob {
  job_id: string;
  repo: string;
  tag: string;
  revision: number;
  file: string;
  target: string;
  tier: string;
  sha256: string;
  track: PullTrack;
  dry_run: boolean;
  attempt: number;
  object: string;
  size: number;
  download_url: string;
  spec: unknown;
  lease_expires_at: string;
}

export interface PullFinding {
  rule: string;
  severity: 'issue' | 'warning' | 'suggestion';
  deduction: number;
  evidence: string;
  fix: string;
}

export interface PullSubmission {
  job_id: string;
  worker_id: string;
  attempt: number;
  score: number;
  grade: string;
  summary: string;
  findings: PullFinding[];
  meta?: Record<string, unknown>;
  judger_name?: string;
  judger_version?: string;
}
interface Job {
  id: string; repo: string; tag: string; revision: number; file: string; target: string;
  tier: string; sha256: string; dry_run: boolean; attempts: number; judger_name: string; judger_version: string;
  track: string; worker_id: string | null; lease_expires_at: Date | string | null;
}
interface Input { spec: unknown; size: number; object: string; sharedJava8: boolean }
const currentPackage = `SELECT p.size,p.object,r.spec_json AS spec,
    EXISTS (SELECT 1 FROM gizlets rt JOIN releases rr ON rr.repo=rt.repo AND rr.tag=rt.stable_tag
      JOIN packages rp ON (rp.repo,rp.tag,rp.revision)=(rr.repo,rr.tag,rr.revision)
      WHERE rt.repo='github.com/gizlet/runtime-java8' AND rt.kind='runtime' AND rt.visibility='listed'
        AND rt.publish AND NOT rt.private AND rr.status='ready' AND rr.mirrored
        AND rp.target=p.target AND (rp.tier=p.tier OR rp.tier='lite') AND rp.object IS NOT NULL) AS "sharedJava8"
  FROM gizlet_review_jobs j JOIN packages p USING(repo,tag,revision,file,sha256,target,tier)
  JOIN releases r USING(repo,tag,revision) JOIN gizlets g USING(repo)
  WHERE j.id=$1 AND p.object IS NOT NULL AND p.size IS NOT NULL AND r.status='ready' AND r.mirrored
    AND g.visibility <> 'blocked' AND NOT EXISTS (
      SELECT 1 FROM gizlet_review_jobs newer WHERE newer.repo=j.repo AND newer.tag=j.tag AND newer.file=j.file
        AND newer.revision=j.revision AND newer.track=j.track AND newer.dry_run=j.dry_run AND newer.seq>j.seq)`;

async function sendQualityBatch(env: Env, pool: ReturnType<typeof pgWrite>, ids: string[]): Promise<number> {
  if (!ids.length || !env.QUALITY) return 0;
  try {
    await env.QUALITY.sendBatch(ids.map((id) => ({ body: { id } })));
    return ids.length;
  } catch (err) {
    await pool
      .query(
        `UPDATE gizlet_review_jobs
            SET dispatched_at = NULL
          WHERE id = ANY($1::text[]) AND status IN ('queued', 'retry')`,
        [ids],
      )
      .catch(() => {});
    throw err;
  }
}

/** Only dispatch persisted publication/manual jobs. Never discover old releases on a cron. */
export async function dispatchQuality(env: Env, publication?: MirrorJob): Promise<number> {
  if (!env.QUALITY) return 0;
  const pool = pgWrite(env);
  if (!publication) {
    await pool.query(
      `UPDATE gizlet_review_jobs
          SET status = CASE WHEN attempts >= $1 THEN 'failed' ELSE 'retry' END,
              stage = 'lease_expired', error = 'lease_expired',
              worker_id = NULL, lease_expires_at = NULL, dispatched_at = NULL,
              updated_at = now(), available_at = now(),
              finished_at = CASE WHEN attempts >= $1 THEN now() END
        WHERE track = $2 AND status = 'running'
          AND COALESCE(lease_expires_at, updated_at + interval '20 minutes') < now()`,
      [ATTEMPTS, FIREFLY_TRACK],
    );
  }
  const maxBatches = publication ? 1 : DISPATCH_CRON_MAX_BATCHES;
  let total = 0;
  for (let batch = 0; batch < maxBatches; batch++) {
    const picked = await queryAll<{ id: string }>(
      pool,
      `WITH picked AS (
         SELECT id
           FROM gizlet_review_jobs
          WHERE track = $1 AND status IN ('queued', 'retry') AND available_at <= now()
            AND (dispatched_at IS NULL OR dispatched_at <= now() - interval '${DISPATCH_REQUEUE_INTERVAL}')
            ${publication ? `AND repo = $2 AND tag = $3 AND revision = $4 AND source = 'auto'` : ''}
          ORDER BY seq ASC
          LIMIT ${DISPATCH_BATCH_SIZE}
          FOR UPDATE SKIP LOCKED
       )
       UPDATE gizlet_review_jobs j
          SET dispatched_at = now()
         FROM picked
        WHERE j.id = picked.id
       RETURNING j.id`,
      publication ? [FIREFLY_TRACK, publication.repo, publication.tag, publication.revision] : [FIREFLY_TRACK],
    );
    if (!picked.length) break;
    total += await sendQualityBatch(env, pool, picked.map((row) => row.id));
    if (picked.length < DISPATCH_BATCH_SIZE) break;
  }
  return total;
}

/**
 * Push-driven continuous backlog feeder called after a Firefly queue message finishes.
 * Keeps a bounded in-flight window buffered in `gizlet-quality` until all ready undispatched
 * jobs are drained (or daily neuron budget is reached), then becomes a fast 0-row index check.
 */
export async function refillQuality(env: Env): Promise<number> {
  if (!env.QUALITY) return 0;
  const configured = Number(env.QUALITY_DAILY_NEURONS ?? 9000);
  const limit = Number.isFinite(configured) && configured >= 0 ? configured : 0;
  if (limit < RESERVATION) return 0;
  const pool = pgWrite(env);
  const picked = await queryAll<{ id: string }>(
    pool,
    `WITH budget AS (
       SELECT COALESCE(
         (SELECT neurons FROM quality_daily_usage WHERE day = (now() AT TIME ZONE 'UTC')::date),
         0
       ) AS used
     ),
     inflight AS (
       SELECT count(*) AS n
         FROM gizlet_review_jobs
        WHERE track = $1
          AND status IN ('queued', 'retry')
          AND dispatched_at IS NOT NULL
          AND dispatched_at > now() - interval '${DISPATCH_REQUEUE_INTERVAL}'
     ),
     picked AS (
       SELECT id
         FROM gizlet_review_jobs
        WHERE track = $1
          AND status IN ('queued', 'retry')
          AND available_at <= now()
          AND dispatched_at IS NULL
          AND (SELECT used FROM budget) + $2::float8 <= $3::float8
          AND (SELECT n FROM inflight) < $4
        ORDER BY seq ASC
        LIMIT ${DISPATCH_BATCH_SIZE}
        FOR UPDATE SKIP LOCKED
     )
     UPDATE gizlet_review_jobs j
        SET dispatched_at = now()
       FROM picked
      WHERE j.id = picked.id
     RETURNING j.id`,
    [FIREFLY_TRACK, RESERVATION, limit, REFILL_INFLIGHT_TARGET],
  );
  if (!picked.length) return 0;
  return sendQualityBatch(env, pool, picked.map((row) => row.id));
}

async function claim(env: Env, id: string) {
  return withTransaction(env, async tx => {
    const job = await queryOne<Job>(tx, `SELECT * FROM gizlet_review_jobs WHERE id=$1 AND track=$2 AND status IN ('queued','retry')
      AND available_at<=now() FOR UPDATE SKIP LOCKED`,[id, FIREFLY_TRACK]);
    if (!job) return null;
    const pkg = await queryOne<Input>(tx,currentPackage,[id]);
    if (!pkg || job.judger_name !== JUDGER_NAME || job.judger_version !== JUDGER_VERSION) {
      await tx.query(`UPDATE gizlet_review_jobs SET status='stale',stage='stale',worker_id=NULL,lease_expires_at=NULL,dispatched_at=NULL,finished_at=now(),updated_at=now(),error=$2 WHERE id=$1`,
        [id,pkg ? 'judger_changed' : 'package_changed']);
      return null;
    }
    const configured = Number(env.QUALITY_DAILY_NEURONS ?? 9000);
    const limit = Number.isFinite(configured) && configured >= 0 ? configured : 0;
    const reservation = await queryOne<{day:string}>(tx, `INSERT INTO quality_daily_usage(day,neurons)
      SELECT (now() AT TIME ZONE 'UTC')::date,$1::float8 WHERE $1::float8 <= $2::float8
      ON CONFLICT(day) DO UPDATE SET neurons=quality_daily_usage.neurons+EXCLUDED.neurons
      WHERE quality_daily_usage.neurons+EXCLUDED.neurons <= $2::float8 RETURNING day::text`,[RESERVATION,limit]);
    if (!reservation) {
      await tx.query(`UPDATE gizlet_review_jobs SET status='retry',stage='budget',worker_id=NULL,lease_expires_at=NULL,dispatched_at=NULL,updated_at=now(),
        available_at=(date_trunc('day', now() AT TIME ZONE 'UTC')+interval '1 day') AT TIME ZONE 'UTC' WHERE id=$1`,[id]);
      return null;
    }
    await tx.query(`UPDATE gizlet_review_jobs SET status='running',stage='analyzing',attempts=attempts+1,
      worker_id=$2,lease_expires_at=now()+interval '20 minutes',dispatched_at=NULL,updated_at=now(),started_at=now(),error=NULL WHERE id=$1`,[id, FIREFLY_WORKER_ID]);
    return {job,pkg,attempt:job.attempts+1,day:reservation.day};
  });
}

/** The queue is at-least-once. A worker never holds a database connection during inference. */
export async function runQuality(env: Env, id: string, judge: typeof judgePackage = judgePackage): Promise<number | null> {
  const claimed = await claim(env,id);
  if (!claimed) return null;
  const {job,pkg,attempt,day} = claimed;
  try {
    const {repo,tag,revision,file,target,tier,sha256} = job;
    const ruleCfg = judge === judgePackage ? await getFireflyRules(env).catch(() => null) : null;
    const {score,grade,summary,findings,neurons,...meta} = await judge(
      env,
      {repo,tag,revision,file,target,tier,sha256,...pkg},
      ruleCfg ? { rules: ruleCfg.rules, rulesVersion: ruleCfg.version } : undefined,
    );
    const expected = Math.max(0,100-findings.reduce((sum,f) => sum + f.deduction,0));
    if (score !== expected || grade !== gradeFor(score) || !Number.isFinite(neurons) || neurons < 0 ||
      findings.some(f => !Number.isInteger(f.deduction) || f.deduction < 0 || (f.severity !== 'issue' && f.deduction !== 0))) {
      throw new Error('invalid_review');
    }
    await withTransaction(env, async tx => {
      const active = await queryOne(tx,`SELECT id FROM gizlet_review_jobs WHERE id=$1 AND status='running' AND attempts=$2 FOR UPDATE`,[id,attempt]);
      if (!active) return;
      await tx.query(`UPDATE quality_daily_usage SET neurons=greatest(0,neurons-$2::float8+$3::float8) WHERE day=$1::date`,[day,RESERVATION,neurons]);
      const current = await queryOne(tx,currentPackage+' FOR SHARE OF p,r,g',[id]);
      if (current) {
        await tx.query(`INSERT INTO gizlet_reviews(job_id,score,grade,summary,findings,meta) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb)`,
          [id,score,grade,summary,JSON.stringify(findings),JSON.stringify({...meta,build:env.CF_VERSION_METADATA?.id ?? 'local'})]);
      }
      await tx.query(`UPDATE gizlet_review_jobs SET status=$2,stage=$2,lease_expires_at=NULL,updated_at=now(),finished_at=now(),neurons=neurons+$3 WHERE id=$1`,
        [id,current ? 'complete' : 'stale',neurons]);
    });
    return null;
  } catch (err) {
    const retry = attempt < ATTEMPTS;
    const delay = retry ? 30 * attempt : 0;
    // Never persist the remote error body, prompt, or untrusted package data.
    const error = err instanceof Error && /^(?:quality_|invalid_review|ai_|clef_|glm_)[a-z_]{0,40}$/.test(err.message) ? err.message : 'assessment_failed';
    await pgWrite(env).query(`UPDATE gizlet_review_jobs SET status=$3,stage=$3,error=$4,worker_id=NULL,lease_expires_at=NULL,
      dispatched_at=CASE WHEN $3='retry' THEN now() ELSE NULL END,updated_at=now(),
      available_at=now()+$5*interval '1 second',finished_at=CASE WHEN $3='failed' THEN now() END
      WHERE id=$1 AND status='running' AND attempts=$2`,[id,attempt,retry ? 'retry' : 'failed',error,delay]);
    return retry ? delay+1 : null;
  }
}

export async function getQualityFormula(env: Env): Promise<QualityFormulaConfig> {
  const db = pgWrite(env);
  const [cfg, tracks] = await Promise.all([
    queryOne<{
      version: number;
      mode: QualityFormulaMode;
      expression: string;
      rank_factor_base: number;
      rank_factor_span: number;
      updated_by: string | null;
      updated_at: Date | string;
    }>(db, `SELECT version, mode, expression, rank_factor_base, rank_factor_span, updated_by, updated_at
              FROM quality_formula_config WHERE id = 1`),
    queryAll<{
      track: 'firefly' | 'deep_ai' | 'device_perf';
      label: string;
      description: string;
      mode: 'push' | 'pull';
      weight: number;
      missing_score: number;
      enabled: boolean;
      sort_order: number;
      updated_at: Date | string;
    }>(db, `SELECT track, label, description, mode, weight, missing_score, enabled, sort_order, updated_at
              FROM quality_tracks ORDER BY sort_order ASC, track ASC`),
  ]);
  const mode: QualityFormulaMode = cfg?.mode === 'weighted_mean_renorm' ? 'weighted_mean_renorm' : 'weighted_mean_fill_missing';
  return {
    version: cfg ? Number(cfg.version) : 1,
    mode,
    expression: cfg?.expression ?? 'round(sum(coalesce(track.score, track.missing_score) * track.weight) / sum(track.weight)) over enabled tracks',
    rank_factor_base: cfg ? Number(cfg.rank_factor_base) : 0.5,
    rank_factor_span: cfg ? Number(cfg.rank_factor_span) : 0.5,
    updated_by: cfg?.updated_by ?? 'system',
    updated_at: cfg?.updated_at ? new Date(cfg.updated_at).toISOString() : new Date(0).toISOString(),
    tracks: tracks.map((t) => ({
      track: t.track,
      label: t.label,
      description: t.description,
      mode: t.mode,
      weight: Number(t.weight),
      missing_score: Number(t.missing_score ?? 50),
      enabled: Boolean(t.enabled),
      sort_order: Number(t.sort_order),
      updated_at: new Date(t.updated_at).toISOString(),
    })),
  };
}

/** Claim queued/retryable pull-lane jobs (`deep_ai` or `device_perf`) with a 30-minute lease. */
export async function claimPullQualityJobs(
  env: Env,
  track: PullTrack,
  workerId: string,
  limit = 1,
): Promise<PullClaimedJob[]> {
  const safeWorker = workerId.trim().slice(0, 120);
  if (!safeWorker) return [];
  const cap = Math.min(5, Math.max(1, Math.trunc(limit) || 1));
  return withTransaction(env, async (tx) => {
    await tx.query(
      `UPDATE gizlet_review_jobs
          SET status = CASE WHEN attempts >= $1 THEN 'failed' ELSE 'retry' END,
              stage = 'lease_expired',
              error = 'lease_expired',
              worker_id = NULL,
              lease_expires_at = NULL,
              updated_at = now(),
              available_at = now(),
              finished_at = CASE WHEN attempts >= $1 THEN now() END
        WHERE track = $2 AND status = 'running'
          AND COALESCE(lease_expires_at, updated_at + interval '${PULL_LEASE_INTERVAL}') < now()`,
      [ATTEMPTS, track],
    );
    const out: PullClaimedJob[] = [];
    for (let i = 0; i < cap; i++) {
      const job = await queryOne<Job>(
        tx,
        `SELECT * FROM gizlet_review_jobs
          WHERE track = $1 AND status IN ('queued', 'retry') AND available_at <= now()
          ORDER BY seq ASC
          LIMIT 1
          FOR UPDATE SKIP LOCKED`,
        [track],
      );
      if (!job) break;
      const pkg = await queryOne<Input>(tx, currentPackage, [job.id]);
      if (!pkg) {
        await tx.query(
          `UPDATE gizlet_review_jobs
              SET status = 'stale', stage = 'stale', worker_id = NULL, lease_expires_at = NULL,
                  finished_at = now(), updated_at = now(), error = 'package_changed'
            WHERE id = $1`,
          [job.id],
        );
        continue;
      }
      const updated = await queryOne<{ lease_expires_at: Date | string }>(
        tx,
        `UPDATE gizlet_review_jobs
            SET status = 'running', stage = 'claimed', attempts = attempts + 1,
                worker_id = $2, lease_expires_at = now() + interval '${PULL_LEASE_INTERVAL}',
                started_at = now(), updated_at = now(), error = NULL
          WHERE id = $1
          RETURNING lease_expires_at`,
        [job.id, safeWorker],
      );
      out.push({
        job_id: job.id,
        repo: job.repo,
        tag: job.tag,
        revision: job.revision,
        file: job.file,
        target: job.target,
        tier: job.tier,
        sha256: job.sha256,
        track,
        dry_run: Boolean(job.dry_run),
        attempt: job.attempts + 1,
        object: pkg.object,
        size: Number(pkg.size),
        download_url: qualityPackageUrl(env, job),
        spec: pkg.spec,
        lease_expires_at: updated ? new Date(updated.lease_expires_at).toISOString() : new Date().toISOString(),
      });
    }
    return out;
  });
}

export async function heartbeatPullQualityJob(
  env: Env,
  jobId: string,
  workerId: string,
  attempt: number,
): Promise<{ ok: boolean; lease_expires_at: string | null }> {
  const safeWorker = workerId.trim().slice(0, 120);
  if (!jobId || !safeWorker || !Number.isInteger(attempt) || attempt < 1) {
    return { ok: false, lease_expires_at: null };
  }
  const row = await queryOne<{ lease_expires_at: Date | string }>(
    pgWrite(env),
    `UPDATE gizlet_review_jobs
        SET lease_expires_at = now() + interval '${PULL_LEASE_INTERVAL}',
            updated_at = now()
      WHERE id = $1 AND worker_id = $2 AND attempts = $3 AND track IN ('deep_ai', 'device_perf') AND status = 'running'
      RETURNING lease_expires_at`,
    [jobId, safeWorker, attempt],
  );
  return row ? { ok: true, lease_expires_at: new Date(row.lease_expires_at).toISOString() } : { ok: false, lease_expires_at: null };
}

function validatePullFindings(_track: PullTrack, score: number, grade: string, findings: unknown): PullFinding[] | null {
  if (!Number.isInteger(score) || score < 0 || score > 100) return null;
  if (grade !== gradeFor(score)) return null;
  if (!Array.isArray(findings) || findings.length > 100) return null;
  const cleaned: PullFinding[] = [];
  for (const item of findings) {
    if (!item || typeof item !== 'object') return null;
    const f = item as Record<string, unknown>;
    const rule = typeof f.rule === 'string' ? f.rule.trim().slice(0, 64) : '';
    const severity = f.severity;
    const deduction = Number(f.deduction ?? 0);
    const evidence = typeof f.evidence === 'string' ? f.evidence.trim().slice(0, 1000) : '';
    const fix = typeof f.fix === 'string' ? f.fix.trim().slice(0, 1000) : '';
    if (!rule || !QUALITY_RULE_ID_RE.test(rule)) return null;
    if (severity !== 'issue' && severity !== 'warning' && severity !== 'suggestion') return null;
    if (!Number.isInteger(deduction) || deduction < 0 || deduction > 100) return null;
    if (severity !== 'issue' && deduction !== 0) return null;
    cleaned.push({ rule, severity, deduction, evidence, fix });
  }
  return cleaned;
}

export async function submitPullQualityResult(
  env: Env,
  input: PullSubmission,
): Promise<{ applied: boolean; status?: 'complete' | 'stale' | 'rejected'; reason?: string }> {
  const safeWorker = input.worker_id.trim().slice(0, 120);
  if (!input.job_id || !safeWorker || !Number.isInteger(input.attempt) || input.attempt < 1) {
    return { applied: false, status: 'rejected', reason: 'invalid_worker' };
  }
  const summary = typeof input.summary === 'string' ? input.summary.trim().slice(0, 1000) : '';
  const judgerName = typeof input.judger_name === 'string' && input.judger_name.trim()
    ? input.judger_name.trim().slice(0, 64)
    : null;
  const judgerVersion = typeof input.judger_version === 'string' && input.judger_version.trim()
    ? input.judger_version.trim().slice(0, 32)
    : null;
  const meta = input.meta && typeof input.meta === 'object' && !Array.isArray(input.meta)
    ? input.meta
    : {};
  const metaJson = JSON.stringify({ ...meta, track: undefined, worker_id: safeWorker });
  if (metaJson.length > 16_384) return { applied: false, status: 'rejected', reason: 'invalid_review' };

  return withTransaction(env, async (tx) => {
    const job = await queryOne<Job>(
      tx,
      `SELECT * FROM gizlet_review_jobs
        WHERE id = $1 AND worker_id = $2 AND attempts = $3 AND track IN ('deep_ai', 'device_perf') AND status = 'running'
        FOR UPDATE`,
      [input.job_id, safeWorker, input.attempt],
    );
    if (!job) return { applied: false, status: 'rejected', reason: 'job_not_claimed' };
    const track = job.track as PullTrack;
    const findings = validatePullFindings(track, input.score, input.grade, input.findings);
    if (!findings) return { applied: false, status: 'rejected', reason: 'invalid_review' };

    const current = await queryOne<Input>(tx, `${currentPackage} FOR SHARE OF p, r, g`, [job.id]);
    if (!current) {
      await tx.query(
        `UPDATE gizlet_review_jobs
            SET status = 'stale', stage = 'stale', lease_expires_at = NULL,
                finished_at = now(), updated_at = now(), error = 'package_changed'
          WHERE id = $1`,
        [job.id],
      );
      return { applied: false, status: 'stale', reason: 'package_changed' };
    }
    await tx.query(
      `INSERT INTO gizlet_reviews (job_id, score, grade, summary, findings, meta)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
      [
        job.id,
        input.score,
        input.grade,
        summary,
        JSON.stringify(findings),
        JSON.stringify({ ...meta, track, worker_id: safeWorker }),
      ],
    );
    await tx.query(
      `UPDATE gizlet_review_jobs
          SET status = 'complete', stage = 'complete', lease_expires_at = NULL,
              finished_at = now(), updated_at = now(),
              judger_name = COALESCE($2, judger_name),
              judger_version = COALESCE($3, judger_version)
        WHERE id = $1`,
      [job.id, judgerName, judgerVersion],
    );
    return { applied: true, status: 'complete' };
  });
}

export interface DirectQualityReportInput {
  repo: string;
  track: PullTrack;
  score: number;
  grade?: string;
  summary?: string;
  findings?: unknown;
  meta?: Record<string, unknown>;
  judger_name?: string;
  judger_version?: string;
  worker_id?: string;
  tag?: string;
  revision?: number;
  file?: string;
  sha256?: string;
  target?: string;
  tier?: string;
  channel?: 'stable' | 'dev';
  dry_run?: boolean;
}

export interface DirectQualityReportResult {
  applied: boolean;
  status?: 'complete' | 'rejected' | 'not_found' | 'stale';
  reason?: string;
  job_id?: string;
  repo?: string;
  tag?: string;
  revision?: number;
  file?: string;
  target?: string;
  tier?: string;
  sha256?: string;
  track?: PullTrack;
  score?: number;
  grade?: string;
  judger_name?: string;
  judger_version?: string;
  composite?: { score: number; grade: string } | null;
}

/**
 * Direct one-step API submission for external evaluators (`deep_ai` or `device_perf`),
 * allowing a runner (e.g. Nana-chan or a hardware bench) to post a completed score
 * directly against a released package without pre-queuing via Dashboard.
 */
export async function submitDirectQualityReport(
  env: Env,
  input: DirectQualityReportInput,
): Promise<DirectQualityReportResult> {
  if (!isPullTrack(input.track)) {
    return { applied: false, status: 'rejected', reason: 'invalid_track' };
  }
  if (!Number.isInteger(input.score) || input.score < 0 || input.score > 100) {
    return { applied: false, status: 'rejected', reason: 'invalid_review' };
  }
  const grade = typeof input.grade === 'string' && input.grade.trim() ? input.grade.trim() : gradeFor(input.score);
  const findings = validatePullFindings(input.track, input.score, grade, input.findings ?? []);
  if (!findings) {
    return { applied: false, status: 'rejected', reason: 'invalid_review' };
  }
  const summary = typeof input.summary === 'string' ? input.summary.trim().slice(0, 1000) : '';
  const defaultJudger = input.track === 'deep_ai' ? 'DeepAI' : 'DevicePerf';
  const judgerName = typeof input.judger_name === 'string' && input.judger_name.trim()
    ? input.judger_name.trim().slice(0, 64)
    : defaultJudger;
  const judgerVersion = typeof input.judger_version === 'string' && input.judger_version.trim()
    ? input.judger_version.trim().slice(0, 32)
    : '1.0.0';
  const safeWorker = typeof input.worker_id === 'string' && input.worker_id.trim()
    ? input.worker_id.trim().slice(0, 120)
    : judgerName.slice(0, 120);
  const meta = input.meta && typeof input.meta === 'object' && !Array.isArray(input.meta)
    ? input.meta
    : {};
  const metaPayload = { ...meta, track: input.track, worker_id: safeWorker };
  const metaJson = JSON.stringify(metaPayload);
  if (metaJson.length > 16_384) {
    return { applied: false, status: 'rejected', reason: 'invalid_review' };
  }
  const dryRun = Boolean(input.dry_run);
  const tag = typeof input.tag === 'string' && input.tag.trim() ? input.tag.trim() : null;
  const file = typeof input.file === 'string' && input.file.trim() ? input.file.trim() : null;
  const sha256 = typeof input.sha256 === 'string' && input.sha256.trim() ? input.sha256.trim().toLowerCase() : null;
  const target = typeof input.target === 'string' && input.target.trim() ? input.target.trim() : null;
  const tier = typeof input.tier === 'string' && input.tier.trim() ? input.tier.trim() : null;
  const revision = input.revision !== undefined ? Number(input.revision) : null;
  if (revision !== null && (!Number.isInteger(revision) || revision < 1)) {
    return { applied: false, status: 'rejected', reason: 'invalid_package' };
  }
  if (sha256 !== null && !/^[0-9a-f]{64}$/.test(sha256)) {
    return { applied: false, status: 'rejected', reason: 'invalid_package' };
  }
  const channel = input.channel === 'stable' ? 'stable' : 'dev';

  return withTransaction(env, async (tx) => {
    const pkg = await queryOne<{
      repo: string;
      tag: string;
      revision: number;
      file: string;
      target: string;
      tier: string;
      sha256: string;
    }>(
      tx,
      `SELECT p.repo, p.tag, p.revision, p.file, p.target, p.tier, p.sha256
         FROM gizlets g
         JOIN releases r ON r.repo = g.repo
         JOIN packages p ON p.repo = r.repo AND p.tag = r.tag AND p.revision = r.revision
        WHERE g.repo = $1
          AND g.visibility <> 'blocked'
          AND r.status = 'ready' AND r.mirrored
          AND r.repository_id IS NOT DISTINCT FROM g.repository_id
          AND p.object IS NOT NULL AND p.sha256 IS NOT NULL AND p.file LIKE '%.gzl'
          AND ($2::text IS NULL OR r.tag = $2)
          AND ($3::integer IS NULL OR r.revision = $3)
          AND ($4::text IS NULL OR p.file = $4)
          AND ($5::text IS NULL OR p.target = $5)
          AND ($6::text IS NULL OR p.tier = $6)
          AND ($2::text IS NOT NULL OR CASE WHEN $7 = 'stable' THEN
                (g.stable_tag IS NOT NULL AND (r.tag = g.stable_tag OR r.tag = g.previous_stable_tag
                  OR (r.source = 'github' AND strpos(split_part(r.version, '+', 1), '-') = 0)))
                ELSE r.tag = g.latest_tag END)
        ORDER BY
          CASE WHEN $2::text IS NULL AND $7 = 'stable' THEN
            CASE WHEN r.tag = g.stable_tag THEN 0 WHEN r.tag = g.previous_stable_tag THEN 1 ELSE 2 END
          ELSE 0 END,
          CASE WHEN $2::text IS NULL AND $7 = 'stable' THEN
            string_to_array(substring(r.version from '^v?([0-9]+(?:[.][0-9]+)*)'), '.')::numeric[]
          ELSE NULL END DESC NULLS LAST,
          r.published_at DESC,
          (p.target = COALESCE($5, 'aarch64-unknown-linux-gnu')) DESC,
          (p.tier = COALESCE($6, 'lite')) DESC,
          p.file ASC
        LIMIT 1
        FOR SHARE OF p, r, g`,
      [input.repo, tag, revision, file, target, tier, channel],
    );
    if (!pkg) {
      return { applied: false, status: 'not_found', reason: 'package_not_found' };
    }
    if (sha256 && pkg.sha256.toLowerCase() !== sha256) {
      return { applied: false, status: 'stale', reason: 'package_changed' };
    }
    const inserted = await queryOne<{ id: string }>(
      tx,
      `INSERT INTO gizlet_review_jobs (
         repo, tag, revision, file, target, tier, sha256, source, actor, dry_run,
         track, judger_name, judger_version, status, stage, attempts,
         worker_id, started_at, finished_at
       ) VALUES (
         $1, $2, $3, $4, $5, $6, $7, 'manual', $8, $9,
         $10, $11, $12, 'complete', 'complete', 1,
         $8, now(), now()
       )
       RETURNING id`,
      [
        pkg.repo,
        pkg.tag,
        pkg.revision,
        pkg.file,
        pkg.target,
        pkg.tier,
        pkg.sha256,
        safeWorker,
        dryRun,
        input.track,
        judgerName,
        judgerVersion,
      ],
    );
    const jobId = inserted!.id;
    await tx.query(
      `INSERT INTO gizlet_reviews (job_id, score, grade, summary, findings, meta)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb)`,
      [jobId, input.score, grade, summary, JSON.stringify(findings), metaJson],
    );
    const comp = dryRun
      ? null
      : await queryOne<{ score: number; grade: string }>(
          tx,
          `SELECT score, grade FROM quality_scores
            WHERE repo = $1 AND tag = $2 AND revision = $3 AND file = $4 AND sha256 = $5`,
          [pkg.repo, pkg.tag, pkg.revision, pkg.file, pkg.sha256],
        );
    return {
      applied: true,
      status: 'complete',
      job_id: jobId,
      repo: pkg.repo,
      tag: pkg.tag,
      revision: Number(pkg.revision),
      file: pkg.file,
      target: pkg.target,
      tier: pkg.tier,
      sha256: pkg.sha256,
      track: input.track,
      score: input.score,
      grade,
      judger_name: judgerName,
      judger_version: judgerVersion,
      composite: comp ? { score: Number(comp.score), grade: comp.grade } : null,
    };
  });
}
