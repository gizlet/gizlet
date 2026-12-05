// One supported handheld, gizlet.io/install/<id>: what it is and how to flash Gizlet OS to its card.
// Data: src/site.ts (handheldData, from src/devices.ts).
import { html } from "../html.js";
import { rich } from "../text.js";
import { bootScreen, handheld, icon } from "../ui.js";

export const wide = true;

export const title = (d, t) => `${d.name} · ${t.devices.title} · Gizlet`;

export function render(d, ctx) {
  const t = ctx.t.devices;
  const release = d.release;
  const keys = Object.keys(d.specs);
  return html`<section class="band device-band">
  <div class="wrap device-hero">
    <div class="copy">
      <a class="back" href="/install#handhelds">${icon("arrow-left")} ${t.back}</a>
      <p class="kicker">${d.maker}</p>
      <h1 class="display">${d.name}</h1>
      <p class="lede">${t.detailLede(d.name)}</p>
      <div class="btns"><a class="btn sun" href="/install#desktop">${t.desktopTitle}</a></div>
    </div>
    <div class="device-art">${handheld(bootScreen, d.body, "big")}</div>
  </div>
</section>

<div class="wrap device-page">
<h2 class="section-title">${t.specsTitle}</h2>
<div class="specs-card"><dl class="spec-grid">${keys.map((k) => html`<div><dt>${t.specs[k]}</dt><dd>${d.specs[k]}</dd></div>`)}</dl></div>

<section id="flash" class="flash-guide">
  <h2 class="section-title">${t.flashTitle}</h2>
  ${release ? html`<p>${t.release} <b>${release.tag}</b></p>` : ""}
  <p class="lede">${t.flashLede}</p>
  <ol class="flash-steps">
    ${t.steps.map((step, index) => html`<li><span class="num">${index + 1}</span><div><h3>${step.title}</h3><p>${rich(step.text)}</p></div></li>`)}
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
  ${release ? html`<details class="manual">
    <summary>${icon("caret-down")} ${t.manual}</summary>
    <p>${t.manualText}</p>
    <div class="images"><div class="image"><div><b>${d.name}</b><code>${release.filename}</code></div><a class="btn small" href="${release.image}">${t.download}</a></div></div>
    <p class="note"><a href="${release.checksum}">${t.checksums}</a></p>
  </details>` : html`<p role="status">${t.releaseUnavailable}</p>`}
</section>
</div>`;
}
