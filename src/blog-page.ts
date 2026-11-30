/**
 * gizlet.io/blog's data: a page of published posts (public/static/app/views/blog.js) and one post
 * with its Markdown rendered (views/post.js); and the RSS feed at /blog/feed.xml. Posts are read
 * from D1 on every request, so publishing and withdrawing show at once (src/blog.ts).
 */
import { postUrl, publishedPost, publishedPosts, type PublishedPost } from "./blog";
import type { Env } from "./env";
import { DEFAULT_LOCALE, MESSAGES } from "./i18n";
import { renderMarkdown } from "./markdown";

export const BLOG_PAGE_SIZE = 10;

const iso = (ms: number) => new Date(ms).toISOString();

/** /blog?page=<n>, counting from 1; null past the last page. */
export async function blogIndexData(env: Env, page: number) {
  const rows = await publishedPosts(env, BLOG_PAGE_SIZE + 1, (page - 1) * BLOG_PAGE_SIZE);
  if (page > 1 && !rows.length) return null;
  return {
    page,
    more: rows.length > BLOG_PAGE_SIZE,
    posts: rows.slice(0, BLOG_PAGE_SIZE).map((p) => ({ slug: p.slug, title: p.title, summary: p.summary, published_at: iso(p.published_at) })),
  };
}

/** A published post at /blog/<slug>, its Markdown rendered as the editor's preview shows it; or null. */
export async function blogPostData(env: Env, slug: string) {
  const p = await publishedPost(env, slug);
  if (!p) return null;
  return { slug: p.slug, title: p.title, summary: p.summary, published_at: iso(p.published_at), revised_at: iso(p.revised_at), html: renderMarkdown(p.body, { blog: true }) };
}

const xml = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** /blog/feed.xml: the newest posts as RSS 2.0, in full, with links made absolute. */
export async function blogFeed(env: Env): Promise<string> {
  const t = MESSAGES[DEFAULT_LOCALE].blog.index;
  const posts = await publishedPosts(env, 20);
  const home = `${env.SITE_ORIGIN}/blog`;
  const item = (p: PublishedPost) => {
    const url = postUrl(env, p.slug);
    const content = renderMarkdown(p.body, { blog: true }).replace(/(src|href)="\//g, `$1="${env.SITE_ORIGIN}/`);
    return `<item><title>${xml(p.title)}</title><link>${xml(url)}</link><guid isPermaLink="true">${xml(url)}</guid><pubDate>${new Date(p.published_at).toUTCString()}</pubDate>${p.summary ? `<description>${xml(p.summary)}</description>` : ""}<content:encoded>${xml(content)}</content:encoded></item>`;
  };
  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel>
<title>${xml(t.feedTitle)}</title><link>${xml(home)}</link><description>${xml(t.lede)}</description>
<atom:link href="${xml(`${home}/feed.xml`)}" rel="self" type="application/rss+xml"/>
${posts.map(item).join("\n")}
</channel></rss>
`;
}
