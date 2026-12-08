// gizlet.io/publish: the publish console for hosted gizlets (src/hosted.ts, docs/hosted-publish.md).
// The page is a frame; behaviors/publish.js fills it from the API, signed in, and does the uploads.
import { html } from "../html.js";
import { icon } from "../ui.js";

export const wide = true;

export const title = (d, t) => `${t.js.publish.title} · Gizlet`;

export function render(d, { t: all }) {
  const t = all.js.publish;
  return html`<div class="pub" id="publish" data-site="${d.site}">
  <div class="pub-head">
    <div>
      <p class="kicker">${t.kicker}</p>
      <h1 class="display pub-title">${t.title}</h1>
      <p class="lede">${t.lede}</p>
    </div>
  </div>
  <p class="pub-state" id="pub-state" role="status">${t.loading}</p>
  <section class="pub-body" id="pub-body" hidden>
    <header class="pub-gizlet">
      <div class="pub-icon" id="pub-icon" aria-hidden="true"></div>
      <div class="pub-name">
        <label class="visually-hidden" for="pub-switch">${t.switchLabel}</label>
        <select id="pub-switch"></select>
        <code id="pub-key"></code>
      </div>
      <span class="pill" id="pub-visibility"></span>
      <span class="pub-links"><a class="btn small" id="pub-open" href="#">${icon("arrow-square-out")}${t.openPage}</a></span>
    </header>
    <div class="tabs pub-tabs" role="tablist" aria-label="${t.tabsLabel}">
      <button type="button" role="tab" aria-selected="true" data-tab="builds">${t.tabs.builds}</button>
      <button type="button" role="tab" aria-selected="false" data-tab="github">${t.tabs.github}<span class="pub-dot" id="pub-bound" hidden></span></button>
      <button type="button" role="tab" aria-selected="false" data-tab="settings">${t.tabs.settings}</button>
    </div>
    <div class="pub-panel" data-panel="builds"></div>
    <div class="pub-panel" data-panel="github" hidden></div>
    <div class="pub-panel" data-panel="settings" hidden></div>
  </section>
  <dialog class="modal pub-dialog" id="pub-dialog"></dialog>
  <input type="file" id="pub-folder" webkitdirectory multiple hidden>
</div>`;
}
