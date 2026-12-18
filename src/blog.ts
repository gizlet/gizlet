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
import { pgRead, pgWrite, queryAll, queryExec, queryOne, sqlBinder, toMs, toMsOrNull, withTransaction, type PgExecutor } from "./pg.ts";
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
  tags: string[] | string;
  format: Format;
  published_source_locale: Locale | null;
  published_translation_key: string | null;
  published_category: string | null;
  published_tags: string[] | string | null;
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
  tags: string[] | string;
  format: Format;
  helpful_count: number;
}

export function blogTagList(v: string[] | string | null | undefined): string[] {
  if (Array.isArray(v)) return v;
  if (typeof v === "string") {
    try {
      const parsed = JSON.parse(v);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function sameTagLists(a: string[] | string | null | undefined, b: string[] | string | null | undefined): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  const la = blogTagList(a);
  const lb = blogTagList(b);
  return la.length === lb.length && la.every((v, i) => v === lb[i]);
}

function normalizePostRow(raw: Record<string, unknown>): PostRow {
  return {
    ...(raw as unknown as PostRow),
    id: Number(raw.id),
    revision: Number(raw.revision),
    helpful_count: Number(raw.helpful_count ?? 0),
    tags: blogTagList(raw.tags as string[] | string | null),
    published_tags: raw.published_tags == null ? null : blogTagList(raw.published_tags as string[] | string),
    published_at: toMsOrNull(raw.published_at as Date | string | number | null),
    revised_at: toMsOrNull(raw.revised_at as Date | string | number | null),
    created_at: toMs(raw.created_at as Date | string | number),
    updated_at: toMs(raw.updated_at as Date | string | number),
  };
}

function normalizePublishedPost(raw: Record<string, unknown>): PublishedPost {
  return {
    ...(raw as unknown as PublishedPost),
    tags: blogTagList(raw.tags as string[] | string | null),
    helpful_count: Number(raw.helpful_count ?? 0),
    published_at: toMs(raw.published_at as Date | string | number),
    revised_at: toMs(raw.revised_at as Date | string | number),
  };
}

/** Never published or withdrawn; published as drafted; or published with changes not yet published. */
export type PostState = "draft" | "published" | "changed";

export function postState(p: PostRow): PostState {
  if (p.published_slug === null) return "draft";
  const same = p.slug === p.published_slug && p.title === p.published_title && p.summary === p.published_summary && p.body === p.published_body;
  return same && p.source_locale === p.published_source_locale && p.translation_key === p.published_translation_key &&
    p.category === p.published_category && sameTagLists(p.tags, p.published_tags) && p.format === p.published_format ? "published" : "changed";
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

/** No other post has slug $1, drafted or published: checked in the statement that takes it. */
const SLUG_FREE = "NOT EXISTS (SELECT 1 FROM blog_posts o WHERE o.id <> $7 AND (o.slug = $1 OR o.published_slug = $1))";

/** Why a conditional write to a post changed nothing. */
async function whyNot(env: Env, id: number, revision: number): Promise<PostWrite> {
  const p = await queryOne<{ revision: number }>(pgWrite(env), "SELECT revision FROM blog_posts WHERE id = $1", [id]);
  return { problem: !p ? "not_found" : p.revision !== revision ? "stale" : "slug_taken" };
}

async function translationKey(versions?: Translations) {
  if (!versions) return null;
  if (!Object.keys(versions).length) return "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(versions)));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function loadDraftTranslations(exec: PgExecutor, postId: number): Promise<Translations> {
  const copies = await queryAll<Copy & { locale: Locale }>(
    exec,
    `SELECT t.locale, t.title, t.summary, t.body FROM blog_posts p
       JOIN blog_translations t ON t.post_id = p.id AND t.translation_key = p.translation_key
      WHERE p.id = $1`,
    [postId],
  );
  return Object.fromEntries(copies.map(({ locale, ...copy }) => [locale, copy]));
}

async function insertTranslations(exec: PgExecutor, postId: number, input: PostInput, key: string | null): Promise<void> {
  if (!key) return;
  for (const [locale, copy] of Object.entries(input.translations ?? {})) {
    await exec.query(
      `INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (post_id, translation_key, locale) DO NOTHING`,
      [postId, key, locale, copy.title, copy.summary, copy.body],
    );
  }
}

/** A new draft, in its section, unless another post has its slug. */
export async function createPost(env: Env, input: PostInput & { category: Category }, userId: string): Promise<PostWrite> {
  const nowDate = new Date();
  const key = await translationKey(input.translations);
  const post = await withTransaction(env, async (client) => {
    const raw = await queryOne<Record<string, unknown>>(
      client,
      `INSERT INTO blog_posts (slug, title, summary, body, created_by, updated_by, created_at, updated_at, source_locale, category, tags, translation_key, format)
         SELECT $1::text, $2, $3, $4, $5, $5, $6, $6, $8, $9, $10::text[], $11, $12 WHERE ${SLUG_FREE} RETURNING *`,
      [input.slug, input.title, input.summary, input.body, userId, nowDate, 0, input.source_locale ?? "en", input.category, input.tags ?? [], key ?? "", input.format ?? "markdown"],
    );
    if (!raw) return null;
    const row = normalizePostRow(raw);
    await insertTranslations(client, row.id, input, key);
    row.translations = await loadDraftTranslations(client, row.id);
    return row;
  });
  return post ? { post } : { problem: "slug_taken" };
}

/** Save a post's draft, made from `revision`; readers keep seeing what was published. */
export async function updatePost(env: Env, id: number, revision: number, input: PostInput, userId: string): Promise<PostWrite> {
  const key = await translationKey(input.translations);
  const post = await withTransaction(env, async (client) => {
    const raw = await queryOne<Record<string, unknown>>(
      client,
      `UPDATE blog_posts SET slug = $1, title = $2, summary = $3, body = $4, updated_by = $5, updated_at = $6, revision = revision + 1,
         source_locale = COALESCE($9, source_locale), category = COALESCE($10, category), tags = COALESCE($11::text[], tags),
         translation_key = COALESCE($12, translation_key), format = COALESCE($13, format)
         WHERE id = $7 AND revision = $8 AND ${SLUG_FREE} RETURNING *`,
      [input.slug, input.title, input.summary, input.body, userId, new Date(), id, revision, input.source_locale ?? null, input.category ?? null, input.tags ?? null, key, input.format ?? null],
    );
    if (!raw) return null;
    const row = normalizePostRow(raw);
    await insertTranslations(client, row.id, input, key);
    row.translations = await loadDraftTranslations(client, row.id);
    return row;
  });
  return post ? { post } : whyNot(env, id, revision);
}

/** Publish a post's draft at `revision`, the one its editor saw: readers see it at once, at its slug. */
export async function publishPost(env: Env, id: number, revision: number, userId: string): Promise<PostWrite> {
  const nowDate = new Date();
  const post = await withTransaction(env, async (client) => {
    const raw = await queryOne<Record<string, unknown>>(
      client,
      `UPDATE blog_posts SET published_slug = slug, published_title = title, published_summary = summary, published_body = body,
         published_source_locale = source_locale, published_category = category, published_tags = tags, published_translation_key = translation_key,
         published_format = format, published_at = COALESCE(published_at, $1), revised_at = $1, published_by = $2
         WHERE id = $3 AND revision = $4 RETURNING *`,
      [nowDate, userId, id, revision],
    );
    if (!raw) return null;
    const row = normalizePostRow(raw);
    row.translations = await loadDraftTranslations(client, row.id);
    return row;
  });
  return post ? { post } : whyNot(env, id, revision);
}

/** Take a post off the blog; its draft stays. */
export async function withdrawPost(env: Env, id: number): Promise<PostRow | null> {
  return withTransaction(env, async (client) => {
    const raw = await queryOne<Record<string, unknown>>(
      client,
      `UPDATE blog_posts SET published_slug = NULL, published_title = NULL, published_summary = NULL, published_body = NULL, revised_at = NULL,
         published_source_locale = NULL, published_category = NULL, published_tags = NULL, published_translation_key = NULL
         WHERE id = $1 RETURNING *`,
      [id],
    );
    if (!raw) return null;
    const row = normalizePostRow(raw);
    row.translations = await loadDraftTranslations(client, row.id);
    return row;
  });
}

export async function deletePost(env: Env, id: number): Promise<boolean> {
  return (await queryExec(pgWrite(env), "DELETE FROM blog_posts WHERE id = $1", [id])) > 0;
}

export async function getPost(env: Env, id: number): Promise<PostRow | null> {
  const db = pgWrite(env);
  const raw = await queryOne<Record<string, unknown>>(db, "SELECT * FROM blog_posts WHERE id = $1", [id]);
  if (!raw) return null;
  const row = normalizePostRow(raw);
  row.translations = await loadDraftTranslations(db, row.id);
  return row;
}

/** Every post, for its editors: the latest edited first. */
export async function listPosts(env: Env): Promise<PostRow[]> {
  const rows = await queryAll<Record<string, unknown>>(pgWrite(env), "SELECT * FROM blog_posts ORDER BY updated_at DESC");
  return rows.map(normalizePostRow);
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
    tags: blogTagList(p.tags),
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

const published = (withBody: boolean) => `SELECT published_slug AS slug, COALESCE(t.title, published_title) AS title,
  COALESCE(t.summary, published_summary) AS summary, ${withBody ? "COALESCE(t.body, published_body)" : "''"} AS body,
  COALESCE(t.locale, published_source_locale) AS locale, published_category AS category, published_tags AS tags, published_format AS format,
  p.helpful_count, published_at, revised_at
  FROM blog_posts p LEFT JOIN blog_translations t ON t.post_id = p.id AND t.translation_key = p.published_translation_key AND t.locale = $1
  WHERE published_slug IS NOT NULL`;

/** Published posts, newest first: all of them, or a section's, or those with a tag. */
export async function publishedPosts(env: Env, options: { limit: number; offset?: number; locale?: Locale; category?: Category | ""; tag?: string; withBody?: boolean }): Promise<PublishedPost[]> {
  const { limit, offset = 0, locale = null, category, tag, withBody = false } = options;
  const { params, bind } = sqlBinder([locale]);
  const filters: string[] = [];
  if (category) filters.push(`AND published_category = ${bind(category)}`);
  if (tag) filters.push(`AND published_tags @> ARRAY[${bind(tag)}]::text[]`);
  const limitP = bind(limit);
  const offsetP = bind(offset);
  const rows = await queryAll<Record<string, unknown>>(
    pgRead(env),
    `${published(withBody)} ${filters.join(" ")} ORDER BY published_at DESC, p.id DESC LIMIT ${limitP} OFFSET ${offsetP}`,
    params,
  );
  return rows.map(normalizePublishedPost);
}

/** Those of these addresses that are published, in the locale's editions where they have one, in any order. */
export async function publishedBySlugs(env: Env, locale: Locale, slugs: readonly string[]): Promise<PublishedPost[]> {
  if (!slugs.length) return [];
  const rows = await queryAll<Record<string, unknown>>(
    pgRead(env),
    `${published(false)} AND published_slug = ANY($2::text[])`,
    [locale, [...slugs]],
  );
  return rows.map(normalizePublishedPost);
}

export async function publishedPost(env: Env, slug: string, locale: Locale): Promise<PublishedPost | null> {
  const row = await queryOne<Record<string, unknown>>(pgRead(env), `${published(true)} AND published_slug = $2`, [locale, slug]);
  return row ? normalizePublishedPost(row) : null;
}

/** The tags of the published posts, or of a section's. */
export async function publishedTags(env: Env, category: Category | "" = ""): Promise<string[]> {
  const rows = await queryAll<{ name: string }>(
    pgRead(env),
    `SELECT DISTINCT tag AS name FROM blog_posts, unnest(published_tags) AS tag
      WHERE published_slug IS NOT NULL ${category ? "AND published_category = $1" : ""} ORDER BY name`,
    category ? [category] : [],
  );
  return rows.map((row) => row.name);
}

/**
 * Each section's newest published posts, as many as `sizes` asks, and how many it has in all; and
 * those of the addresses in `picks` that are published, in any order.
 */
export async function publishedOverview(env: Env, locale: Locale, sizes: Record<Category, number>, picks: readonly string[] = []) {
  const db = pgRead(env);
  const [sectionPosts, countRows, pickedRows] = await Promise.all([
    Promise.all(
      CATEGORIES.map((category) =>
        queryAll<Record<string, unknown>>(
          db,
          `${published(false)} AND published_category = $2 ORDER BY published_at DESC, p.id DESC LIMIT $3`,
          [locale, category, sizes[category]],
        ).then((rows) => rows.map(normalizePublishedPost)),
      ),
    ),
    queryAll<{ category: string; n: number }>(
      db,
      "SELECT published_category AS category, count(*) AS n FROM blog_posts WHERE published_slug IS NOT NULL GROUP BY published_category",
    ),
    picks.length
      ? queryAll<Record<string, unknown>>(db, `${published(false)} AND published_slug = ANY($2::text[])`, [locale, [...picks]]).then((rows) =>
          rows.map(normalizePublishedPost),
        )
      : Promise.resolve<PublishedPost[]>([]),
  ]);
  const totals = new Map(countRows.map((row) => [row.category, row.n]));
  return {
    sections: CATEGORIES.map((category, i) => ({ category, count: totals.get(category) ?? 0, posts: sectionPosts[i]! })),
    picks: pickedRows,
  };
}

// --- Featured -------------------------------------------------------------------------------------

/** How many posts may be pinned to the overview. */
export const FEATURED_MAX = 12;

/** The pinned posts' ids, in their order, published or not. */
export async function featuredIds(env: Env): Promise<number[]> {
  const results = await queryAll<{ post_id: number }>(pgWrite(env), "SELECT post_id FROM blog_featured ORDER BY position, post_id");
  return results.map((row) => row.post_id);
}

/** Pin these posts, in this order, in place of those before; ids of posts that are gone are left out. */
export async function setFeatured(env: Env, ids: readonly number[]): Promise<number[]> {
  return withTransaction(env, async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('blog_featured', 0))");
    await client.query("DELETE FROM blog_featured");
    if (ids.length) {
      await client.query(
        `INSERT INTO blog_featured (post_id, position)
         SELECT x.id, (x.ord - 1)::integer
           FROM unnest($1::bigint[]) WITH ORDINALITY AS x(id, ord)
          WHERE EXISTS (SELECT 1 FROM blog_posts p WHERE p.id = x.id)
         ON CONFLICT (post_id) DO NOTHING`,
        [[...ids]],
      );
    }
    const results = await queryAll<{ post_id: number }>(client, "SELECT post_id FROM blog_featured ORDER BY position, post_id");
    return results.map((row) => row.post_id);
  });
}

/**
 * The overview at /blog: the pinned posts that are published, in their order, and the newest
 * `latest` of the others.
 */
export async function publishedFront(env: Env, locale: Locale, latest: number) {
  const db = pgRead(env);
  const pinned = "SELECT position FROM blog_featured f WHERE f.post_id = p.id";
  const [featured, newest] = await Promise.all([
    queryAll<Record<string, unknown>>(db, `${published(false)} AND EXISTS (${pinned}) ORDER BY (${pinned}), p.id`, [locale]),
    queryAll<Record<string, unknown>>(db, `${published(false)} AND NOT EXISTS (${pinned}) ORDER BY published_at DESC, p.id DESC LIMIT $2`, [locale, latest]),
  ]);
  return { featured: featured.map(normalizePublishedPost), latest: newest.map(normalizePublishedPost) };
}

// --- Helpful marks --------------------------------------------------------------------------------

/** Published posts this user marked helpful, newest first: their published slugs. */
export async function myHelpfulPosts(env: Env, userId: string): Promise<string[]> {
  const results = await queryAll<{ slug: string }>(
    pgWrite(env),
    `SELECT p.published_slug AS slug FROM blog_helpful h JOIN blog_posts p ON p.id = h.post_id
      WHERE h.user_id = $1 AND p.published_slug IS NOT NULL ORDER BY h.created_at DESC LIMIT 1000`,
    [userId],
  );
  return results.map((r) => r.slug);
}

/** Whether a user marked a published post helpful, and its count; null when no published post has `slug`. */
export async function postHelpfulState(env: Env, slug: string, userId: string): Promise<{ slug: string; helpful: boolean; helpful_count: number } | null> {
  const row = await queryOne<{ slug: string; helpful_count: number; helpful: boolean }>(
    pgWrite(env),
    `SELECT p.published_slug AS slug, p.helpful_count, EXISTS (SELECT 1 FROM blog_helpful h WHERE h.post_id = p.id AND h.user_id = $1) AS helpful
      FROM blog_posts p WHERE p.published_slug = $2`,
    [userId, slug],
  );
  return row ? { slug: row.slug, helpful: Boolean(row.helpful), helpful_count: row.helpful_count } : null;
}

/**
 * Mark or unmark a published post as helpful; its count after, and whether this changed anything.
 * Null when no published post has `slug`.
 */
export async function setPostHelpful(
  env: Env, slug: string, userId: string, helpful: boolean,
): Promise<{ slug: string; helpful: boolean; helpful_count: number; changed: boolean } | null> {
  return withTransaction(env, async (client) => {
    const post = await queryOne<{ id: number }>(client, "SELECT id FROM blog_posts WHERE published_slug = $1", [slug]);
    if (!post) return null;
    const changes = helpful
      ? await queryExec(
          client,
          `INSERT INTO blog_helpful (post_id, user_id, created_at)
           SELECT id, $2, $3 FROM blog_posts WHERE id = $1 AND published_slug = $4
           ON CONFLICT (post_id, user_id) DO NOTHING`,
          [post.id, userId, new Date(), slug],
        )
      : await queryExec(
          client,
          `DELETE FROM blog_helpful WHERE post_id = $1 AND user_id = $2
             AND EXISTS (SELECT 1 FROM blog_posts WHERE id = $1 AND published_slug = $3)`,
          [post.id, userId, slug],
        );
    const row = changes > 0
      ? await queryOne<{ published_slug: string | null; helpful_count: number }>(
          client,
          `UPDATE blog_posts SET helpful_count = GREATEST(0, helpful_count + $2)
            WHERE id = $1 AND published_slug = $3
            RETURNING published_slug, helpful_count`,
          [post.id, helpful ? 1 : -1, slug],
        )
      : await queryOne<{ published_slug: string | null; helpful_count: number }>(
          client,
          "SELECT published_slug, helpful_count FROM blog_posts WHERE id = $1 AND published_slug = $2",
          [post.id, slug],
        );
    if (!row?.published_slug) return null;
    return { slug: row.published_slug, helpful, helpful_count: row.helpful_count, changed: changes > 0 };
  });
}
