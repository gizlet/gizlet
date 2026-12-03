/**
 * Likes and comments on published gizlets. Signed-in people like a gizlet once and comment on its
 * page; editors read both to choose what to list on handhelds. Each change recounts the gizlet's
 * likes or comments in the same batch, so the counts on its row never drift from the tables.
 */
import type { Env } from "./env";

export const MAX_COMMENT_CHARS = 2000;
export const COMMENTS_PAGE = 20;
/** A comment's replies, so a page of comments stays bounded: past this, a new comment starts a new thread. */
export const MAX_REPLIES = 50;
/** At most this many comments per account in the last 10 minutes, and in the last day. */
const BURST = { windowMs: 10 * 60 * 1000, max: 8 };
const DAILY = { windowMs: 24 * 60 * 60 * 1000, max: 60 };

const recountLikes = (env: Env, repo: string) =>
  env.DB.prepare("UPDATE gizlets SET like_count = (SELECT COUNT(*) FROM likes WHERE repo = ?1) WHERE repo = ?1").bind(repo);
const recountComments = (env: Env, repo: string) =>
  env.DB.prepare("UPDATE gizlets SET comment_count = (SELECT COUNT(*) FROM comments WHERE repo = ?1 AND deleted_at IS NULL) WHERE repo = ?1").bind(repo);

/** Like or unlike a gizlet; its likes after, and whether this changed anything (liking twice does not). */
export async function setLike(env: Env, repo: string, userId: string, liked: boolean): Promise<{ likes: number; changed: boolean }> {
  const write = liked
    ? env.DB.prepare("INSERT INTO likes (repo, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT (repo, user_id) DO NOTHING").bind(repo, userId, Date.now())
    : env.DB.prepare("DELETE FROM likes WHERE repo = ? AND user_id = ?").bind(repo, userId);
  const [written, , count] = await env.DB.batch<{ like_count: number }>([write, recountLikes(env, repo), env.DB.prepare("SELECT like_count FROM gizlets WHERE repo = ?").bind(repo)]);
  return { likes: count?.results[0]?.like_count ?? 0, changed: (written?.meta.changes ?? 0) > 0 };
}

/** The gizlets a user liked, newest first. */
export async function myLikes(env: Env, userId: string): Promise<string[]> {
  const { results } = await env.DB.prepare("SELECT repo FROM likes WHERE user_id = ? ORDER BY created_at DESC LIMIT 1000").bind(userId).all<{ repo: string }>();
  return results.map((r) => r.repo);
}

export interface CommentRow {
  id: number;
  repo: string;
  parent_id: number | null;
  user_id: string;
  author_name: string;
  author_image: string | null;
  author_github: string | null;
  developer: number;
  body: string;
  created_at: number;
  deleted_at: number | null;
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
    author: deleted ? { name: "", image: null, github_login: null, developer: false } : { name: c.author_name, image: c.author_image, github_login: c.author_github, developer: c.developer === 1 },
    body: deleted ? null : c.body,
    deleted,
    created_at: new Date(c.created_at).toISOString(),
  };
}

/**
 * A page of a gizlet's comments, newest first, each with its replies, oldest first. A deleted
 * comment shows only while it has replies. `before` is the id the previous page ended at.
 */
export async function listComments(env: Env, repo: string, before: number | null, limit = COMMENTS_PAGE): Promise<{ comments: Comment[]; next_cursor: string | null }> {
  const { results: top } = await env.DB.prepare(
    `SELECT * FROM comments c WHERE repo = ?1 AND parent_id IS NULL AND (?2 IS NULL OR id < ?2)
       AND (deleted_at IS NULL OR EXISTS (SELECT 1 FROM comments r WHERE r.repo = ?1 AND r.parent_id = c.id AND r.deleted_at IS NULL))
     ORDER BY id DESC LIMIT ?3`,
  )
    .bind(repo, before, limit + 1)
    .all<CommentRow>();
  const page = top.slice(0, limit);
  const ids = page.map((c) => c.id);
  const { results: replies } = ids.length
    ? await env.DB.prepare("SELECT * FROM comments WHERE repo = ? AND parent_id IN (SELECT value FROM json_each(?)) AND deleted_at IS NULL ORDER BY id").bind(repo, JSON.stringify(ids)).all<CommentRow>()
    : { results: [] as CommentRow[] };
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
  /** The comment it answers; a reply to a reply answers that reply's comment. */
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
 * Post a comment. The limits are checked in the statement that inserts it, so comments posted at
 * the same moment cannot all pass them: D1 runs one write at a time.
 */
export async function addComment(env: Env, c: NewComment): Promise<{ comment: Comment } | { problem: CommentProblem }> {
  const body = cleanComment(c.body);
  if (!body) return { problem: "empty" };
  if ([...body].length > MAX_COMMENT_CHARS) return { problem: "too_long" };
  const now = Date.now();
  let parent: number | null = null;
  if (c.parentId !== null) {
    const p = await env.DB.prepare("SELECT id, parent_id FROM comments WHERE id = ? AND repo = ? AND deleted_at IS NULL").bind(c.parentId, c.repo).first<{ id: number; parent_id: number | null }>();
    if (!p) return { problem: "no_parent" };
    parent = p.parent_id ?? p.id;
  }
  const [inserted] = await env.DB.batch<CommentRow>([
    env.DB.prepare(
      `INSERT INTO comments (repo, parent_id, user_id, author_name, author_image, author_github, developer, body, created_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9
        WHERE (SELECT COUNT(*) FROM comments WHERE user_id = ?3 AND created_at > ?10) < ?11
          AND (SELECT COUNT(*) FROM comments WHERE user_id = ?3 AND created_at > ?12) < ?13
          AND (?2 IS NULL OR (SELECT COUNT(*) FROM comments WHERE repo = ?1 AND parent_id = ?2 AND deleted_at IS NULL) < ?14)
       RETURNING *`,
    ).bind(c.repo, parent, c.userId, c.name.slice(0, 80) || "?", c.image, c.github, c.developer ? 1 : 0, body, now, now - BURST.windowMs, BURST.max, now - DAILY.windowMs, DAILY.max, MAX_REPLIES),
    recountComments(env, c.repo),
  ]);
  const row = inserted?.results[0];
  if (row) return { comment: commentJson(row) };
  if (parent !== null) {
    const replies = await env.DB.prepare("SELECT COUNT(*) AS n FROM comments WHERE repo = ? AND parent_id = ? AND deleted_at IS NULL").bind(c.repo, parent).first<{ n: number }>();
    if ((replies?.n ?? 0) >= MAX_REPLIES) return { problem: "thread_full" };
  }
  return { problem: "rate_limited" };
}

/**
 * Delete a comment: its author may, or an admin (`userId` null). Its replies stay; it keeps its
 * place while they do. The comment as it was, or null when there is no such comment of theirs.
 */
export async function deleteComment(env: Env, id: number, userId: string | null): Promise<CommentRow | null> {
  const row = await env.DB.prepare("SELECT * FROM comments WHERE id = ? AND deleted_at IS NULL").bind(id).first<CommentRow>();
  if (!row || (userId !== null && row.user_id !== userId)) return null;
  await env.DB.batch([env.DB.prepare("UPDATE comments SET deleted_at = ?, body = '' WHERE id = ?").bind(Date.now(), id), recountComments(env, row.repo)]);
  return row;
}

/** Ids of the user's comments on a gizlet, so pages offer to delete them. */
export async function myComments(env: Env, repo: string, userId: string): Promise<number[]> {
  const { results } = await env.DB.prepare("SELECT id FROM comments WHERE repo = ? AND user_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 500").bind(repo, userId).all<{ id: number }>();
  return results.map((r) => r.id);
}
