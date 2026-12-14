// A blog post at gizlet.io/blog/<slug>: its section, title, dates, reading time and summary on a panel
// in its section's colour, its Markdown as the server rendered it (src/markdown.ts escapes everything
// and lets no HTML through), beside it a list of its headings once it has two (behaviors/blog-toc.js
// marks the one being read), and after it the posts before and after it in its section. An HTML post
// is a sandboxed frame instead (frames.js, src/blog-frame.ts), as wide as the page, with no contents
// list; so is each live block of a Markdown post. The same post as Markdown, for agents, is at
// /blog/<slug>.md.
// Data: src/blog-page.ts (blogPostData), as src/site.ts sends it.
import { html, raw } from "../html.js";
import { day, plural } from "../text.js";
import { icon } from "../ui.js";
import { frameHtml } from "../frames.js";
import { chip, topics } from "./blog.js";

export const wide = true;

/** Its section's RSS feed in the page's head (layout.js). */
export const feed = (d) => `/blog/feed.xml?category=${d.category}`;

/** The post as Markdown, for agents that find the page (layout.js `alternates`). */
export const markdown = (d) => `/blog/${d.slug}.md`;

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
  const section = all.blog.sections[d.category].name;
  const neighbour = (p, label, side) => p
    ? html`<a class="blog-next-${side}" href="/blog/${p.slug}"><small>${side === "prev" ? icon("arrow-left") : ""}${label}${side === "next" ? icon("arrow-right") : ""}</small><span lang="${p.locale ?? lang}">${p.title}</span></a>`
    : "";
  const keepReading = d.previous || d.next
    ? html`<nav class="blog-next" aria-labelledby="blog-next-title">
    <h2 id="blog-next-title">${t.keepReading}</h2>
    <div class="blog-next-links">${neighbour(d.previous, t.previous, "prev")}${neighbour(d.next, t.next, "next")}</div>
    <p><a href="/blog/${d.category}">${chip(d.category, "small")}${section} · ${all.blog.index.count(d.count)}</a><a href="/blog/map">${all.blog.index.map}</a></p>
  </nav>`
    : "";
  const helpfulCount = d.helpful_count ?? 0;
  const helpful = html`<section class="blog-helpful" id="blog-helpful">
    <div class="blog-helpful-copy">
      <p class="blog-helpful-prompt">${t.helpfulPrompt}</p>
      <p class="blog-helpful-status" role="status"></p>
    </div>
    <button type="button" class="helpful-btn" data-helpful="${d.slug}" data-count="${helpfulCount}" aria-pressed="false" title="${plural(lang, t.helpfulCount, helpfulCount)}">${icon("thumbs-up")}<span class="helpful-label">${t.helpful}</span><span class="helpful-n">${new Intl.NumberFormat(lang).format(helpfulCount)}</span></button>
  </section>`;
  const signIn = html`<dialog id="blog-helpful-signin" class="modal" aria-labelledby="blog-helpful-signin-title">
    <div class="modal-body">
      <h2 id="blog-helpful-signin-title">${t.helpfulSignInTitle}</h2>
      <p>${t.helpfulSignInText}</p>
      <form method="dialog" class="btns"><a class="btn sun" href="/login?next=${encodeURIComponent(`/blog/${d.slug}#blog-helpful`)}">${all.community.js.signIn}</a><button class="btn" value="cancel">${all.community.js.notNow}</button></form>
    </div>
  </dialog>`;
  const body = d.frame
    ? html`<div class="blog-body blog-framed">${raw(frameHtml(d.frame, d.title))}</div>`
    : html`<div class="prose blog-body" lang="${d.locale ?? lang}">${raw(d.html)}</div>`;
  return html`<article class="wrap blog-post cat-${d.category}${contents ? " has-toc" : ""}${d.frame ? " blog-html" : ""}">
  <a class="blog-back" href="/blog/${d.category}">${icon("arrow-left")}${section}</a>
  <header class="blog-post-head">
    <p class="blog-meta"><a class="blog-cat" href="/blog/${d.category}">${chip(d.category, "small")}${section}</a><span class="blog-date"><time datetime="${d.published_at}">${day(lang, d.published_at)}</time>${revised ? ` · ${t.updated(day(lang, d.revised_at))}` : ""} · ${t.minutes(d.minutes)}</span><a class="blog-md" href="/blog/${d.slug}.md" title="${t.markdownTitle}" type="text/markdown">${icon("file-text")}${t.markdown}</a></p>
    <h1 class="display" lang="${d.locale ?? lang}">${d.title}</h1>
    ${d.summary ? html`<p class="lede" lang="${d.locale ?? lang}">${d.summary}</p>` : ""}
    ${topics(d)}
  </header>
  ${contents ? toc(headings, t.toc, d.locale ?? lang) : ""}
  ${body}
  ${helpful}
  ${keepReading}
</article>
${signIn}`;
}
