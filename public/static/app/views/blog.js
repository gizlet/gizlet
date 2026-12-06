// gizlet.io/blog: the overview. The posts the blog's editors pin first, in their order (the Blog tab
// on the account page): the first large, in its section's colour; then the newest of the others. The
// band's tabs lead to the map of the sections (views/blog-map.js) and to each section's page
// (views/blog-section.js). Data: src/blog-page.ts (blogOverviewData), as src/site.ts sends it.
import { CATEGORIES, CATEGORY_ICONS } from "../blog-categories.js";
import { html } from "../html.js";
import { day } from "../text.js";
import { empty, icon } from "../ui.js";

export const wide = true;

/** Pages that have the blog's RSS feed in their head (layout.js): this one, all posts. */
export const feed = true;

export const title = (d, t) => `${t.blog.index.title} · Gizlet`;

export const description = (d, t) => t.blog.index.lede;

/** A section's page, with a tag. */
export const sectionUrl = (category, tag = "", page = 1) => {
  const query = new URLSearchParams();
  if (tag) query.set("tag", tag);
  if (page > 1) query.set("page", page);
  const path = category ? `/blog/${category}` : "/blog";
  return query.size ? `${path}?${query}` : path;
};

/** A section's square, in its colour, with its icon. */
export const chip = (category, size = "") => html`<span class="cat-chip cat-${category}${size ? ` ${size}` : ""}" aria-hidden="true">${icon(CATEGORY_ICONS[category])}</span>`;

/** A post's tags, each a link to the posts of its section with that tag; or of every section. */
export function topics(post, category = post.category) {
  if (!post.tags?.length) return "";
  return html`<p class="blog-topics">${post.tags.map((tag) => html`<a href="${sectionUrl(category, tag)}">#${tag}</a>`)}</p>`;
}

/** The band's tabs: the overview, the map and the four sections, `here` the one shown ("" for none). */
export function tabs(t, here) {
  const tab = (href, text, on) => html`<a href="${href}"${on ? html` aria-current="page"` : ""}>${text}</a>`;
  return html`<nav class="blog-tabs" aria-label="${t.blog.index.title}">${tab("/blog", t.blog.index.overview, here === "overview")}${tab("/blog/map", t.blog.index.map, here === "map")}${CATEGORIES.map((c) =>
    tab(`/blog/${c}`, html`${chip(c, "small")}${t.blog.sections[c].name}`, here === c))}</nav>`;
}

/** The feeds and the index for agents, under the posts. */
export const feeds = (links) => html`<p class="blog-feed">${links.map(([href, glyph, text]) => html`<a href="${href}">${icon(glyph)}${text}</a>`)}</p>`;

/** The feeds and the index for agents, under the overview and the map. */
export const blogFeeds = (t) => feeds([["/blog/feed.xml", "rss", t.blog.index.feed], ["/blog/feed.xml?category=news", "rss", t.blog.index.feedOf(t.blog.sections.news.name)], ["/llms.txt", "file-text", t.blog.index.llms]]);

export function render(d, { t, lang }) {
  const ti = t.blog.index;
  const date = (p) => html`<time datetime="${p.published_at}">${day(lang, p.published_at)}</time>`;
  const section = (p) => html`<a class="blog-cat" href="/blog/${p.category}">${chip(p.category, "small")}${t.blog.sections[p.category].name}</a>`;
  // The whole card opens the post (site.css stretches its link over it); its section is a link of its own.
  const pick = (p, i) => html`<article class="blog-pick cat-${p.category}${i ? "" : " lead"}">
    ${i ? "" : html`<span class="blog-pick-mark" aria-hidden="true">${icon(CATEGORY_ICONS[p.category])}</span>`}
    ${section(p)}
    <h3><a href="/blog/${p.slug}" lang="${p.locale ?? lang}">${p.title}</a></h3>
    ${p.summary ? html`<p class="blog-summary" lang="${p.locale ?? lang}">${p.summary}</p>` : ""}
    <p class="blog-date">${date(p)}</p>
  </article>`;
  const row = (p) => html`<li><span class="blog-date">${date(p)}</span><a class="blog-latest-title" href="/blog/${p.slug}" lang="${p.locale ?? lang}">${p.title}</a>${section(p)}</li>`;
  return html`<section class="band blog-band">
  <div class="wrap">
    <h1 class="display">${ti.title}</h1>
    <p class="lede">${ti.lede}</p>
    ${tabs(t, "overview")}
  </div>
</section>
<div class="wrap blog blog-overview">
  ${d.featured.length ? html`<section class="blog-front" aria-labelledby="blog-featured">
    <h2 class="blog-heading" id="blog-featured">${ti.featured}</h2>
    <div class="blog-picks">${d.featured.map(pick)}</div>
  </section>` : ""}
  ${d.latest.length ? html`<section class="blog-front" aria-labelledby="blog-latest">
    <h2 class="blog-heading" id="blog-latest">${ti.latest}</h2>
    <ol class="blog-latest">${d.latest.map(row)}</ol>
  </section>` : ""}
  ${d.featured.length || d.latest.length ? "" : empty("file", ti.none)}
  ${blogFeeds(t)}
</div>`;
}
