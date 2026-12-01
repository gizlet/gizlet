// Explore: every gizlet published on the web as cartridges, with search, and a sidebar to choose a
// kind (apps or services), a category of apps, a genre under either
// (src/categories.ts, read from tags), the order, and whether to show only the Store's picks (listed
// gizlets, the ones handhelds browse). Cartridges open in a sheet (behaviors/sheet.js).
// Data: src/pages.ts (exploreData).
import { signInDialog } from "../community.js";
import { html } from "../html.js";
import { plural } from "../text.js";
import { gizletStyles } from "../theme.js";
import { cart, count, empty, ghostCart, icon, navLink } from "../ui.js";

export const wide = true;

export const title = (d, t) => `${t.explore.title} · Gizlet`;

/** The gizlets the page shows, whose colours and patterns it needs. */
export const shows = (d) => d.gizlets;

export const styles = (d) => gizletStyles(shows(d));

/** Explore's orders, the first the default. */
export const SORTS = ["likes", "updated", "downloads", "comments"];

function href(f, cursor = 0) {
  const s = new URLSearchParams();
  if (f.q) s.set("q", f.q);
  if (f.genre) s.set("genre", f.genre);
  else {
    if (f.kind) s.set("kind", f.kind);
    if (f.category) s.set("category", f.category);
  }
  if (f.sort !== SORTS[0]) s.set("sort", f.sort);
  if (f.picks) s.set("picks", "1");
  if (cursor) s.set("cursor", String(cursor));
  const str = s.toString();
  return `/explore${str ? `?${str}` : ""}`;
}

export function render(d, { t, lang }) {
  const e = t.explore;
  const x = t.community.explore;
  const { f, counts, gizlets } = d;
  const numbers = new Intl.NumberFormat(lang);
  const link = (to, current, text, n) =>
    navLink(href({ ...f, ...to }), html`<span>${text}</span>${count(n, n == null ? n : numbers.format(n))}`, current);
  const genres = (under) => {
    const list = d.genres[under] ?? [];
    return list.length
      ? html`<ul class="genres">${list.map((g) => html`<li>${link({ genre: g.id, kind: g.kind, category: g.category }, f.genre === g.id, g.name, g.n)}</li>`)}</ul>`
      : "";
  };
  const place = (kind, category) => !f.genre && f.kind === kind && f.category === category;
  const sidebar = html`<aside class="explore-side" aria-label="${x.filters}">
    <nav class="side-group navlist" aria-label="${x.browse}">
      <h2>${x.browse}</h2>
      <ul>
        <li>${link({ kind: undefined, category: undefined, genre: undefined }, place(undefined, undefined), x.everything, counts.all)}</li>
        <li>${link({ kind: "app", category: "game", genre: undefined }, place("app", "game"), x.games, counts.games)}${genres("game")}</li>
        <li>${link({ kind: "app", category: "app", genre: undefined }, place("app", "app"), x.apps, counts.apps)}${genres("app")}</li>
        <li>${link({ kind: "app", category: "learning", genre: undefined }, place("app", "learning"), t.home.category.learning, counts.learning)}</li>
        <li>${link({ kind: "service", category: undefined, genre: undefined }, place("service", undefined), x.services, counts.services)}${genres("service")}</li>
      </ul>
    </nav>
    <nav class="side-group navlist" aria-label="${x.sort}">
      <h2>${x.sort}</h2>
      <ul>${SORTS.map((s) => html`<li>${link({ sort: s }, f.sort === s, x.sorts[s] ?? s)}</li>`)}</ul>
    </nav>
    <nav class="side-group navlist" aria-label="${x.show}">
      <h2>${x.show}</h2>
      <ul><li>${link({ picks: false }, !f.picks, x.allPublished)}</li><li>${link({ picks: true }, f.picks, x.picksOnly)}</li></ul>
    </nav>
  </aside>`;
  const hidden = (name, value) => (value ? html`<input type="hidden" name="${name}" value="${value}">` : "");
  const filtered = Boolean(f.kind || f.genre || f.picks);
  return html`<section class="band">
  <div class="wrap">
    <h1 class="display">${e.title}</h1>
    <p class="lede">${x.lede}</p>
    <form class="search" action="/explore" method="get" role="search">
      <label for="q" class="visually-hidden">${e.label}</label>
      <div class="addr">
        ${icon("magnifying-glass")}
        <input id="q" name="q" type="search" value="${f.q ?? ""}" placeholder="${e.placeholder}" autocomplete="off">
        ${hidden("genre", f.genre)}${f.genre ? "" : html`${hidden("kind", f.kind)}${hidden("category", f.category)}`}${f.sort !== SORTS[0] ? hidden("sort", f.sort) : ""}${f.picks ? hidden("picks", "1") : ""}
        <button type="submit">${e.search}</button>
      </div>
    </form>
  </div>
</section>
<div class="wrap explore">
  ${sidebar}
  <div class="explore-main">
    <div class="explore-head"><p class="explore-count">${plural(lang, x.count, counts.shown)}</p>${filtered ? html`<a class="explore-clear" href="${href({ q: f.q, sort: f.sort, picks: false })}"><span class="x-mark" aria-hidden="true"></span>${x.clear}</a>` : ""}</div>
    ${gizlets.length
      ? html`<div class="carts">${gizlets.map((g) => cart(g, t, lang))}</div>`
      : empty(ghostCart, f.q || filtered ? e.none : x.none)}
    ${d.more ? html`<p class="more"><a class="btn" href="${href(f, d.offset + d.pageSize)}">${e.more}</a></p>` : ""}
  </div>
</div>
${signInDialog(t)}`;
}
