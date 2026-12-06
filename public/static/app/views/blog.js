// gizlet.io/blog: the overview, a map of the blog's four sections (blog-categories.js). A D-pad in the
// middle points to them, up, left, right and down; each branches into the posts to start with, in
// groups (BLOG_MAP), or the newest news, and ends at its section's page (views/blog-section.js), which
// the tabs in the band lead to as well. Data: src/blog-page.ts (blogOverviewData), as src/site.ts sends it.
import { CATEGORIES, CATEGORY_ICONS } from "../blog-categories.js";
import { html } from "../html.js";
import { day } from "../text.js";
import { icon } from "../ui.js";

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

/** The band's tabs: the overview and the four sections, `here` the one shown ("" for none). */
export function tabs(t, here) {
  const tab = (href, text, on) => html`<a href="${href}"${on ? html` aria-current="page"` : ""}>${text}</a>`;
  return html`<nav class="blog-tabs" aria-label="${t.blog.index.title}">${tab("/blog", t.blog.index.overview, here === "overview")}${CATEGORIES.map((c) =>
    tab(`/blog/${c}`, html`${chip(c, "small")}${t.blog.sections[c].name}`, here === c))}</nav>`;
}

/** The feeds and the index for agents, under the posts. */
export const feeds = (links) => html`<p class="blog-feed">${links.map(([href, glyph, text]) => html`<a href="${href}">${icon(glyph)}${text}</a>`)}</p>`;

export function render(d, { t, lang }) {
  const ti = t.blog.index;
  const tm = t.blog.map;
  /** A post on the map: its label there, or, for one without (the newest news), its title and date. */
  const leaf = (p) => Object.hasOwn(tm.posts, p.slug)
    ? html`<li class="bmap-leaf"><a href="/blog/${p.slug}">${tm.posts[p.slug]}</a></li>`
    : html`<li class="bmap-leaf"><a href="/blog/${p.slug}" lang="${p.locale ?? lang}">${p.title}</a><time class="blog-date" datetime="${p.published_at}">${day(lang, p.published_at)}</time></li>`;
  const branch = (s) => html`<section class="bmap-branch cat-${s.category}" aria-labelledby="map-${s.category}">
    <div class="bmap-root"><h2 class="bmap-node" id="map-${s.category}"><a href="/blog/${s.category}">${chip(s.category)}${t.blog.sections[s.category].name}</a></h2></div>
    <ul class="bmap-twigs">${s.groups.length
      ? s.groups.map((g) => html`<li class="bmap-group"><h3 class="bmap-label">${tm.groups[g.group]}</h3><ul class="bmap-twigs">${g.posts.map(leaf)}</ul></li>`)
      : s.posts.map(leaf)}${s.count
      ? html`<li class="bmap-leaf bmap-all"><a href="/blog/${s.category}">${ti.count(s.count)}${icon("arrow-right")}</a></li>`
      : html`<li class="bmap-leaf bmap-none">${ti.sectionNone}</li>`}</ul>
  </section>`;
  return html`<section class="band blog-band">
  <div class="wrap">
    <h1 class="display">${ti.title}</h1>
    <p class="lede">${ti.lede}</p>
    ${tabs(t, "overview")}
  </div>
</section>
<div class="wrap blog blog-overview">
  <div class="bmap">
    <div class="bmap-hub" aria-hidden="true"><span class="bmap-pad">${CATEGORIES.map((c) => html`<span class="cat-${c}">${icon(CATEGORY_ICONS[c])}</span>`)}<span class="bmap-core"></span></span></div>
    ${d.sections.map(branch)}
  </div>
  ${feeds([["/blog/feed.xml", "rss", ti.feed], ["/blog/feed.xml?category=news", "rss", ti.feedOf(t.blog.sections.news.name)], ["/llms.txt", "file-text", ti.llms]])}
</div>`;
}
