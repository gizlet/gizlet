/**
 * The blog: posts written in Markdown on the account page's Blog tab and read at gizlet.io/blog.
 *
 * A post is Markdown, rendered by the site (src/markdown.ts), or HTML with its own styles and scripts,
 * which readers see only in a sandboxed frame (src/blog-frame.ts): its `format`, one for all its languages.
 *
 * Posts live in D1 (`blog_posts`). Each keeps the draft its editors save and the copy readers see:
 * publishing copies the draft over it and withdrawing clears it, both at once, without a deploy.
 * A post published again keeps its first date. Saving and publishing name the draft's `revision`
 * they were made from and change nothing if another save came first (`stale`). Slugs are unique
 * across drafts and published copies, checked in the same statement that writes them, so
 * publishing never takes another post's address.
 *
 * Every post is in one of four sections, its `category` (public/static/app/blog-categories.js), read
 * at /blog/<category>; so no post may take a section's name as its slug, nor `map`, the map of them.
 *
 * The overview at /blog leads with the posts its editors pin (`blog_featured`), in their order.
 *
 * Editors and admins write and publish (src/roles.ts).
 */
import type { Env } from "./env";
import type { Locale } from "./i18n";
import { LOCALES } from "../public/static/app/locales.js";
import { CATEGORIES } from "../public/static/app/blog-categories.js";

export { CATEGORIES };
export type Category = (typeof CATEGORIES)[number];
export const isCategory = (value: unknown): value is Category => typeof value === "string" && (CATEGORIES as readonly string[]).includes(value);

export const FORMATS = ["markdown", "html"] as const;
export type Format = (typeof FORMATS)[number];
export const isFormat = (value: unknown): value is Format => typeof value === "string" && (FORMATS as readonly string[]).includes(value);

/** The blog's own pages under /blog/ besides the sections: addresses no post may take. */
export const BLOG_PAGES = ["map"] as const;
export const RESERVED_SLUGS: readonly string[] = [...CATEGORIES, ...BLOG_PAGES];

// --- Posts ---------------------------------------------------------------------------------------

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const POST_LIMITS = { slug: 80, title: 200, summary: 500, body: 200_000 } as const;
type Copy = { title: string; summary: string; body: string };
type Translations = Partial<Record<Locale, Copy>>;

export interface PostRow {
  id: number;
  slug: string;
  title: string;
  summary: string;
  body: string;
  source_locale: Locale;
  translations?: Translations;
  translation_key: string;
  category: string;
  tags: string;
  format: Format;
  published_source_locale: Locale | null;
  published_translation_key: string | null;
  published_category: string | null;
  published_tags: string | null;
  published_format: Format;
  /** Counts the draft's saves. */
  revision: number;
  published_slug: string | null;
  published_title: string | null;
  published_summary: string | null;
  published_body: string | null;
  published_at: number | null;
  revised_at: number | null;
  helpful_count: number;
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
  locale: Locale;
  category: Category;
  tags: string;
  format: Format;
  helpful_count: number;
}

/** Never published or withdrawn; published as drafted; or published with changes not yet published. */
export type PostState = "draft" | "published" | "changed";

export function postState(p: PostRow): PostState {
  if (p.published_slug === null) return "draft";
  const same = p.slug === p.published_slug && p.title === p.published_title && p.summary === p.published_summary && p.body === p.published_body;
  return same && p.source_locale === p.published_source_locale && p.translation_key === p.published_translation_key &&
    p.category === p.published_category && p.tags === p.published_tags && p.format === p.published_format ? "published" : "changed";
}

export interface PostInput extends Copy {
  slug: string;
  source_locale?: Locale;
  translations?: Translations;
  /** Required for a new post; a save without it keeps the post's. */
  category?: Category;
  tags?: string[];
  /** A new post's is Markdown without it; a save without it keeps the post's. */
  format?: Format;
}

export type PostProblem = { code: "bad_slug" | "no_title" | "too_long" | "bad_value"; field: string };

const text = (value: unknown) => typeof value === "string" ? value : "";
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const supported = (value: unknown): value is Locale => typeof value === "string" && LOCALES.includes(value);

function parseCopy(fields: Record<string, unknown>, prefix = ""): Copy | PostProblem {
  const copy = { title: text(fields.title).trim(), summary: text(fields.summary).trim(), body: text(fields.body).replace(/\r\n?/g, "\n") };
  for (const field of ["title", "summary", "body"] as const) {
    if (fields[field] !== undefined && typeof fields[field] !== "string") return { code: "bad_value", field: prefix + field };
    if (copy[field].length > POST_LIMITS[field]) return { code: "too_long", field: prefix + field };
  }
  if (!copy.title) return { code: "no_title", field: prefix + "title" };
  return copy;
}

/** A post's fields from a request body, or what is wrong with them. */
export function parsePostInput(b: unknown): PostInput | PostProblem {
  const o = (b && typeof b === "object" ? b : {}) as Record<string, unknown>;
  const slug = text(o.slug).trim().toLowerCase();
  if (slug.length > POST_LIMITS.slug) return { code: "too_long", field: "slug" };
  // A section's name is its page's address (/blog/<category>), not a post's; so is the map's.
  if (!SLUG.test(slug) || RESERVED_SLUGS.includes(slug)) return { code: "bad_slug", field: "slug" };
  const original = parseCopy(o);
  if ("code" in original) return original;
  const input: PostInput = { slug, ...original };
  if (o.source_locale !== undefined || o.translations !== undefined) {
    if (!supported(o.source_locale)) return { code: "bad_value", field: "source_locale" };
    const versions = o.translations === undefined ? {} : o.translations;
    if (!record(versions) || Object.keys(versions).some((key) => !supported(key) || key === o.source_locale)) return { code: "bad_value", field: "translations" };
    input.source_locale = o.source_locale;
    input.translations = {};
    for (const locale of LOCALES as Locale[]) {
      const fields = versions[locale];
      if (fields === undefined) continue;
      if (!record(fields)) return { code: "bad_value", field: "translations" };
      const copy = parseCopy(fields, `translations.${locale}.`);
      if ("code" in copy) return copy;
      input.translations[locale] = copy;
    }
  }
  if (o.category !== undefined) {
    if (!isCategory(o.category)) return { code: "bad_value", field: "category" };
    input.category = o.category;
  }
  if (o.format !== undefined) {
    if (!isFormat(o.format)) return { code: "bad_value", field: "format" };
    input.format = o.format;
  }
  if (o.tags !== undefined) {
    if (!Array.isArray(o.tags) || o.tags.some((tag) => typeof tag !== "string" || /[,，\n\r]/u.test(tag))) return { code: "bad_value", field: "tags" };
    input.tags = [...new Set<string>(o.tags.map((tag: string) => tag.trim().normalize()).filter(Boolean))];
    if (input.tags.length > 32 || input.tags.some((tag) => tag.length > 80)) return { code: "too_long", field: "tags" };
  }
  return input;
}

export const isPostProblem = (v: PostInput | PostProblem): v is PostProblem => "code" in v;

/** A write that changed a post, or why it changed nothing. */
export type PostWrite = { post: PostRow } | { problem: "not_found" | "stale" | "slug_taken" };

/** No other post has slug ?1, drafted or published: checked in the statement that takes it. */
const SLUG_FREE = "NOT EXISTS (SELECT 1 FROM blog_posts o WHERE o.id != ?7 AND (o.slug = ?1 OR o.published_slug = ?1))";

/** Why a conditional write to a post changed nothing. */
async function whyNot(env: Env, id: number, revision: number): Promise<PostWrite> {
  const p = await env.DB.prepare("SELECT revision FROM blog_posts WHERE id = ?").bind(id).first<{ revision: number }>();
  return { problem: !p ? "not_found" : p.revision !== revision ? "stale" : "slug_taken" };
}

async function translationKey(versions?: Translations) {
  if (!versions) return null;
  if (!Object.keys(versions).length) return "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(versions)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function draftTranslations(env: Env, field: "id" | "slug", value: number | string) {
  return env.DB.prepare(`SELECT t.locale, t.title, t.summary, t.body FROM blog_posts p
    JOIN blog_translations t ON t.post_id = p.id AND t.translation_key = p.translation_key WHERE p.${field} = ?`).bind(value);
}

async function withTranslations(env: Env, statement: D1PreparedStatement, select: D1PreparedStatement, inserts: D1PreparedStatement[] = []) {
  const results = await env.DB.batch([statement, ...inserts, select]);
  const row = results[0]!.results[0] as unknown as PostRow | undefined;
  if (!row) return null;
  const copies = results.at(-1)!.results as (Copy & { locale: Locale })[];
  row.translations = Object.fromEntries(copies.map(({ locale, ...copy }) => [locale, copy]));
  return row;
}

function translationInserts(env: Env, input: PostInput, key: string | null) {
  return Object.entries(input.translations ?? {}).map(([locale, copy]) =>
    env.DB.prepare(`INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
      SELECT id, translation_key, ?, ?, ?, ? FROM blog_posts WHERE slug = ? AND translation_key = ?`)
      .bind(locale, copy.title, copy.summary, copy.body, input.slug, key));
}

/** A new draft, in its section, unless another post has its slug. */
export async function createPost(env: Env, input: PostInput & { category: Category }, userId: string): Promise<PostWrite> {
  const now = Date.now();
  const key = await translationKey(input.translations);
  const statement = env.DB.prepare(
    `INSERT INTO blog_posts (slug, title, summary, body, created_by, updated_by, created_at, updated_at, source_locale, category, tags, translation_key, format)
       SELECT ?1, ?2, ?3, ?4, ?5, ?5, ?6, ?6, ?8, ?9, ?10, ?11, ?12 WHERE ${SLUG_FREE} RETURNING *`,
  )
    .bind(input.slug, input.title, input.summary, input.body, userId, now, 0, input.source_locale ?? "en", input.category, JSON.stringify(input.tags ?? []), key ?? "", input.format ?? "markdown");
  const post = await withTranslations(env, statement, draftTranslations(env, "slug", input.slug), translationInserts(env, input, key));
  return post ? { post } : { problem: "slug_taken" };
}

/** Save a post's draft, made from `revision`; readers keep seeing what was published. */
export async function updatePost(env: Env, id: number, revision: number, input: PostInput, userId: string): Promise<PostWrite> {
  const key = await translationKey(input.translations);
  const statement = env.DB.prepare(
    `UPDATE blog_posts SET slug = ?1, title = ?2, summary = ?3, body = ?4, updated_by = ?5, updated_at = ?6, revision = revision + 1,
       source_locale = coalesce(?9, source_locale), category = coalesce(?10, category), tags = coalesce(?11, tags), translation_key = coalesce(?12, translation_key),
       format = coalesce(?13, format)
       WHERE id = ?7 AND revision = ?8 AND ${SLUG_FREE} RETURNING *`,
  )
    .bind(input.slug, input.title, input.summary, input.body, userId, Date.now(), id, revision, input.source_locale ?? null, input.category ?? null, input.tags ? JSON.stringify(input.tags) : null, key, input.format ?? null);
  const post = await withTranslations(env, statement, draftTranslations(env, "id", id), translationInserts(env, input, key));
  return post ? { post } : whyNot(env, id, revision);
}

/** Publish a post's draft at `revision`, the one its editor saw: readers see it at once, at its slug. */
export async function publishPost(env: Env, id: number, revision: number, userId: string): Promise<PostWrite> {
  const now = Date.now();
  const statement = env.DB.prepare(
    `UPDATE blog_posts SET published_slug = slug, published_title = title, published_summary = summary, published_body = body,
       published_source_locale = source_locale, published_category = category, published_tags = tags, published_translation_key = translation_key,
       published_format = format, published_at = coalesce(published_at, ?1), revised_at = ?1, published_by = ?2 WHERE id = ?3 AND revision = ?4 RETURNING *`,
  )
    .bind(now, userId, id, revision);
  const post = await withTranslations(env, statement, draftTranslations(env, "id", id));
  return post ? { post } : whyNot(env, id, revision);
}

/** Take a post off the blog; its draft stays. */
export async function withdrawPost(env: Env, id: number): Promise<PostRow | null> {
  const statement = env.DB.prepare(
    `UPDATE blog_posts SET published_slug = NULL, published_title = NULL, published_summary = NULL, published_body = NULL, revised_at = NULL,
      published_source_locale = NULL, published_category = NULL, published_tags = NULL, published_translation_key = NULL WHERE id = ? RETURNING *`,
  ).bind(id);
  return withTranslations(env, statement, draftTranslations(env, "id", id));
}

export async function deletePost(env: Env, id: number): Promise<boolean> {
  const res = await env.DB.prepare("DELETE FROM blog_posts WHERE id = ?").bind(id).run();
  return res.meta.changes > 0;
}

export async function getPost(env: Env, id: number): Promise<PostRow | null> {
  return withTranslations(env, env.DB.prepare("SELECT * FROM blog_posts WHERE id = ?").bind(id), draftTranslations(env, "id", id));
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
    source_locale: p.source_locale,
    category: p.category,
    tags: JSON.parse(p.tags) as string[],
    format: p.format,
    ...(withBody ? { body: p.body, translations: p.translations } : {}),
    revision: p.revision,
    state: postState(p),
    url: p.published_slug ? postUrl(env, p.published_slug) : null,
    published_slug: p.published_slug,
    published_at: p.published_slug ? iso(p.published_at) : null,
    revised_at: iso(p.revised_at),
    helpful_count: p.helpful_count,
    created_at: iso(p.created_at),
    updated_at: iso(p.updated_at),
  };
}

const published = (withBody: boolean) => `SELECT published_slug AS slug, coalesce(t.title, published_title) AS title,
  coalesce(t.summary, published_summary) AS summary, ${withBody ? "coalesce(t.body, published_body)" : "''"} AS body,
  coalesce(t.locale, published_source_locale) AS locale, published_category AS category, published_tags AS tags, published_format AS format,
  p.helpful_count, published_at, revised_at
  FROM blog_posts p LEFT JOIN blog_translations t ON t.post_id = p.id AND t.translation_key = p.published_translation_key AND t.locale = ?
  WHERE published_slug IS NOT NULL`;

/** Published posts, newest first: all of them, or a section's, or those with a tag. */
export async function publishedPosts(env: Env, options: { limit: number; offset?: number; locale?: Locale; category?: Category | ""; tag?: string; withBody?: boolean }): Promise<PublishedPost[]> {
  const { limit, offset = 0, locale = null, category, tag, withBody = false } = options;
  const filters = [];
  const values = [];
  if (category) {
    filters.push("AND published_category = ?");
    values.push(category);
  }
  if (tag) {
    filters.push("AND EXISTS (SELECT 1 FROM json_each(published_tags) WHERE value = ?)");
    values.push(tag);
  }
  const { results } = await env.DB.prepare(`${published(withBody)} ${filters.join(" ")} ORDER BY published_at DESC, id DESC LIMIT ? OFFSET ?`)
    .bind(locale, ...values, limit, offset).all<PublishedPost>();
  return results;
}

/** Those of these addresses that are published, in the locale's editions where they have one, in any order. */
export async function publishedBySlugs(env: Env, locale: Locale, slugs: readonly string[]): Promise<PublishedPost[]> {
  if (!slugs.length) return [];
  const { results } = await env.DB.prepare(`${published(false)} AND published_slug IN (SELECT value FROM json_each(?))`).bind(locale, JSON.stringify(slugs)).all<PublishedPost>();
  return results;
}

export async function publishedPost(env: Env, slug: string, locale: Locale): Promise<PublishedPost | null> {
  return env.DB.prepare(`${published(true)} AND published_slug = ?`).bind(locale, slug).first<PublishedPost>();
}

/** The tags of the published posts, or of a section's. */
export async function publishedTags(env: Env, category: Category | "" = ""): Promise<string[]> {
  const { results } = await env.DB.prepare(`SELECT DISTINCT value AS name FROM blog_posts, json_each(published_tags)
    WHERE published_slug IS NOT NULL ${category ? "AND published_category = ?" : ""} ORDER BY name`)
    .bind(...(category ? [category] : [])).all<{ name: string }>();
  return results.map((row) => row.name);
}

/**
 * Each section's newest published posts, as many as `sizes` asks, and how many it has in all; and
 * those of the addresses in `picks` that are published, in any order.
 */
export async function publishedOverview(env: Env, locale: Locale, sizes: Record<Category, number>, picks: readonly string[] = []) {
  const newest = CATEGORIES.map((category) =>
    env.DB.prepare(`${published(false)} AND published_category = ? ORDER BY published_at DESC, id DESC LIMIT ?`).bind(locale, category, sizes[category]));
  const counts = env.DB.prepare("SELECT published_category AS category, count(*) AS n FROM blog_posts WHERE published_slug IS NOT NULL GROUP BY published_category");
  const picked = env.DB.prepare(`${published(false)} AND published_slug IN (SELECT value FROM json_each(?))`).bind(locale, JSON.stringify(picks));
  const results = await env.DB.batch<unknown>([...newest, counts, picked]);
  const totals = new Map((results[CATEGORIES.length]!.results as { category: string; n: number }[]).map((row) => [row.category, row.n]));
  return {
    sections: CATEGORIES.map((category, i) => ({ category, count: totals.get(category) ?? 0, posts: results[i]!.results as PublishedPost[] })),
    picks: results[CATEGORIES.length + 1]!.results as PublishedPost[],
  };
}

// --- Featured -------------------------------------------------------------------------------------

/** How many posts may be pinned to the overview. */
export const FEATURED_MAX = 12;

/** The pinned posts' ids, in their order, published or not. */
export async function featuredIds(env: Env): Promise<number[]> {
  const { results } = await env.DB.prepare("SELECT post_id FROM blog_featured ORDER BY position, post_id").all<{ post_id: number }>();
  return results.map((row) => row.post_id);
}

/** Pin these posts, in this order, in place of those before; ids of posts that are gone are left out. */
export async function setFeatured(env: Env, ids: readonly number[]): Promise<number[]> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM blog_featured"),
    env.DB.prepare("INSERT INTO blog_featured (post_id, position) SELECT value, key FROM json_each(?) WHERE value IN (SELECT id FROM blog_posts)").bind(JSON.stringify(ids)),
  ]);
  return featuredIds(env);
}

/**
 * The overview at /blog: the pinned posts that are published, in their order, and the newest
 * `latest` of the others.
 */
export async function publishedFront(env: Env, locale: Locale, latest: number) {
  const pinned = "SELECT position FROM blog_featured f WHERE f.post_id = p.id";
  const [featured, newest] = await env.DB.batch<PublishedPost>([
    env.DB.prepare(`${published(false)} AND EXISTS (${pinned}) ORDER BY (${pinned}), p.id`).bind(locale),
    env.DB.prepare(`${published(false)} AND NOT EXISTS (${pinned}) ORDER BY published_at DESC, p.id DESC LIMIT ?`).bind(locale, latest),
  ]);
  return { featured: featured!.results, latest: newest!.results };
}

// --- Helpful marks --------------------------------------------------------------------------------

/** Published posts this user marked helpful, newest first: their published slugs. */
export async function myHelpfulPosts(env: Env, userId: string): Promise<string[]> {
  const { results } = await env.DB.prepare(
    `SELECT p.published_slug AS slug FROM blog_helpful h JOIN blog_posts p ON p.id = h.post_id
      WHERE h.user_id = ? AND p.published_slug IS NOT NULL ORDER BY h.created_at DESC LIMIT 1000`,
  ).bind(userId).all<{ slug: string }>();
  return results.map((r) => r.slug);
}

/** Whether a user marked a published post helpful, and its count; null when no published post has `slug`. */
export async function postHelpfulState(env: Env, slug: string, userId: string): Promise<{ slug: string; helpful: boolean; helpful_count: number } | null> {
  const row = await env.DB.prepare(
    `SELECT p.published_slug AS slug, p.helpful_count, EXISTS (SELECT 1 FROM blog_helpful h WHERE h.post_id = p.id AND h.user_id = ?) AS helpful
      FROM blog_posts p WHERE p.published_slug = ?`,
  ).bind(userId, slug).first<{ slug: string; helpful_count: number; helpful: number }>();
  return row ? { slug: row.slug, helpful: row.helpful === 1, helpful_count: row.helpful_count } : null;
}

/**
 * Mark or unmark a published post as helpful; its count after, and whether this changed anything.
 * Null when no published post has `slug`.
 */
export async function setPostHelpful(
  env: Env, slug: string, userId: string, helpful: boolean,
): Promise<{ slug: string; helpful: boolean; helpful_count: number; changed: boolean } | null> {
  const post = await env.DB.prepare("SELECT id FROM blog_posts WHERE published_slug = ?").bind(slug).first<{ id: number }>();
  if (!post) return null;
  const write = helpful
    ? env.DB.prepare(
      "INSERT INTO blog_helpful (post_id, user_id, created_at) SELECT id, ?2, ?3 FROM blog_posts WHERE id = ?1 AND published_slug = ?4 ON CONFLICT (post_id, user_id) DO NOTHING",
    ).bind(post.id, userId, Date.now(), slug)
    : env.DB.prepare(
      "DELETE FROM blog_helpful WHERE post_id = ?1 AND user_id = ?2 AND EXISTS (SELECT 1 FROM blog_posts WHERE id = ?1 AND published_slug = ?3)",
    ).bind(post.id, userId, slug);
  const [written, , current] = await env.DB.batch<{ published_slug: string | null; helpful_count: number }>([
    write,
    env.DB.prepare("UPDATE blog_posts SET helpful_count = (SELECT COUNT(*) FROM blog_helpful WHERE post_id = ?1) WHERE id = ?1").bind(post.id),
    env.DB.prepare("SELECT published_slug, helpful_count FROM blog_posts WHERE id = ?1 AND published_slug = ?2").bind(post.id, slug),
  ]);
  const row = current?.results[0];
  if (!row?.published_slug) return null;
  return { slug: row.published_slug, helpful, helpful_count: row.helpful_count, changed: (written?.meta.changes ?? 0) > 0 };
}
