/**
 * A gizlet's own colour (gizlet.toml `color`) for its cartridge shell and its page, and its pattern
 * tile. The CSP allows no inline styles, so the colours a page shows come as one stylesheet,
 * /_theme/<version>/<hex>-<hex>.css, whose classes are `theme-<hex>`; it is cached for good, so
 * THEME_VERSION goes up whenever themeCss changes what it writes. Pattern tiles come as
 * /_patterns.css?r=<repo>&r=..., which looks each repository's tile up, so the URLs come from the
 * registry and never from the request. The classes and links are in public/static/app/theme.js,
 * shared with the browser.
 */
import { MAX_THEMES, patternClass } from "../public/static/app/theme.js";

export { MAX_THEMES, THEME_VERSION } from "../public/static/app/theme.js";

export const THEME_FILE = new RegExp(`^([0-9a-f]{6}(?:-[0-9a-f]{6}){0,${MAX_THEMES - 1}})\\.css$`);

/** `--c` colours a cartridge shell; `--g` a gizlet's page; `--g-on` is text that reads on `--c`. */
export function themeCss(hexes: string[]): string {
  return hexes
    .map((hex) => {
      const [r, g, b] = [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
      const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
      const luminance = 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
      return `.theme-${hex} { --c: #${hex}; --g: #${hex}; --g-on: ${luminance > 0.3 ? "#101114" : "#ffffff"}; }\n`;
    })
    .join("");
}

/** `--pattern`: the tile at 2x, so a 512 px tile repeats every 256 CSS pixels and stays sharp. */
export const patternRule = (repo: string, url: string) => `.${patternClass(repo)} { --pattern: image-set(url(${JSON.stringify(url)}) 2x); }\n`;
