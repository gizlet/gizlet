import type { Env } from './env.ts';
import { pgWrite, queryAll, queryOne } from './pg.ts';
import { getQualityFormula } from './quality-jobs.ts';

export type QualityTrackName = 'firefly' | 'deep_ai' | 'device_perf';

export interface QualityPublicDetails {
  dimensions?: Record<string, unknown>;
  math_metrics?: Record<string, unknown>;
  craftsmanship?: unknown;
}

export interface QualityResult {
  id: string;
  created_at: string;
  judger_name: string;
  judger_version: string;
  track?: QualityTrackName;
  score: number;
  grade: string;
  summary: string;
  findings: {rule: string; severity: 'issue' | 'warning' | 'suggestion'; deduction: number; evidence: string; fix: string}[];
  details?: QualityPublicDetails;
  appeals?: {rule: string; message: string; status: string; resolution: string | null}[];
}
export interface QualityTrackReport {
  track: QualityTrackName;
  label: string;
  mode: 'push' | 'pull';
  weight: number;
  missing_score: number;
  enabled: boolean;
  status: 'unrated' | 'pending' | 'complete' | 'failed';
  report: QualityResult | null;
  history: QualityResult[];
}
export interface QualityComposite {
  score: number;
  grade: string;
  formula_version: number;
  mode: string;
  expression: string;
  tracks_completed: QualityTrackName[];
  tracks_total: number;
}
export interface QualityScanSummary {
  verdict: string | null;
  engine: string | null;
  defs_version: string | null;
  scanned_at: string | null;
}
export interface QualityPackage {
  tag: string; revision: number; file: string; target: string; tier: string; size: number;
  status: 'unrated' | 'pending' | 'complete' | 'failed';
  report: QualityResult | null;
  history: QualityResult[];
  composite?: QualityComposite | null;
  tracks?: Record<QualityTrackName, QualityTrackReport>;
  scan?: QualityScanSummary | null;
}
export interface QualityReport {
  repo: string;
  name: string;
  tag: string;
  formula?: {
    version: number;
    mode: string;
    expression: string;
    rank_factor_base: number;
    rank_factor_span: number;
  };
  packages: QualityPackage[];
}

function mapStatus(state: string | null | undefined): 'unrated' | 'pending' | 'complete' | 'failed' {
  return state === 'complete' ? 'complete' : state === 'failed' ? 'failed' : !state || state === 'stale' ? 'unrated' : 'pending';
}

function sanitizePublicDetails(raw: unknown): QualityPublicDetails | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const out: QualityPublicDetails = {};
  if (obj.dimensions && typeof obj.dimensions === 'object' && !Array.isArray(obj.dimensions)) {
    out.dimensions = obj.dimensions as Record<string, unknown>;
  }
  if (obj.math_metrics && typeof obj.math_metrics === 'object' && !Array.isArray(obj.math_metrics)) {
    out.math_metrics = obj.math_metrics as Record<string, unknown>;
  }
  if (obj.craftsmanship !== undefined && obj.craftsmanship !== null) {
    out.craftsmanship = obj.craftsmanship;
  }
  return Object.keys(out).length ? out : undefined;
}

// One strongly-consistent read for both access and data. Never lazy-index or run a model on read.
// Public report history is restricted to the exact released bytes. No actor, error, private model
// metadata or trial output is selected. Moderated issues are removed by quality_resolve.
export async function getQualityReport(env: Env, repo: string, owner = false): Promise<QualityReport | null> {
  type Row = {
    name: string;
    tag: string;
    revision: number;
    file: string;
    target: string;
    tier: string;
    size: number;
    state: string | null;
    results: (QualityResult & { details?: unknown })[];
    track_states: Record<string, string> | null;
    composite_score: number | null;
    composite_grade: string | null;
    scan: string | null;
    scan_report: Record<string, unknown> | null;
  };
  const [rows, formula] = await Promise.all([
    queryAll<Row>(pgWrite(env), `
      SELECT g.name,p.tag,p.revision,p.file,p.target,p.tier,p.size, latest.status AS state, results.reports AS results,
        track_states.states AS track_states,
        comp.score AS composite_score,
        comp.grade AS composite_grade,
        r.scan,
        r.scan_report
      FROM gizlets g JOIN releases r ON g.repo=r.repo AND r.status='ready' AND r.mirrored
      JOIN packages p ON p.repo=r.repo AND p.tag=r.tag AND p.revision=r.revision
      LEFT JOIN quality_scores comp ON comp.repo=p.repo AND comp.tag=p.tag AND comp.revision=p.revision AND comp.file=p.file AND comp.sha256=p.sha256
      LEFT JOIN LATERAL (
        SELECT j.status FROM gizlet_review_jobs j WHERE j.repo=p.repo AND j.tag=p.tag AND j.revision=p.revision
          AND j.file=p.file AND j.sha256=p.sha256 AND NOT j.dry_run ORDER BY j.seq DESC LIMIT 1
      ) latest ON true
      LEFT JOIN LATERAL (
        SELECT coalesce(jsonb_object_agg(t.track, t.status), '{}'::jsonb) AS states FROM (
          SELECT DISTINCT ON (j.track) j.track, j.status
          FROM gizlet_review_jobs j
          WHERE j.repo=p.repo AND j.tag=p.tag AND j.revision=p.revision AND j.file=p.file AND j.sha256=p.sha256 AND NOT j.dry_run
          ORDER BY j.track, j.seq DESC
        ) t
      ) track_states ON true
      LEFT JOIN LATERAL (
        SELECT coalesce(jsonb_agg(to_jsonb(records) ORDER BY records.created_at DESC, records.id DESC), '[]'::jsonb) AS reports FROM (
          SELECT id, track, judger_name, judger_version, score, grade, summary, created_at, findings, details
            ${owner ? ', appeals' : ''}
          FROM (
            SELECT j.id, j.track, j.judger_name, j.judger_version, v.score, v.grade, v.summary, v.created_at,
              row_number() OVER (PARTITION BY j.track ORDER BY j.seq DESC) AS rn,
              (SELECT coalesce(jsonb_agg(jsonb_build_object('rule', item->>'rule', 'severity', item->>'severity',
                'evidence', item->>'evidence', 'fix', item->>'fix', 'deduction', item->'deduction') ORDER BY ord), '[]'::jsonb)
                FROM jsonb_array_elements(v.findings) WITH ORDINALITY AS t(item, ord)) AS findings,
              CASE WHEN jsonb_typeof(v.meta) = 'object' AND v.meta ?| ARRAY['dimensions', 'math_metrics', 'craftsmanship']
                THEN jsonb_strip_nulls(jsonb_build_object(
                  'dimensions', v.meta->'dimensions',
                  'math_metrics', v.meta->'math_metrics',
                  'craftsmanship', v.meta->'craftsmanship'
                ))
                ELSE NULL END AS details
              ${owner ? `, (SELECT coalesce(jsonb_agg(jsonb_build_object('rule', a.rule, 'message', a.message, 'status', a.status, 'resolution', a.resolution)), '[]'::jsonb)
                FROM gizlet_review_appeals a WHERE a.job_id = j.id) AS appeals` : ''}
            FROM gizlet_review_jobs j JOIN gizlet_reviews v ON v.job_id = j.id
            WHERE j.repo = p.repo AND j.tag = p.tag AND j.revision = p.revision AND j.file = p.file AND j.sha256 = p.sha256
              AND j.status = 'complete' AND NOT j.dry_run
          ) ranked_records
          WHERE ranked_records.rn <= 10
        ) records
      ) results ON true
      WHERE g.repo=$1 AND g.visibility <> 'blocked' AND p.object IS NOT NULL
        ${owner ? '' : `AND NOT g.private AND g.publish AND g.visibility IN ('listed','published')
          AND r.tag IN (g.latest_tag,g.stable_tag,g.previous_stable_tag) AND coalesce(r.spec_json->>'publish','true') <> 'false'`}
      ORDER BY (r.tag=g.latest_tag) DESC, r.published_at DESC, (p.target='aarch64-unknown-linux-gnu') DESC,
        (p.tier='lite') DESC,p.file LIMIT 50`,[repo]),
    getQualityFormula(env),
  ]);
  if (!rows.length) return null;
  const trackOrder: QualityTrackName[] = ['firefly', 'deep_ai', 'device_perf'];
  return {
    repo,
    name: rows[0]!.name,
    tag: rows[0]!.tag,
    formula: {
      version: formula.version,
      mode: formula.mode,
      expression: formula.expression,
      rank_factor_base: formula.rank_factor_base,
      rank_factor_span: formula.rank_factor_span,
    },
    packages: rows.map(({name: _name, state, results, track_states, composite_score, composite_grade, scan, scan_report, ...pkg}) => {
      const states = track_states ?? {};
      const allResults: QualityResult[] = (Array.isArray(results) ? results : []).map((item) => {
        const { details: rawDetails, ...rest } = item;
        const details = sanitizePublicDetails(rawDetails);
        return details ? { ...rest, details } : rest;
      });
      const tracks = {} as Record<QualityTrackName, QualityTrackReport>;
      const completedTracks: QualityTrackName[] = [];
      for (const name of trackOrder) {
        const meta = formula.tracks.find((t) => t.track === name);
        const trResults = allResults.filter((item) => (item.track ?? 'firefly') === name);
        const trReport = trResults[0] ?? null;
        if (trReport && meta?.enabled && meta.weight > 0) completedTracks.push(name);
        tracks[name] = {
          track: name,
          label: meta?.label ?? name,
          mode: meta?.mode ?? (name === 'firefly' ? 'push' : 'pull'),
          weight: meta?.weight ?? 0,
          missing_score: meta?.missing_score ?? 50,
          enabled: meta?.enabled ?? false,
          status: mapStatus(states[name]),
          report: trReport,
          history: trResults.slice(1),
        };
      }
      const fireflyHistory = tracks.firefly?.history ?? [];
      const primaryReport = allResults[0] ?? null;
      const scanObj = scan_report && typeof scan_report === 'object' ? scan_report : null;
      return {
        ...pkg,
        status: mapStatus(state),
        report: primaryReport,
        history: allResults.slice(1).length > 0 ? allResults.slice(1) : fireflyHistory,
        composite: composite_score !== null && composite_score !== undefined && composite_grade
          ? {
              score: Number(composite_score),
              grade: composite_grade,
              formula_version: formula.version,
              mode: formula.mode,
              expression: formula.expression,
              tracks_completed: completedTracks,
              tracks_total: formula.tracks.filter((t) => t.enabled && t.weight > 0).length,
            }
          : null,
        tracks,
        scan: scan || scanObj
          ? {
              verdict: scan ?? null,
              engine: typeof scanObj?.engine === 'string' ? scanObj.engine : null,
              defs_version: typeof scanObj?.defs_version === 'string' ? scanObj.defs_version : null,
              scanned_at: typeof scanObj?.scanned_at === 'string' ? scanObj.scanned_at : null,
            }
          : null,
      };
    }),
  };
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
        AND newer.revision=j.revision AND newer.file=j.file AND newer.track=j.track AND newer.seq>j.seq AND NOT newer.dry_run AND newer.status='complete')
    ON CONFLICT DO NOTHING RETURNING id`,[repo,job,rule,author,message]);
}

/** No user content, markup or remote dependencies in an embeddable badge. */
export function qualityBadge(pkg: QualityPackage): string {
  const score = pkg.composite?.score ?? pkg.report?.score;
  const grade = pkg.composite?.grade ?? pkg.report?.grade;
  const scored = typeof score === 'number' && Number.isInteger(score) && score >= 0 && score <= 100 && grade && /^(A\+?|[BCDF])$/.test(grade);
  const value = scored ? `${grade} · ${score}` : pkg.status === 'pending' ? 'pending' : 'unrated';
  const color = !scored ? '#52636a' : score >= 90 ? '#096448' : score >= 80 ? '#255992' : score >= 60 ? '#895200' : '#992e2b';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="172" height="24" role="img" aria-label="Gizlet Quality ${value}"><title>Gizlet Quality ${value}</title><rect rx="5" width="172" height="24" fill="${color}"/><path fill="#173533" d="M5 0h96v24H5Q0 24 0 19V5Q0 0 5 0"/><g fill="white" font-family="Verdana,sans-serif" font-size="12" text-anchor="middle"><text x="50" y="16">Gizlet Quality</text><text x="136" y="16">${value}</text></g></svg>`;
}
