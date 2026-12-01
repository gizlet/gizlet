# Design

`cartridge.html` was the first direction (warm paper, signal orange, heavy grotesk, gizlets as cartridges). The site keeps the cartridges but moved to cool grey, cobalt and sun yellow, with handhelds drawn in CSS (`public/static/site.css`). English and Chinese pages use Schibsted Grotesk for Latin text, self-hosted in `public/static/fonts/` (SIL OFL). Chinese pages fall back to locale-specific system fonts for Chinese text. Japanese pages use system fonts for both Japanese and Latin text.

## Icon

Navigation, actions, platform symbols and status indicators use the Fill weight of Phosphor Icons. The language menu’s selection mark uses the Regular Check. Close and clear buttons draw their X in CSS (`.x-mark`). Use `icon(name)` from `src/icons.ts` for a decorative glyph beside a text label. The site hosts the icon fonts and MIT license in `public/static/fonts/`. For new font subsets, use `src/fill/Phosphor-Fill.ttf` or `src/regular/Phosphor.ttf` from `@phosphor-icons/web` 2.1.2 with the codepoints in the `.ph-*::before` rules in `site.css`. Browsers cache fonts for one year without revalidation. When adding or updating a font, include the first 12 hexadecimal characters of its SHA-256 in the filename and update both `site.css` and the preload in `src/site.ts`.

A cobalt (`#2b45ff`) handheld, tilted like the cartridges, whose dark (`#101114`) screen shows a sun yellow (`#ffd23a`) g and a white cursor, as at a shell prompt: a pocket Linux computer. It is all colour, so it holds on white, the site's grey and dark tabs without a dark-mode variant. Where a background is required, it is white.

On the site the mark is inline (`src/mark.ts`), so the cursor can blink: in the header when the logo is hovered, and always on the boot screen of the handhelds drawn in CSS, which show only the g and cursor. Neither moves under `prefers-reduced-motion`.

| File | Use |
| --- | --- |
| `icon/mark.svg` | The mark, transparent (the workflow templates in gizlet/.github use it) |
| `icon/on-white.svg`, `icon/avatar.png` | On white, 1024 px: the GitHub organization avatar |
| `public/static/icon.svg` | Favicon, the same drawing as `icon/mark.svg` |
| `public/static/favicon.ico` | 16, 32 and 48 px PNGs of `icon.svg` |
| `public/static/apple-touch-icon.png` | `on-white.svg` at 180 px |

`src/mark.ts` repeats the drawing; change it together with the SVG files. PNGs are rendered from the SVGs in headless Chromium.

## Components

Pages are built from shared parts, never restyled one page at a time. The parts are template helpers in `public/static/app/ui.js` and their styles in `site.css`:

- **Drop-downs**: render them with `dropdown(name, options, { label, id, selected })`. The router gives every single-choice `<select>` the site's own menu (`picker.js`), including any rendered by a view, opened in a sheet or added by a page script. Pages don't call `picker` themselves. Use `data-native` to keep the system menu. Until the script runs, a `<select>` looks like the button that replaces it. A page only sets a drop-down's width.
- **Fields**: `input` and `textarea` share one rule for border, radius and focus. A page only sets their size.
- **Buttons**: `<button>` for actions, with `.secondary`, `.small` and `.link`. `.btn` (with `.sun`, `.cobalt`, `.ghost`, `.small`) is for links that look like buttons.

## What the site leaves out

Generated sites share a set of visual defaults, and several together make a page read as a template ([avoid-ai-design](https://github.com/funboy322/avoid-ai-design), [Tells of a Slop UI](https://news.ycombinator.com/item?id=49867038)). The cartridge direction sits close to the "tasteful" set (cream and orange, heavy shadows), so the cartridges are the one loud element and the rest stays plain:

- **Type**: sentence case as written; all caps and monospace only on cartridge labels (and code). No pill or rotated stamps, no single coloured word in a headline.
- **Surface**: flat paper, no dot or grid backgrounds. Hard offset shadows, tilt and hover lift only on cartridges. One radius (8px) for everything else.
- **Layout**: no rows of cards with 01/02/03 numbering; steps are rows with the title beside the text.
