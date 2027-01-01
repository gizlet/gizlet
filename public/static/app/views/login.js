// Sign in or sign up, with email and password or GitHub (behaviors/login.js).
import { html } from "../html.js";
import { icon } from "../ui.js";

export const wide = false;

export const title = (d, t) => `${t.login.title} · Gizlet`;

export function render(d, { t: all }) {
  const t = all.login;
  return html`<h1>${t.title}</h1>
${d.forDevice ? html`<p class="note" id="login-context">${t.forDevice}</p>` : ""}
<form id="signin" class="card" method="post"${d.dashboardOrigin ? html` data-dashboard-origin="${d.dashboardOrigin}"` : ""}>
  <label>${t.email} <input name="email" type="email" autocomplete="email" required></label>
  <label>${t.password} <input name="password" type="password" autocomplete="current-password" minlength="10" required></label>
  <label class="signup">${t.name} <input name="name" autocomplete="name"></label>
  <button type="submit" data-mode="signin">${t.submit}</button>
  <div class="login-links">
    <button type="button" id="toggle" class="link">${t.toggle}</button>
    <a id="forgot-password" class="link signin-only" href="/reset-password">${t.forgotPassword}</a>
  </div>
</form>
<div class="btns">
  ${d.github ? html`<button type="button" id="github" class="btn">${icon("github-logo")}${t.github}</button>` : ""}
  ${d.x ? html`<button type="button" id="x-login" class="btn">${icon("x-logo")}${t.x}</button>` : ""}
  ${d.discord ? html`<button type="button" id="discord-login" class="btn">${icon("discord-logo")}${t.discord}</button>` : ""}
</div>
<p id="message" role="status"></p>`;
}
