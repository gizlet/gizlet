// One supported handheld, gizlet.io/install/<id>: what it is and how to flash Gizlet OS to its card.
// Data: src/site.ts (handheldData, from src/devices.ts).
import { html, raw } from "../html.js";
import { rich } from "../text.js";
import { bootScreen, handheld, icon } from "../ui.js";

export const wide = true;

export const title = (d, t) => `${d.name} · ${t.devices.title} · Gizlet`;

export function render(d, ctx) {
  const t = ctx.t.devices;
  const release = d.release;
  const keys = Object.keys(d.specs);
  const sh = release && `curl -fsSL ${release.shell} | bash -s -- --board ${d.board} --release ${release.base}`;
  const ps1 = release && `& ([scriptblock]::Create((irm ${release.powershell}))) -Board ${d.board} -Release ${release.base}`;
  const cmd = (label, prompt, line) => html`<div class="cmd">
        <div class="cmd-head"><span>${label}</span><button type="button" class="copy-btn" data-copy="${line}" data-done="${t.copied}" hidden>${t.copy}</button></div>
        <pre><code><span class="p" aria-hidden="true">${prompt}</span>${line}</code></pre>
      </div>`;
  const step = (n, s, extra = "", cls = "") =>
    html`<li${cls ? raw(` class="${cls}"`) : ""}><span class="num">${n}</span><div><h3>${s.title}</h3><p>${rich(s.text)}</p>${extra}</div></li>`;
  return html`<section class="band device-band">
  <div class="wrap device-hero">
    <div class="copy">
      <a class="back" href="/install#handhelds">${icon("arrow-left")} ${t.back}</a>
      <p class="kicker">${d.maker}</p>
      <h1 class="display">${d.name}</h1>
      <p class="lede">${t.detailLede}</p>
      <div class="btns"><a class="btn sun" href="#flash">${t.flash}</a></div>
    </div>
    <div class="device-art">${handheld(bootScreen, d.body, "big")}</div>
  </div>
</section>

<div class="wrap device-page">
<h2 class="section-title">${t.specsTitle}</h2>
<div class="specs-card"><dl class="spec-grid">${keys.map((k) => html`<div><dt>${t.specs[k]}</dt><dd>${d.specs[k]}</dd></div>`)}</dl></div>

<section id="flash" class="flash-guide">
  <h2 class="section-title">${t.flashTitle}</h2>
  ${release && sh && ps1 ? html`
  <p>${t.release} <b>${release.tag}</b></p>
  <p class="lede">${t.flashLede}</p>
  <ol class="flash-steps">
    ${step(1, t.steps[0])}
    ${step(2, t.steps[1], html`<div class="cmds">${cmd(t.macLinux, "$", sh)}${cmd(t.windows, ">", ps1)}</div>`, "run")}
    ${step(3, t.steps[2])}
    ${step(4, t.steps[3])}
  </ol>
  <div class="flash-aside">
    <div>
      <h3>${t.panelsTitle}</h3>
      <ul class="panel-list">${d.panels.map((panel) => html`<li>${t.panels[panel] ?? panel}</li>`)}</ul>
      <p>${rich(t.panelHelp)}</p>
    </div>
    <div>
      <h3>${t.updateTitle}</h3>
      <p>${t.updateText}</p>
    </div>
  </div>
  <details class="manual">
    <summary>${icon("caret-down")} ${t.manual}</summary>
    <p>${t.manualText} ${t.manualPanel}</p>
    <div class="images"><div class="image"><div><b>${t.panels.original}</b><code>${release.filename}</code></div><a class="btn small" href="${release.image}">${t.download}</a></div></div>
    <p class="note"><a href="${release.checksum}">${t.checksums}</a></p>
  </details>
  ` : html`<p role="status">${t.releaseUnavailable}</p>`}
</section>
</div>`;
}
