// A blog post at gizlet.io/blog/<slug>: its title, dates and summary, its Markdown as the server
// rendered it (src/markdown.ts escapes everything and lets no HTML through), and beside it a list of
// its headings once it has two (behaviors/blog-toc.js marks the one being read).
// Data: src/blog-page.ts (blogPostData), as src/site.ts sends it.
import { html, raw } from "../html.js";
import { day } from "../text.js";
import { icon } from "../ui.js";
import { topics } from "./blog.js";

export const wide = true;

export const feed = true;

const DAY = 24 * 60 * 60 * 1000;

/** Fewer headings than this need no contents list. */
const TOC_MIN = 2;

export const title = (d) => `${d.title} · Gizlet`;

export const description = (d) => d.summary || null;

/** The post's headings, nested one level under the top level the post uses. */
function toc(headings, label, lang) {
  const top = Math.min(...headings.map((h) => h.level));
  const groups = [];
  for (const h of headings) {
    if (h.level === top || !groups.length) groups.push({ h, subs: [] });
    else groups[groups.length - 1].subs.push(h);
  }
  const link = (h) => html`<a href="#${h.id}" data-toc="${h.id}">${h.text}</a>`;
  return html`<nav class="blog-toc" aria-labelledby="blog-toc-title">
  <h2 id="blog-toc-title">${label}</h2>
  <ol lang="${lang}">${groups.map(({ h, subs }) => html`<li>${link(h)}${subs.length ? html`<ol>${subs.map((s) => html`<li>${link(s)}</li>`)}</ol>` : ""}</li>`)}</ol>
</nav>`;
}

export function render(d, { t: all, lang }) {
  const t = all.blog.post;
  const revised = new Date(d.revised_at).getTime() - new Date(d.published_at).getTime() > DAY;
  const headings = d.headings ?? [];
  const contents = headings.length >= TOC_MIN;
  return html`<article class="wrap blog-post${contents ? " has-toc" : ""}">
  <a class="blog-back" href="/blog">${icon("arrow-left")}${t.back}</a>
  <header>
    <p class="blog-date"><time datetime="${d.published_at}">${day(lang, d.published_at)}</time>${revised ? ` · ${t.updated(day(lang, d.revised_at))}` : ""}</p>
    <h1 class="display" lang="${d.locale ?? lang}">${d.title}</h1>
    ${d.summary ? html`<p class="lede" lang="${d.locale ?? lang}">${d.summary}</p>` : ""}
    ${topics(d, all.blog.topics)}
  </header>
  ${contents ? toc(headings, t.toc, d.locale ?? lang) : ""}
  <div class="prose blog-body" lang="${d.locale ?? lang}">${raw(d.html)}</div>
</article>`;
}
