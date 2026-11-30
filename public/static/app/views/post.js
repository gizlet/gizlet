// A blog post at gizlet.io/blog/<slug>: its title, dates and summary, and its Markdown as the server
// rendered it (src/markdown.ts escapes everything and lets no HTML through).
// Data: src/blog-page.ts (blogPostData), as src/site.ts sends it.
import { html, raw } from "../html.js";
import { day } from "../text.js";
import { icon } from "../ui.js";

export const wide = true;

export const feed = true;

const DAY = 24 * 60 * 60 * 1000;

export const title = (d) => `${d.title} · Gizlet`;

export const description = (d) => d.summary || null;

export function render(d, { t: all, lang }) {
  const t = all.blog.post;
  const revised = new Date(d.revised_at).getTime() - new Date(d.published_at).getTime() > DAY;
  return html`<article class="wrap blog-post">
  <a class="blog-back" href="/blog">${icon("arrow-left")}${t.back}</a>
  <header>
    <p class="blog-date"><time datetime="${d.published_at}">${day(lang, d.published_at)}</time>${revised ? ` · ${t.updated(day(lang, d.revised_at))}` : ""}</p>
    <h1 class="display">${d.title}</h1>
    ${d.summary ? html`<p class="lede">${d.summary}</p>` : ""}
  </header>
  <div class="prose blog-body">${raw(d.html)}</div>
</article>`;
}
