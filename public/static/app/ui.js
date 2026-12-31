// Parts the pages share: icons, the Gizlet mark, the handheld drawn in CSS and the cartridges.
// design/README.md describes the look.
import { html, raw } from "./html.js";
import { localized, safeTruncate } from "./text.js";
import { lightShell, patternClasses, themeClass } from "./theme.js";

/** Where share pages live. */
export const STORE_HOST = "store.gizlet.io";

export const DISCORD_URL = "https://discord.gg/G4yxaAPPfa";

export const GITHUB_URL = "https://github.com/gizlet";

/** Gizlet's own page on the site: its organization's developer page. */
export const GIZLET_PAGE = "/github.com/gizlet";

/** A gizlet's page on the site: /github.com/<owner>/<repo>, or a hosted gizlet's key's path, /<owner>/<slug>. */
export const pageOf = (repo) => (repo.startsWith("gizlet.io/") ? `/${repo.slice("gizlet.io/".length)}` : `/${repo}`);

/** The Gizlet QQ group (Group 2), for people in mainland China. */
export const QQ_GROUP = "1139381995";

/** A Phosphor icon from the site's icon fonts (public/static/fonts). */
export const icon = (name) => html`<span class="ph-icon ph-${name}" aria-hidden="true"></span>`;

/** A button that copies `text` (copy.js), labelled `label` and then `done`; hidden until its script runs. */
export const copyButton = (text, label, done) => html`<button type="button" class="copy-btn" data-copy="${text}" data-done="${done}" hidden>${label}</button>`;

/** A status pill: `kind` is "ok", "wait" or "warn"; `glyph` names an icon before the text. */
export const pill = (kind, text, glyph) => html`<span class="pill ${kind}">${glyph ? icon(glyph) : ""}${text}</span>`;

/** A number beside a label, as tabs and filters show how many they hold; nothing when `n` is null. */
export const count = (n, shown = n) => (n == null ? "" : html`<span class="n">${shown}</span>`);

/** A link in a `.navlist`, marked as the page shown when it is. */
export const navLink = (href, content, current) => html`<a href="${href}"${current ? html` aria-current="page"` : ""}>${content}</a>`;

/**
 * An empty state: a picture (an icon's name, or markup such as `ghostCart`), what is missing, and an
 * optional `action` (a link or button). `cls`, `id` and `hidden` are for the page that shows or styles it.
 */
export const empty = (picture, text, { action = "", cls = "", id, hidden = false } = {}) =>
  html`<div class="empty${cls ? ` ${cls}` : ""}"${id ? html` id="${id}"` : ""}${hidden ? html` hidden` : ""}>${typeof picture === "string" ? icon(picture) : picture}<p>${text}</p>${action}</div>`;

/**
 * Tabs, which tabs.js switches: `items` are `{ id, text, panel, href?, group? }`, where `panel` is
 * the id of what the tab shows. Tabs with an `href` are links (an address keeps the tab), others
 * buttons. `variant` is "folder" (cut into the page below a band), "segmented" (switches one field's
 * view), "underline" (a row above a collection), or "rail" (a vertical sidebar with optional groups
 * that becomes a folder strip when narrow).
 */
export const tablist = (label, items, { variant = "", selected = items[0]?.id } = {}) => {
  let prevGroup;
  const body = items.map(({ id, text, panel, href, group }) => {
    const on = id === selected;
    const attrs = html` role="tab" id="${id}" aria-controls="${panel}" aria-selected="${String(on)}" tabindex="${on ? "0" : "-1"}"`;
    const tab = href ? html`<a href="${href}"${attrs}>${text}</a>` : html`<button type="button"${attrs}>${text}</button>`;
    if (!group || group === prevGroup) return tab;
    const sep = prevGroup === undefined ? "" : raw('<span class="tablist-sep" role="presentation"></span>');
    prevGroup = group;
    return html`${sep}<span class="tablist-group" role="presentation">${group}</span>${tab}`;
  });
  return html`<div class="tablist${variant ? ` ${variant}` : ""}" role="tablist" aria-label="${label}"${variant === "rail" ? raw(' aria-orientation="vertical"') : ""}>${body}</div>`;
};

/** A leading icon tile for a settings row: `[name, tone]` (or `"name"` for `"grey"`), or custom markup. */
const setLeading = (tile) => {
  if (!tile) return "";
  if (Array.isArray(tile)) return html`<span class="set-icon ${tile[1] || "grey"}">${icon(tile[0])}</span>`;
  return typeof tile === "string" ? html`<span class="set-icon grey">${icon(tile)}</span>` : tile;
};

/**
 * A settings group: heading, optional lede and right-side action, and a white panel (or bare content
 * when `panel: false`) holding rows. `tone: "danger"` omits the heading and rims the panel red.
 */
export function setGroup(title, { lede = "", note = "", action = "", tone = "", id = "", titleId = id && title ? `${id}-title` : "", panel = true } = {}, rows = "") {
  const head = title || lede || note || action
    ? html`<div class="set-head"><div class="set-head-txt">${title ? html`<h2${titleId ? html` id="${titleId}"` : ""}>${title}</h2>` : ""}${lede ? html`<p>${lede}</p>` : ""}${note ? html`<p class="note">${note}</p>` : ""}</div>${action ? html`<div class="set-head-act">${action}</div>` : ""}</div>`
    : "";
  return html`<section class="set${tone ? ` ${tone}` : ""}"${id ? html` id="${id}"` : ""}${titleId ? html` aria-labelledby="${titleId}"` : ""}>${head}${panel ? html`<div class="set-panel">${rows}</div>` : rows}</section>`;
}

/**
 * One row inside a settings panel: an icon tile (or custom visual), title with optional sub-line and
 * helper note, and right-side controls. `off: true` dims an unavailable option.
 */
export function setRow({ icon: tile, title, sub = "", note = "", end = "", off = false, id = "", tag = "div", cls = "", attrs = "" } = {}) {
  const classes = `set-row${tile ? "" : " plain"}${off ? " off" : ""}${cls ? ` ${cls}` : ""}`;
  const content = html`${setLeading(tile)}<span class="set-lab"><b>${title}</b>${sub ? html`<small>${sub}</small>` : ""}${note ? html`<small${sub ? raw(' class="help"') : ""}>${note}</small>` : ""}</span>${end ? html`<span class="set-ctl">${end}</span>` : ""}`;
  return tag === "li"
    ? html`<li class="${classes}"${id ? html` id="${id}"` : ""}${attrs}>${content}</li>`
    : html`<div class="${classes}"${id ? html` id="${id}"` : ""}${attrs}>${content}</div>`;
}

/**
 * An expandable row (`<details>`) inside a settings panel: its summary is a `.set-row` whose right-side
 * control is styled like a button with a turning caret (not a `<button>`), so the row opens without scripts.
 */
export function setFold({ icon: tile, title, sub = "", button, buttonCls = "", id = "", open = false } = {}, body = "") {
  return html`<details class="set-fold"${id ? html` id="${id}"` : ""}${open ? raw(" open") : ""}>
  <summary class="set-row${tile ? "" : " plain"}">${setLeading(tile)}<span class="set-lab"><b>${title}</b>${sub ? html`<small>${sub}</small>` : ""}</span><span class="set-ctl"><span class="set-toggle${buttonCls ? ` ${buttonCls}` : ""}">${button}${icon("caret-down")}</span></span></summary>
  <div class="set-body">${body}</div>
</details>`;
}

/** A muted footer strip at the bottom of a settings panel. */
export const setFoot = (text, { id = "", hidden = false } = {}) =>
  html`<p class="set-foot"${id ? html` id="${id}"` : ""}${hidden ? raw(" hidden") : ""}>${text}</p>`;

/**
 * A drop-down, which the router gives the site's own menu (picker.js). `options` are
 * `[value, text, lang?]`; `label` names it (and its menu) for assistive technology.
 */
export const dropdown = (name, options, { label, id, selected = "" } = {}) =>
  html`<select name="${name}"${id ? html` id="${id}"` : ""}${label ? html` aria-label="${label}"` : ""}>${options.map(([value, text, lang]) =>
    html`<option value="${value}"${lang ? html` lang="${lang}"` : ""}${value === selected ? " selected" : ""}>${text}</option>`)}</select>`;

// The Gizlet mark, inline so its cursor can blink: a cobalt handheld, tilted like the cartridges,
// whose dark screen shows a sun g and a white cursor, as at a shell prompt. public/static/icon.svg and
// design/icon/ are the same drawing.
const SUN = "#ffd23a";
const G = `<g fill="none" stroke="${SUN}" stroke-width="3.85"><circle cx="27" cy="18" r="5.6"/><path d="M32.6 11.7V25Q32.6 31.3 26.3 31.3H22.1"/></g>`;
const cursor = `<rect class="cur" x="37" y="29.5" width="9" height="4" rx="1" fill="#fff"/>`;

/** The whole mark, for the header and footer. */
export const mark = raw(
  `<svg class="mark" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><g transform="rotate(-8 32 32)">` +
    `<rect x="10" y="2" width="44" height="60" rx="10" fill="#2b45ff"/><rect x="15" y="7" width="34" height="30" rx="5" fill="#101114"/>${G}${cursor}` +
    `<path d="M23 42h4v4h4v4h-4v4h-4v-4h-4v-4h4z" fill="#fff"/><circle cx="42" cy="51" r="3.3" fill="${SUN}"/><circle cx="47.5" cy="44" r="3.3" fill="#fff"/></g></svg>`,
);

/** Just the screen's g and cursor, for the boot screen of the handhelds drawn on the site. */
export const prompt = raw(`<svg class="prompt" viewBox="19 9 28 26" aria-hidden="true" focusable="false">${G}${cursor}</svg>`);

/** A handheld drawn in CSS, the cartridges' companion. `screen` is what it shows. */
export function handheld(screen, body = "", extra = "", form = "vert", rgb = false) {
  const formCls = form && form !== "vert" ? ` hh-form-${form}` : "";
  const rgbCls = rgb ? " has-rgb" : "";
  if (form === "horiz" || form === "horiz-no" || form === "mini" || form === "cube") {
    const hasSticks = form === "horiz" || form === "cube";
    return html`<div class="handheld ${body} ${extra}${formCls}${rgbCls}" aria-hidden="true">
  <div class="side"><span class="dpad"></span>${hasSticks ? html`<span class="stick"></span>` : ""}</div>
  <div class="screen">${screen}</div>
  <div class="side"><span class="abxy"><i></i><i></i><i></i><i></i></span>${hasSticks ? html`<span class="stick"></span>` : ""}</div>
</div>`;
  }
  if (form === "clam") {
    return html`<div class="handheld ${body} ${extra}${formCls}" aria-hidden="true">
  <div class="lid"><div class="screen">${screen}</div></div>
  <div class="hinge"></div>
  <div class="base"><span class="dpad"></span><span class="abxy"><i></i><i></i><i></i><i></i></span></div>
</div>`;
  }
  const sticks = form === "vert-no"
    ? ""
    : form === "vert-one"
      ? html`<div class="sticks single"><i></i></div>`
      : html`<div class="sticks"><i></i><i></i></div>`;
  return html`<div class="handheld ${body} ${extra}${formCls}${rgbCls}" aria-hidden="true">
  <div class="screen">${screen}</div>
  <div class="controls"><span class="dpad"></span><span class="abxy"><i></i><i></i><i></i><i></i></span></div>
  ${sticks}
</div>`;
}

/** Compact handheld silhouette used inside the /install image deck thumbnails and fanned cards. */
export function handheldMini(form = "vert", body = "body-smoke", { rgb = false, label = "g_" } = {}) {
  const rgbCls = rgb ? " rgb" : "";
  if (form === "horiz" || form === "horiz-no" || form === "mini") {
    const mini = form === "mini" ? " is-mini" : "";
    const hasSticks = form === "horiz";
    return html`<span class="hh f-horiz ${body}${mini}" aria-hidden="true">
      <span class="side"><span class="dpad"></span>${hasSticks ? html`<span class="stk${rgbCls}"></span>` : ""}</span>
      <span class="scr">${label}</span>
      <span class="side"><span class="abxy"><i></i><i></i><i></i><i></i></span>${hasSticks ? html`<span class="stk${rgbCls}"></span>` : ""}</span>
    </span>`;
  }
  if (form === "cube") {
    return html`<span class="hh f-cube ${body}" aria-hidden="true">
      <span class="side"><span class="dpad"></span><span class="stk${rgbCls}"></span></span>
      <span class="scr">${label}</span>
      <span class="side"><span class="abxy"><i></i><i></i><i></i><i></i></span><span class="stk${rgbCls}"></span></span>
    </span>`;
  }
  if (form === "clam") {
    return html`<span class="hh f-clam ${body}" aria-hidden="true">
      <span class="lid"><span class="scr">${label}</span></span>
      <span class="hinge"></span>
      <span class="base"><span class="dpad"></span><span class="abxy"><i></i><i></i><i></i><i></i></span></span>
    </span>`;
  }
  if (form === "vert-no" || form === "vert-one") {
    return html`<span class="hh f-vert-no ${body}" aria-hidden="true">
      <span class="scr">${label}</span>
      <span class="mid-row"><span class="dpad"></span><span class="abxy"><i></i><i></i><i></i><i></i></span></span>
      ${form === "vert-one" ? html`<span class="bot-row"><span class="stk${rgbCls}"></span></span>` : html`<span class="bot-row empty-bot"></span>`}
    </span>`;
  }
  return html`<span class="hh f-vert ${body}" aria-hidden="true">
    <span class="scr">${label}</span>
    <span class="mid-row"><span class="dpad"></span><span class="abxy"><i></i><i></i><i></i><i></i></span></span>
    <span class="bot-row"><span class="stk${rgbCls}"></span><span class="stk${rgbCls}"></span></span>
  </span>`;
}

export const bootScreen = html`<span class="boot">${prompt}GIZLET OS</span>`;

/**
 * The desktop app's downloads (`t` is the `devices` strings): on /install, and in step 2 of a
 * handheld's guide, where `how` adds how to install each and a tag behaviors/flash-steps.js shows on
 * the visitor's own kind of computer.
 */
export function desktopDownloads(t, how = null) {
  const yours = how ? html` <span class="yours" hidden>${how.yours}</span>` : "";
  return html`<div class="platforms">
  <div class="platform mac" id="macos">
    ${icon("laptop")}
    <div class="txt"><h3>${t.mac}${yours}</h3><p>${t.macNote}</p>${how ? html`<p class="install-how">${how.mac}</p>` : ""}</div>
    <div class="btns">
      <a class="btn cobalt" href="/assets/macos/download/arm64">${t.download} · ${t.macAppleSilicon}</a>
      <a class="btn" href="/assets/macos/download/x86_64">${t.download} · Intel</a>
    </div>
  </div>
  <div class="platform win">
    ${icon("desktop")}
    <div class="txt"><h3>${t.win}${yours}</h3><p>${t.winNote}</p>${how ? html`<p class="install-how">${how.win}</p>` : ""}</div>
    <div class="btns"><a class="btn cobalt" href="/assets/windows/latest/x64">${t.download} x64</a></div>
  </div>
</div>`;
}

/**
 * The four steps of flashing (`t` is the `devices` strings). On /install the first, choosing a
 * handheld, is the current one and the others wait for it. Given a handheld's name, they are its
 * guide's steps, each a link to its own `#step-N`; behaviors/flash-steps.js marks the one shown.
 */
export function flashSteps(t, handheldName = null) {
  return html`<ol class="flow-steps" aria-label="${t.flowLabel}">${t.flow.map((s, i) => {
    const n = i + 1;
    const first = n === 1;
    const name = handheldName && first ? handheldName : s.name;
    const hint = handheldName ? s.hint : first ? t.flowHere : t.flowLater;
    const inner = html`<span class="num">${n}</span><span class="txt"><b>${name}</b><small>${hint}</small></span>`;
    const current = first ? raw(' aria-current="step"') : "";
    return handheldName
      ? html`<li><a class="flow-link" href="#step-${n}"${current}>${inner}</a></li>`
      : html`<li><span class="flow-link${first ? "" : " wait"}"${current}>${inner}</span></li>`;
  })}</ol>`;
}

function hash(s, seed) {
  let h = seed;
  for (const ch of s) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0;
  return h;
}
/** Label art for a gizlet without an icon, and the colour of its plastic shell; both stable per repository. Inline styles are blocked by the CSP, so these are classes. */
const pattern = (repo) => `p${(hash(repo, 7) % 5) + 1}`;
const fallbackShell = (repo) => `s${(hash(repo, 3) % 5) + 1}`;
/** A cartridge's shell: the gizlet's own colour (gizlet.toml `color`), else one of five, stable per repository. */
export const shell = (g) => themeClass(g.color) ?? fallbackShell(g.repo);

export const nameOf = (g, lang) => localized(g.names, g.name, lang);

/** Extract a concise slug identifier for clone/variant disambiguation (strips host/owner and redundant `<platform>-` prefix). */
export function slugLabel(g) {
  const seg = String(g.repo ?? "").split("/").at(-1) ?? "";
  if (g.platform && seg.toLowerCase().startsWith(`${String(g.platform).toLowerCase()}-`)) {
    return seg.slice(g.platform.length + 1) || seg;
  }
  return seg;
}

/** Precompute duplicate display/canonical names across a visible card list so clones get clear distinguishing labels. */
export function disambiguationContext(gizlets, lang) {
  const displayCounts = new Map();
  const canonicalByDisplay = new Map();
  for (const g of gizlets ?? []) {
    const displayKey = nameOf(g, lang).trim().toLowerCase();
    displayCounts.set(displayKey, (displayCounts.get(displayKey) ?? 0) + 1);
    const canonKey = String(g.name ?? "").trim().toLowerCase();
    const bucket = canonicalByDisplay.get(displayKey) ?? new Map();
    bucket.set(canonKey, (bucket.get(canonKey) ?? 0) + 1);
    canonicalByDisplay.set(displayKey, bucket);
  }
  return { displayCounts, canonicalByDisplay };
}

/** Optional secondary caption for a cartridge: distinguishes clones sharing a localized title and shows clean canonical titles for local-asset ROM entries. */
export function cartSubtitle(g, lang, ctx = null) {
  const display = nameOf(g, lang).trim();
  const displayKey = display.toLowerCase();
  const canonical = String(g.name ?? "").trim();
  const canonKey = canonical.toLowerCase();
  const dupDisplay = (ctx?.displayCounts?.get(displayKey) ?? 0) > 1;
  if (dupDisplay) {
    const dupCanonical = (ctx?.canonicalByDisplay?.get(displayKey)?.get(canonKey) ?? 0) > 1;
    if (canonical && canonKey !== displayKey && !dupCanonical) {
      return { text: safeTruncate(canonical, 26), full: canonical, variant: true };
    }
    const slug = slugLabel(g);
    if (slug) return { text: safeTruncate(slug, 24), full: slug, variant: true };
  }
  if (g.requires_local_assets && canonical && canonKey !== displayKey) {
    return { text: safeTruncate(canonical, 26), full: canonical, variant: false };
  }
  return null;
}

/** A gizlet's fame as a cartridge shows it: 980, 1.2K, 3.4万. */
const famed = (lang, n) => new Intl.NumberFormat(lang, { notation: "compact", maximumFractionDigits: 1 }).format(n);

/** A gizlet's label art: its icon (or cover, `big`), else a pattern of the shell. */
export function art(g, big = false) {
  const src = big ? (g.cover_url ?? g.icon_url) : (g.icon_url ?? g.cover_url);
  return src ? html`<img class="pic" src="${src}" alt="" loading="lazy" decoding="async">` : html`<span class="pic ${pattern(g.repo)}"></span>`;
}

/** Cover cartridges put the caption outside the shell, keeping the artwork unobstructed. */
export function cart(g, t, lang, { cover = false, disambiguate = null } = {}) {
  const displayName = nameOf(g, lang);
  const romsBadge = !cover && g.requires_local_assets
    ? html`<span class="cart-roms-badge" title="${t.share.localAssetsRequired}">${icon("folder")}${t.community.explore.romsBadge}</span>`
    : "";
  const face = html`<span class="grip" aria-hidden="true"></span>
  <span class="label${cover && !g.cover_url ? " icon-only" : ""}">${art(g, cover)}${romsBadge}${g.play_url ? html`<span class="cart-play" role="img" aria-label="${t.community.gizlet.playWeb}" title="${t.community.gizlet.playWeb}">${icon("play")}</span>` : ""}</span>`;
  const fame = cover || g.fame ? html`<span class="fame" title="${t.community.gizlet.fame}">${icon("fire")}${famed(lang, g.fame ?? 0)}</span>` : "";
  const link = html`href="${pageOf(g.repo)}" data-sheet="${g.repo}"`;
  const colors = `${shell(g)}${patternClasses(g)}`;
  if (cover) return html`<a class="cart cover-cart ${colors}" ${link}>
    <span class="cart-case">${face}</span>
    <span class="cart-caption"><span class="name">${displayName}</span>${fame}</span>
  </a>`;

  const platform = g.kind === "app" && g.platform && g.platform !== "native"
    ? (g.platform_name ?? t.community.explore.platformNames[g.platform] ?? g.platform)
    : null;
  const sub = cartSubtitle(g, lang, disambiguate);
  return html`<a class="cart ${colors}" ${link}${lightShell(g.color) ? html` data-light-shell` : ""}>
  ${face}
  <span class="name" title="${displayName}">${displayName}</span>
  ${sub ? html`<span class="cart-sub${sub.variant ? " is-variant" : ""}" title="${sub.full}">${sub.text}</span>` : ""}
  <span class="repo" title="${g.repo}">${g.repo.replace(/^github\.com\//, "")}</span>
  <span class="meta"><span class="cart-category">${t.home.category[g.category ?? g.kind] ?? t.home.category.app}</span>${platform ? html`<span class="cart-platform">${platform}</span>` : ""}${g.version ? html`<span class="cart-version">v${g.version}</span>` : ""}${fame}</span>
</a>`;
}

export const ghostCart = html`<span class="cart ghost-cart" aria-hidden="true"><span class="grip"></span><span class="label"></span></span>`;
