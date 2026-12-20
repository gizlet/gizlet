import type { Env } from './env.ts';
import { pgWrite, queryAll, queryOne } from './pg.ts';

export interface QualityResult {
  id: string;
  created_at: string;
  judger_name: string;
  judger_version: string;
  score: number;
  grade: string;
  summary: string;
  findings: {rule: string; severity: 'issue' | 'warning' | 'suggestion'; deduction: number; evidence: string; fix: string}[];
  appeals?: {rule: string; message: string; status: string; resolution: string | null}[];
}
export interface QualityPackage {
  tag: string; revision: number; file: string; target: string; tier: string; size: number;
  status: 'unrated' | 'pending' | 'complete' | 'failed';
  report: QualityResult | null;
  history: QualityResult[];
}
export interface QualityReport {repo: string; name: string; tag: string; packages: QualityPackage[]}

// One strongly-consistent read for both access and data. Never lazy-index or run a model on read.
// Public report history is restricted to the exact released bytes. No actor, error, private model
// metadata or trial output is selected. Moderated issues are removed by quality_resolve.
export async function getQualityReport(env: Env, repo: string, owner = false): Promise<QualityReport | null> {
  type Row = Omit<QualityPackage, 'report' | 'history' | 'status'> & {
    name: string; state: string | null; results: QualityResult[];
  };
  const rows = await queryAll<Row>(pgWrite(env), `
    SELECT g.name,p.tag,p.revision,p.file,p.target,p.tier,p.size, latest.status AS state, results.reports AS results
    FROM gizlets g JOIN releases r ON g.repo=r.repo AND r.status='ready' AND r.mirrored
    JOIN packages p ON p.repo=r.repo AND p.tag=r.tag AND p.revision=r.revision
    LEFT JOIN LATERAL (
      SELECT j.status FROM gizlet_review_jobs j WHERE j.repo=p.repo AND j.tag=p.tag AND j.revision=p.revision
        AND j.file=p.file AND j.sha256=p.sha256 AND NOT j.dry_run ORDER BY j.seq DESC LIMIT 1
    ) latest ON true
    LEFT JOIN LATERAL (
      SELECT coalesce(jsonb_agg(to_jsonb(records) ORDER BY records.created_at DESC,records.id DESC),'[]'::jsonb) AS reports FROM (
        SELECT j.id,j.judger_name,j.judger_version,v.score,v.grade,v.summary,v.created_at,
          (SELECT coalesce(jsonb_agg(jsonb_build_object('rule',item->>'rule','severity',item->>'severity',
            'evidence',item->>'evidence','fix',item->>'fix','deduction',item->'deduction') ORDER BY ord),'[]'::jsonb)
            FROM jsonb_array_elements(v.findings) WITH ORDINALITY AS t(item,ord)) AS findings
          ${owner ? `, (SELECT coalesce(jsonb_agg(jsonb_build_object('rule',a.rule,'message',a.message,'status',a.status,'resolution',a.resolution)),'[]'::jsonb)
            FROM gizlet_review_appeals a WHERE a.job_id=j.id) AS appeals` : ''}
        FROM gizlet_review_jobs j JOIN gizlet_reviews v ON v.job_id=j.id
        WHERE j.repo=p.repo AND j.tag=p.tag AND j.revision=p.revision AND j.file=p.file AND j.sha256=p.sha256
          AND j.status='complete' AND NOT j.dry_run ORDER BY j.seq DESC LIMIT 10
      ) records
    ) results ON true
    WHERE g.repo=$1 AND g.visibility <> 'blocked' AND p.object IS NOT NULL
      ${owner ? '' : `AND NOT g.private AND g.publish AND g.visibility IN ('listed','published')
        AND r.tag IN (g.latest_tag,g.stable_tag,g.previous_stable_tag) AND coalesce(r.spec_json->>'publish','true') <> 'false'`}
    ORDER BY (r.tag=g.latest_tag) DESC, r.published_at DESC, (p.target='aarch64-unknown-linux-gnu') DESC,
      (p.tier='lite') DESC,p.file LIMIT 50`,[repo]);
  if (!rows.length) return null;
  return {repo,name:rows[0]!.name,tag:rows[0]!.tag,packages:rows.map(({name: _name,state,results,...pkg}) => ({
    ...pkg, status: state === 'complete' ? 'complete' : state === 'failed' ? 'failed' : !state || state === 'stale' ? 'unrated' : 'pending',
    report: results[0] ?? null, history: results.slice(1),
  }))};
}

export async function submitAppeal(env: Env, repo: string, author: string, job: string, rule: string, message: string) {
  return queryOne<{id:string}>(pgWrite(env), `INSERT INTO gizlet_review_appeals(job_id,rule,author,message)
    SELECT j.id,$3,$4,$5 FROM gizlet_review_jobs j JOIN gizlet_reviews v ON v.job_id=j.id
    JOIN packages p ON (j.repo,j.tag,j.revision,j.file,j.sha256)=(p.repo,p.tag,p.revision,p.file,p.sha256)
    JOIN releases r ON (r.repo,r.tag,r.revision)=(j.repo,j.tag,j.revision) JOIN gizlets g ON g.repo=j.repo
    WHERE j.repo=$1 AND j.id=$2 AND j.status='complete' AND NOT j.dry_run AND g.visibility <> 'blocked'
      AND r.status='ready' AND r.mirrored AND p.object IS NOT NULL
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(v.findings) AS f WHERE f->>'rule'=$3 AND f->>'severity'='issue')
      AND NOT EXISTS (SELECT 1 FROM gizlet_review_jobs newer WHERE newer.repo=j.repo AND newer.tag=j.tag
        AND newer.revision=j.revision AND newer.file=j.file AND newer.seq>j.seq AND NOT newer.dry_run AND newer.status='complete')
    ON CONFLICT DO NOTHING RETURNING id`,[repo,job,rule,author,message]);
}

/** No user content, markup or remote dependencies in an embeddable badge. */
export function qualityBadge(pkg: QualityPackage): string {
  const score = pkg.report?.score;
  const grade = pkg.report?.grade;
  const scored = typeof score === 'number' && Number.isInteger(score) && score >= 0 && score <= 100 && grade && /^(A\+?|[BCDF])$/.test(grade);
  const value = scored ? `${grade} · ${score}` : pkg.status === 'pending' ? 'pending' : 'unrated';
  const color = !scored ? '#52636a' : score >= 90 ? '#096448' : score >= 80 ? '#255992' : score >= 60 ? '#895200' : '#992e2b';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="172" height="24" role="img" aria-label="Gizlet Quality ${value}"><title>Gizlet Quality ${value}</title><rect rx="5" width="172" height="24" fill="${color}"/><path fill="#173533" d="M5 0h96v24H5Q0 24 0 19V5Q0 0 5 0"/><g fill="white" font-family="Verdana,sans-serif" font-size="12" text-anchor="middle"><text x="50" y="16">Gizlet Quality</text><text x="136" y="16">${value}</text></g></svg>`;
}
