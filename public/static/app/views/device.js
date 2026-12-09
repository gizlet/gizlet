// gizlet.io/device: approve the code a console shows (behaviors/device.js).
import { html } from "../html.js";

export const wide = false;

export const title = (d, t) => `${t.device.title} · Gizlet`;

export function render(d, { t: all }) {
  const t = all.device;
  return html`<h1>${t.title}</h1>
<p>${t.text}</p>
${d.account ? html`<p class="note" id="device-account">${t.as(d.account)}</p>` : ""}
<p class="note device-about" id="device-about" hidden></p>
<form id="device" class="card" method="post">
  <label>${t.code} <input name="user_code" value="${d.userCode}" autocomplete="off" autocapitalize="characters" spellcheck="false" required></label>
  <button type="submit" name="action" value="approve">${t.allow}</button>
  <button type="submit" name="action" value="deny" class="secondary">${t.deny}</button>
</form>
<p id="message" role="status"></p>`;
}
