/**
 * The blog: posts written in Markdown on the account page's Blog tab and read at gizlet.io/blog.
 *
 * Posts live in D1 (`blog_posts`). Each keeps the draft its editors save and the copy readers see:
 * publishing copies the draft over it and withdrawing clears it, both at once, without a deploy.
 * A post published again keeps its first date. Saving and publishing name the draft's `revision`
 * they were made from and change nothing if another save came first (`stale`). Slugs are unique
 * across drafts and published copies, checked in the same statement that writes them, so
 * publishing never takes another post's address.
 *
 * Editors and admins write and publish (src/roles.ts).
 */
import type { Env } from "./env";

// --- Posts ---------------------------------------------------------------------------------------

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const POST_LIMITS = { slug: 80, title: 200, summary: 500, body: 200_000 } as const;

export interface PostRow {
  id: number;
  slug: string;
  title: string;
  summary: string;
  body: string;
  /** Counts the draft's saves. */
  revision: number;
  published_slug: string | null;
  published_title: string | null;
  published_summary: string | null;
  published_body: string | null;
  published_at: number | null;
  revised_at: number | null;
  created_by: string;
  updated_by: string;
  published_by: string | null;
  created_at: number;
  updated_at: number;
}

/** A post readers can see: its published copy. */
export interface PublishedPost {
  slug: string;
  title: string;
  summary: string;
  body: string;
  published_at: number;
  revised_at: number;
}

/** Never published or withdrawn; published as drafted; or published with changes not yet published. */
export type PostState = "draft" | "published" | "changed";

export function postState(p: PostRow): PostState {
  if (p.published_slug === null) return "draft";
  const same = p.slug === p.published_slug && p.title === p.published_title && p.summary === p.published_summary && p.body === p.published_body;
  return same ? "published" : "changed";
}

export interface PostInput {
  slug: string;
  title: string;
  summary: string;
  body: string;
}

export type PostProblem = { code: "bad_slug" | "no_title" | "too_long"; field: keyof PostInput };

/** A post's fields from a request body, or what is wrong with them. */
export function parsePostInput(b: unknown): PostInput | PostProblem {
  const o = (b && typeof b === "object" ? b : {}) as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  const input: PostInput = {
    slug: text(o.slug).trim().toLowerCase(),
    title: text(o.title).trim(),
    summary: text(o.summary).trim(),
    body: text(o.body).replace(/\r\n?/g, "\n"),
  };
  for (const field of ["slug", "title", "summary", "body"] as const) {
    if (input[field].length > POST_LIMITS[field]) return { code: "too_long", field };
  }
  if (!SLUG.test(input.slug)) return { code: "bad_slug", field: "slug" };
  if (!input.title) return { code: "no_title", field: "title" };
  return input;
}

export const isPostProblem = (v: PostInput | PostProblem): v is PostProblem => "code" in v;

/** A write that changed a post, or why it changed nothing. */
export type PostWrite = { post: PostRow } | { problem: "not_found" | "stale" | "slug_taken" };

/** No other post has slug ?1, drafted or published: checked in the statement that takes it. */
const SLUG_FREE = "NOT EXISTS (SELECT 1 FROM blog_posts o WHERE o.id != ?7 AND (o.slug = ?1 OR o.published_slug = ?1))";

/** Why a conditional write to a post changed nothing. */
async function whyNot(env: Env, id: number, revision: number): Promise<PostWrite> {
  const p = await getPost(env, id);
  return { problem: !p ? "not_found" : p.revision !== revision ? "stale" : "slug_taken" };
}

/** A new draft, unless another post has its slug. */
export async function createPost(env: Env, input: PostInput, userId: string): Promise<PostWrite> {
  const now = Date.now();
  const post = await env.DB.prepare(
    `INSERT INTO blog_posts (slug, title, summary, body, created_by, updated_by, created_at, updated_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?5, ?6, ?6 WHERE ${SLUG_FREE} RETURNING *`,
  )
    .bind(input.slug, input.title, input.summary, input.body, userId, now, 0)
    .first<PostRow>();
  return post ? { post } : { problem: "slug_taken" };
}

/** Save a post's draft, made from `revision`; readers keep seeing what was published. */
export async function updatePost(env: Env, id: number, revision: number, input: PostInput, userId: string): Promise<PostWrite> {
  const post = await env.DB.prepare(
    `UPDATE blog_posts SET slug = ?1, title = ?2, summary = ?3, body = ?4, updated_by = ?5, updated_at = ?6, revision = revision + 1
       WHERE id = ?7 AND revision = ?8 AND ${SLUG_FREE} RETURNING *`,
  )
    .bind(input.slug, input.title, input.summary, input.body, userId, Date.now(), id, revision)
    .first<PostRow>();
  return post ? { post } : whyNot(env, id, revision);
}

/** Publish a post's draft at `revision`, the one its editor saw: readers see it at once, at its slug. */
export async function publishPost(env: Env, id: number, revision: number, userId: string): Promise<PostWrite> {
  const now = Date.now();
  const post = await env.DB.prepare(
    `UPDATE blog_posts SET published_slug = slug, published_title = title, published_summary = summary, published_body = body,
       published_at = coalesce(published_at, ?1), revised_at = ?1, published_by = ?2 WHERE id = ?3 AND revision = ?4 RETURNING *`,
  )
    .bind(now, userId, id, revision)
    .first<PostRow>();
  return post ? { post } : whyNot(env, id, revision);
}

/** Take a post off the blog; its draft stays. */
export async function withdrawPost(env: Env, id: number): Promise<PostRow | null> {
  return env.DB.prepare(
    `UPDATE blog_posts SET published_slug = NULL, published_title = NULL, published_summary = NULL, published_body = NULL, revised_at = NULL WHERE id = ? RETURNING *`,
  )
    .bind(id)
    .first<PostRow>();
}

export async function deletePost(env: Env, id: number): Promise<boolean> {
  const res = await env.DB.prepare("DELETE FROM blog_posts WHERE id = ?").bind(id).run();
  return res.meta.changes > 0;
}

export async function getPost(env: Env, id: number): Promise<PostRow | null> {
  return env.DB.prepare("SELECT * FROM blog_posts WHERE id = ?").bind(id).first<PostRow>();
}

/** Every post, for its editors: the latest edited first. */
export async function listPosts(env: Env): Promise<PostRow[]> {
  const { results } = await env.DB.prepare("SELECT * FROM blog_posts ORDER BY updated_at DESC").all<PostRow>();
  return results;
}

const iso = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());

export const postUrl = (env: Pick<Env, "SITE_ORIGIN">, slug: string) => `${env.SITE_ORIGIN}/blog/${slug}`;

/** A post for its editors: the draft, its state and where readers find it. */
export function postJson(env: Env, p: PostRow, withBody = true) {
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    summary: p.summary,
    ...(withBody ? { body: p.body } : {}),
    revision: p.revision,
    state: postState(p),
    url: p.published_slug ? postUrl(env, p.published_slug) : null,
    published_slug: p.published_slug,
    published_at: p.published_slug ? iso(p.published_at) : null,
    revised_at: iso(p.revised_at),
    created_at: iso(p.created_at),
    updated_at: iso(p.updated_at),
  };
}

const PUBLISHED = `SELECT published_slug AS slug, published_title AS title, published_summary AS summary, published_body AS body, published_at, revised_at
  FROM blog_posts WHERE published_slug IS NOT NULL`;

/** Published posts, newest first. */
export async function publishedPosts(env: Env, limit: number, offset = 0): Promise<PublishedPost[]> {
  const { results } = await env.DB.prepare(`${PUBLISHED} ORDER BY published_at DESC, id DESC LIMIT ? OFFSET ?`).bind(limit, offset).all<PublishedPost>();
  return results;
}

export async function publishedPost(env: Env, slug: string): Promise<PublishedPost | null> {
  return env.DB.prepare(`${PUBLISHED} AND published_slug = ?`).bind(slug).first<PublishedPost>();
}
