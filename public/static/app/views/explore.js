// Explore: published gizlets as cartridges, with category navigation and filters for the results.
// Cartridges open in a sheet (behaviors/sheet.js).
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
  if (f.kind) s.set("kind", f.kind);
  if (f.category) s.set("category", f.category);
  if (f.platform) s.set("platform", f.platform);
  if (f.genre) s.set("genre", f.genre);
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
  const categoryLink = (kind, category, label, total) => navLink(
    href({ ...f, kind, category, platform: undefined, genre: undefined }),
    html`<span>${label}</span>${count(total, numbers.format(total))}`,
    f.kind === kind && f.category === category,
  );
  const categories = html`<nav class="explore-categories navlist" aria-label="${e.categories}">
    <ul>
      <li>${categoryLink(undefined, undefined, x.allCategories, counts.all)}</li>
      <li>${categoryLink("app", "game", x.games, counts.games)}</li>
      <li>${categoryLink("app", "app", x.apps, counts.apps)}</li>
      <li>${categoryLink("service", undefined, x.services, counts.services)}</li>
    </ul>
  </nav>`;
  const platformBar = f.category === "game" && Array.isArray(d.platforms) && d.platforms.length
    ? html`<nav class="explore-platforms navlist" aria-label="${x.platforms}">
      <ul>
        <li>${navLink(
          href({ ...f, kind: "app", category: "game", platform: undefined, genre: undefined }),
          html`<span>${x.allPlatforms}</span>${count(counts.games, numbers.format(counts.games))}`,
          !f.platform,
        )}</li>
        ${d.platforms.map((p) => html`<li${p.n === 0 && f.platform !== p.id ? html` class="empty-plat"` : ""}>${navLink(
          href({ ...f, kind: "app", category: "game", platform: p.id, genre: undefined }),
          html`<span>${x.platformNames[p.id] ?? p.id}</span>${count(p.n > 0 ? p.n : null, numbers.format(p.n))}`,
          f.platform === p.id,
        )}</li>`)}
      </ul>
    </nav>`
    : "";
  const genres = Object.values(d.genres).flat().filter((genre) =>
    genre.id === f.genre || ((!f.kind || genre.kind === f.kind) && (!f.category || genre.category === f.category)));
  const tagLink = (genre, label) =>
    navLink(href({ ...f, genre }), html`<span>${label}</span>`, f.genre === genre);
  const tags = genres.length ? html`<nav class="explore-tags navlist tag-list" aria-label="${x.tags}">
    ${tagLink(undefined, x.allTags)}
    <div class="tag-scroll">
      <div class="tag-wheel">
        ${genres.map((genre) => tagLink(genre.id, genre.name))}
      </div>
    </div>
  </nav>` : "";
  const optionMenu = (field, label, options) => html`<nav aria-label="${label}">
    <details class="menu-host explore-menu">
      <summary><span class="visually-hidden">${label}: </span>${options.find(([value]) => value === f[field])[1]}${icon("caret-down")}</summary>
      <ul class="menu">${options.map(([value, text]) => html`<li><a class="menu-item" href="${href({ ...f, [field]: value })}"${value === f[field] ? html` aria-current="page"` : ""}>${text}${icon("check-regular")}</a></li>`)}</ul>
    </details>
  </nav>`;
  const hidden = (name, value) => (value ? html`<input type="hidden" name="${name}" value="${value}">` : "");
  const filtered = Boolean(f.kind || f.platform || f.genre || f.picks);
  return html`<section class="band">
  <div class="wrap">
    <h1 class="display">${e.title}</h1>
    <p class="lede">${x.lede}</p>
    <form class="search" action="/explore" method="get" role="search">
      <label for="q" class="visually-hidden">${e.label}</label>
      <div class="addr">
        ${icon("magnifying-glass")}
        <input id="q" name="q" type="search" value="${f.q ?? ""}" placeholder="${e.placeholder}" autocomplete="off">
        ${hidden("kind", f.kind)}${hidden("category", f.category)}${hidden("platform", f.platform)}${hidden("genre", f.genre)}${f.sort !== SORTS[0] ? hidden("sort", f.sort) : ""}${f.picks ? hidden("picks", "1") : ""}
        <button type="submit">${e.search}</button>
      </div>
    </form>
  </div>
</section>
<div class="wrap explore" id="catalog" data-filter-list>
  <div class="explore-side">
    ${categories}
    ${tags}
  </div>
  <div class="explore-main">
    <div class="explore-head">
      <p class="explore-count">${plural(lang, x.count, counts.shown)}</p>
      ${filtered ? html`<a class="explore-clear" href="${href({ q: f.q, sort: f.sort, picks: false })}"><span class="x-mark" aria-hidden="true"></span>${x.clear}</a>` : ""}
      <div class="explore-options">
        ${optionMenu("picks", x.show, [[false, x.allPublished], [true, x.picksOnly]])}
        ${optionMenu("sort", x.sort, SORTS.map((sort) => [sort, x.sorts[sort]]))}
      </div>
    </div>
    ${platformBar}
    ${gizlets.length
      ? html`<div class="carts">${gizlets.map((g) => cart(g, t, lang))}</div>`
      : empty(ghostCart, f.q || filtered ? e.none : x.none)}
    ${d.more ? html`<p class="more"><a class="btn" href="${href(f, d.offset + d.pageSize)}">${e.more}</a></p>` : ""}
  </div>
</div>
${signInDialog(t)}`;
}
