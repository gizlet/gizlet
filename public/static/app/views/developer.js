// A developer's page, gizlet.io/github.com/<owner>: who they are on GitHub, where to follow them, and
// their gizlets, which open in a sheet (behaviors/sheet.js) like Explore's. Data: src/pages.ts (developerData).
import { avatar, devName, linkList, signInDialog } from "../community.js";
import { html } from "../html.js";
import { fmt, plural } from "../text.js";
import { gizletStyles } from "../theme.js";
import { cart, disambiguationContext, empty, icon } from "../ui.js";

export const wide = true;

export const title = (d) => `${d.developer.name ?? d.developer.login} · Gizlet`;

/** The gizlets the page shows, whose colours and patterns it needs. */
export const shows = (d) => d.gizlets;

export const styles = (d) => gizletStyles(shows(d));

export function render(d, { t, lang }) {
  const c = t.community.developer;
  const dev = d.developer;
  const name = devName(dev);
  const facts = [`@${dev.login}`, dev.kind === "organization" ? c.organization : null, dev.followers !== null ? plural(lang, c.followers, dev.followers) : null].filter(Boolean);
  const disambiguate = disambiguationContext(d.gizlets, lang);
  return html`<section class="band dev-band">
  <div class="wrap dev-hero">
    ${avatar(dev, "l")}
    <div>
      <p class="kicker">${c.title}</p>
      <h1 class="display">${name}</h1>
      <p class="dev-facts">${facts.join(" · ")}${dev.location ? html` · ${icon("map-pin")}${dev.location}` : ""}</p>
      ${dev.bio ? html`<p class="lede">${dev.bio}</p>` : ""}
      <div class="btns"><a class="btn sun" href="${dev.github_url}" rel="noopener" target="_blank">${icon("github-logo")}${c.follow}</a></div>
      ${dev.links.length ? linkList(t, dev.links) : ""}
    </div>
  </div>
</section>
<section class="wrap shelf dev-gizlets">
  <div class="row-head"><h2>${fmt(c.gizlets, { name })}</h2></div>
  ${d.gizlets.length ? html`<div class="carts">${d.gizlets.map((g) => cart(g, t, lang, { disambiguate }))}</div>` : empty(null, c.none)}
</section>
${signInDialog(t)}`;
}
