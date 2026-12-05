// gizlet.io/blog: the overview of the blog's four sections (blog-categories.js). The newest news
// first, as one large card and a short list, then the three guides side by side, each with its newest
// posts; tabs in the band lead to each section's own page (views/blog-section.js).
// Data: src/blog-page.ts (blogOverviewData), as src/site.ts sends it.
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
  const date = (p) => html`<time datetime="${p.published_at}">${day(lang, p.published_at)}</time>`;
  const headline = (p) => html`<a href="/blog/${p.slug}" lang="${p.locale ?? lang}">${p.title}</a>`;
  const [news, ...guides] = d.sections;
  const [lead, ...rest] = news.posts;
  const shelf = (s) => html`<section class="blog-shelf cat-${s.category}" aria-labelledby="shelf-${s.category}">
    <header>${chip(s.category)}<div><h2 id="shelf-${s.category}"><a href="/blog/${s.category}">${t.blog.sections[s.category].name}</a></h2><p>${t.blog.sections[s.category].description}</p></div></header>
    ${s.posts.length
      ? html`<ol>${s.posts.map((p) => html`<li>${headline(p)}<span class="blog-date">${date(p)}</span></li>`)}</ol>`
      : html`<p class="blog-none">${ti.sectionNone}</p>`}
    <a class="blog-more" href="/blog/${s.category}">${ti.count(s.count)}${icon("arrow-right")}</a>
  </section>`;
  return html`<section class="band blog-band">
  <div class="wrap">
    <h1 class="display">${ti.title}</h1>
    <p class="lede">${ti.lede}</p>
    ${tabs(t, "overview")}
  </div>
</section>
<div class="wrap blog blog-overview">
  ${lead ? html`<section class="blog-news" aria-labelledby="shelf-news">
    <div class="blog-news-head"><h2 id="shelf-news">${chip("news")}${t.blog.sections.news.name}</h2><a class="blog-more" href="/blog/news">${ti.more}${icon("arrow-right")}</a></div>
    <div class="blog-news-grid${rest.length ? "" : " alone"}">
      <article class="blog-lead">
        <p class="blog-date">${date(lead)}</p>
        <h3>${headline(lead)}</h3>
        ${lead.summary ? html`<p class="blog-summary" lang="${lead.locale ?? lang}">${lead.summary}</p>` : ""}
        ${topics(lead)}
      </article>
      ${rest.length ? html`<ol class="blog-news-list">${rest.map((p) => html`<li><span class="blog-date">${date(p)}</span>${headline(p)}</li>`)}</ol>` : ""}
    </div>
  </section>` : ""}
  <div class="blog-shelves">${guides.map(shelf)}</div>
  ${feeds([["/blog/feed.xml", "rss", ti.feed], ["/blog/feed.xml?category=news", "rss", ti.feedOf(t.blog.sections.news.name)], ["/llms.txt", "file-text", ti.llms]])}
</div>`;
}
