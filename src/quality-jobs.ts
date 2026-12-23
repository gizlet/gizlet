import type { Env, MirrorJob } from './env.ts';
import { pgWrite, queryAll, queryOne, withTransaction } from './pg.ts';
import { gradeFor, judgePackage, JUDGER_NAME, JUDGER_VERSION } from './quality-judge.ts';

// Reserve a conservative budget before either inference. An interrupted attempt keeps its
// reservation so an outage or repeated delivery cannot silently reset the account budget.
const RESERVATION = 100;
const ATTEMPTS = 3;
const FIREFLY_TRACK = 'firefly';
const FIREFLY_WORKER_ID = 'cf-queue:gizlet-quality';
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
        AND newer.revision=j.revision AND newer.dry_run=j.dry_run AND newer.seq>j.seq)`;

/** Only dispatch persisted publication/manual jobs. Never discover old releases on a cron. */
export async function dispatchQuality(env: Env, publication?: MirrorJob) {
  if (!env.QUALITY) return;
  const pool = pgWrite(env);
  if (!publication) {
    await pool.query(`UPDATE gizlet_review_jobs SET status=CASE WHEN attempts >= $1 THEN 'failed' ELSE 'retry' END,
      stage='lease_expired',error='lease_expired',worker_id=NULL,lease_expires_at=NULL,updated_at=now(),available_at=now(),
      finished_at=CASE WHEN attempts >= $1 THEN now() END
      WHERE track=$2 AND status='running' AND COALESCE(lease_expires_at, updated_at + interval '20 minutes') < now()`, [ATTEMPTS, FIREFLY_TRACK]);
  }
  const jobs = await queryAll<{ id: string }>(pool, `SELECT id FROM gizlet_review_jobs
    WHERE track=$1 AND status IN ('queued','retry') AND available_at<=now()
    ${publication ? 'AND repo=$2 AND tag=$3 AND revision=$4 AND source=\'auto\'' : ''}
    ORDER BY seq LIMIT 100`, publication ? [FIREFLY_TRACK, publication.repo, publication.tag, publication.revision] : [FIREFLY_TRACK]);
  if (jobs.length) await env.QUALITY.sendBatch(jobs.map(({id}) => ({ body: { id } })));
}

async function claim(env: Env, id: string) {
  return withTransaction(env, async tx => {
    const job = await queryOne<Job>(tx, `SELECT * FROM gizlet_review_jobs WHERE id=$1 AND track=$2 AND status IN ('queued','retry')
      AND available_at<=now() FOR UPDATE SKIP LOCKED`,[id, FIREFLY_TRACK]);
    if (!job) return null;
    const pkg = await queryOne<Input>(tx,currentPackage,[id]);
    if (!pkg || job.judger_name !== JUDGER_NAME || job.judger_version !== JUDGER_VERSION) {
      await tx.query(`UPDATE gizlet_review_jobs SET status='stale',stage='stale',worker_id=NULL,lease_expires_at=NULL,finished_at=now(),updated_at=now(),error=$2 WHERE id=$1`,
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
      await tx.query(`UPDATE gizlet_review_jobs SET status='retry',stage='budget',worker_id=NULL,lease_expires_at=NULL,updated_at=now(),
        available_at=(date_trunc('day', now() AT TIME ZONE 'UTC')+interval '1 day') AT TIME ZONE 'UTC' WHERE id=$1`,[id]);
      return null;
    }
    await tx.query(`UPDATE gizlet_review_jobs SET status='running',stage='analyzing',attempts=attempts+1,
      worker_id=$2,lease_expires_at=now()+interval '20 minutes',updated_at=now(),started_at=now(),error=NULL WHERE id=$1`,[id, FIREFLY_WORKER_ID]);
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
    const {score,grade,summary,findings,neurons,...meta} = await judge(env,{repo,tag,revision,file,target,tier,sha256,...pkg});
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
    await pgWrite(env).query(`UPDATE gizlet_review_jobs SET status=$3,stage=$3,error=$4,worker_id=NULL,lease_expires_at=NULL,updated_at=now(),
      available_at=now()+$5*interval '1 second',finished_at=CASE WHEN $3='failed' THEN now() END
      WHERE id=$1 AND status='running' AND attempts=$2`,[id,attempt,retry ? 'retry' : 'failed',error,delay]);
    return retry ? delay+1 : null;
  }
}
