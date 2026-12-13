// /controllers: which keys are each Gizlet button in games on the web (behaviors/controllers.js
// fills it in and saves it to the account, or to this browser when signed out).
import { html, raw } from "../html.js";

export const wide = false;

export const title = (_d, t) => `${t.player.settingsTitle} · Gizlet`;

export function render(_d, { t }) {
  const p = t.player;
  return html`<div class="ctl-page">
<div class="acct-head"><h1>${p.settingsTitle}</h1><p>${p.settingsLede}</p><p class="note" id="ctl-where" aria-live="polite"></p></div>
<section class="acct-card ctl-test">
  <h2>${p.test}</h2>
  <p class="note">${p.testText}</p>
  <div class="ctl-lights" id="ctl-lights"></div>
</section>
<section class="acct-card">
  <h2>${p.keyboard}</h2>
  <div class="ctl-keys" id="ctl-keys"></div>
</section>
<section class="acct-card">
  <h2>${p.controller}</h2>
  <label class="ctl-swap"><input type="checkbox" id="ctl-swap"><span>${p.swap}</span></label>
  <div class="ctl-dead" id="ctl-dead"></div>
</section>
<script type="application/json" id="player-i18n">${raw(JSON.stringify({ ...p, title: undefined, reserved: p.reserved("{key}"), remove: p.remove("{key}") }).replace(/</g, "\\u003c"))}</script>
<p class="ctl-actions"><button type="button" class="btn" id="ctl-restore">${p.restore}</button> <span id="ctl-status" class="note" role="status"></span></p>
</div>`;
}
