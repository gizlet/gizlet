import type { Pool } from "pg";
import { retryAccountCleanup } from "./account-deletion.ts";
import { sweepCloud, withCloudPool } from "./cloud.ts";
import type { Env } from "./env";
import { fameWork, maintainFame, type AuthorCheck } from "./fame.ts";
import { pruneExpiredGatewayPeers } from "./gateways.ts";
import { pgWrite, refreshFameLeaderboardView, refreshMaterializedViewsIfDirty } from "./pg.ts";

/** Drain sharded download counters into `gizlets.downloads`, decay `rank_score`, and refresh dirty MVs. */
export async function flushDownloadsAndRankings(env: Env, fullDecay = false): Promise<void> {
  const pool = pgWrite(env);
  await pool.query(
    `WITH drained AS (
       DELETE FROM download_counters RETURNING repo, delta
     ),
     totals AS (
       SELECT repo, SUM(delta)::bigint AS total FROM drained GROUP BY repo
     )
     UPDATE gizlets g
        SET downloads = g.downloads + t.total
       FROM totals t
      WHERE g.repo = t.repo`,
  );
  // Decay time-sensitive rank_score (active recent rows every 30m, full pass every 6h).
  await pool.query(
    fullDecay
      ? `UPDATE gizlets
            SET rank_score = gizlet_rank_score(flame, created_at, updated_at, now())
          WHERE discover_web OR discover_store`
      : `UPDATE gizlets
            SET rank_score = gizlet_rank_score(flame, created_at, updated_at, now())
          WHERE (discover_web OR discover_store)
            AND (created_at > now() - interval '90 days' OR updated_at > now() - interval '30 days')`,
  );
  await refreshMaterializedViewsIfDirty(env);
}

/** The queues and their deadlines live in Postgres. Try both on every maintenance tick. */
export async function cleanup(env: Env): Promise<void> {
  await withCloudPool(env, async (pool) => {
    for (const [kind, run] of [
      ["cloud", sweepCloud],
      ["account", retryAccountCleanup],
      ["gateway-peers", (_env: Env, p: Pool) => pruneExpiredGatewayPeers(p)],
    ] as const) {
      const start = Date.now();
      try {
        await run(env, pool);
        console.log({ event: "cleanup", kind, durationMs: Date.now() - start });
      } catch (error) {
        console.error("cleanup failed", kind, error);
      }
    }
  });
}

/** Keep Fame maintenance and leaderboard MV fresh. */
export async function scheduledFame(env: Env, authors: (env: Env, pool: Pool) => AuthorCheck): Promise<void> {
  const reason = await fameWork(env);
  if (!reason) {
    await maintainFame(env, null, null);
    await refreshFameLeaderboardView(env).catch((e: unknown) => console.error("fame leaderboard refresh failed", e));
    return;
  }
  await withCloudPool(env, async (pool) => {
    const result = await maintainFame(env, pool, authors(env, pool));
    await refreshFameLeaderboardView(env).catch((e: unknown) => console.error("fame leaderboard refresh failed", e));
    console.log({ event: "fame maintenance", reason, ...result });
  });
}
