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

function blogUrl(category, tag, page = 1) {
  const query = new URLSearchParams();
  if (category) query.set("category", category);
  if (tag) query.set("tag", tag);
  if (page > 1) query.set("page", page);
  return query.size ? `/blog?${query}` : "/blog";
}

const categoryName = (value, t) => value === "uncategorized" ? t.uncategorized : value;

export function topics(post, t) {
  if (!post.category) return "";
  return html`<p class="blog-topics"><a href="${blogUrl(post.category, "")}">${categoryName(post.category, t)}</a>
    ${post.tags.map((tag) => html`<a href="${blogUrl("", tag)}">#${tag}</a>`)}</p>`;
}

function filter(name, label, any, values, selected, display) {
  const choices = new Set(values);
  if (selected) choices.add(selected);
  return html`<label>${label}<span class="blog-filter-control">
    <select name="${name}"><option value="">${any}</option>
      ${[...choices].map((value) => html`<option value="${value}" ${value === selected ? "selected" : ""}>${display(value)}</option>`)}</select>
    ${icon("caret-down")}
  </span></label>`;
}

export function render(d, { t: all, lang }) {
  const t = all.blog.index;
  const labels = all.blog.topics;
  const item = (p) => html`<li class="blog-item"><article>
  <p class="blog-date"><time datetime="${p.published_at}">${day(lang, p.published_at)}</time></p>
  <h2 lang="${p.locale ?? lang}"><a href="/blog/${p.slug}">${p.title}</a></h2>
  ${p.summary ? html`<p class="blog-summary" lang="${p.locale ?? lang}">${p.summary}</p>` : ""}
  ${topics(p, labels)}
</article></li>`;
  return html`<section class="band blog-band">
  <div class="wrap">
    <h1 class="display">${t.title}</h1>
    <p class="lede">${t.lede}</p>
  </div>
</section>
<div class="wrap blog">
  <form class="blog-filters" method="get" action="/blog">
    ${filter("category", labels.category, labels.allCategories, d.categories, d.category, (value) => categoryName(value, labels))}
    ${filter("tag", labels.tag, labels.allTags, d.tags, d.tag, (value) => value)}
    <button type="submit" class="secondary small">${labels.apply}</button>
    ${d.category || d.tag ? html`<a href="/blog">${labels.clear}</a>` : ""}
  </form>
  ${d.posts.length ? html`<ol class="blog-list">${d.posts.map(item)}</ol>` : html`<div class="empty">${icon("file")}<p>${d.category || d.tag ? labels.noMatches : t.none}</p></div>`}
  ${d.page > 1 || d.more
    ? html`<nav class="blog-pages">${d.page > 1 ? html`<a class="btn small" rel="prev" href="${blogUrl(d.category, d.tag, d.page - 1)}">${icon("arrow-left")}${t.newer}</a>` : ""}${d.more ? html`<a class="btn small" rel="next" href="${blogUrl(d.category, d.tag, d.page + 1)}">${t.older}${icon("arrow-right")}</a>` : ""}</nav>`
    : ""}
  <p class="blog-feed"><a href="/blog/feed.xml">${t.feed}</a></p>
</div>`;
}
