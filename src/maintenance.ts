import type { Pool } from "pg";
import { retryAccountCleanup } from "./account-deletion.ts";
import { sweepCloud, withCloudPool } from "./cloud.ts";
import type { Env } from "./env";
import { fameWork, maintainFame, type AuthorCheck } from "./fame.ts";

/** The queues and their deadlines live in Postgres. Try both on every ten-minute tick. */
export async function cleanup(env: Env): Promise<void> {
  await withCloudPool(env, async (pool) => {
    for (const [kind, run] of [["cloud", sweepCloud], ["account", retryAccountCleanup]] as const) {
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

/** Keep D1 expiration and card recovery independent of the Postgres sweeps. */
export async function scheduledFame(env: Env, authors: (env: Env, pool: Pool) => AuthorCheck): Promise<void> {
  const reason = await fameWork(env);
  if (!reason) {
    await maintainFame(env, null, null);
    return;
  }
  await withCloudPool(env, async (pool) => {
    const result = await maintainFame(env, pool, authors(env, pool));
    console.log({ event: "fame maintenance", reason, ...result });
  });
}
