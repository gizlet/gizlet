// The page around every view: the document head, the header with its navigation and language menu,
// and the footer with the community dialogs (Discord, QQ). The Worker renders the whole document; the
// browser re-renders the header and footer when it changes pages or language (router.js).
import { contributorRow } from "./contributors.js";
import { html, raw } from "./html.js";
import { LOCALE_NAMES, LOCALES } from "./locales.js";
import { platformLabel, SOCIAL_PLATFORMS, socialIcon } from "./social-platforms.js";
import { rich } from "./text.js";
import { copyButton, DISCORD_URL, GITHUB_URL, GIZLET_PAGE, icon, mark, navLink, QQ_GROUP } from "./ui.js";

/**
 * What a page is rendered for. `path` and `search` are the page's URL (`search` without "?"); `version`
 * names the deploy whose scripts and stylesheet the page loads (src/site.ts).
 */
// ctx: { lang, t, path, search, origin, version }

const nav = (ctx, path, text) => navLink(path, text, ctx.path === path || (path !== "/" && ctx.path.startsWith(`${path}/`)));

/** This page in another language: the same path and query, with `lang` set. */
function langHref(ctx, lang) {
  const q = new URLSearchParams(ctx.search);
  q.set("lang", lang);
  return `?${q}`;
}

/**
 * The language switcher in the header: a menu (menu.js) of this page in each language, a disclosure so
 * it opens without scripts. Its list is the same `.menu` as the drop-downs' (picker.js).
 */
function langMenu(ctx) {
  const { lang, t } = ctx;
  return html`<details class="langs menu-host"><summary title="${t.nav.language}">${icon("globe")}<span class="visually-hidden">${t.nav.language}: </span><span class="lang-now">${LOCALE_NAMES[lang]}</span>${icon("caret-down")}</summary><ul class="menu">${LOCALES.map((l) => html`<li><a class="menu-item" href="${langHref(ctx, l)}" hreflang="${l}" lang="${l}"${l === lang ? raw(' aria-current="true"') : ""}>${LOCALE_NAMES[l]}${icon("check-regular")}</a></li>`)}</ul></details>`;
}

const socialNetworks = [
  { id: "bilibili", ranked: true },
  { id: "xiaohongshu", ranked: true },
  { id: "douyin", ranked: true },
  { id: "weibo", ranked: true },
  { id: "x", ranked: true },
  { id: "github", ranked: true, official: GITHUB_URL },
  { id: "youtube", ranked: true },
  { id: "tiktok", ranked: true },
];

export function header(ctx) {
  const { t } = ctx;
  const section = ctx.path.split("/")[1];
  const current = new Map([
    ["explore", t.nav.explore], ["install", t.nav.devices], ["create", t.nav.create], ["blog", t.nav.blog],
    ["shop", t.shop.nav], ["account", t.nav.account], ["fame", t.social.fame.label], ["github.com", t.nav.explore], ["gizlet.io", t.nav.explore],
  ]).get(section) ?? "Gizlet";
  return html`<header class="wrap">
  <a class="brand" href="/" aria-label="${t.nav.brand}">${mark}<span class="brand-name">Gizlet</span></a>
  <span class="site-section">${current}</span>
  <button type="button" class="site-toggle" popovertarget="site-menu" aria-label="${t.nav.menu}"><span aria-hidden="true"></span></button>
  <div id="site-menu" popover>
  <div class="header-nav">
    <nav class="navlist">${nav(ctx, "/", t.nav.home)}${nav(ctx, "/explore", t.nav.explore)}${nav(ctx, "/install", t.nav.devices)}${nav(ctx, "/create", t.nav.create)}${nav(ctx, "/blog", t.nav.blog)}</nav>
    ${langMenu(ctx)}
    <a class="shop-link" href="/shop" aria-label="${t.shop.nav}" title="${t.shop.nav}"${ctx.path === "/shop" ? raw(' aria-current="page"') : ""}>${icon("storefront")}<span class="mobile-only">${t.shop.nav}</span></a>
  </div>
  <div class="header-social">
    <button type="button" class="social-link fame-link dialog-opener" data-dialog="fame-dialog" aria-haspopup="dialog" aria-label="${t.social.fame.title}" title="${t.social.fame.label}">${icon("fire")}</button>
    <a class="social-link discord-link dialog-opener" href="${DISCORD_URL}" data-dialog="discord-dialog" aria-haspopup="dialog" aria-label="${t.nav.discordTitle}" title="${t.nav.discord}">${icon("discord-logo")}</a>
    <button type="button" class="social-link qq-link dialog-opener" data-dialog="qq-dialog" aria-haspopup="dialog" aria-label="${t.social.qq.title}" title="${t.social.qq.label}">${socialIcon("qq")}</button>
    ${socialNetworks.map((network) => {
      const name = platformLabel(t, network.id);
      return html`<button type="button" class="social-link ${network.id}-link dialog-opener" data-dialog="${network.id}-dialog" aria-haspopup="dialog" aria-label="${name}" title="${name}">${socialIcon(network.id)}</button>`;
    })}
  </div>
  </div>
  <a class="login" href="/account" aria-label="${t.nav.account}">${icon("user")}<span>${t.nav.account}</span></a>
</header>`;
}

/** Numbered steps, with *emphasis* on what to press. */
const steps = (list) => html`<ol class="social-steps">${list.map((step) => html`<li>${rich(step)}</li>`)}</ol>`;

/**
 * A network's leaderboard (contributors.js fills it in): each entry opens its page on the site, and its
 * icon its profile on the network.
 */
function contributorList(s, platform, network, officialUrl = "") {
  return html`<p class="social-ranking-note"><a href="/blog/earn-fame">${s.earnFame}</a> · <a class="fame-board-link" href="/fame/${platform}">${s.fullBoard}<span aria-hidden="true"> →</span></a></p>
  <div class="contributor-list" data-platform="${platform}" data-network="${network}" data-official-url="${officialUrl}" data-official="${s.official}" data-open="${s.openOn}" data-search="${s.searchOn}" data-qr-profile="${s.qr.profile}" data-qr-qq="${s.qr.qq}" data-qr-search="${s.qr.search}" data-copy="${s.copy}" data-copied="${s.copied}" data-loading="${s.loading}" data-empty="${s.empty}" data-error="${s.failed}" data-one="${s.gizletOne}" data-many="${s.gizletMany}" data-fame="${s.fameHelp}">
    <div class="contributor-scope" role="group" aria-label="${s.scope.label}"><button type="button" class="small" data-scope="season" aria-pressed="true">${s.scope.season}</button><button type="button" class="small secondary" data-scope="total" aria-pressed="false">${s.scope.total}</button></div>
    <ol class="social-links contributor-links" aria-label="${s.ranking}"${officialUrl ? "" : raw(" hidden")}>
      ${officialUrl ? contributorRow({ official: true, name: "Gizlet", url: officialUrl, page: GIZLET_PAGE }, { official: s.official, open: s.openOn, search: s.searchOn, qrProfile: s.qr.profile, qrQq: s.qr.qq, qrSearch: s.qr.search, platform, network }) : ""}
    </ol>
    <p role="status">${s.loading}</p>
    <button type="button" class="link contributor-retry" hidden>${s.retry}</button>
  </div>`;
}

function networkDialog(t, network) {
  const s = t.social;
  const name = platformLabel(t, network.id);
  return html`<dialog id="${network.id}-dialog" class="modal social-modal" aria-labelledby="${network.id}-title" closedby="any">
  <div class="social-head ${network.id}-head">${socialIcon(network.id)}<h2 id="${network.id}-title">${name}</h2></div>
  <div class="modal-body">
    <p>${s[network.id].what}</p>
    ${contributorList(s, network.id, name, network.official)}
    <form method="dialog" class="btns social-actions"><button class="link">${s.close}</button></form>
  </div>
</dialog>`;
}

function fameDialog(t) {
  const s = t.social;
  const f = s.fame;
  const tiers = JSON.stringify(t.card.tiers);
  return html`<dialog id="fame-dialog" class="modal social-modal" aria-labelledby="fame-title" closedby="any">
  <div class="social-head fame-head">${icon("fire")}<h2 id="fame-title">${f.title}</h2></div>
  <div class="modal-body">
    <p>${f.what}</p>
    <p class="social-ranking-note"><a href="/blog/earn-fame">${s.earnFame}</a> · <a href="/account#profile">${s.joinBoard}</a> · <a class="fame-board-link" href="/fame">${s.fullBoard}<span aria-hidden="true"> →</span></a></p>
    <div class="contributor-list" data-platform="gizlet" data-network="Gizlet" data-official="${s.official}" data-open="${s.openOn}" data-search="${s.searchOn}" data-qr-profile="${s.qr.profile}" data-qr-qq="${s.qr.qq}" data-qr-search="${s.qr.search}" data-copy="${s.copy}" data-copied="${s.copied}" data-loading="${f.loading}" data-empty="${f.empty}" data-platform-empty="${s.empty}" data-error="${f.failed}" data-one="${s.gizletOne}" data-many="${s.gizletMany}" data-fame="${s.fameHelp}" data-tiers="${tiers}">
      <div class="fame-platform-bar" role="group" aria-label="${s.leaderboard.switcherLabel}">
        <button type="button" class="fame-plat-chip" data-pick-platform="gizlet" data-pick-name="Gizlet" aria-pressed="true">${icon("fire")}<span>${s.allPlatforms}</span></button>
        ${SOCIAL_PLATFORMS.map((p) => html`<button type="button" class="fame-plat-chip" data-pick-platform="${p}" data-pick-name="${platformLabel(t, p)}" aria-pressed="false">${socialIcon(p)}<span>${platformLabel(t, p)}</span></button>`)}
      </div>
      <div class="contributor-scope" role="group" aria-label="${s.scope.label}"><button type="button" class="small" data-scope="season" aria-pressed="true">${s.scope.season}</button><button type="button" class="small secondary" data-scope="total" aria-pressed="false">${s.scope.total}</button></div>
      <ol class="social-links contributor-links" aria-label="${f.title}" hidden></ol>
      <p role="status">${f.loading}</p>
      <button type="button" class="link contributor-retry" hidden>${s.retry}</button>
    </div>
    <form method="dialog" class="btns social-actions"><button class="link">${s.close}</button></form>
  </div>
</dialog>`;
}

function socialDialogs(t) {
  const s = t.social;
  return html`${fameDialog(t)}<dialog id="discord-dialog" class="modal social-modal" aria-labelledby="discord-title" closedby="any">
  <div class="social-head discord-head">${icon("discord-logo")}<h2 id="discord-title">${s.discord.title}</h2></div>
  <div class="modal-body">
    <p>${s.discord.what}</p>
    ${contributorList(s, "discord", "Discord", DISCORD_URL)}
    <details class="social-help"><summary>${s.how}</summary>${steps(s.discord.steps)}
      <div class="social-code"><span>${s.discord.invite}</span><code>${DISCORD_URL.replace("https://", "")}</code>${copyButton(DISCORD_URL, s.copy, s.copied)}</div>
    </details>
    <form method="dialog" class="btns social-actions"><button class="link">${s.close}</button></form>
    <p class="social-switch">${s.discord.qqLead} <button type="button" class="link dialog-opener" data-dialog="qq-dialog" aria-haspopup="dialog">${s.discord.qq}</button></p>
  </div>
</dialog>
<dialog id="qq-dialog" class="modal social-modal" aria-labelledby="qq-title" closedby="any">
  <div class="social-head qq-head">${socialIcon("qq")}<h2 id="qq-title">${s.qq.title}</h2></div>
  <div class="modal-body">
    <p>${s.qq.what}</p>
    <div class="social-code qq-number"><span>${s.qq.number}</span><b>${QQ_GROUP}</b>${copyButton(QQ_GROUP, s.copy, s.copied)}</div>
    ${contributorList(s, "qq", platformLabel(t, "qq"))}
    <details class="social-help"><summary>${s.how}</summary>${steps(s.qq.steps)}</details>
    <form method="dialog" class="btns social-actions"><button class="link">${s.close}</button></form>
  </div>
</dialog>
${socialNetworks.map((network) => networkDialog(t, network))}`;
}

export function footer(ctx) {
  const { t } = ctx;
  const pet = t.footer.peetty;
  return html`<footer><div class="wrap">
  <span class="brand small">${mark}Gizlet</span>
  <a href="/dmca">${t.footer.dmca}</a>
  <button type="button" id="peetty-open" class="link" aria-haspopup="dialog" aria-controls="peetty-settings">${pet.title}</button>
  <button type="button" id="sfx-toggle" class="link"><span class="sfx-on">${t.footer.sound.on}</span><span class="sfx-off">${t.footer.sound.off}</span></button>
</div>
<dialog id="peetty-settings" class="modal" aria-labelledby="peetty-title" data-random="${pet.random}">
  <div class="modal-body"><h2 id="peetty-title">${pet.title}</h2><p>${pet.current} <output></output></p>
    <div class="peetty-choices" role="group" aria-labelledby="peetty-title"></div>
    <p role="alert" hidden>${pet.failed}</p>
    <form method="dialog" class="btns peetty-actions">
      <button type="button" class="btn small" id="peetty-configure">${pet.connection}</button>
      <a class="btn small" href="https://github.com/idy/peetty" target="_blank" rel="noopener noreferrer">${icon("star")}${t.community.developer.star}</a>
      <button class="link">${t.community.js.close}</button>
    </form>
  </div>
</dialog>
${socialDialogs(t)}</footer>`;
}

/** What goes in <main>: pages that lay out their own `.wrap` containers (`wide`) as they are, others in a narrow column. */
export const mainContent = (view, body) => (view.wide ? body : html`<div class="wrap narrow">${body}</div>`);

const jsonBlock = (id, value) => raw(`<script type="application/json" id="${id}">${JSON.stringify(value).replace(/</g, "\\u003c")}</script>`);

/** The page scripts' strings, as JSON data blocks they read (not run, so the CSP allows them). */
export const scriptMessages = (t) => html`${jsonBlock("i18n", t.js)}\n${jsonBlock("community-i18n", t.community.js)}`;

/**
 * A page's own alternate links, which the router replaces when it changes pages in place
 * (`syncAlternates`): the blog's RSS feed, where a view's `feed` is true for all posts or gives its
 * own feed's address from its data (a section's); and a view's `markdown`, the page as Markdown.
 */
export function alternates(view, data, t) {
  const links = [];
  if (view.feed) links.push({ type: "application/rss+xml", title: t.blog.index.feedTitle, href: typeof view.feed === "function" ? view.feed(data) : "/blog/feed.xml" });
  if (view.markdown) links.push({ type: "text/markdown", href: view.markdown(data) });
  return links;
}

/** The types of the links `alternates` makes, which another page's links replace. */
const ALTERNATE_TYPES = ["application/rss+xml", "text/markdown"];

const alternateLink = (l) => html`<link rel="alternate" type="${l.type}"${l.title ? html` title="${l.title}"` : ""} href="${l.href}">\n`;

/** In the browser: the head's alternate links made those of the page now shown. */
export function syncAlternates(view, data, t) {
  for (const old of document.head.querySelectorAll(ALTERNATE_TYPES.map((type) => `link[rel="alternate"][type="${type}"]`).join(","))) old.remove();
  const after = document.head.querySelector("title");
  after.insertAdjacentHTML("afterend", alternates(view, data, t).map(alternateLink).join(""));
}

/** Where this deploy's scripts and stylesheet are: cached for good, since every deploy has its own. */
export const staticRoot = (version) => `/static/v-${version}`;

/** These static sheets are independent of a gizlet's dynamically generated theme. */
export const viewSheets = (name, version) => {
  if (name === "explore") return ["explore", "platform-gallery", "game-box"].map((file) => `${staticRoot(version)}/${file}.css`);
  if (name === "leaderboard") return [`${staticRoot(version)}/leaderboard.css`];
  return [];
};

/**
 * A whole page, as the Worker sends it. `view` is the page's module from views/, `name` its name,
 * `data` what it renders; the browser takes over (main.js starts router.js). `rendered` is when the page was made,
 * so a copy kept for offline use knows to ask for fresh data.
 */
export function documentHtml(ctx, name, view, data, rendered) {
  const { lang, t } = ctx;
  const here = `${ctx.origin}${ctx.path}`;
  const root = staticRoot(ctx.version);
  const styles = [...viewSheets(name, ctx.version), ...(view.styles?.(data) ?? [])];
  return html`<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${view.title(data, t, lang)}</title>
<meta name="description" content="${view.description?.(data, t) || t.meta.description}">
${view.meta?.(data, ctx) ?? ""}
<meta name="theme-color" content="#eceef1">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/static/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.png">
${alternates(view, data, t).map(alternateLink)}${lang !== "ja" ? raw('<link rel="preload" href="/static/fonts/schibsted-grotesk-latin.woff2" as="font" type="font/woff2" crossorigin>') : ""}
${LOCALES.map((l) => html`<link rel="alternate" hreflang="${l}" href="${here}?lang=${l}">\n`)}<link rel="alternate" hreflang="x-default" href="${here}">
<link rel="stylesheet" href="${root}/site.css">
<link rel="stylesheet" href="${root}/launcher-notice.css">
<link rel="preload" href="/static/fonts/phosphor-fill.1c2189f52363.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/static/fonts/phosphor-regular.f71bff2f4274.woff2" as="font" type="font/woff2" crossorigin>
${styles.map((s) => html`<link rel="stylesheet" href="${s}" data-page>\n`)}${scriptMessages(t)}
<script type="module" src="${root}/app/main.js"></script>
</head>
<body>
${header(ctx)}
<main data-view="${name}" data-rendered="${rendered}">${mainContent(view, view.render(data, ctx))}</main>
${footer(ctx)}
</body>
</html>`;
}
