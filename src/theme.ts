/**
 * A gizlet's own colour (gizlet.toml `color`) for its cartridge shell and its page, and its pattern
 * tile. The CSP allows no inline styles, so colours come in batches of up to MAX_THEMES per stylesheet,
 * /_theme/<version>/<hex>-<hex>.css, whose classes are `theme-<hex>`; it is cached for good, so
 * THEME_VERSION goes up whenever themeCss changes what it writes. Pattern tiles come as
 * /_patterns.css?r=<repo>&r=..., which looks each repository's tile up, so the URLs come from the
 * registry and never from the request. The classes and links are in public/static/app/theme.js,
 * shared with the browser.
 */
import { MAX_THEMES, patternRule as rule, themeCss as css } from "../public/static/app/theme.js";

export { MAX_THEMES, THEME_VERSION } from "../public/static/app/theme.js";

export const THEME_FILE = new RegExp(`^([0-9a-f]{6}(?:-[0-9a-f]{6}){0,${MAX_THEMES - 1}})\\.css$`);

/** `--c` colours a cartridge shell; `--g` a gizlet's page; `--g-on` is text that reads on `--c` (written in public/static/app/theme.js, which the browser uses too). */
export const themeCss = (hexes: string[]): string => css(hexes);

/** `--pattern`: the tile at 2x, so a 512 px tile repeats every 256 CSS pixels and stays sharp. */
export const patternRule = (repo: string, url: string): string => rule(repo, url);
