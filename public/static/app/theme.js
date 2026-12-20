// A gizlet's own colour (gizlet.toml `color`) and pattern tile, as classes. The CSP allows no inline
// styles, so a page links stylesheets of its colours (/_theme/<version>/<hex>-<hex>.css,
// written by src/theme.ts) and patterns (/_patterns.css?r=<repo>&r=...).

/** Bump when src/theme.ts changes what it writes: the stylesheets are cached as immutable. */
export const THEME_VERSION = "2";

/** Most colours one stylesheet carries: a page of Explore, plus room. */
export const MAX_THEMES = 48;

const hexOf = (color) => (color && /^#[0-9a-fA-F]{6}$/.test(color) ? color.slice(1).toLowerCase() : null);

/** The class that gives an element this colour, or null without one. */
export const themeClass = (color) => {
  const h = hexOf(color);
  return h ? `theme-${h}` : null;
};

const pageColors = (gizlets) => [...new Set(gizlets.map((g) => hexOf(g?.color)).filter(Boolean))].sort();
const pagePatterns = (gizlets) => new Map(gizlets.filter((g) => g?.pattern_url).map((g) => [g.repo, g.pattern_url]));

/** Split a page's colours and patterns into requests of at most MAX_THEMES each. */
function sheets(values, href) {
  const urls = [];
  for (let start = 0; start < values.length; start += MAX_THEMES) {
    urls.push(href(values.slice(start, start + MAX_THEMES)));
  }
  return urls;
}

const fnv = (s) => {
  let h = 0x811c9dc5;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
};

/** The class that sets `--pattern` for a repository's tile. */
export const patternClass = (repo) => `pat-${fnv(repo)}`;

/** Classes for an element showing a gizlet's pattern, or "" without one. */
export const patternClasses = (g) => (g.pattern_url ? ` has-pattern ${patternClass(g.repo)}` : "");

/** A page's stylesheets for the gizlets it shows, deduplicated across the carousel and shelves. */
export function gizletStyles(gizlets) {
  return [
    ...sheets(pageColors(gizlets), (hexes) => `/_theme/${THEME_VERSION}/${hexes.join("-")}.css`),
    ...sheets([...pagePatterns(gizlets).keys()].sort(), (repos) => `/_patterns.css?${repos.map((r) => `r=${encodeURIComponent(r)}`).join("&")}`),
  ];
}

function relativeLuminance(hex) {
  const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** The compact cartridge prints small text on solid plastic. Use the higher-contrast ink. */
export function lightShell(color) {
  const hex = hexOf(color);
  return !hex || relativeLuminance(hex) > Math.sqrt(1.05 * 0.05) - 0.05;
}

/** `--c` colours a cartridge shell; `--g` a gizlet's page; `--g-on` is text that reads on `--c`. */
export function themeCss(hexes) {
  return hexes
    .map((hex) => {
      const luminance = relativeLuminance(hex);
      return `.theme-${hex} { --c: #${hex}; --g: #${hex}; --g-on: ${luminance > 0.3 ? "#101114" : "#ffffff"}; }\n`;
    })
    .join("");
}

/** `--pattern`: the tile at 2x, so a 512 px tile repeats every 256 CSS pixels and stays sharp. */
export const patternRule = (repo, url) => `.${patternClass(repo)} { --pattern: image-set(url(${JSON.stringify(url)}) 2x); }\n`;

/**
 * The same rules as the page's stylesheets, written in the browser from the page's data (router.js), so
 * a page changed in place needs no request before it shows in its colours.
 */
export function pageCss(gizlets) {
  return themeCss(pageColors(gizlets)) + Array.from(pagePatterns(gizlets), ([repo, url]) => patternRule(repo, url)).join("");
}
