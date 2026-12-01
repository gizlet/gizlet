// Parts the pages share: icons, the Gizlet mark, the handheld drawn in CSS and the cartridges.
// design/README.md describes the look.
import { html, raw } from "./html.js";
import { localized } from "./text.js";
import { patternClasses, themeClass } from "./theme.js";

/** Where share pages live. */
export const STORE_HOST = "store.gizlet.io";

/** A Phosphor icon from the site's icon fonts (public/static/fonts). */
export const icon = (name) => html`<span class="ph-icon ph-${name}" aria-hidden="true"></span>`;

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
export function handheld(screen, body = "", extra = "") {
  return html`<div class="handheld ${body} ${extra}" aria-hidden="true">
  <div class="screen">${screen}</div>
  <div class="controls"><span class="dpad"></span><span class="abxy"><i></i><i></i><i></i><i></i></span></div>
  <div class="sticks"><i></i><i></i></div>
</div>`;
}

export const bootScreen = html`<span class="boot">${prompt}GIZLET OS</span>`;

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

/** A gizlet's fame as a cartridge shows it: 980, 1.2K, 3.4万. */
const famed = (lang, n) => new Intl.NumberFormat(lang, { notation: "compact", maximumFractionDigits: 1 }).format(n);

/** A gizlet's label art: its icon (or cover, `big`), else a pattern of the shell. */
export function art(g, big = false) {
  const src = big ? (g.cover_url ?? g.icon_url) : (g.icon_url ?? g.cover_url);
  return src ? html`<img class="pic" src="${src}" alt="" loading="lazy" decoding="async">` : html`<span class="pic ${pattern(g.repo)}"></span>`;
}

export function cart(g, t, lang) {
  return html`<a class="cart ${shell(g)}${patternClasses(g)}" href="/${g.repo}">
  <span class="grip" aria-hidden="true"></span>
  <span class="label">${art(g)}</span>
  <span class="name">${nameOf(g, lang)}</span>
  <span class="repo">${g.repo.replace(/^github\.com\//, "")}</span>
  <span class="meta"><span>${t.home.category[g.category ?? g.kind] ?? t.home.category.app}</span>${g.version ? html`<span>v${g.version}</span>` : ""}${g.fame ? html`<span class="fame" title="${t.community.gizlet.fame}">${icon("fire")}${famed(lang, g.fame)}</span>` : ""}</span>
</a>`;
}

export const ghostCart = html`<span class="cart ghost-cart" aria-hidden="true"><span class="grip"></span><span class="label"></span></span>`;
