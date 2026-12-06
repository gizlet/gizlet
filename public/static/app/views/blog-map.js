// gizlet.io/blog/map: a map of the blog's four sections (blog-categories.js), a tab beside the
// overview. A D-pad in the middle points to them, up, left, right and down; each branches into the
// posts to start with, in groups (BLOG_MAP), or the newest news, and ends at its section's page
// (views/blog-section.js). Data: src/blog-page.ts (blogMapData), as src/site.ts sends it.
import { CATEGORIES, CATEGORY_ICONS } from "../blog-categories.js";
import { html } from "../html.js";
import { day } from "../text.js";
import { icon } from "../ui.js";
import { blogFeeds, chip, tabs } from "./blog.js";

export const wide = true;

/** Pages that have the blog's RSS feed in their head (layout.js): this one, all posts. */
export const feed = true;

export const title = (d, t) => `${t.blog.index.map} · ${t.blog.index.title} · Gizlet`;

export const description = (d, t) => t.blog.index.mapLede;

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
  return html`<section class="band blog-band compact">
  <div class="wrap">
    <a class="blog-up" href="/blog">${ti.title}</a>
    <h1 class="display">${ti.map}</h1>
    <p class="lede">${ti.mapLede}</p>
    ${tabs(t, "map")}
  </div>
</section>
<div class="wrap blog blog-overview">
  <div class="bmap">
    <div class="bmap-hub" aria-hidden="true"><span class="bmap-pad">${CATEGORIES.map((c) => html`<span class="cat-${c}">${icon(CATEGORY_ICONS[c])}</span>`)}<span class="bmap-core"></span></span></div>
    ${d.sections.map(branch)}
  </div>
  ${blogFeeds(t)}
</div>`;
}
