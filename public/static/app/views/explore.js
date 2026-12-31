// Explore: published gizlets as cartridges, with category navigation and filters for the results.
// Cartridges open in a sheet (behaviors/sheet.js).
// Data: src/pages.ts (exploreData).
import { signInDialog } from "../community.js";
import { html } from "../html.js";
import { fmt, plural } from "../text.js";
import { featureShelf, groupName, saveButton, savedMenu } from "./featured.js";
import { launcherNotice } from "./launcher-notice.js";
import { gizletStyles } from "../theme.js";
import { cart, count, disambiguationContext, empty, ghostCart, icon, navLink } from "../ui.js";

export const wide = true;

export const title = (d, t) => `${t.explore.title} · Gizlet`;

/** The gizlets the page shows, whose colours and patterns it needs. */
export const shows = (d) => [...(d.featured ?? []), ...d.gizlets];

export const styles = (d) => gizletStyles(shows(d));

/** Explore's orders, the first the default. */
export const SORTS = ["default", "quality", "likes", "updated", "downloads", "comments"];

export function href(f, cursor = 0) {
  const s = new URLSearchParams();
  if (f.q) s.set("q", f.q);
  if (f.kind) s.set("kind", f.kind);
  if (f.category) s.set("category", f.category);
  if (f.platform) s.set("platform", f.platform);
  if (f.genre) s.set("genre", f.genre);
  if (f.device) s.set("device", f.device);
  if (f.awesome) s.set("awesome", "1");
  if (f.sort !== SORTS[0]) s.set("sort", f.sort);
  if (f.picks) s.set("picks", "1");
  if (f.library) s.set("library", f.library);
  if (cursor) s.set("cursor", String(cursor));
  const str = s.toString();
  return `/explore${str ? `?${str}` : ""}`;
}

/** Plain links before enhancement. The dialog edits a draft and only follows the final combination. */
function phoneFilters({ f, platforms, filters, platformNames, libraryCounts }, t) {
  const x = t.community.explore;
  const pName = (id) => platformNames?.[id] ?? x.platformNames[id] ?? id;
  const visiblePlatforms = (platforms ?? []).filter(({ id }) => id !== "portmaster");
  const tags = filters?.tags ?? [];
  const totals = filters?.totals ?? {};
  const hasRoms = (libraryCounts?.roms ?? 0) > 0 || Boolean(f.library);
  const count = [f.picks, f.library, f.platform, f.genre].filter(Boolean).length;
  const choice = (key, value, text) => {
    const next = { ...f, [key]: value };
    if (key === "platform") next.genre = undefined;
    if (key === "library" && value === "roms") next.picks = false;
    if (key === "picks" && value && next.library === "roms") next.library = undefined;
    return html`<a href="${href(next)}" data-filter="${key}" data-value="${String(value || "")}"${f[key] === value ? html` aria-current="true"` : ""}>${text}</a>`;
  };
  const title = html`${icon("sliders-horizontal")}${x.filters}${count ? html`<span class="filter-count">${count}</span>` : ""}`;
  return html`<details class="filter-menu mobile-only">
    <summary>${title}</summary>
    <div class="filter-choices" data-totals="${JSON.stringify(totals)}" data-current="${JSON.stringify(f)}">
      <fieldset><legend>${x.show}</legend>${choice("picks", false, x.allPublished)}${choice("picks", true, x.picksOnly)}</fieldset>
      ${hasRoms ? html`<fieldset><legend>${x.library}</legend>${choice("library", undefined, x.libraryAll)}${choice("library", "store", x.libraryStore)}${choice("library", "roms", x.libraryRoms)}</fieldset>` : ""}
      ${f.kind === "app" && visiblePlatforms.length ? html`<fieldset><legend>${x.platforms}</legend>${choice("platform", undefined, x.allPlatforms)}${visiblePlatforms.map(({ id }) => choice("platform", id, pName(id)))}</fieldset>` : ""}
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
  const g = e.gallery;
  // The museum spans the full page above the ordinary category and tag navigation.
  // Searches skip both the stage and preview, so results stay close to the search box.
  const browse = !f.q && (d.hasPlatforms || d.onlyFeatured || d.featured?.length > 0);
  const gallery = browse && (!f.kind || (f.kind === "app" && f.category !== "app" && f.category !== "launcher"));
  const devices = [[undefined, g.anyDevice], ["handheld", g.handheld], ["web", g.web], ["macos", "macOS"], ["windows", "Windows"]];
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
  const allPlatformCount = !f.kind ? counts.all : f.category === "game" ? counts.games : f.category === "app" ? counts.apps : counts.games + counts.apps + (counts.launchers ?? 0);
  const platforms = (!f.kind && gallery ? d.gamePlatforms : f.kind === "app" ? d.platforms : [])?.filter(({ id }) => id !== "portmaster") ?? [];
  const platformLink = (id, n, label) => {
    const on = f.platform === id;
    const next = { ...f, platform: id, genre: undefined };
    if (!f.kind && id) Object.assign(next, { kind: "app", category: "game" });
    return html`<li${!n && !on ? html` class="empty-plat"` : ""}><a href="${href(next)}" data-platform="${id ?? ""}" data-total="${n}"${on ? html` aria-current="page"` : ""}><span>${label}</span>${count(n || null, numbers.format(n))}</a></li>`;
  };
  const pName = (id) => d.platformNames?.[id] ?? x.platformNames[id] ?? id;
  const platformBar = platforms?.length ? html`<nav class="explore-platforms navlist" aria-label="${x.platforms}"><ul>
    ${platformLink(undefined, allPlatformCount, x.allPlatforms)}
    ${platforms.map(({ id, n }) => platformLink(id, n, id === "gb" ? "GB / GBC" : pName(id)))}
  </ul></nav>` : "";
  const genres = Object.values(d.genres).flat().filter((genre) =>
    genre.id === f.genre || ((!f.kind || genre.kind === f.kind) && (!f.category || genre.category === f.category)));
  const tagLink = (genre, label) =>
    navLink(href({ ...f, genre }), html`<span>${label}</span>`, f.genre === genre);
  const tags = genres.length ? html`<nav class="explore-tags navlist tag-list" aria-label="${x.tags}" data-filter-list="explore-results">
    ${tagLink(undefined, x.allTags)}
    <div class="tag-scroll">
      <div class="tag-wheel">
        ${genres.map((genre) => tagLink(genre.id, genre.name))}
      </div>
    </div>
  </nav>` : "";
  const optionMenu = (field, label, options) => html`<nav data-option="${field}" aria-label="${label}"${field === "picks" ? html` class="wide-only"` : ""}>
    <details class="menu-host explore-menu">
      <summary><span class="visually-hidden">${label}: </span>${(options.find(([value]) => value === f[field]) ?? options[0])[1]}${icon("caret-down")}</summary>
      <ul class="menu">${options.map(([value, text]) => {
        const next = { ...f, [field]: value };
        if (field === "picks" && value && next.library === "roms") next.library = undefined;
        return html`<li><a class="menu-item" href="${href(next)}"${value === f[field] ? html` aria-current="page"` : ""}>${text}${icon("check-regular")}</a></li>`;
      })}</ul>
    </details>
  </nav>`;
  const hidden = (name, value) => (value ? html`<input type="hidden" name="${name}" value="${value}">` : "");
  const libraryCounts = d.libraryCounts ?? { all: counts.shown, store: counts.shown, listed: counts.shown, roms: 0 };
  const hasRoms = libraryCounts.roms > 0 || Boolean(f.library);
  const libraryLink = (value, label, n, glyph) => {
    const active = value === undefined ? (!f.library && !f.picks) : value === "store" ? (f.library === "store" && !f.picks) : f.library === "roms";
    const next = { ...f, library: value, picks: false };
    return html`<a href="${href(next)}"${active ? html` aria-current="page"` : ""}>${glyph ? icon(glyph) : ""}<span>${label}</span>${count(n, numbers.format(n))}</a>`;
  };
  const libraryBar = hasRoms ? html`<nav class="explore-library" aria-label="${x.library}">
    ${libraryLink(undefined, x.libraryAll, libraryCounts.all)}
    ${libraryLink("store", x.libraryStore, libraryCounts.store, "storefront")}
    ${libraryLink("roms", x.libraryRoms, libraryCounts.roms, "folder")}
  </nav>` : "";
  const showRomsNote = hasRoms && gizlets.length > 0 && (f.library === "roms" || (!f.library && !f.picks && libraryCounts.roms > 0 && libraryCounts.store === 0));
  const romsNote = showRomsNote ? html`<p class="library-note" role="note">${icon("folder")}<span><strong>${x.romsLibraryTitle}</strong>${x.romsLibraryNote}</span></p>` : "";
  const filtered = Boolean(f.kind || f.platform || f.genre || f.picks || f.library || f.device);
  const clear = href({ q: f.q, sort: f.sort, picks: false });
  const remove = (field, text) => html`<a href="${href({ ...f, [field]: undefined })}">${text}<span class="x-mark" aria-hidden="true"></span></a>`;
  const active = [
    f.platform && remove("platform", pName(f.platform)),
    f.genre && remove("genre", genres.find((g) => g.id === f.genre)?.name ?? f.genre),
    f.picks && remove("picks", x.picksOnly),
    f.library && remove("library", f.library === "roms" ? x.libraryRoms : x.libraryStore),
    f.device && remove("device", devices.find(([value]) => value === f.device)?.[1]),
  ].filter(Boolean);
  const romsOnlyEmpty = !gizlets.length && libraryCounts.roms > 0 && (f.picks || f.library === "store");
  const romsRecovery = romsOnlyEmpty
    ? html`<a class="btn cobalt" href="${href({ ...f, picks: false, library: "roms" })}">${icon("folder")}${fmt(x.viewRoms, { n: numbers.format(libraryCounts.roms) })}</a>`
    : "";
  const emptyText = romsOnlyEmpty ? fmt(x.romsEmptyHint, { n: numbers.format(libraryCounts.roms) }) : f.q || filtered ? e.none : x.none;
  const recovery = romsOnlyEmpty ? romsRecovery
    : filtered ? html`<a class="btn" href="${clear}">${x.clear}</a>`
    : f.q ? html`<a class="btn" href="${href({ ...f, q: undefined })}">${x.clearSearch}</a>` : "";
  const disambiguate = disambiguationContext(gizlets, lang);
  const heading = f.q ? g.results : fmt(g.all, { group: groupName(f, t, d.platformNames) });
  return html`<section class="band explore-search${browse ? " browse-intro" : ""}">
  <div class="wrap">
    <h1 class="display">${browse ? t.nav.explore : e.title}</h1>
    <p class="lede">${x.lede}</p>
    <form class="search" action="/explore" method="get" role="search">
      <label for="q" class="visually-hidden">${e.label}</label>
      <div class="addr">
        ${icon("magnifying-glass")}
        <input id="q" name="q" type="search" value="${f.q ?? ""}" placeholder="${e.placeholder}" autocomplete="off" enterkeyhint="search">
        ${hidden("kind", f.kind)}${hidden("category", f.category)}${hidden("platform", f.platform)}${hidden("genre", f.genre)}${hidden("device", f.device)}${f.sort !== SORTS[0] ? hidden("sort", f.sort) : ""}${f.picks ? hidden("picks", "1") : ""}${hidden("library", f.library)}
        <button type="submit"><span>${e.search}</span><span class="mobile-only ph-icon ph-arrow-right" aria-hidden="true"></span></button>
      </div>
    </form>
  </div>
</section>
<div class="${browse ? "explore gallery-browse" : "wrap explore"}" id="catalog" data-filter-list>
  ${gallery && platformBar ? html`<div class="platform-selector" data-platform-selector>${platformBar}</div>` : ""}
  <div class="explore-side">
    ${categories}
    ${phoneFilters(d, t)}
    ${browse ? savedMenu(t) : ""}
    ${tags}
  </div>
  <div class="explore-main" id="explore-results">
    ${!gallery ? platformBar : ""}
    ${f.category !== "app" ? launcherNotice(f.platform, t, lang) : ""}
    ${featureShelf(d, t, lang, href)}
    ${d.onlyFeatured ? "" : html`<div class="explore-head" id="all-gizlets">
      ${browse ? html`<h2 class="gallery-all"><svg class="gallery-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z"/></svg><span>${heading}</span></h2>` : ""}
      <p class="explore-count" role="status">${plural(lang, x.count, counts.shown)}</p>
      ${filtered ? html`<a class="explore-clear wide-only" href="${clear}"><span class="x-mark" aria-hidden="true"></span>${x.clear}</a>` : ""}
      <div class="explore-options">
        ${!browse ? savedMenu(t) : ""}
        ${browse || f.device ? optionMenu("device", g.devices, devices) : ""}
        ${optionMenu("picks", x.show, [[false, x.allPublished], [true, x.picksOnly]])}
        ${optionMenu("sort", x.sort, SORTS.map((sort) => [sort, x.sorts[sort]]))}
      </div>
    </div>
    ${libraryBar}
    ${romsNote}
    ${active.length ? html`<div class="active-filters mobile-only">${active}${active.length > 1 ? html`<a href="${clear}">${x.clear}</a>` : ""}</div>` : ""}
    ${gizlets.length
      ? html`<div class="carts">${gizlets.map((g) => html`<div class="catalog-entry">${cart(g, t, lang, { disambiguate })}${saveButton(g, t, lang)}</div>`)}</div>`
      : empty(ghostCart, emptyText, { action: recovery })}
    ${d.more ? html`<p class="more"><a class="btn" href="${href(f, d.nextCursor ?? d.offset + d.pageSize)}">${e.more}</a></p>` : ""}
    <p class="explore-note mobile-only">${x.lede}</p>`}
  </div>
</div>
${signInDialog(t)}`;
}
