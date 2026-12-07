import { html } from "../html.js";
import { DISCORD_URL, icon } from "../ui.js";

export const title = (_data, t) => `${t.shop.heading} · Gizlet`;

export function render({ regions }, { lang, t }) {
  const s = t.shop;
  const names = new Intl.DisplayNames([lang], { type: "region" });
  const listed = regions.filter(({ shops }) => shops.length);
  return html`<div class="shop-directory">
    <h1>${s.heading}</h1>
    ${listed.length ? listed.map(({ region, shops }) => html`<details class="shop-region">
      <summary>${names.of(region)}</summary>
      <ul>${shops.map(({ name, url }) => html`<li><a href="${url}" target="_blank" rel="noopener noreferrer">${name} ${icon("arrow-square-out")}</a></li>`)}</ul>
    </details>`) : html`<p class="lede">${s.empty}</p>`}
    <section class="acct-card shop-partner">
      <h2>${s.partner}</h2><p>${s.instructions}</p><p class="note">${s.early}</p>
      <div class="btns"><a class="btn" href="${DISCORD_URL}" target="_blank" rel="noopener noreferrer">${icon("discord-logo")}${s.join}</a></div>
    </section>
  </div>`;
}
