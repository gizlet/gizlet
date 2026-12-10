// gizlet.io/device/lan: a handheld sends a browser here to open it over Wi-Fi (src/lan.ts). The
// page asks once, then its script (behaviors/lan.js) goes back to the handheld with a ticket.
import { html } from "../html.js";

export const wide = false;

export const title = (d, t) => `${d.state === "ask" ? t.lan.title : d.state === "notYours" ? t.lan.notYoursTitle : t.lan.invalidTitle} · Gizlet`;

export function render(d, { t: all }) {
  const t = all.lan;
  if (d.state === "notYours") {
    return html`<h1>${t.notYoursTitle}</h1>
<p class="lan-problem">${t.notYoursText}</p>
<p class="lan-actions"><button type="button" id="lan-switch">${t.switchAccount}</button></p>`;
  }
  if (d.state !== "ask") return html`<h1>${t.invalidTitle}</h1><p>${t.invalidText}</p>`;
  const h = d.handheld;
  const about = [h.model, h.os_version ? t.os(h.os_version) : null].filter(Boolean).join(" · ");
  return html`<h1>${t.title}</h1>
<div class="lan-handheld">
  <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="2.6"/><rect x="7.4" y="4.4" width="9.2" height="7.2" rx="1"/><path d="M8.6 15.2v3M7.1 16.7h3"/></svg>
  <div><b id="lan-name">${h.name ?? h.host}</b>${about ? html`<span>${about}</span>` : ""}<code>${d.origin}</code></div>
</div>
<p class="note" id="lan-account">${t.as(d.account)}</p>
<form id="lan" method="post">
  <input type="hidden" name="k" value="${d.k}">
  <input type="hidden" name="n" value="${d.n}">
  <input type="hidden" name="r" value="${d.origin}">
  <button type="submit">${t.open}</button>
  <a class="lan-cancel" href="${d.origin}">${t.cancel}</a>
</form>
<p class="note">${t.keep}</p>
<p id="message" role="status"></p>`;
}
