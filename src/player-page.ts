/**
 * The web player, /play/github.com/<owner>/<repo>: its own small document, without the site's header,
 * since it fills the 560×700 window Play online opens (public/static/app/main.js). The case and its
 * buttons are here; public/static/app/player.js brings them to life.
 */
import { html } from "../public/static/app/html.js";
import { staticRoot } from "../public/static/app/layout.js";

export interface PlayerData {
  /** github.com/<owner>/<repo>, lower case. */
  repo: string;
  name: string;
  tag: string;
  entry: string;
  icon_url: string | null;
  color: string | null;
  /** What the game does with each button, from its gizlet.toml, in the page's language. */
  controls: { button: string; action: string }[];
}

interface Strings {
  title: (name: string) => string;
  loading: string;
  keys: string;
  controls: string;
  fullscreen: string;
  page: string;
}

const btn = (name: string, label: string, cls = "") => html`<button type="button" class="${`pad-btn ${cls}`.trim()}" data-button="${name}" aria-label="${label}"><span class="glyph">${label}</span></button>`;

export function playerPage(d: PlayerData, lang: string, t: Strings, version: string): string {
  const root = staticRoot(version);
  const glyph: Record<string, string> = { dpad: "✚", a: "A", b: "B", x: "X", y: "Y", l: "L", r: "R", start: "Start", select: "Select" };
  return `<!doctype html>\n${html`<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex">
<title>${t.title(d.name)}</title>
<link rel="icon" href="${d.icon_url ?? "/static/icon.svg"}">
<link rel="stylesheet" href="${root}/app/player.css">
</head>
<body>
<main class="case" data-repo="${d.repo}" data-tag="${d.tag}" data-entry="${d.entry}" data-color="${d.color && /^#[0-9a-fA-F]{6}$/.test(d.color) ? d.color : ""}">
  <header class="bar">
    <a class="title" href="/${d.repo}" target="_blank" rel="noopener" title="${t.page}">${d.icon_url ? html`<img src="${d.icon_url}" alt="" width="24" height="24">` : ""}<span>${d.name}</span></a>
    <div class="tools">
      <button type="button" id="keys" aria-pressed="false" title="${t.keys}"><span aria-hidden="true">⌨</span><span class="label">${t.keys}</span></button>
      <a href="/controllers" target="_blank" rel="noopener" title="${t.controls}"><span aria-hidden="true">⚙</span><span class="label">${t.controls}</span></a>
      <button type="button" id="fullscreen" title="${t.fullscreen}"><span aria-hidden="true">⛶</span><span class="label">${t.fullscreen}</span></button>
    </div>
  </header>
  <section class="screen">
    <iframe id="game" title="${d.name}" sandbox="allow-scripts allow-pointer-lock" allow="autoplay" tabindex="-1"></iframe>
    <div class="cover" aria-hidden="true"></div>
    <p id="status" role="status">${t.loading}</p>
  </section>
  <div class="pads">
    <div class="grip left">
      <div class="shoulders">${btn("l1", "L1", "shoulder")}${btn("l2", "L2", "shoulder")}</div>
      <div class="dpad">${btn("up", "▲", "up")}${btn("left", "◀", "left")}${btn("right", "▶", "right")}${btn("down", "▼", "down")}</div>
      ${btn("select", "Select", "system")}
    </div>
    <div class="grip right">
      <div class="shoulders">${btn("r2", "R2", "shoulder")}${btn("r1", "R1", "shoulder")}</div>
      <div class="face">${btn("x", "X", "x")}${btn("y", "Y", "y")}${btn("a", "A", "a")}${btn("b", "B", "b")}</div>
      ${btn("start", "Start", "system")}
    </div>
  </div>
  ${d.controls.length ? html`<ul class="legend">${d.controls.map((c) => html`<li><b>${glyph[c.button] ?? c.button}</b>${c.action}</li>`)}</ul>` : ""}
</main>
<script type="module" src="${root}/app/player.js"></script>
</body>
</html>`.toString()}`;
}
