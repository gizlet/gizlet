// A section of gizlet.io/blog at /blog/<category>: its posts, newest first, a page at a time, which
// its tags narrow down (?tag=). The news run as a timeline, dates first; the guides as headlines with
// their summaries. With no section, /blog?tag=<tag>: every section's posts with the tag.
// Data: src/blog-page.ts (blogSectionData), as src/site.ts sends it.
import { html } from "../html.js";
import { day } from "../text.js";
import { empty, icon } from "../ui.js";
import { chip, feeds, sectionUrl, tabs, topics } from "./blog.js";

export const wide = true;

/** The RSS feed in the page's head (layout.js): the section's own, or all posts. */
export const feed = (d) => (d.category ? `/blog/feed.xml?category=${d.category}` : "/blog/feed.xml");

const DAY = 24 * 60 * 60 * 1000;

const heading = (d, t) => (d.category ? t.blog.sections[d.category].name : `#${d.tag}`);

export const title = (d, t) => `${heading(d, t)} · ${t.blog.index.title} · Gizlet`;

export const description = (d, t) => (d.category ? t.blog.sections[d.category].description : t.blog.index.tagged);

export function render(d, { t, lang }) {
  const ti = t.blog.index;
  const labels = t.blog.topics;
  const news = d.category === "news";
  const revised = (p) => new Date(p.revised_at).getTime() - new Date(p.published_at).getTime() > DAY;
  const date = (p) => html`<time datetime="${p.published_at}">${day(lang, p.published_at)}</time>`;
  const dates = (p) => html`<p class="blog-date">${date(p)}${revised(p) ? ` · ${t.blog.post.updated(day(lang, p.revised_at))}` : ""}</p>`;
  // Every section's posts: each says which section it is from.
  const from = (p) => (d.category ? "" : html`<a class="blog-cat" href="/blog/${p.category}">${chip(p.category, "small")}${t.blog.sections[p.category].name}</a>`);
  const item = (p) => html`<li class="blog-item"><article>
  ${news ? html`<p class="blog-when">${date(p)}</p>` : from(p)}
  <div>
    <h2 lang="${p.locale ?? lang}"><a href="/blog/${p.slug}">${p.title}</a></h2>
    ${p.summary ? html`<p class="blog-summary" lang="${p.locale ?? lang}">${p.summary}</p>` : ""}
    ${news ? "" : dates(p)}
    ${topics(p, d.category)}
  </div>
</article></li>`;
  const tag = (value, text) => html`<a href="${sectionUrl(d.category, value === d.tag ? "" : value)}"${value === d.tag ? html` aria-current="true"` : ""}>${text}</a>`;
  // The tag chosen is always there to let go of, even when no post here has it any more.
  const tags = d.category ? (d.tag && !d.tags.includes(d.tag) ? [...d.tags, d.tag] : d.tags) : [d.tag];
  return html`<section class="band blog-band compact">
  <div class="wrap">
    <a class="blog-up" href="/blog">${ti.title}</a>
    <h1 class="display">${d.category ? chip(d.category, "large") : ""}${heading(d, t)}</h1>
    <p class="lede">${description(d, t)}</p>
    ${tabs(t, d.category)}
  </div>
</section>
<div class="wrap blog">
  ${tags.length ? html`<nav class="blog-tags" aria-label="${labels.tag}">${d.category ? html`<a href="${sectionUrl(d.category)}"${d.tag ? "" : html` aria-current="true"`}>${labels.all}</a>` : html`<a href="/blog">${labels.all}</a>`}${tags.map((value) => tag(value, `#${value}`))}</nav>` : ""}
  ${d.posts.length
    ? html`<ol class="blog-list${news ? " timeline" : ""}">${d.posts.map(item)}</ol>`
    : empty("file", d.tag ? labels.noMatches : ti.sectionNone)}
  ${d.page > 1 || d.more
    ? html`<nav class="blog-pages">${d.page > 1 ? html`<a class="btn small" rel="prev" href="${sectionUrl(d.category, d.tag, d.page - 1)}">${icon("arrow-left")}${ti.newer}</a>` : ""}${d.more ? html`<a class="btn small" rel="next" href="${sectionUrl(d.category, d.tag, d.page + 1)}">${ti.older}${icon("arrow-right")}</a>` : ""}</nav>`
    : ""}
  ${feeds(d.category ? [[feed(d), "rss", ti.subscribe]] : [["/blog/feed.xml", "rss", ti.feed]])}
</div>`;
}
