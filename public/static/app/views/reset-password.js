// Request a password reset email, or choose a new password from an emailed link (behaviors/reset-password.js).
import { html, raw } from "../html.js";

export const wide = false;

export const title = (d, t) => `${t.resetPassword.title} · Gizlet`;

export function render(d, { t: all }) {
  const t = all.resetPassword;
  const dashAttr = d.dashboardOrigin ? html` data-dashboard-origin="${d.dashboardOrigin}"` : "";
  if (d.hasToken) {
    return html`<h1>${t.title}</h1>
<p class="note">${t.confirmText}</p>
<form id="reset-confirm" class="card" method="post"${dashAttr}>
  <label>${t.newPassword} <input name="password" type="password" autocomplete="new-password" minlength="10" maxlength="128" placeholder="${all.account.passwordHint}" required></label>
  <label>${t.confirmPassword} <input name="confirm" type="password" autocomplete="new-password" minlength="10" maxlength="128" required></label>
  <button type="submit">${t.submit}</button>
  <div class="login-links">
    <a id="back-to-login" class="link" href="/login">${t.backToLogin}</a>
    <a id="reset-retry" class="link" href="/reset-password"${raw(" hidden")}>${t.requestAgain}</a>
  </div>
</form>
<p id="message" role="status"></p>`;
  }
  return html`<h1>${t.title}</h1>
<p class="note">${t.requestText}</p>
<form id="reset-request" class="card" method="post"${dashAttr}>
  <label>${all.login.email} <input name="email" type="email" autocomplete="email" required></label>
  <button type="submit">${t.sendLink}</button>
  <div class="login-links">
    <a id="back-to-login" class="link" href="/login">${t.backToLogin}</a>
  </div>
</form>
<p id="message" role="status">${d.invalidToken ? t.invalidToken : ""}</p>`;
}
