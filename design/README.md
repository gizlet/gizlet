# Design

`cartridge.html` was the first direction (warm paper, signal orange, heavy grotesk, gizlets as cartridges). The site keeps the cartridges but moved to cool grey, cobalt and sun yellow, with handhelds drawn in CSS (`public/static/site.css`). English and Chinese pages use Schibsted Grotesk for Latin text, self-hosted in `public/static/fonts/` (SIL OFL). Chinese pages fall back to locale-specific system fonts for Chinese text. Japanese pages use system fonts for both Japanese and Latin text. Fame cards (`public/static/app/fame-card.js`) add Playfair Display Italic 800 for their numbers and Comfortaa 700, a single-line rounded face like the `g_` mark, for handles, also self-hosted under the SIL OFL.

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

Pages are built from shared parts, never restyled one page at a time. The parts are template helpers in `public/static/app/ui.js`, their styles in `site.css`, and, for the parts that need one, a script in `public/static/app/`. `components.js` attaches those scripts to every matching element on the page, whether a view rendered it, it opened in a sheet or a page script added it later. Pages never call the scripts themselves, and every part works without its script. A page only sets a part's size or width. A new look is a variant of the part, named in `site.css` beside it.

| Part | Render with | Script | Variants |
| --- | --- | --- | --- |
| Drop-down | `dropdown(name, options, { label, id, selected })` | `picker.js`: every single-choice `<select>` (`data-native` keeps the system menu) | Flush inside an `.addr` bar |
| Menu | `.menu` of `.menu-item`s in a `<details class="menu-host">` (the language menu) | `menu.js`: closes on Escape and outside it | The drop-downs' lists are menus too |
| Tabs | `tablist(label, items, { variant, selected })` | `tabs.js`: arrow keys (`↑`/`↓` when vertical), Home and End; one tab in the tab order; shows the tab's panel. A page cancels `tabselect` to load first, then calls `selectTab` | `folder` (below a band), `segmented` (a field's views), `underline` (above a collection), `rail` (grouped sidebar, folder strip when narrow) |
| Cartridge | `cart(g, t, lang, { cover })` | `behaviors/sheet.js` opens the details. The link opens the full page without scripts. | The default uses a square label. The home shelf uses `cover: true` for a 16:9 label with the name and Fame on one line below it. A missing cover falls back to the centered icon or a pattern. |
| Settings group | `setGroup(title, opts, rows)`, `setRow(opts)`, `setFold(opts, body)`, `setFoot(text)` | None (`<details>` folds work without scripts) | `tone: "danger"` (no heading, red border); icon tiles `.ink`, `.sun`, `.soft`, `.grey`, `.danger`; `.off` for unavailable rows |
| Link group | `navLink(href, content, current)` in a `.navlist` | `behaviors/explore-tags.js` turns the tag list into a 3D wheel: the list scrolls as usual, a pinned layer shows the links on a drum with perspective, and clicks a notch (`notch` in `sfx.js`) as each link turns past the middle. Pressing a tag turns the wheel to it, and the page it opens turns on from there instead of jumping; focus turns a link to the middle too. On desktop the page reserves space for the wheel until it is ready. Reduced motion or no script keeps a flat list. Up to 720 px the category links stay in a 48 px sticky strip and a filter panel groups tags, platforms and Store picks. Without scripts it opens as a disclosure with ordinary links | `.chips` for rounded filters, `.tag-list` for a column of text links |
| Pill | `pill(kind, text, glyph)` | None | `ok`, `wait`, `warn` |
| Count | `count(n, shown)` | None | Inside tabs and link groups |
| Empty state | `empty(picture, text, { action })` | None | None |
| Field | `input`, `textarea` | None | `input.small`, `textarea.soft`, `.addr` (a bar with an icon or prefix, and a button), `.addr.field` |
| Copy button | `copyButton(text, label, done)` | `copy.js`: copies, says so, shows the button (hidden without scripts) | None |
| Button | `<button>`, or `.btn` for a link | None | `.secondary`, `.small`, `.link`, `.danger` (including `.secondary.danger`, `.link.danger`); `.btn.sun`, `.cobalt`, `.ghost`, `.small`, `.discord` |
| Dialog opener | `.dialog-opener` with `data-dialog` (a `<dialog>`'s id); a link opener keeps its address for when the script is missing | `dialog.js`: opens the dialog, closing the one it is in | None |
| Community links | `DISCORD_URL`, `QQ_GROUP` and `GITHUB_URL` from `ui.js`; `socialNetworks`, `#fame-dialog` and social dialogs in `layout.js` | Dialog opener | The header groups navigation and language, seven compact icon buttons (Gizlet Fame first, then Discord, QQ, X, GitHub, YouTube and TikTok), and Account. This is the only social icon row; the footer and home community section do not repeat personal author links. The flame icon opens the Gizlet user Fame leaderboard; each network icon opens a localized platform introduction (Discord and QQ include joining instructions; YouTube and TikTok show coming soon). From 721 to 1100 px, navigation and language share a second row. At 720 px and below, a 56 px header shows the mark, current section, account and a menu. The menu contains the same links, language selector, shop and social row in a native popover. |
| Contributor list | `.contributor-list` inside the Gizlet Fame, X, GitHub and Discord dialogs | `contributors.js`: fetches `/api/v1/fame/leaderboard` (Gizlet) or `/api/v1/social/contributors/{platform}` on opening, retries errors, cancels on closing | Single-line rows with rank, profile link, optional gizlet count, Fame and flame; no section headings. Two small buttons rank by this season's Fame (the default) or every season's. The Gizlet Fame board ranks all Gizlet accounts with a public handle and positive Fame, shows each account's season tier dot in season scope, opens `/@<handle>` directly with no external-link icon, and has no official entry 0. The social boards add an external-link icon, keep official entry 0 first with no statistics, and include only verified linked accounts on X and Discord. A small link opens the Fame guide. Known official links remain available if loading fails. |

Before a `<select>`'s script runs, it already looks like the button that replaces it.

Buttons and links that pair an icon with a label use colour or background changes on hover. The keyboard focus outline remains visible.

## What the site leaves out

Generated sites share a set of visual defaults, and several together make a page read as a template ([avoid-ai-design](https://github.com/funboy322/avoid-ai-design), [Tells of a Slop UI](https://news.ycombinator.com/item?id=49867038)). The cartridge direction sits close to the "tasteful" set (cream and orange, heavy shadows), so the cartridges are the one loud element and the rest stays plain:

- **Type**: sentence case as written; all caps and monospace only on cartridge labels (and code). No pill or rotated stamps, no single coloured word in a headline.
- **Surface**: flat paper, no dot or grid backgrounds. Hard offset shadows, tilt and hover lift only on cartridges. One radius (8px) for everything else.
- **Layout**: no rows of cards with 01/02/03 numbering; steps are rows with the title beside the text.
