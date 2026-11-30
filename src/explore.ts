/**
 * The Explore page: every gizlet published on the web as cartridges, with search, and a sidebar to
 * choose a kind (apps or services), a category of apps (games, apps and tools), a genre under
 * either (src/categories.ts), the order, and whether to show only the Store's
 * picks (listed gizlets, the ones handhelds browse). Cartridges open in a sheet (sheet.js).
 */
import { html, raw } from "hono/html";
import { findGenre, genrePlace, GENRES, inGenre, type Genre } from "./categories";
import { COMMUNITY, plural } from "./community-i18n";
import { exploreFacets, listGizlets, summary, type ListSort } from "./db";
import type { Env } from "./env";
import { cart } from "./home";
import { MESSAGES, type Locale } from "./i18n";
import { icon } from "./icons";
import { CATEGORIES, KINDS, type Category, type Kind } from "./schema";
import { patternLink, themeLink } from "./theme";

/** Explore's orders, the first the default. */
const SORTS = ["likes", "updated", "downloads", "comments"] as const satisfies readonly ListSort[];
type Sort = (typeof SORTS)[number];

interface Filters {
  q?: string;
  kind?: Kind;
  category?: Category;
  genre?: Genre;
  sort: Sort;
  picks: boolean;
}

/** Read Explore's query; anything it does not know is left out. */
function filters(query: Record<string, string | undefined>): Filters {
  const q = query.q?.trim().slice(0, 100) || undefined;
  const genre = findGenre(query.genre);
  const place = genre ? genrePlace(genre) : undefined;
  const asKind = place?.kind ?? (KINDS.includes(query.kind as Kind) ? (query.kind as Kind) : undefined);
  // A category is an app's; asking for one (as links from before kinds did) asks for apps.
  const category = place ? place.category : asKind !== "service" && CATEGORIES.includes(query.category as Category) ? (query.category as Category) : undefined;
  const kind = asKind ?? (category ? "app" : undefined);
  const sort = SORTS.includes(query.sort as Sort) ? (query.sort as Sort) : SORTS[0];
  return { q, kind, category, genre, sort, picks: query.picks === "1" };
}

function href(f: Filters, cursor = 0) {
  const s = new URLSearchParams();
  if (f.q) s.set("q", f.q);
  if (f.genre) s.set("genre", f.genre.id);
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

export async function explorePage(env: Env, lang: Locale, query: Record<string, string | undefined>) {
  const PAGE = Math.min(Math.max(Number.parseInt(env.EXPLORE_PAGE_SIZE ?? "", 10) || 24, 1), 100);
  const t = MESSAGES[lang];
  const e = t.explore;
  const x = COMMUNITY[lang].explore;
  const f = filters(query);
  const offset = Math.max(Number.parseInt(query.cursor ?? "0", 10) || 0, 0);
  const [rows, facets] = await Promise.all([
    listGizlets(env, { q: f.q, kind: f.kind, category: f.category, genres: f.genre ? [f.genre] : undefined, sort: f.sort, scope: f.picks ? "device" : "web", limit: PAGE + 1, offset }),
    exploreFacets(env, { q: f.q, picks: f.picks }),
  ]);
  const gizlets = rows.slice(0, PAGE).map((g) => summary(env, g));
  const numbers = new Intl.NumberFormat(lang);

  const count = (where: { kind?: Kind; category?: Category; genre?: Genre }) =>
    facets.filter((g) => (!where.kind || g.kind === where.kind) && (!where.category || (g.kind === "app" && g.category === where.category)) && (!where.genre || inGenre(where.genre, g.tags))).length;
  const shown = f.genre ? count({ genre: f.genre, ...genrePlace(f.genre) }) : count({ kind: f.kind, category: f.category });
  const link = (to: Partial<Filters>, current: boolean, text: string, n?: number) =>
    html`<a href="${href({ ...f, ...to })}"${current ? raw(' aria-current="page"') : ""}><span>${text}</span>${n !== undefined ? html`<span class="n">${numbers.format(n)}</span>` : ""}</a>`;
  const genres = (under: Genre["under"]) => {
    const list = GENRES.filter((g) => g.under === under).map((g) => ({ g, n: count({ genre: g, ...genrePlace(g) }) })).filter(({ g, n }) => n > 0 || g === f.genre);
    return list.length
      ? html`<ul class="genres">${list.map(({ g, n }) => html`<li>${link({ genre: g, ...genrePlace(g) }, f.genre === g, g.names[lang], n)}</li>`)}</ul>`
      : "";
  };
  const place = (kind: Kind | undefined, category: Category | undefined) => !f.genre && f.kind === kind && f.category === category;
  const sidebar = html`<aside class="explore-side" aria-label="${x.filters}">
    <nav class="side-group" aria-label="${x.browse}">
      <h2>${x.browse}</h2>
      <ul>
        <li>${link({ kind: undefined, category: undefined, genre: undefined }, place(undefined, undefined), x.everything, count({}))}</li>
        <li>${link({ kind: "app", category: "game", genre: undefined }, place("app", "game"), x.games, count({ kind: "app", category: "game" }))}${genres("game")}</li>
        <li>${link({ kind: "app", category: "app", genre: undefined }, place("app", "app"), x.apps, count({ kind: "app", category: "app" }))}${genres("app")}</li>
        <li>${link({ kind: "service", category: undefined, genre: undefined }, place("service", undefined), x.services, count({ kind: "service" }))}${genres("service")}</li>
      </ul>
    </nav>
    <nav class="side-group" aria-label="${x.sort}">
      <h2>${x.sort}</h2>
      <ul>${SORTS.map((s) => html`<li>${link({ sort: s }, f.sort === s, x.sorts[s] ?? s)}</li>`)}</ul>
    </nav>
    <nav class="side-group" aria-label="${x.show}">
      <h2>${x.show}</h2>
      <ul><li>${link({ picks: false }, !f.picks, x.allPublished)}</li><li>${link({ picks: true }, f.picks, x.picksOnly)}</li></ul>
    </nav>
  </aside>`;
  const hidden = (name: string, value: string | undefined) => (value ? html`<input type="hidden" name="${name}" value="${value}">` : "");
  const filtered = Boolean(f.kind || f.genre || f.picks);
  return html`${themeLink(gizlets.map((g) => g.color))}${patternLink(gizlets)}<section class="band">
  <div class="wrap">
    <h1 class="display">${e.title}</h1>
    <p class="lede">${x.lede}</p>
    <form class="search" action="/explore" method="get" role="search">
      <label for="q" class="visually-hidden">${e.label}</label>
      <div class="addr">
        ${icon("magnifying-glass")}
        <input id="q" name="q" type="search" value="${f.q ?? ""}" placeholder="${e.placeholder}" autocomplete="off">
        ${hidden("genre", f.genre?.id)}${f.genre ? "" : html`${hidden("kind", f.kind)}${hidden("category", f.category)}`}${f.sort !== SORTS[0] ? hidden("sort", f.sort) : ""}${f.picks ? hidden("picks", "1") : ""}
        <button type="submit">${e.search}</button>
      </div>
    </form>
  </div>
</section>
<div class="wrap explore">
  ${sidebar}
  <div class="explore-main">
    <div class="explore-head"><p class="explore-count">${plural(lang, x.count, shown)}</p>${filtered ? html`<a class="explore-clear" href="${href({ q: f.q, sort: f.sort, picks: false })}"><span class="x-mark" aria-hidden="true"></span>${x.clear}</a>` : ""}</div>
    ${gizlets.length
      ? html`<div class="carts">${gizlets.map((g) => cart(g, t, lang))}</div>`
      : html`<div class="empty"><span class="cart ghost-cart" aria-hidden="true"><span class="grip"></span><span class="label"></span></span><p>${f.q || filtered ? e.none : x.none}</p></div>`}
    ${rows.length > PAGE ? html`<p class="more"><a class="btn" href="${href(f, offset + PAGE)}">${e.more}</a></p>` : ""}
  </div>
</div>`;
}
