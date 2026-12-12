import type { Env } from "./env";

export type CleanupKind = "cloud" | "account";
export type Hint = { kind: CleanupKind; due_at: number | null; version: string };

/** Register after the Postgres write is visible. Even a later deadline changes
 * the version: a concurrent sweep might be about to clear the earlier one. */
export async function hintCleanup(env: Pick<Env, "DB">, kind: CleanupKind, delayMs: number): Promise<void> {
  try {
    await env.DB.prepare(`INSERT INTO cleanup_hints (kind, due_at, version) VALUES (?1, 0, ?2)
      ON CONFLICT(kind) DO UPDATE SET version=excluded.version,
        due_at=min(coalesce(cleanup_hints.due_at, ?3), ?3)`)
      .bind(kind, crypto.randomUUID(), Date.now() + delayMs).run();
  } catch (error) {
    // The six-hour reconciliation also finds work whose writer was interrupted.
    console.error("cleanup hint write failed", kind, error);
  }
}

/** Repair a missing row without overwriting a concurrent registration. */
export async function cleanupHints(env: Env): Promise<Hint[]> {
  const read = async () => (await env.DB.prepare("SELECT kind, due_at, version FROM cleanup_hints").all<Hint>()).results;
  const hints = await read();
  if (hints.length === 2) return hints;
  await env.DB.prepare("INSERT OR IGNORE INTO cleanup_hints VALUES ('cloud', 0, ?), ('account', 0, ?)")
    .bind(crypto.randomUUID(), crypto.randomUUID()).run();
  return read();
}

export async function finishCleanup(env: Env, hint: Hint, next: number | null): Promise<void> {
  // A concurrent writer wins over a clear or postponement, but never hide
  // earlier work discovered during a forced scan of a previously quiet queue.
  await env.DB.prepare(`UPDATE cleanup_hints SET due_at=CASE WHEN version=?1 THEN ?2
      ELSE min(coalesce(due_at, ?2), ?2) END, version=?3
    WHERE kind=?4 AND (version=?1 OR (?2 IS NOT NULL AND (due_at IS NULL OR ?2 < due_at)))`)
    .bind(hint.version, next, crypto.randomUUID(), hint.kind).run();
}
