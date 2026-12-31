import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Env } from '../../src/env.ts';
import {
  claimPullQualityJobs,
  dispatchQuality,
  getQualityFormula,
  heartbeatPullQualityJob,
  QUALITY_RULE_ID_RE,
  refillQuality,
  runQuality,
  submitDirectQualityReport,
  submitPullQualityResult,
} from '../../src/quality-jobs.ts';
import { getQualityReport, qualityBadge, submitAppeal } from '../../src/quality-report.ts';
import { createTestPg, seedUser, testEnv } from './pg-test.ts';

const repo = 'github.com/demo/mail';
const tag = 'v1.2.0';
const file = 'star-mail.gzl';
const digest = 'a'.repeat(64);
const judge = async () => ({
  score: 70, grade: 'C', summary: 'Two issues', neurons: 45,
  findings: ['Q101','Q103'].map(rule => ({ rule, severity: 'issue' as const, deduction: 15, evidence: 'JRE', fix: 'Mount the shared JRE' })),
});

async function setup(t: import('node:test').TestContext) {
  const db = await createTestPg();
  t.after(() => db.close());
  const {pool} = db;
  const messages:string[] = [];
  const env = testEnv(pool,{QUALITY:{sendBatch: async (batch: {body:{id:string}}[]) => messages.push(...batch.map(x=>x.body.id))}}) as unknown as Env;
  await pool.query(`INSERT INTO gizlets(repo,owner,name_repo,app_id,name,created_at,updated_at,checked_at,latest_tag,stable_tag)
    VALUES ($1,'demo','mail','io.test.mail','Mail',now(),now(),now(),$2,$2)`,[repo,tag]);
  await pool.query(`INSERT INTO releases(repo,tag,version,status,spec_json,published_at,updated_at,quality_revision)
    VALUES ($1,$2,'1.2.0','checking','{}',now(),now(),1)`,[repo,tag]);
  await pool.query(`INSERT INTO packages(repo,tag,file,target,tier,entry,size,object,sha256,revision)
    VALUES ($1,$2,$3,'aarch64-unknown-linux-gnu','lite','bin/launch',100,'r2/key',$4,1)`,[repo,tag,file,digest]);
  const ready = () => pool.query(`UPDATE releases SET status='ready',mirrored=true WHERE repo=$1`,[repo]);
  const manual = async (dryRun=false, sha=digest) => (await pool.query(`SELECT quality_enqueue($1,$2,1,$3,$4,'staff',$5) AS id`,[repo,tag,file,sha,dryRun])).rows[0].id as string;
  const status = async (id:string) => (await pool.query('SELECT * FROM gizlet_review_jobs WHERE id=$1',[id])).rows[0];
  return { env,pool,messages,ready,manual,status };
}

test('a published .gzl is scored once, trials stay private and rejudging keeps history', async t => {
  const { env,pool,messages,ready,manual,status } = await setup(t);
  await ready();
  await dispatchQuality(env,{repo,tag,revision:1});
  assert.equal(messages.length,1);
  const id = messages[0]!;
  assert.equal(await manual(),id);
  assert.equal(await manual(false,'changed'),null);
  assert.equal((await getQualityReport(env,repo))?.packages[0]?.status,'pending');
  let calls=0;
  const run = () => runQuality(env,id,async () => { calls++; return judge(); });
  await Promise.all([run(),run()]);
  assert.equal(calls,1);
  assert.equal((await status(id)).status,'complete');
  const read = async () => (await getQualityReport(env,repo))!.packages[0]!;
  const pkg = await read();
  assert.equal(pkg.report?.judger_name,'Firefly');
  assert.equal(pkg.report?.judger_version,'2.0.0');
  assert.equal(pkg.report?.score,70);
  // Default weighted_mean_fill_missing (0.2 / 0.4 / 0.4, missing_score = 50):
  // round(70*0.2 + 50*0.4 + 50*0.4) = 54 ('F')
  assert.match(qualityBadge(pkg),/F · 54/);
  assert.equal((await pool.query('SELECT score FROM quality_scores')).rows[0]?.score,54);
  const trial = await manual(true);
  await runQuality(env,trial,async () => ({...await judge(),score:100,grade:'A+',findings:[],summary:'trial-only'}));
  assert.equal((await status(trial)).status,'complete');
  assert.equal((await read()).report?.id,id);
  assert.equal((await read()).history.length,0);
  assert.equal((await pool.query('SELECT job_id FROM quality_scores')).rows[0]?.job_id,id);
  const second=await manual();
  assert.notEqual(id,second);
  assert.equal((await read()).report?.id,id);
  await runQuality(env,second,judge);
  assert.equal((await read()).history[0]?.id,id);
  assert.equal((await read()).report?.id,second);
  assert.equal((await pool.query('SELECT neurons FROM quality_daily_usage')).rows[0]?.neurons,135);
  await pool.query(`UPDATE releases SET status='checking'`);
  await ready();
  await dispatchQuality(env);
  assert.equal(messages.length,1,'replaying the mirror must not requeue');
  await seedUser(pool,'alice');
  assert.equal(await submitAppeal(env,repo,'alice',trial,'Q101','wrong'),null);
  assert.equal(await submitAppeal(env,repo,'alice',id,'Q101','superseded'),null);
  const appeal=await submitAppeal(env,repo,'alice',second,'Q101','private reason');
  assert.ok(appeal);
  assert.equal(await submitAppeal(env,repo,'alice',second,'Q101','duplicate'),null);
  assert.ok(!JSON.stringify(await read()).includes('private reason'));
  assert.equal((await getQualityReport(env,repo,true))?.packages[0]?.report?.appeals?.[0]?.message,'private reason');
  await pool.query(`SELECT quality_resolve($1,true,'confirmed','staff')`,[appeal.id]);
  assert.equal((await read()).report?.score,85);
  assert.equal((await read()).report?.grade,'B');
  assert.equal((await read()).history[0]?.score,70);
  for (const edit of ["private=true", "private=false,publish=false", "publish=true,visibility='unpublished'", "visibility='blocked'"]) {
    await pool.query(`UPDATE gizlets SET ${edit}`);
    assert.equal(await getQualityReport(env,repo),null);
  }
});

test('legacy releases do not backfill, invalid results and stale jobs never publish', async t => {
  const {env,pool,ready,manual,status,messages}=await setup(t);
  await pool.query('UPDATE releases SET quality_revision=NULL');
  await ready();
  await dispatchQuality(env);
  assert.deepEqual(messages,[]);
  const id=await manual();
  const invalid = async () => ({...await judge(),score:99});
  for (let n=1;n<=3;n++) {
    await pool.query(`UPDATE gizlet_review_jobs SET available_at=now()`);
    await runQuality(env,id,invalid);
    assert.equal((await status(id)).status,n<3?'retry':'failed');
  }
  assert.equal((await pool.query('SELECT * FROM quality_scores')).rows.length,0);
  assert.equal((await pool.query(`SELECT quality_retry($1) AS id`,[id])).rows[0].id,id);
  await runQuality(env,id,async () => {await pool.query('UPDATE releases SET revision=2'); return judge();});
  assert.equal((await status(id)).status,'stale');
  assert.equal((await pool.query('SELECT * FROM gizlet_reviews')).rows.length,0);
});

test('budget limits delay queue work without calling the model or publishing a default score',async t=>{
  const {env,ready,manual,status}=await setup(t);
  await ready();
  const id=await manual();
  env.QUALITY_DAILY_NEURONS='0';
  await runQuality(env,id,async()=>{throw new Error('should never run');});
  const row=await status(id);
  assert.equal(row.status,'retry');assert.equal(row.stage,'budget');assert.equal(row.attempts,0);
  assert.equal((await getQualityReport(env,repo))?.packages[0]?.report,null);
});

test('firefly lane tracks leases, reclaims expired runs, and ignores non-firefly tracks',async t=>{
  const {env,pool,messages,ready,manual,status}=await setup(t);
  await ready();
  const fireflyId=await manual();
  assert.equal((await status(fireflyId)).track,'firefly');
  const pullFile='star-mail-pull.gzl';
  await pool.query(`INSERT INTO packages(repo,tag,file,target,tier,entry,size,object,sha256,revision)
    VALUES ($1,$2,$3,'aarch64-unknown-linux-gnu','lite','bin/launch',100,'r2/pull',$4,1)`,[repo,tag,pullFile,'b'.repeat(64)]);
  const pullRow=(await pool.query(
    `INSERT INTO gizlet_review_jobs(repo,tag,revision,file,target,tier,sha256,source,track,judger_name,judger_version)
     VALUES ($1,$2,1,$3,'aarch64-unknown-linux-gnu','lite',$4,'manual','deep_ai','DeepAI','1.0.0') RETURNING id`,
    [repo,tag,pullFile,'b'.repeat(64)],
  )).rows[0].id as string;
  await dispatchQuality(env);
  assert.deepEqual(messages,[fireflyId]);
  await runQuality(env,pullRow,async()=>{throw new Error('must not claim pull track');});
  assert.equal((await status(pullRow)).status,'queued');
  await pool.query(`UPDATE gizlet_review_jobs SET status='running',stage='analyzing',attempts=1,worker_id='cf-queue:gizlet-quality',lease_expires_at=now()-interval '1 minute' WHERE id=$1`,[fireflyId]);
  await dispatchQuality(env);
  const reclaimed=await status(fireflyId);
  assert.equal(reclaimed.status,'retry');
  assert.equal(reclaimed.stage,'lease_expired');
  assert.equal(reclaimed.worker_id,null);
  assert.equal(reclaimed.lease_expires_at,null);
  let seenLease=false;
  await runQuality(env,fireflyId,async()=>{
    const running=await status(fireflyId);
    assert.equal(running.worker_id,'cf-queue:gizlet-quality');
    assert.ok(running.lease_expires_at);
    seenLease=true;
    return judge();
  });
  assert.equal(seenLease,true);
  const done=await status(fireflyId);
  assert.equal(done.status,'complete');
  assert.equal(done.worker_id,'cf-queue:gizlet-quality');
  assert.equal(done.lease_expires_at,null);
});

test('multi-track scoring renormalizes weights, isolates tracks, and serves pull claim/heartbeat/submit', async t => {
  const {env,pool,ready,status}=await setup(t);
  await ready();
  await pool.query(`UPDATE releases SET scan='clean', scan_report='{"engine":"clamav+yara-x","defs_version":"defs-1","scanned_at":"2026-12-23T08:00:00Z"}'::jsonb WHERE repo=$1`,[repo]);

  const fireflyId=(await pool.query(`SELECT quality_enqueue($1,$2,1,$3,$4,'staff',false,'firefly') AS id`,[repo,tag,file,digest])).rows[0].id as string;
  const deepId=(await pool.query(`SELECT quality_enqueue($1,$2,1,$3,$4,'staff',false,'deep_ai') AS id`,[repo,tag,file,digest])).rows[0].id as string;
  const perfId=(await pool.query(`SELECT quality_enqueue($1,$2,1,$3,$4,'staff',false,'device_perf') AS id`,[repo,tag,file,digest])).rows[0].id as string;
  assert.notEqual(fireflyId,deepId);
  assert.notEqual(deepId,perfId);

  // Run Firefly (70, weight 0.2) -> fill-missing composite: round(70*0.2 + 50*0.4 + 50*0.4) = 54 ('F').
  await runQuality(env,fireflyId,judge);
  let composite=(await pool.query(`SELECT score, grade FROM quality_scores WHERE repo=$1`,[repo])).rows[0];
  assert.equal(composite.score,54);
  assert.equal(composite.grade,'F');

  // Claim Deep AI via pull API (must ignore device_perf and firefly) and expose the public package route.
  const deepClaim=await claimPullQualityJobs(env,'deep_ai','mac-codex-1',2);
  assert.equal(deepClaim.length,1);
  assert.equal(deepClaim[0]!.job_id,deepId);
  assert.equal(deepClaim[0]!.attempt,1);
  assert.equal(
    deepClaim[0]!.download_url,
    `${env.DL_ORIGIN}/${repo}/${encodeURIComponent(tag)}/${encodeURIComponent(file)}?sha256=${digest}`,
  );
  assert.ok(!deepClaim[0]!.download_url.includes('r2/key'));
  assert.equal((await heartbeatPullQualityJob(env,deepId,'wrong-worker',1)).ok,false);
  assert.equal((await heartbeatPullQualityJob(env,deepId,'mac-codex-1',1)).ok,true);

  // Stale-attempt fencing: reclaim by the same worker ID rejects heartbeats and submissions from attempt 1.
  await pool.query(`UPDATE gizlet_review_jobs SET lease_expires_at = now() - interval '1 minute' WHERE id = $1`,[deepId]);
  const deepReclaim=await claimPullQualityJobs(env,'deep_ai','mac-codex-1',1);
  assert.equal(deepReclaim.length,1);
  assert.equal(deepReclaim[0]!.attempt,2);
  assert.equal((await heartbeatPullQualityJob(env,deepId,'mac-codex-1',1)).ok,false);
  const staleSubmit=await submitPullQualityResult(env,{
    job_id:deepId,worker_id:'mac-codex-1',attempt:1,score:90,grade:'A',summary:'stale',findings:[{rule:'D201',severity:'issue',deduction:10,evidence:'x',fix:'y'}],
  });
  assert.equal(staleSubmit.applied,false);
  assert.equal(staleSubmit.reason,'job_not_claimed');

  // Mismatched grade for deep_ai must still be rejected without completing the job.
  const badGrade=await submitPullQualityResult(env,{
    job_id:deepId,worker_id:'mac-codex-1',attempt:2,score:90,grade:'B',summary:'bad grade',findings:[],
  });
  assert.equal(badGrade.applied,false);
  assert.equal(badGrade.reason,'invalid_review');

  // Valid Deep AI (90, weight 0.4): round(70*0.2 + 90*0.4 + 50*0.4) = round(14 + 36 + 20) = 70 ('C').
  assert.ok(QUALITY_RULE_ID_RE.test('D201'));
  assert.ok(!QUALITY_RULE_ID_RE.test('bad rule/id'));
  const okDeep=await submitPullQualityResult(env,{
    job_id:deepId,worker_id:'mac-codex-1',attempt:2,score:90,grade:'A',summary:'Looks great in Docker',
    findings:[{rule:'D201',severity:'issue',deduction:10,evidence:'Minor UI overlap',fix:'Add 4px padding'}],
    judger_name:'CodexDeep',judger_version:'2.0.0',
  });
  assert.equal(okDeep.applied,true);
  composite=(await pool.query(`SELECT score, grade FROM quality_scores WHERE repo=$1`,[repo])).rows[0];
  assert.equal(composite.score,70);
  assert.equal(composite.grade,'C');

  // Appeals on both Firefly (Q101) and Deep AI (D201) findings stay valid after newer tracks complete.
  await seedUser(pool,'bob');
  const appeal=await submitAppeal(env,repo,'bob',fireflyId,'Q101','still appealable');
  assert.ok(appeal);
  const deepAppeal=await submitAppeal(env,repo,'bob',deepId,'D201','false positive UI overlap');
  assert.ok(deepAppeal);

  // Claim and submit Device Perf (100, weight 0.4): round(70*0.2 + 90*0.4 + 100*0.4) = round(14 + 36 + 40) = 90 ('A').
  const perfClaim=await claimPullQualityJobs(env,'device_perf','r36-bench-1',1);
  assert.equal(perfClaim.length,1);
  assert.equal(perfClaim[0]!.job_id,perfId);
  const okPerf=await submitPullQualityResult(env,{
    job_id:perfId,worker_id:'r36-bench-1',attempt:perfClaim[0]!.attempt,score:100,grade:'A+',summary:'Locked 60 fps on R36',
    findings:[],meta:{avg_fps:59.8,p99_ms:17.2},
  });
  assert.equal(okPerf.applied,true);
  assert.equal((await status(perfId)).status,'complete');
  composite=(await pool.query(`SELECT score, grade FROM quality_scores WHERE repo=$1`,[repo])).rows[0];
  assert.equal(composite.score,90);
  assert.equal(composite.grade,'A');

  // Public report includes composite, formula, scan summary, and all 3 track cards.
  const report=await getQualityReport(env,repo);
  assert.ok(report);
  const pkg=report.packages[0]!;
  assert.equal(pkg.composite?.score,90);
  assert.equal(pkg.composite?.grade,'A');
  assert.equal(pkg.tracks?.firefly.report?.score,70);
  assert.equal(pkg.tracks?.firefly.missing_score,50);
  assert.equal(pkg.tracks?.deep_ai.report?.score,90);
  assert.equal(pkg.tracks?.deep_ai.missing_score,50);
  assert.equal(pkg.tracks?.device_perf.report?.score,100);
  assert.equal(pkg.tracks?.device_perf.missing_score,50);
  assert.equal(pkg.scan?.verdict,'clean');
  assert.match(qualityBadge(pkg),/A · 90/);

  // Updating formula weights + rank factor curve refreshes composite score and gizlet_quality_rank.
  await pool.query(`UPDATE quality_tracks SET weight=CASE track WHEN 'firefly' THEN 0.2 WHEN 'deep_ai' THEN 0.3 WHEN 'device_perf' THEN 0.5 END`);
  await pool.query(`UPDATE quality_formula_config SET version=2, rank_factor_base=0.6, rank_factor_span=0.4 WHERE id=1`);
  await pool.query(`SELECT refresh_all_gizlet_quality_ranks()`);
  const formula=await getQualityFormula(env);
  assert.equal(formula.version,2);
  assert.equal(formula.mode,'weighted_mean_fill_missing');
  // round((70*0.2 + 90*0.3 + 100*0.5)/1.0) = round(14 + 27 + 50) = 91 ('A')
  const rank=(await pool.query(`SELECT score, grade, factor FROM gizlet_quality_rank WHERE repo=$1 AND mode='web-stable'`,[repo])).rows[0];
  assert.equal(rank.score,91);
  assert.equal(rank.grade,'A');
  assert.ok(Math.abs(Number(rank.factor) - (0.6 + 0.4 * 91 / 100)) < 1e-6);

  // Replacing package bytes on the same tag/revision must not inherit the old composite score.
  await pool.query(`UPDATE packages SET sha256 = $2 WHERE repo = $1`,[repo,'c'.repeat(64)]);
  const replaced=await getQualityReport(env,repo);
  assert.equal(replaced?.packages[0]?.composite,null);
  assert.match(qualityBadge(replaced!.packages[0]!),/unrated/);
});

test('direct quality report API accepts non-deduction deep_ai scores, exposes whitelisted details, and preserves score on appeal', async t => {
  const { env, pool, ready } = await setup(t);
  await ready();
  await seedUser(pool, 'nana_user');

  // Direct submission with Nana-chan judger_name and multi-dimensional meta (no pre-queued job required).
  const res = await submitDirectQualityReport(env, {
    repo,
    track: 'deep_ai',
    score: 88,
    summary: '手感扎实，关卡节奏顺畅',
    findings: [{ rule: 'D301', severity: 'issue', deduction: 0, evidence: '标题页小字略糊', fix: '增大字号' }],
    meta: {
      dimensions: { playability: 92, visuals: 85, controls: 87 },
      math_metrics: { frame_stability: 0.96, color_entropy: 5.4 },
      craftsmanship: '主菜单过渡和震动反馈很用心',
      internal_debug: 'must-not-leak',
    },
    judger_name: '奈奈酱',
    judger_version: '2027.1',
  });
  assert.equal(res.applied, true);
  assert.equal(res.judger_name, '奈奈酱');
  assert.equal(res.score, 88);
  assert.equal(res.grade, 'B');
  // Only deep_ai=88 completed (firefly=50 default, device_perf=50 default):
  // round(50*0.2 + 88*0.4 + 50*0.4) = round(10 + 35.2 + 20) = 65 ('D')
  assert.deepEqual(res.composite, { score: 65, grade: 'D' });

  // Stale sha256 guard rejects mismatches cleanly.
  const stale = await submitDirectQualityReport(env, {
    repo,
    track: 'deep_ai',
    sha256: 'f'.repeat(64),
    score: 90,
  });
  assert.equal(stale.applied, false);
  assert.equal(stale.status, 'stale');
  assert.equal(stale.reason, 'package_changed');

  // Public report exposes whitelisted details without leaking raw meta or internal_debug.
  const report = await getQualityReport(env, repo);
  const deepReport = report?.packages[0]?.tracks?.deep_ai.report;
  assert.ok(deepReport);
  assert.equal(deepReport.judger_name, '奈奈酱');
  assert.equal((deepReport as unknown as { meta?: unknown }).meta, undefined);
  assert.deepEqual(deepReport.details, {
    dimensions: { playability: 92, visuals: 85, controls: 87 },
    math_metrics: { frame_stability: 0.96, color_entropy: 5.4 },
    craftsmanship: '主菜单过渡和震动反馈很用心',
  });
  assert.ok(!JSON.stringify(report).includes('must-not-leak'));

  // Accepting an appeal on deep_ai removes the finding while preserving the multi-dimensional score.
  const appeal = await submitAppeal(env, repo, 'nana_user', res.job_id!, 'D301', 'fixed in font scaling');
  assert.ok(appeal);
  await pool.query(`SELECT quality_resolve($1, true, 'acknowledged', 'staff')`, [appeal.id]);
  const after = (await pool.query(`SELECT score, grade, summary, findings FROM gizlet_reviews WHERE job_id = $1`, [res.job_id])).rows[0];
  assert.equal(after.score, 88);
  assert.equal(after.grade, 'B');
  assert.equal(after.summary, '手感扎实，关卡节奏顺畅');
  assert.deepEqual(after.findings, []);
});

test('device_perf appeal acceptance preserves benchmark score and per-track history never hides older tracks', async t => {
  const {env,pool,ready}=await setup(t);
  await ready();
  await seedUser(pool,'carol');

  // Complete one Firefly review first.
  const fireflyId=(await pool.query(`SELECT quality_enqueue($1,$2,1,$3,$4,'staff',false,'firefly') AS id`,[repo,tag,file,digest])).rows[0].id as string;
  await runQuality(env,fireflyId,judge);

  // Add 31 completed deep_ai reruns; Firefly's latest report must still be returned.
  for (let i=0;i<31;i++) {
    const jid=(await pool.query(`SELECT quality_enqueue($1,$2,1,$3,$4,'staff',false,'deep_ai') AS id`,[repo,tag,file,digest])).rows[0].id as string;
    const claimed=await claimPullQualityJobs(env,'deep_ai','mac-1',1);
    const res=await submitPullQualityResult(env,{
      job_id:jid,worker_id:'mac-1',attempt:claimed[0]!.attempt,score:100,grade:'A+',summary:`run ${i}`,findings:[],
    });
    assert.equal(res.applied,true);
  }

  // Submit a device_perf benchmark score of 40 with a zero-deduction issue finding, then accept its appeal.
  const perfId=(await pool.query(`SELECT quality_enqueue($1,$2,1,$3,$4,'staff',false,'device_perf') AS id`,[repo,tag,file,digest])).rows[0].id as string;
  const perfClaim=await claimPullQualityJobs(env,'device_perf','r36-1',1);
  const perfSub=await submitPullQualityResult(env,{
    job_id:perfId,worker_id:'r36-1',attempt:perfClaim[0]!.attempt,score:40,grade:'F',summary:'Thermal throttle 22 fps',
    findings:[{rule:'P101',severity:'issue',deduction:0,evidence:'Frame pacing drop',fix:'Reduce texture size'}],
  });
  assert.equal(perfSub.applied,true);
  const appeal=await submitAppeal(env,repo,'carol',perfId,'P101','device was in low-power mode');
  assert.ok(appeal);
  await pool.query(`SELECT quality_resolve($1,true,'acknowledged','staff')`,[appeal.id]);

  const perfRow=(await pool.query(`SELECT score, grade, summary, findings, meta FROM gizlet_reviews WHERE job_id=$1`,[perfId])).rows[0];
  assert.equal(perfRow.score,40);
  assert.equal(perfRow.grade,'F');
  assert.equal(perfRow.summary,'Thermal throttle 22 fps');
  assert.deepEqual(perfRow.findings,[]);
  assert.equal(perfRow.meta.original.score,40);

  const report=await getQualityReport(env,repo);
  assert.ok(report);
  const pkg=report.packages[0]!;
  assert.equal(pkg.tracks?.firefly.report?.id,fireflyId);
  assert.equal(pkg.tracks?.firefly.report?.score,70);
  assert.equal(pkg.tracks?.deep_ai.history.length,9);
  assert.equal(pkg.tracks?.device_perf.report?.score,40);
});

test('refillQuality continuously feeds undispatched firefly backlog until empty, respects budget and rolls back on send failure', async t => {
  const { env, pool, messages, ready } = await setup(t);
  await ready();
  // Create 3 undispatched Firefly jobs (no dispatched_at yet).
  const ids: string[] = [];
  for (let i = 0; i < 3; i++) {
    const f = `pkg-${i}.gzl`;
    const sha = `${i}`.repeat(64);
    await pool.query(
      `INSERT INTO packages(repo,tag,file,target,tier,entry,size,object,sha256,revision)
       VALUES ($1,$2,$3,'aarch64-unknown-linux-gnu','lite','bin/launch',100,$4,$5,1)`,
      [repo, tag, f, `r2/k${i}`, sha],
    );
    const id = (await pool.query(`SELECT quality_enqueue($1,$2,1,$3,$4,'staff',false,'firefly') AS id`, [repo, tag, f, sha])).rows[0].id as string;
    ids.push(id);
  }
  // If sendBatch fails, dispatched_at is rolled back so jobs stay eligible.
  const origQuality = env.QUALITY;
  (env as unknown as { QUALITY: { sendBatch: () => Promise<void> } }).QUALITY = {
    sendBatch: async () => {
      throw new Error('queue_down');
    },
  };
  await assert.rejects(refillQuality(env), /queue_down/);
  const stillUndispatched = Number(
    (await pool.query(`SELECT count(*) AS n FROM gizlet_review_jobs WHERE id = ANY($1::text[]) AND dispatched_at IS NULL`, [ids])).rows[0]!.n,
  );
  assert.equal(stillUndispatched, 3);

  // Restore queue; refillQuality dispatches all undispatched rows once, then becomes a no-op.
  (env as unknown as { QUALITY: typeof origQuality }).QUALITY = origQuality;
  const pushed = await refillQuality(env);
  assert.equal(pushed, 4); // 1 auto-created on ready() + 3 manual
  assert.equal(messages.length, 4);
  assert.equal(await refillQuality(env), 0);

  // Once budget is exhausted, refillQuality stops feeding new undispatched jobs.
  await pool.query(
    `INSERT INTO packages(repo,tag,file,target,tier,entry,size,object,sha256,revision)
     VALUES ($1,$2,'pkg-budget.gzl','aarch64-unknown-linux-gnu','lite','bin/launch',100,'r2/kb',$3,1)`,
    [repo, tag, '9'.repeat(64)],
  );
  await pool.query(`SELECT quality_enqueue($1,$2,1,'pkg-budget.gzl',$3,'staff',false,'firefly')`, [repo, tag, '9'.repeat(64)]);
  env.QUALITY_DAILY_NEURONS = '0';
  assert.equal(await refillQuality(env), 0);
  assert.equal(messages.length, 4);
});
