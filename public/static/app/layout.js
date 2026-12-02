// The page around every view: the document head, the header with its navigation and language menu,
// and the footer with the community dialogs (Discord, QQ). The Worker renders the whole document; the
// browser re-renders the header and footer when it changes pages or language (router.js).
import { html, raw } from "./html.js";
import { LOCALE_NAMES, LOCALES } from "./locales.js";
import { rich } from "./text.js";
import { AUTHOR, copyButton, DISCORD_URL, icon, mark, navLink, QQ_GROUP } from "./ui.js";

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

export function header(ctx) {
  const { t } = ctx;
  return html`<header class="wrap"><a class="brand" href="/" aria-label="${t.nav.brand}">${mark}Gizlet</a><nav class="navlist">${nav(ctx, "/", t.nav.home)}${nav(ctx, "/explore", t.nav.explore)}${nav(ctx, "/os", t.nav.os)}${nav(ctx, "/install", t.nav.devices)}${nav(ctx, "/blog", t.nav.blog)}</nav>${langMenu(ctx)}<a class="discord-link dialog-opener" href="${DISCORD_URL}" data-dialog="discord-dialog" aria-haspopup="dialog" title="${t.nav.discordTitle}">${icon("discord-logo")}<span class="discord-name">${t.nav.discord}</span></a><a class="login" href="/account">${t.nav.account}</a></header>`;
}

/** Numbered steps, with *emphasis* on what to press. */
const steps = (list) => html`<ol class="social-steps">${list.map((step) => html`<li>${rich(step)}</li>`)}</ol>`;

/**
 * What Discord and QQ are and how to join each, opened by `.dialog-opener`s (dialog.js) in the header,
 * the footer and the home page. Without scripts the Discord links go to the invite, and the QQ group's
 * number is written on its button.
 */
function socialDialogs(t) {
  const s = t.social;
  return html`<dialog id="discord-dialog" class="modal social-modal" aria-labelledby="discord-title" closedby="any">
  <div class="social-head discord-head">${icon("discord-logo")}<h2 id="discord-title">${s.discord.title}</h2></div>
  <div class="modal-body">
    <p>${s.discord.what}</p>
    <h3>${s.how}</h3>${steps(s.discord.steps)}
    <div class="social-code"><span>${s.discord.invite}</span><code>${DISCORD_URL.replace("https://", "")}</code>${copyButton(DISCORD_URL, s.copy, s.copied)}</div>
    <form method="dialog" class="btns social-actions"><a class="btn discord" href="${DISCORD_URL}" target="_blank" rel="noopener noreferrer">${icon("discord-logo")}${s.discord.open}${icon("arrow-square-out")}</a><button class="link">${s.close}</button></form>
    <p class="social-switch">${s.discord.qqLead} <button type="button" class="link dialog-opener" data-dialog="qq-dialog" aria-haspopup="dialog">${s.discord.qq}</button></p>
  </div>
</dialog>
<dialog id="qq-dialog" class="modal social-modal" aria-labelledby="qq-title" closedby="any">
  <div class="social-head qq-head"><span class="qq-badge" aria-hidden="true">QQ</span><h2 id="qq-title">${s.qq.title}</h2></div>
  <div class="modal-body">
    <p>${s.qq.what}</p>
    <div class="social-code qq-number"><span>${s.qq.number}</span><b>${QQ_GROUP}</b>${copyButton(QQ_GROUP, s.copy, s.copied)}</div>
    <h3>${s.how}</h3>${steps(s.qq.steps)}
    <form method="dialog" class="btns social-actions"><button class="link">${s.close}</button></form>
  </div>
</dialog>`;
}

export function footer(ctx) {
  const { lang, t } = ctx;
  const pet = t.footer.peetty;
  return html`<footer><div class="wrap">
  <span class="brand small">${mark}Gizlet</span><a href="https://github.com/gizlet/gizlet">${t.footer.source}</a><a href="https://github.com/gizlet/os">${t.footer.os}</a><a class="footer-discord dialog-opener" href="${DISCORD_URL}" data-dialog="discord-dialog" aria-haspopup="dialog">${icon("discord-logo")}Discord</a><button type="button" class="footer-qq dialog-opener" data-dialog="qq-dialog" aria-haspopup="dialog">${t.social.qq.label} ${QQ_GROUP}</button><a href="/status?lang=${lang}">${t.footer.status}</a><a href="https://github.com/gizlet/gizlet/blob/main/LICENSE">Apache-2.0</a>
  <span class="footer-author">${t.social.author.by}<a href="${AUTHOR.x}" title="${t.social.author.x}">${icon("x-logo")}${AUTHOR.xHandle}</a><a href="${AUTHOR.github}" title="${t.social.author.github}">${icon("github-logo")}${AUTHOR.login}</a></span>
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

/** Where this deploy's scripts and stylesheet are: cached for good, since every deploy has its own. */
export const staticRoot = (version) => `/static/v-${version}`;

/**
 * A whole page, as the Worker sends it. `view` is the page's module from views/, `name` its name,
 * `data` what it renders; the browser takes over (main.js starts router.js). `rendered` is when the page was made,
 * so a copy kept for offline use knows to ask for fresh data.
 */
export function documentHtml(ctx, name, view, data, rendered) {
  const { lang, t } = ctx;
  const here = `${ctx.origin}${ctx.path}`;
  const root = staticRoot(ctx.version);
  const styles = view.styles?.(data) ?? [];
  return html`<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${view.title(data, t, lang)}</title>
<meta name="description" content="${view.description?.(data, t) || t.meta.description}">
<meta name="theme-color" content="#eceef1">
<link rel="icon" href="/favicon.ico" sizes="48x48">
<link rel="icon" href="/static/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/static/apple-touch-icon.png">
${view.feed ? html`<link rel="alternate" type="application/rss+xml" title="${t.blog.index.feedTitle}" href="/blog/feed.xml">\n` : ""}${lang !== "ja" ? raw('<link rel="preload" href="/static/fonts/schibsted-grotesk-latin.woff2" as="font" type="font/woff2" crossorigin>') : ""}
${LOCALES.map((l) => html`<link rel="alternate" hreflang="${l}" href="${here}?lang=${l}">\n`)}<link rel="alternate" hreflang="x-default" href="${here}">
<link rel="stylesheet" href="${root}/site.css">
<link rel="preload" href="/static/fonts/phosphor-fill.7d161b25e685.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/static/fonts/phosphor-regular.f71bff2f4274.woff2" as="font" type="font/woff2" crossorigin>
${styles.map((s) => html`<link rel="stylesheet" href="${s}" data-page>\n`)}${scriptMessages(t)}
<script type="module" src="${root}/app/main.js"></script>
</head>
<body${view.wide ? raw(' class="home"') : ""}>
${header(ctx)}
<main data-view="${name}" data-rendered="${rendered}">${mainContent(view, view.render(data, ctx))}</main>
${footer(ctx)}
</body>
</html>`;
}
