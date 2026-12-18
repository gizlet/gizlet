/**
 * Marks, ratings and the score.
 *
 * Marks: `scanned` means the newest ready release's packages passed a malware scan.
 * The score (0-100) ranks gizlets:
 *   50  ratings: the mean of 1-5 stars, pulled towards 3 by 5 virtual votes, so a few votes
 *       cannot dominate (no ratings gives 25)
 *   25  downloads: log10(1 + downloads) / 4, full at 10,000
 *   15  checks: the newest ready release passed with no warnings (7.5 with warnings)
 *   10  scanned
 */
import type { PoolClient } from "pg";
import type { Env } from "./env";
import { withTransaction, type PgExecutor } from "./pg.ts";

export type Mark = "scanned";
export const MARKS: readonly Mark[] = ["scanned"];

const PRIOR_STARS = 3;
const PRIOR_VOTES = 5;

/** 25 points for downloads. */
export function downloadPoints(downloads: number): number {
  return 25 * Math.min(1, Math.log10(1 + Math.max(0, downloads)) / 4);
}

/**
 * The score, in Postgres SQL, from a row `x` with n and s (rating count and star sum), ready_tag
 * and warnings (the newest ready release, and its warning count), scanned (boolean) and dl
 * (downloadPoints).
 */
export const SCORE_SQL = `CAST(round(CAST(LEAST(100.0, GREATEST(0.0,
    50.0 * ((${PRIOR_STARS * PRIOR_VOTES}.0 + x.s) / (${PRIOR_VOTES}.0 + x.n) - 1.0) / 4.0
    + x.dl
    + 15.0 * (CASE WHEN x.ready_tag IS NULL THEN 0.0 WHEN x.warnings = 0 THEN 1.0 ELSE 0.5 END)
    + CASE WHEN x.scanned THEN 10.0 ELSE 0.0 END)) AS numeric)) AS integer)`;

/** The mean rating, to two decimals, or null without ratings. */
export function ratingAverage(count: number, sum: number): number | null {
  return count ? Math.round((sum / count) * 100) / 100 : null;
}

export const RESCORE_SQL = `
  UPDATE gizlets SET rating_count = x.n, rating_sum = x.s, score = ${SCORE_SQL},
     marks = CASE WHEN x.scanned THEN ARRAY['scanned']::text[] ELSE ARRAY[]::text[] END
   FROM (
     SELECT g.repo,
            (SELECT count(*)::integer FROM ratings WHERE repo = g.repo) AS n,
            (SELECT COALESCE(sum(stars), 0)::integer FROM ratings WHERE repo = g.repo) AS s,
            r.tag AS ready_tag,
            jsonb_array_length(COALESCE(r.warnings, '[]'::jsonb)) AS warnings,
            COALESCE(r.scan = 'clean', false) AS scanned,
            25.0 * LEAST(1.0, log(10.0, 1.0 + GREATEST(0, g.downloads + COALESCE((SELECT sum(delta)::bigint FROM download_counters WHERE repo = g.repo), 0))::numeric)::double precision / 4.0) AS dl
       FROM gizlets g
       LEFT JOIN releases r ON r.repo = g.repo AND r.tag = g.latest_tag AND r.status = 'ready'
      WHERE g.repo = $1
   ) AS x
  WHERE gizlets.repo = x.repo`;

async function runRescore(client: PgExecutor, repo: string): Promise<void> {
  // Lock the parent row in a separate statement before RESCORE_SQL so under READ COMMITTED the
  // aggregate UPDATE acquires a fresh snapshot after any concurrent rating write or account
  // deletion holding the gizlet row commits.
  await client.query("SELECT 1 FROM gizlets WHERE repo = $1 FOR NO KEY UPDATE", [repo]);
  await client.query(RESCORE_SQL, [repo]);
}

/**
 * Recompute a gizlet's marks, rating aggregate and score inside a transaction, locking the parent
 * `gizlets` row before computing aggregates. Callers passing `client` must already be inside an
 * active transaction.
 */
export async function rescore(env: Env, repo: string, client?: PoolClient): Promise<void> {
  if (client) {
    await runRescore(client, repo);
    return;
  }
  await withTransaction(env, (tx) => runRescore(tx, repo));
}

/**
 * Recompute score for multiple repos inside the caller's active transaction, locking affected
 * `gizlets` rows in sorted order before computing aggregates (used by atomic account deletion).
 */
export async function rescoreMany(client: PoolClient, repos: readonly string[]): Promise<void> {
  const sorted = [...new Set(repos)].sort();
  if (!sorted.length) return;
  await client.query("SELECT 1 FROM gizlets WHERE repo = ANY($1::text[]) ORDER BY repo FOR NO KEY UPDATE", [sorted]);
  await client.query(
    `UPDATE gizlets SET rating_count = x.n, rating_sum = x.s, score = ${SCORE_SQL},
       marks = CASE WHEN x.scanned THEN ARRAY['scanned']::text[] ELSE ARRAY[]::text[] END
     FROM (
       SELECT g.repo,
              (SELECT count(*)::integer FROM ratings WHERE repo = g.repo) AS n,
              (SELECT COALESCE(sum(stars), 0)::integer FROM ratings WHERE repo = g.repo) AS s,
              r.tag AS ready_tag,
              jsonb_array_length(COALESCE(r.warnings, '[]'::jsonb)) AS warnings,
              COALESCE(r.scan = 'clean', false) AS scanned,
              25.0 * LEAST(1.0, log(10.0, 1.0 + GREATEST(0, g.downloads + COALESCE((SELECT sum(delta)::bigint FROM download_counters WHERE repo = g.repo), 0))::numeric)::double precision / 4.0) AS dl
         FROM gizlets g
         LEFT JOIN releases r ON r.repo = g.repo AND r.tag = g.latest_tag AND r.status = 'ready'
        WHERE g.repo = ANY($1::text[])
     ) AS x
    WHERE gizlets.repo = x.repo`,
    [sorted],
  );
}
