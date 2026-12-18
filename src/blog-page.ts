/**
 * gizlet.io/blog's data: the overview, the posts its editors pin and the newest (public/static/app/views/blog.js),
 * the map of its four sections (views/blog-map.js), a
 * section's posts a page at a time, or every section's posts with a tag (views/blog-section.js), and
 * one post with its Markdown rendered, or for an HTML post the sandboxed frame that shows it
 * (views/post.js, src/blog-frame.ts); the RSS feeds at /blog/feed.xml, a post as
 * Markdown at /blog/<slug>.md and the index of them for agents at /llms.txt. Posts are read from D1
 * on every request, so publishing and withdrawing show at once (src/blog.ts).
 */
import { BLOG_MAP, CATEGORY_ICONS, readingOrder } from "../public/static/app/blog-categories.js";
import { blogTagList, postUrl, publishedBySlugs, publishedFront, publishedOverview, publishedPost, publishedPosts, publishedTags, type Category, type PublishedPost } from "./blog";
import type { Env } from "./env";
import { DEFAULT_LOCALE, MESSAGES, type Locale } from "./i18n";
import { htmlMarkdown } from "./blog-text";
import { linkedPosts, readingMinutes, renderBlogPost, renderMarkdown, type MarkdownOptions, type PostCard } from "./markdown";

export const BLOG_PAGE_SIZE = 10;

/** How many of the newest posts the overview shows after the pinned ones. */
const LATEST = 6;

/**
 * How many of each section's newest posts the map shows: the news always, a guide only when none of
 * the posts it leads with (BLOG_MAP) is published.
 */
const MAP_NEWEST: Record<Category, number> = { news: 3, users: 4, developers: 4, agents: 4 };

/** Every address on the map. */
const MAPPED = Object.values(BLOG_MAP).flatMap((groups) => groups.flatMap((g) => g.posts));

/** How many news posts /llms.txt lists; the other sections are listed whole. */
const LLMS_NEWS = 10;

const iso = (ms: number) => new Date(ms).toISOString();

/** /blog: the posts its editors pin, published, in their order, then the newest of the others. */
export async function blogOverviewData(env: Env, lang: Locale) {
  const { featured, latest } = await publishedFront(env, lang, LATEST);
  return { featured: featured.map(postSummary), latest: latest.map(postSummary) };
}

/**
 * /blog/map: each section, how many posts it has, and its branch on the map: the groups of posts it
 * leads with that are published in it, or, with none, its newest posts.
 */
export async function blogMapData(env: Env, lang: Locale) {
  const { sections, picks } = await publishedOverview(env, lang, MAP_NEWEST, MAPPED);
  const bySlug = new Map(picks.map((post) => [post.slug, post]));
  return {
    sections: sections.map(({ category, count, posts }) => {
      const groups = (BLOG_MAP[category] ?? [])
        .map(({ group, posts: slugs }) => ({
          group,
          posts: slugs.flatMap((slug) => {
            const post = bySlug.get(slug);
            return post?.category === category ? [postSummary(post)] : [];
          }),
        }))
        .filter((g) => g.posts.length);
      return { category, count, groups, posts: groups.length ? [] : posts.map(postSummary) };
    }),
  };
}

/**
 * /blog/<category>?tag=&page=, counting pages from 1; with no category, /blog?tag=: every section's
 * posts with the tag. Null past the last page.
 */
export async function blogSectionData(env: Env, category: Category | "", page: number, lang: Locale, tag = "") {
  const [rows, tags] = await Promise.all([
    publishedPosts(env, { limit: BLOG_PAGE_SIZE + 1, offset: (page - 1) * BLOG_PAGE_SIZE, locale: lang, category, tag }),
    publishedTags(env, category),
  ]);
  if (page > 1 && !rows.length) return null;
  return {
    category, tag, tags, page,
    more: rows.length > BLOG_PAGE_SIZE,
    posts: rows.slice(0, BLOG_PAGE_SIZE).map(postSummary),
  };
}

function postSummary(post: PublishedPost) {
  return {
    slug: post.slug, title: post.title, summary: post.summary, locale: post.locale, category: post.category, format: post.format,
    tags: blogTagList(post.tags), published_at: iso(post.published_at), revised_at: iso(post.revised_at),
  };
}

/** How many posts a section may have for a post's previous and next to be worked out among them. */
const SECTION_MAX = 500;

/** Where a published post's frames are: its HTML's, or with `n` its `n`th live block's (src/blog-frame.ts). */
export const frameUrl = (slug: string, locale: string, n = 0) => `/blog-frame/${locale}/${slug}${n ? `/${n}` : ""}`;

/**
 * A published post at /blog/<slug>, its Markdown rendered as the editor's preview shows it, with
 * anchors on its headings and those headings as its contents list, its live blocks as frames; or for
 * an HTML post, the address of the frame that shows it (`frame`). Then the minutes it takes to read,
 * and the posts before and after it in its section's reading order (readingOrder); or null.
 */
export async function blogPostData(env: Env, slug: string, lang: Locale) {
  const p = await publishedPost(env, slug, lang);
  if (!p) return null;
  const locale = p.locale ?? lang;
  const isHtml = p.format === "html";
  const [rendering, section] = await Promise.all([
    isHtml ? null : postRendering(env, p.body, locale, lang),
    publishedPosts(env, { limit: SECTION_MAX, locale: lang, category: p.category }),
  ]);
  const frames = { src: (n: number) => frameUrl(p.slug, locale, n), title: p.title };
  const { html, headings } = rendering ? renderBlogPost(p.body, { ...rendering, frames }) : { html: "", headings: [] };
  const text = isHtml ? htmlMarkdown(p.body) : p.body;
  const order = readingOrder(p.category, section.map(postSummary));
  const at = order.findIndex((q) => q.slug === p.slug);
  const neighbour = (q: ReturnType<typeof postSummary> | undefined) => (q && at >= 0 ? { slug: q.slug, title: q.title, locale: q.locale } : null);
  return {
    ...postSummary(p), html, headings, frame: isHtml ? frameUrl(p.slug, locale) : null, minutes: readingMinutes(text),
    helpful_count: p.helpful_count, count: section.length, previous: neighbour(order[at - 1]), next: neighbour(order[at + 1]),
  };
}

/**
 * How a post's Markdown renders on the page: its callouts titled in its own language, and the posts
 * it links to on lines of their own as cards, in the page's language, when they are published.
 */
export async function postRendering(env: Env, body: string, locale: Locale, lang: Locale = locale): Promise<Omit<MarkdownOptions, "blog">> {
  const linked = await publishedBySlugs(env, lang, linkedPosts(body));
  const sections = MESSAGES[lang].blog.sections;
  const cards = new Map<string, PostCard>(linked.map((post) => [post.slug, {
    title: post.title, locale: post.locale ?? lang, category: post.category,
    section: sections[post.category].name, icon: CATEGORY_ICONS[post.category],
  }]));
  return { callouts: MESSAGES[locale].blog.post.callouts, cards };
}

const xml = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** Links and images to this site's paths, made absolute for readers elsewhere. */
const absoluteLinks = (markdown: string, origin: string) => markdown.replace(/\]\(\/(?!\/)/g, `](${origin}/`);

/**
 * A post as Markdown, for those who do not run it: as written; an HTML post's text (src/blog-text.ts),
 * after a line in its language that names the page where it is interactive, `linked` as a link.
 */
function postMarkdown(env: Env, p: PublishedPost, linked = false): string {
  if (p.format !== "html") return p.body;
  const url = postUrl(env, p.slug);
  return htmlMarkdown(p.body, MESSAGES[p.locale]?.blog.post.interactive(linked ? `[${url}](${url})` : url) ?? "");
}

/** /blog/feed.xml: the newest posts, or a section's (`?category=`), as RSS 2.0, in full, with links made absolute. */
export async function blogFeed(env: Env, category: Category | "" = ""): Promise<string> {
  const t = MESSAGES[DEFAULT_LOCALE].blog;
  const posts = await publishedPosts(env, { limit: 20, withBody: true, category });
  const home = `${env.SITE_ORIGIN}/blog${category ? `/${category}` : ""}`;
  const self = `${env.SITE_ORIGIN}/blog/feed.xml${category ? `?category=${category}` : ""}`;
  const title = category ? `${t.index.feedTitle} · ${t.sections[category].name}` : t.index.feedTitle;
  const description = category ? t.sections[category].description : t.index.lede;
  const item = (p: PublishedPost) => {
    const url = postUrl(env, p.slug);
    const content = renderMarkdown(postMarkdown(env, p, true), { blog: true }).replace(/(src|href)="\//g, `$1="${env.SITE_ORIGIN}/`);
    return `<item><title>${xml(p.title)}</title><link>${xml(url)}</link><guid isPermaLink="true">${xml(url)}</guid><pubDate>${new Date(p.published_at).toUTCString()}</pubDate><category>${xml(p.category)}</category>${p.summary ? `<description>${xml(p.summary)}</description>` : ""}<content:encoded>${xml(content)}</content:encoded></item>`;
  };
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
<title>${xml(title)}</title><link>${xml(home)}</link><description>${xml(description)}</description>
<atom:link href="${xml(self)}" rel="self" type="application/rss+xml"/>
${posts.map(item).join("\n")}
</channel></rss>
`;
}

/** A day as YYYY-MM-DD, in UTC. */
const date = (ms: number) => iso(ms).slice(0, 10);

/**
 * /blog/<slug>.md: a published post as Markdown, in the language its page would be, for agents. YAML
 * front matter (JSON strings and arrays are YAML too) and then the body as written, or an HTML post's
 * text, with links to this site's paths made absolute; or null.
 */
export async function blogMarkdown(env: Env, slug: string, lang: Locale): Promise<string | null> {
  const p = await publishedPost(env, slug, lang);
  if (!p) return null;
  const front = [
    `title: ${JSON.stringify(p.title)}`,
    `summary: ${JSON.stringify(p.summary)}`,
    `category: ${p.category}`,
    `tags: ${JSON.stringify(blogTagList(p.tags))}`,
    `language: ${p.locale}`,
    ...(p.format === "html" ? ["format: html"] : []),
    `published: ${date(p.published_at)}`,
    `updated: ${date(p.revised_at)}`,
    `url: ${postUrl(env, p.slug)}`,
  ];
  return `---\n${front.join("\n")}\n---\n\n${absoluteLinks(postMarkdown(env, p), env.SITE_ORIGIN).trim()}\n`;
}

/** The order /llms.txt lists the sections in: what agents need most first. */
const LLMS_ORDER: Category[] = ["agents", "developers", "users", "news"];

/** /llms.txt: every post as a link to its Markdown, by section, in English or else the original. */
export async function llmsTxt(env: Env): Promise<string> {
  const t = MESSAGES.en.blog;
  const lists = await Promise.all(LLMS_ORDER.map((category) =>
    publishedPosts(env, { limit: category === "news" ? LLMS_NEWS : 1000, locale: "en", category })));
  const line = (p: PublishedPost) => `- [${p.title.replace(/[[\]]/g, "\\$&")}](${postUrl(env, p.slug)}.md)${p.summary ? `: ${p.summary.replace(/\s+/g, " ")}` : ""}`;
  const sections = LLMS_ORDER.map((category, i) => {
    const posts = lists[i]!;
    const note = category === "news" ? `\n\nThe newest ${LLMS_NEWS}; all of them are at ${env.SITE_ORIGIN}/blog/news.` : "";
    return `## ${t.sections[category].name}\n\n${t.sections[category].description}${note}\n\n${posts.length ? posts.map(line).join("\n") : "Nothing here yet."}`;
  });
  return `# Gizlet

> Games and apps for retro handhelds, published from GitHub to the Gizlet Store, with Gizlet OS and desktop launchers. Every link below is a post on the Gizlet blog as Markdown; each post's page is the same address without .md.

${sections.join("\n\n")}
`;
}
