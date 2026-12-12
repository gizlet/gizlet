import type { Pool } from "pg";
import { retryAccountCleanup } from "./account-deletion.ts";
import { cleanupHints, finishCleanup, hintCleanup, type CleanupKind, type Hint } from "./cleanup-hints.ts";
import { sweepCloud, withCloudPool } from "./cloud.ts";
import type { Env, Waiter } from "./env";
import { fameWork, maintainFame, type AuthorCheck } from "./fame.ts";

// Postgres owns the deadlines. Include rows not yet eligible and work left
// behind by batch limits. The partial index covers unreferenced uploads.
const deadlines = {
  cloud: `SELECT least(
    (SELECT min("deletedAt") + interval '5 minutes' FROM cloud_profile WHERE "deletedAt" IS NOT NULL),
    (SELECT min("createdAt") + interval '5 minutes' FROM cloud_trash),
    (SELECT min("createdAt") + interval '1 hour' FROM cloud_blob WHERE "lastRevision" IS NULL AND "uploadedAt" IS NULL),
    (SELECT min("createdAt") + interval '1 day' FROM cloud_blob WHERE "lastRevision" IS NULL AND "uploadedAt" IS NOT NULL)
  ) AS due`,
  account: `SELECT min(retry_at) AS due FROM account_deletion_cleanup`,
};
const tasks = { cloud: sweepCloud, account: retryAccountCleanup };
const kinds: CleanupKind[] = ["cloud", "account"];

async function cleanup(env: Env, refresh: boolean): Promise<void> {
  let hints: Hint[] = [];
  try {
    hints = await cleanupHints(env);
  } catch (error) {
    console.error("cleanup hint read failed; scanning both queues", error);
  }
  const now = Date.now();
  const due = kinds.filter((kind) => {
    const hint = hints.find((h) => h.kind === kind);
    return refresh || !hint || (hint.due_at !== null && hint.due_at <= now);
  });
  if (!due.length) return;
  await withCloudPool(env, async (pool) => {
    for (const kind of due) {
      const hint = hints.find((h) => h.kind === kind);
      try {
        await tasks[kind](env, pool);
        const { rows: [row] } = await pool.query<{ due: Date | null }>(deadlines[kind]);
        const next = row!.due?.getTime() ?? null;
        if (hint) await finishCleanup(env, hint, next);
        console.log({ event: "cleanup", kind, refresh, next, overdueMs: next === null ? 0 : Math.max(0, Date.now() - next) });
      } catch (error) {
        // A forced scan can discover previously unhinted work, too.
        console.error("cleanup failed", kind, error);
        await hintCleanup(env, kind, 0);
      }
    }
  });
}

async function fame(env: Env, authors: (env: Env, pool: Pool) => AuthorCheck): Promise<void> {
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

/** Register independent jobs so a slow purge cannot delay Fame or vice versa. */
export function scheduleMaintenance(env: Env, ctx: Waiter, refresh: boolean, authors: (env: Env, pool: Pool) => AuthorCheck): void {
  ctx.waitUntil(cleanup(env, refresh).catch((error: unknown) => console.error("cleanup scheduling failed", error)));
  ctx.waitUntil(fame(env, authors).catch((error: unknown) => console.error("fame maintenance failed", error)));
}
