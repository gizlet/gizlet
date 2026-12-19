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
export const SORTS = ["default", "likes", "updated", "downloads", "comments"];

export function href(f, cursor = 0) {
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

/** Plain links before enhancement. The dialog edits a draft and only follows the final combination. */
function phoneFilters({ f, platforms, filters }, t) {
  const x = t.community.explore;
  const tags = filters?.tags ?? [];
  const totals = filters?.totals ?? {};
  const count = [f.picks, f.platform, f.genre].filter(Boolean).length;
  const choice = (key, value, text) => {
    const next = { ...f, [key]: value };
    if (key === "platform") next.genre = undefined;
    return html`<a href="${href(next)}" data-filter="${key}" data-value="${String(value || "")}"${f[key] === value ? html` aria-current="true"` : ""}>${text}</a>`;
  };
  const title = html`${icon("sliders-horizontal")}${x.filters}${count ? html`<span class="filter-count">${count}</span>` : ""}`;
  return html`<details class="filter-menu mobile-only">
    <summary>${title}</summary>
    <div class="filter-choices" data-totals="${JSON.stringify(totals)}" data-current="${JSON.stringify(f)}">
      <fieldset><legend>${x.show}</legend>${choice("picks", false, x.allPublished)}${choice("picks", true, x.picksOnly)}</fieldset>
      ${f.kind === "app" && platforms.length ? html`<fieldset><legend>${x.platforms}</legend>${choice("platform", undefined, x.allPlatforms)}${platforms.map(({ id }) => choice("platform", id, x.platformNames[id] ?? id))}</fieldset>` : ""}
      ${tags.length ? html`<fieldset><legend>${x.tags}</legend>${choice("genre", undefined, x.allTags)}${tags.map(({ id, name }) => choice("genre", id, name))}</fieldset>` : ""}
    </div>
  </details>
  <dialog class="filter-panel" aria-labelledby="filter-title" closedby="any">
    <div class="filter-title"><h2 id="filter-title">${x.filters}</h2><button type="button" data-close aria-label="${t.community.gizlet.close}"><span class="x-mark" aria-hidden="true"></span></button></div>
    <div class="filter-actions"><button type="button" data-reset>${x.reset}</button><button type="button" data-apply>${x.apply} <span role="status"></span></button></div>
  </dialog>`;
}

export function render(d, { t, lang }) {
  const e = t.explore;
  const x = t.community.explore;
  const { f, counts, gizlets } = d;
  const numbers = new Intl.NumberFormat(lang);
  const categoryLink = (kind, category, label, total, short = label) => navLink(
    href({ ...f, kind, category, platform: undefined, genre: undefined }),
    html`${label === short ? html`<span>${label}</span>` : html`<span class="wide-only">${label}</span><span class="mobile-only">${short}</span>`}${count(total, numbers.format(total))}`,
    f.kind === kind && f.category === category,
  );
  const categories = html`<nav class="explore-categories navlist" aria-label="${e.categories}">
    <ul>
      <li>${categoryLink(undefined, undefined, x.allCategories, counts.all, x.all)}</li>
      <li>${categoryLink("app", "game", x.games, counts.games)}</li>
      <li>${categoryLink("app", "app", x.apps, counts.apps, e.apps)}</li>
      ${counts.launchers || f.category === "launcher" ? html`<li>${categoryLink("app", "launcher", x.launchers, counts.launchers ?? 0)}</li>` : ""}
      <li>${categoryLink("service", undefined, x.services, counts.services)}</li>
    </ul>
  </nav>`;
  // Launchers are on no platform (src/categories.ts LAUNCHER): only All platforms of all apps has them.
  const allPlatformCount = f.category === "game" ? counts.games : f.category === "app" ? counts.apps : counts.games + counts.apps + (counts.launchers ?? 0);
  const platformBar = f.kind === "app" && Array.isArray(d.platforms) && d.platforms.length
    ? html`<nav class="explore-platforms navlist" aria-label="${x.platforms}">
      <ul>
        <li>${navLink(
          href({ ...f, kind: "app", category: f.category, platform: undefined, genre: undefined }),
          html`<span>${x.allPlatforms}</span>${count(allPlatformCount, numbers.format(allPlatformCount))}`,
          !f.platform,
        )}</li>
        ${d.platforms.map((p) => html`<li${p.n === 0 && f.platform !== p.id ? html` class="empty-plat"` : ""}>${navLink(
          href({ ...f, kind: "app", category: f.category, platform: p.id, genre: undefined }),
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
  const optionMenu = (field, label, options) => html`<nav aria-label="${label}"${field === "picks" ? html` class="wide-only"` : ""}>
    <details class="menu-host explore-menu">
      <summary><span class="visually-hidden">${label}: </span>${options.find(([value]) => value === f[field])[1]}${icon("caret-down")}</summary>
      <ul class="menu">${options.map(([value, text]) => html`<li><a class="menu-item" href="${href({ ...f, [field]: value })}"${value === f[field] ? html` aria-current="page"` : ""}>${text}${icon("check-regular")}</a></li>`)}</ul>
    </details>
  </nav>`;
  const hidden = (name, value) => (value ? html`<input type="hidden" name="${name}" value="${value}">` : "");
  const filtered = Boolean(f.kind || f.platform || f.genre || f.picks);
  const clear = href({ q: f.q, sort: f.sort, picks: false });
  const remove = (field, text) => html`<a href="${href({ ...f, [field]: undefined })}">${text}<span class="x-mark" aria-hidden="true"></span></a>`;
  const active = [
    f.platform && remove("platform", x.platformNames[f.platform] ?? f.platform),
    f.genre && remove("genre", genres.find((g) => g.id === f.genre)?.name ?? f.genre),
    f.picks && remove("picks", x.picksOnly),
  ].filter(Boolean);
  const recovery = filtered ? html`<a class="btn" href="${clear}">${x.clear}</a>`
    : f.q ? html`<a class="btn" href="${href({ ...f, q: undefined })}">${x.clearSearch}</a>` : "";
  return html`<section class="band explore-search">
  <div class="wrap">
    <h1 class="display">${e.title}</h1>
    <p class="lede">${x.lede}</p>
    <form class="search" action="/explore" method="get" role="search">
      <label for="q" class="visually-hidden">${e.label}</label>
      <div class="addr">
        ${icon("magnifying-glass")}
        <input id="q" name="q" type="search" value="${f.q ?? ""}" placeholder="${e.placeholder}" autocomplete="off" enterkeyhint="search">
        ${hidden("kind", f.kind)}${hidden("category", f.category)}${hidden("platform", f.platform)}${hidden("genre", f.genre)}${f.sort !== SORTS[0] ? hidden("sort", f.sort) : ""}${f.picks ? hidden("picks", "1") : ""}
        <button type="submit"><span>${e.search}</span><span class="mobile-only ph-icon ph-arrow-right" aria-hidden="true"></span></button>
      </div>
    </form>
  </div>
</section>
<div class="wrap explore" id="catalog" data-filter-list>
  <div class="explore-side">
    ${categories}
    ${phoneFilters(d, t)}
    ${tags}
  </div>
  <div class="explore-main">
    <div class="explore-head">
      <p class="explore-count" role="status">${plural(lang, x.count, counts.shown)}</p>
      ${filtered ? html`<a class="explore-clear wide-only" href="${clear}"><span class="x-mark" aria-hidden="true"></span>${x.clear}</a>` : ""}
      <div class="explore-options">
        ${optionMenu("picks", x.show, [[false, x.allPublished], [true, x.picksOnly]])}
        ${optionMenu("sort", x.sort, SORTS.map((sort) => [sort, x.sorts[sort]]))}
      </div>
    </div>
    ${active.length ? html`<div class="active-filters mobile-only">${active}${active.length > 1 ? html`<a href="${clear}">${x.clear}</a>` : ""}</div>` : ""}
    ${platformBar}
    ${gizlets.length
      ? html`<div class="carts">${gizlets.map((g) => cart(g, t, lang))}</div>`
      : empty(ghostCart, f.q || filtered ? e.none : x.none, { action: recovery })}
    ${d.more ? html`<p class="more"><a class="btn" href="${href(f, d.nextCursor ?? d.offset + d.pageSize)}">${e.more}</a></p>` : ""}
    <p class="explore-note mobile-only">${x.lede}</p>
  </div>
</div>
${signInDialog(t)}`;
}
