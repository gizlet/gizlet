/**
 * Likes and comments on published gizlets. Signed-in people like a gizlet once and comment on its
 * page; editors read both to choose what to list on handhelds.
 *
 * Uses PG advisory transaction locks (`pg_advisory_xact_lock`) to enforce burst/daily/thread-cap
 * limits cleanly under MVCC, and atomic delta updates on `like_count` / `comment_count` so popular
 * gizlets never scan thousands of rows per write.
 */
import type { Env } from "./env";
import { fromMs, pgRead, pgWrite, queryAll, queryOne, toMs, toMsOrNull, withTransaction } from "./pg.ts";

export const MAX_COMMENT_CHARS = 2000;
export const COMMENTS_PAGE = 20;
/** A comment's replies, so a page of comments stays bounded: past this, a new comment starts a new thread. */
export const MAX_REPLIES = 50;
/** At most this many comments per account in the last 10 minutes, and in the last day. */
const BURST = { windowMs: 10 * 60 * 1000, max: 8 };
const DAILY = { windowMs: 24 * 60 * 60 * 1000, max: 60 };

/** Like or unlike a gizlet; its likes after, and whether this changed anything (liking twice does not). */
export async function setLike(env: Env, repo: string, userId: string, liked: boolean): Promise<{ likes: number; changed: boolean }> {
  return withTransaction(env, async (client) => {
    const res = liked
      ? await client.query(
          "INSERT INTO likes (repo, user_id, created_at) VALUES ($1, $2, $3) ON CONFLICT (repo, user_id) DO NOTHING",
          [repo, userId, new Date()],
        )
      : await client.query("DELETE FROM likes WHERE repo = $1 AND user_id = $2", [repo, userId]);
    const changed = (res.rowCount ?? 0) > 0;
    if (changed) {
      const updated = await queryOne<{ like_count: number }>(
        client,
        "UPDATE gizlets SET like_count = GREATEST(0, like_count + $2) WHERE repo = $1 RETURNING like_count",
        [repo, liked ? 1 : -1],
      );
      return { likes: Number(updated?.like_count ?? 0), changed: true };
    }
    const cur = await queryOne<{ like_count: number }>(client, "SELECT like_count FROM gizlets WHERE repo = $1", [repo]);
    return { likes: Number(cur?.like_count ?? 0), changed: false };
  });
}

/** The gizlets a user liked, newest first. */
export async function myLikes(env: Env, userId: string): Promise<string[]> {
  const rows = await queryAll<{ repo: string }>(
    pgWrite(env),
    "SELECT repo FROM likes WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1000",
    [userId],
  );
  return rows.map((r) => r.repo);
}

export interface CommentRow {
  id: number;
  repo: string;
  parent_id: number | null;
  user_id: string | null;
  author_name: string;
  author_image: string | null;
  author_github: string | null;
  developer: boolean | number;
  body: string;
  created_at: number;
  deleted_at: number | null;
}

function normalizeComment(raw: Record<string, unknown>): CommentRow {
  return {
    id: Number(raw.id),
    repo: String(raw.repo),
    parent_id: raw.parent_id == null ? null : Number(raw.parent_id),
    user_id: (raw.user_id as string | null) ?? null,
    author_name: String(raw.author_name ?? ""),
    author_image: (raw.author_image as string | null) ?? null,
    author_github: (raw.author_github as string | null) ?? null,
    developer: Boolean(raw.developer),
    body: String(raw.body ?? ""),
    created_at: toMs(raw.created_at as Date | string | number),
    deleted_at: toMsOrNull(raw.deleted_at as Date | string | number | null),
  };
}

export interface Comment {
  id: number;
  parent_id: number | null;
  author: { name: string; image: string | null; github_login: string | null; developer: boolean };
  body: string | null;
  deleted: boolean;
  created_at: string;
  replies?: Comment[];
}

/** A comment as the API and pages show it; a deleted one keeps its place, without its author or text. */
export function commentJson(c: CommentRow): Comment {
  const deleted = c.deleted_at !== null;
  return {
    id: c.id,
    parent_id: c.parent_id,
    author: deleted
      ? { name: "", image: null, github_login: null, developer: false }
      : { name: c.author_name, image: c.author_image, github_login: c.author_github, developer: Boolean(c.developer) },
    body: deleted ? null : c.body,
    deleted,
    created_at: new Date(c.created_at).toISOString(),
  };
}

/**
 * A page of a gizlet's comments, newest first, each with its replies, oldest first. A deleted
 * comment shows only while it has replies. `before` is the id the previous page ended at.
 */
export async function listComments(
  env: Env,
  repo: string,
  before: number | null,
  limit = COMMENTS_PAGE,
): Promise<{ comments: Comment[]; next_cursor: string | null }> {
  const db = pgRead(env);
  const topRaw = await queryAll(
    db,
    `SELECT * FROM comments c
      WHERE c.repo = $1 AND c.parent_id IS NULL AND ($2::bigint IS NULL OR c.id < $2::bigint)
        AND (c.deleted_at IS NULL OR EXISTS (
          SELECT 1 FROM comments r WHERE r.repo = $1 AND r.parent_id = c.id AND r.deleted_at IS NULL
        ))
      ORDER BY c.id DESC LIMIT $3`,
    [repo, before, limit + 1],
  );
  const top = topRaw.map(normalizeComment);
  const page = top.slice(0, limit);
  const ids = page.map((c) => c.id);
  const replies = ids.length
    ? (
        await queryAll(
          db,
          "SELECT * FROM comments WHERE repo = $1 AND parent_id = ANY($2::bigint[]) AND deleted_at IS NULL ORDER BY id ASC",
          [repo, ids],
        )
      ).map(normalizeComment)
    : [];
  return {
    comments: page.map((c) => ({ ...commentJson(c), replies: replies.filter((r) => r.parent_id === c.id).map(commentJson) })),
    next_cursor: top.length > limit ? String(page[page.length - 1]!.id) : null,
  };
}

export type CommentProblem = "empty" | "too_long" | "rate_limited" | "no_parent" | "thread_full";

export interface NewComment {
  repo: string;
  userId: string;
  name: string;
  image: string | null;
  github: string | null;
  developer: boolean;
  body: string;
  parentId: number | null;
}

/** Trim a comment's text: no surrounding blank space, line ends as \n and at most two blank lines in a row. */
export function cleanComment(body: string): string {
  return body
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Post a comment. Serializes per-user and per-thread checks using PG transaction advisory locks so
 * concurrent requests cannot bypass burst/daily limits or MAX_REPLIES under MVCC.
 */
export async function addComment(env: Env, c: NewComment): Promise<{ comment: Comment } | { problem: CommentProblem }> {
  const body = cleanComment(c.body);
  if (!body) return { problem: "empty" };
  if ([...body].length > MAX_COMMENT_CHARS) return { problem: "too_long" };
  const now = Date.now();
  return withTransaction(env, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`comment:user:${c.userId}`]);
    let parent: number | null = null;
    if (c.parentId !== null) {
      const p = await queryOne<{ id: number; parent_id: number | null }>(
        client,
        "SELECT id, parent_id FROM comments WHERE id = $1 AND repo = $2 AND deleted_at IS NULL",
        [c.parentId, c.repo],
      );
      if (!p) return { problem: "no_parent" as const };
      parent = p.parent_id ?? p.id;
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`comment:parent:${parent}`]);
    }
    const counts = await queryOne<{ burst: number; daily: number; replies: number }>(
      client,
      `SELECT
         (SELECT COUNT(*)::integer FROM comments WHERE user_id = $1 AND created_at > $2) AS burst,
         (SELECT COUNT(*)::integer FROM comments WHERE user_id = $1 AND created_at > $3) AS daily,
         CASE WHEN $4::bigint IS NULL THEN 0
              ELSE (SELECT COUNT(*)::integer FROM comments WHERE repo = $5 AND parent_id = $4::bigint AND deleted_at IS NULL)
         END AS replies`,
      [c.userId, fromMs(now - BURST.windowMs), fromMs(now - DAILY.windowMs), parent, c.repo],
    );
    if ((counts?.burst ?? 0) >= BURST.max || (counts?.daily ?? 0) >= DAILY.max) {
      return { problem: "rate_limited" as const };
    }
    if (parent !== null && (counts?.replies ?? 0) >= MAX_REPLIES) {
      return { problem: "thread_full" as const };
    }
    const inserted = await queryOne(
      client,
      `INSERT INTO comments (repo, parent_id, user_id, author_name, author_image, author_github, developer, body, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [c.repo, parent, c.userId, c.name.slice(0, 80) || "?", c.image, c.github, c.developer, body, fromMs(now)],
    );
    await client.query("UPDATE gizlets SET comment_count = comment_count + 1 WHERE repo = $1", [c.repo]);
    return { comment: commentJson(normalizeComment(inserted!)) };
  });
}

/** Delete a comment: its author may, or an admin (`userId` null). */
export async function deleteComment(env: Env, id: number, userId: string | null): Promise<CommentRow | null> {
  return withTransaction(env, async (client) => {
    const existing = await queryOne(client, "SELECT * FROM comments WHERE id = $1 AND deleted_at IS NULL FOR UPDATE", [id]);
    if (!existing) return null;
    const row = normalizeComment(existing);
    if (userId !== null && row.user_id !== userId) return null;
    await client.query("UPDATE comments SET deleted_at = $1, body = '' WHERE id = $2", [new Date(), id]);
    await client.query("UPDATE gizlets SET comment_count = GREATEST(0, comment_count - 1) WHERE repo = $1", [row.repo]);
    return row;
  });
}

/** Ids of the user's comments on a gizlet, so pages offer to delete them. */
export async function myComments(env: Env, repo: string, userId: string): Promise<number[]> {
  const rows = await queryAll<{ id: number }>(
    pgWrite(env),
    "SELECT id FROM comments WHERE repo = $1 AND user_id = $2 AND deleted_at IS NULL ORDER BY id DESC LIMIT 500",
    [repo, userId],
  );
  return rows.map((r) => Number(r.id));
}
