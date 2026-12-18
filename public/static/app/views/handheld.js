// A supported handheld's guide, gizlet.io/install/<id>: the four steps of flashing Gizlet OS to its
// card, each at its own #step-N. behaviors/flash-steps.js shows one at a time; without it they follow
// one another. Steps 1, 3 and 4 carry what is this handheld's own: the screens it drives and those it
// does not, its image and the handhelds sharing it, its card slot and its notes (the strings'
// `devices.guides.<id>`). Data: src/site.ts (handheldData, from src/devices.ts).
import { html } from "../html.js";
import { rich } from "../text.js";
import { bootScreen, desktopDownloads, flashSteps, handheld, icon } from "../ui.js";

export const wide = true;

export const title = (d, t) => `${d.name} · ${t.devices.title} · Gizlet`;

const NO_GUIDE = { unsupported: [], notes: [] };

export function render(d, ctx) {
  const t = ctx.t.devices;
  const g = t.guide;
  const dt = t.deckUI;
  const own = t.guides[d.id] ?? NO_GUIDE;
  const release = d.release;
  const downloads = d.downloads?.length ? d.downloads : (release ? [{ id: d.deck ?? "rk3326", release }] : []);
  const names = (list) => new Intl.ListFormat(ctx.lang, { type: "conjunction" }).format(list);
  const sharedText = d.sharesImage.length
    ? (d.selectMode === "manual" ? g.sharedManual(names(d.sharesImage)) : g.sharedWith(names(d.sharesImage)))
    : "";

  const step = (n, heading, lede, body) => html`<li id="step-${n}" class="flow-step">
    <h2 class="section-title"><span class="num">${n}</span>${heading}</h2>
    <p class="lede">${lede}</p>
    ${body}
    <nav class="flow-nav" aria-label="${t.flowLabel}">
      ${n > 1
        ? html`<a class="flow-back" href="#step-${n - 1}">${icon("arrow-left")} ${g.previous}</a>`
        : html`<a class="flow-back" href="/install">${icon("arrow-left")} ${t.back}</a>`}
      ${n < 4 ? html`<a class="btn cobalt" href="#step-${n + 1}">${g.next(t.flow[n].name)} ${icon("arrow-right")}</a>` : ""}
    </nav>
  </li>`;

  const confirm = html`<div class="confirm">
    <div class="specs-card">
      <dl class="spec-grid">${Object.keys(d.specs).map((k) => html`<div><dt>${t.specs[k]}</dt><dd>${d.specs[k]}</dd></div>`)}</dl>
      ${d.wiki || d.space ? html`<p class="spec-links">
        ${d.wiki ? html`<a href="https://handhelds.wiki/${d.wiki}">Handhelds Wiki</a>` : ""}
        ${d.space ? html`<a href="https://handhelds.space/handhelds/${d.space}">Handhelds Space</a>` : ""}
      </p>` : ""}
    </div>
    <ul class="fit-list">
      ${d.panels.map((panel) => html`<li class="fits">${icon("check")}<span><b>${g.fits}</b>${t.panels[panel] ?? panel}</span></li>`)}
      ${own.unsupported.map((text) => html`<li class="unfit">${icon("warning")}<span><b>${g.unfit}</b>${text}</span></li>`)}
    </ul>
  </div>`;

  const card = html`<ol class="card-steps">
      <li><p>${g.backup(d.name, d.slot)}</p></li>
      <li><div>
        <p>${rich(g.download)}</p>
        <div class="image-pick">
          <b>${g.imageName(d.image)}</b>
          ${release ? html`<span>${t.release} <b>${release.tag}</b></span>` : html`<span role="status">${t.releaseUnavailable}</span>`}
          ${sharedText ? html`<span>${sharedText}</span>` : ""}
          ${d.selectMode === "manual" ? html`<span>${d.deck === "h700" ? g.selectBoard(d.name) : g.selectBoardPlain(d.name)}</span>` : ""}
        </div>
      </div></li>
      <li><p>${rich(g.write)}</p></li>
      <li><p>${g.verify}</p></li>
    </ol>
    <div class="flash-aside">
      <div>
        <h3>${t.updateTitle}</h3>
        <p>${t.updateText}</p>
      </div>
    </div>
    ${downloads.length ? html`<details class="manual">
      <summary>${icon("caret-down")} ${t.manual}</summary>
      <p>${downloads.length > 1 ? g.manualVariants : t.manualText}</p>
      <div class="images">
        ${downloads.map((item) => html`<div class="image">
          <div>
            <b>${downloads.length > 1 ? `${d.name} · ${dt.variants[item.id] ?? item.id}` : d.name}</b>
            <code>${item.release.filename}</code>
          </div>
          <div class="image-links">
            <a class="btn small" href="${item.release.image}">${t.download}</a>
            ${downloads.length > 1 ? html`<a class="btn small" href="${item.release.checksum}">SHA256</a>` : ""}
          </div>
        </div>`)}
      </div>
      ${downloads.length === 1 ? html`<p class="note"><a href="${downloads[0].release.checksum}">${t.checksums}</a></p>` : ""}
    </details>` : ""}`;

  const boot = html`<div class="boot-card">
      <div class="boot-art">${handheld(bootScreen, d.body, "", d.form, d.rgb)}</div>
      <div class="boot-txt">
        <p>${g.insert(d.slot)}</p>
        ${own.notes.length ? html`<dl class="boot-notes">${own.notes.map((note) => html`<div><dt>${note.title}</dt><dd>${note.text}</dd></div>`)}</dl>` : ""}
      </div>
    </div>
    <div class="flow-done">
      <p><b>${g.doneTitle}</b> ${g.doneText}</p>
      <a class="btn sun" href="/explore">${g.doneLink} ${icon("arrow-right")}</a>
    </div>`;

  return html`<section class="band device-band">
  <div class="wrap device-hero">
    <div class="copy">
      <a class="back" href="/install">${icon("arrow-left")} ${t.back}</a>
      <p class="kicker">${d.maker}</p>
      <h1 class="display${d.name.length > 5 ? " long-name" : ""}">${d.name}</h1>
      <p class="lede">${t.detailLede(d.name)}</p>
    </div>
    <div class="device-art">${handheld(bootScreen, d.body, "big", d.form, d.rgb)}</div>
  </div>
  <div class="wrap flow-bar">${flashSteps(t, d.name)}</div>
</section>

<div class="wrap device-page">
<ol class="flash-flow">
  ${step(1, g.confirmTitle(d.name), g.confirmText, confirm)}
  ${step(2, g.desktopTitle, g.desktopText, desktopDownloads(t, { yours: g.yours, mac: g.macHow, win: g.winHow }))}
  ${step(3, g.cardTitle, g.cardText, card)}
  ${step(4, g.bootTitle, g.bootText, boot)}
</ol>
</div>`;
}
