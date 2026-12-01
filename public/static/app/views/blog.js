// gizlet.io/blog: published posts, newest first, a page at a time, as dated headlines.
// Data: src/blog-page.ts (blogIndexData), as src/site.ts sends it.
import { html } from "../html.js";
import { day } from "../text.js";
import { icon } from "../ui.js";

export const wide = true;

/** Pages that have the blog's RSS feed in their head (layout.js). */
export const feed = true;

export const title = (d, t) => `${t.blog.index.title} · Gizlet`;

export const description = (d, t) => t.blog.index.lede;

export function render(d, { t: all, lang }) {
  const t = all.blog.index;
  const item = (p) => html`<li class="blog-item"><article>
  <p class="blog-date"><time datetime="${p.published_at}">${day(lang, p.published_at)}</time></p>
  <h2><a href="/blog/${p.slug}">${p.title}</a></h2>
  ${p.summary ? html`<p class="blog-summary">${p.summary}</p>` : ""}
</article></li>`;
  return html`<section class="band blog-band">
  <div class="wrap">
    <h1 class="display">${t.title}</h1>
    <p class="lede">${t.lede}</p>
  </div>
</section>
<div class="wrap blog">
  ${d.posts.length ? html`<ol class="blog-list">${d.posts.map(item)}</ol>` : html`<div class="empty">${icon("file")}<p>${t.none}</p></div>`}
  ${d.page > 1 || d.more
    ? html`<nav class="blog-pages">${d.page > 1 ? html`<a class="btn small" rel="prev" href="${d.page === 2 ? "/blog" : `/blog?page=${d.page - 1}`}">${icon("arrow-left")}${t.newer}</a>` : ""}${d.more ? html`<a class="btn small" rel="next" href="/blog?page=${d.page + 1}">${t.older}${icon("arrow-right")}</a>` : ""}</nav>`
    : ""}
  <p class="blog-feed"><a href="/blog/feed.xml">${t.feed}</a></p>
</div>`;
}
