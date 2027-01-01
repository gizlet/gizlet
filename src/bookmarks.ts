/**
 * Private per-account bookmarks, synced across gizlet.io, gizlet.cc, and device clients.
 * Independent of public likes (src/community.ts): bookmarking never modifies gizlets.like_count
 * and never emits Fame events.
 */
import type { Env } from "./env";
import { fromMs, isPgCode, pgWrite, queryAll, queryOne, withTransaction } from "./pg.ts";
import { refOfKey } from "./repo.ts";

/** Maximum number of saved gizlets per account. */
export const MAX_BOOKMARKS = 500;

/** Canonical lowercase repo key, tolerating mixed-case host/owner/name; null when malformed. */
export function normalizeBookmarkRepo(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 200) return null;
  const slash = trimmed.indexOf("/");
  if (slash <= 0) return null;
  const host = trimmed.slice(0, slash).toLowerCase();
  const parsed = refOfKey(`${host}${trimmed.slice(slash)}`);
  return parsed ? parsed.key : null;
}

/** The gizlets a user bookmarked, newest first. */
export async function listBookmarks(env: Env, userId: string): Promise<string[]> {
  const rows = await queryAll<{ repo: string }>(
    pgWrite(env),
    "SELECT repo FROM bookmarks WHERE user_id = $1 ORDER BY created_at DESC, repo ASC LIMIT $2",
    [userId, MAX_BOOKMARKS],
  );
  return rows.map((r) => r.repo);
}

export type AddBookmarkResult =
  | { added: boolean }
  | { problem: "too_many_bookmarks" | "not_found" };

/**
 * Bookmark a gizlet for `userId` (idempotent). Serializes per-user cap checks under an advisory
 * transaction lock so concurrent writes cannot exceed MAX_BOOKMARKS under MVCC.
 */
export async function addBookmark(env: Env, userId: string, repo: string): Promise<AddBookmarkResult> {
  return withTransaction(env, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`bookmark:user:${userId}`]);
    const existing = await queryOne<{ ok: number }>(
      client,
      "SELECT 1 AS ok FROM bookmarks WHERE user_id = $1 AND repo = $2",
      [userId, repo],
    );
    if (existing) return { added: false };
    const count = await queryOne<{ n: number }>(
      client,
      "SELECT COUNT(*)::integer AS n FROM bookmarks WHERE user_id = $1",
      [userId],
    );
    if (Number(count?.n ?? 0) >= MAX_BOOKMARKS) {
      return { problem: "too_many_bookmarks" as const };
    }
    try {
      const res = await client.query(
        "INSERT INTO bookmarks (user_id, repo, created_at) VALUES ($1, $2, $3) ON CONFLICT (user_id, repo) DO NOTHING",
        [userId, repo, new Date()],
      );
      return { added: (res.rowCount ?? 0) > 0 };
    } catch (err) {
      if (isPgCode(err, "23503")) return { problem: "not_found" as const };
      throw err;
    }
  });
}

/** Remove a bookmark for `userId` (idempotent; also removes bookmarks whose gizlet was taken down). */
export async function removeBookmark(env: Env, userId: string, repo: string): Promise<boolean> {
  const res = await pgWrite(env).query(
    "DELETE FROM bookmarks WHERE user_id = $1 AND repo = $2",
    [userId, repo],
  );
  return (res.rowCount ?? 0) > 0;
}

export interface MergeBookmarksResult {
  bookmarks: string[];
  added: string[];
  skipped: string[];
  limit_reached: boolean;
}

/**
 * Atomically merge a browser's local bookmarks (oldest-to-newest) into the signed-in account.
 * Normalizes keys to canonical lowercase, skips invalid/hidden/runtime/deleted entries without
 * aborting the batch, respects MAX_BOOKMARKS (preferring the newest local items on overflow),
 * and returns the authoritative newest-first cloud list.
 */
export async function mergeBookmarks(env: Env, userId: string, rawRepos: readonly string[]): Promise<MergeBookmarksResult> {
  const seen = new Set<string>();
  const normalized: string[] = [];
  const skipped: string[] = [];
  for (const raw of rawRepos) {
    const key = normalizeBookmarkRepo(raw);
    if (!key) {
      skipped.push(raw);
      continue;
    }
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(key);
  }

  return withTransaction(env, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`bookmark:user:${userId}`]);
    const currentRows = await queryAll<{ repo: string }>(
      client,
      "SELECT repo FROM bookmarks WHERE user_id = $1",
      [userId],
    );
    const existing = new Set(currentRows.map((r) => r.repo));
    const missing = normalized.filter((repo) => !existing.has(repo));

    let added: string[] = [];
    let limitReached = false;

    if (missing.length > 0) {
      const eligibleRows = await queryAll<{ repo: string }>(
        client,
        `SELECT g.repo
           FROM gizlets g
          WHERE g.repo = ANY($1::text[])
            AND g.latest_tag IS NOT NULL
            AND g.visibility NOT IN ('unpublished', 'blocked')
            AND g.kind <> 'runtime'
            AND NOT EXISTS (SELECT 1 FROM deleted_gizlets d WHERE d.repo = g.repo)
          ORDER BY g.repo
            FOR KEY SHARE`,
        [missing],
      );
      const eligibleSet = new Set(eligibleRows.map((r) => r.repo));
      const eligible: string[] = [];
      for (const repo of missing) {
        if (eligibleSet.has(repo)) eligible.push(repo);
        else skipped.push(repo);
      }

      const remaining = Math.max(0, MAX_BOOKMARKS - existing.size);
      let toInsert = eligible;
      if (eligible.length > remaining) {
        limitReached = true;
        const cut = eligible.length - remaining;
        skipped.push(...eligible.slice(0, cut));
        toInsert = eligible.slice(cut);
      }

      if (toInsert.length > 0) {
        // Assign strictly increasing timestamps (<= now) so newest-first ordering matches local order.
        const now = Date.now();
        const timestamps = toInsert.map((_, i) => fromMs(now - (toInsert.length - 1 - i)));
        const inserted = await queryAll<{ repo: string }>(
          client,
          `INSERT INTO bookmarks (user_id, repo, created_at)
           SELECT $1, t.repo, t.created_at
             FROM unnest($2::text[], $3::timestamptz[]) AS t(repo, created_at)
           ON CONFLICT (user_id, repo) DO NOTHING
           RETURNING repo`,
          [userId, toInsert, timestamps],
        );
        const insertedSet = new Set(inserted.map((r) => r.repo));
        added = toInsert.filter((repo) => insertedSet.has(repo));
      }
    }

    const finalRows = await queryAll<{ repo: string }>(
      client,
      "SELECT repo FROM bookmarks WHERE user_id = $1 ORDER BY created_at DESC, repo ASC LIMIT $2",
      [userId, MAX_BOOKMARKS],
    );
    return {
      bookmarks: finalRows.map((r) => r.repo),
      added,
      skipped,
      limit_reached: limitReached,
    };
  });
}
