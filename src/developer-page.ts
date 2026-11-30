/**
 * A developer's page, gizlet.io/github.com/<owner>: who they are on GitHub, where to follow them,
 * and their gizlets, which open in a sheet (sheet.js) like Explore's.
 */
import { html } from "hono/html";
import { COMMUNITY, fill, plural } from "./community-i18n";
import { avatar, devName, linkList } from "./community-ui";
import type { summary } from "./db";
import type { Developer } from "./developers";
import { cart } from "./home";
import { MESSAGES, type Locale } from "./i18n";
import { icon } from "./icons";
import { patternLink, themeLink } from "./theme";

export function developerPage(lang: Locale, d: Developer, gizlets: ReturnType<typeof summary>[]) {
  const t = MESSAGES[lang];
  const c = COMMUNITY[lang].developer;
  const name = devName(d);
  const facts = [`@${d.login}`, d.kind === "organization" ? c.organization : null, d.followers !== null ? plural(lang, c.followers, d.followers) : null].filter(Boolean);
  return html`${themeLink(gizlets.map((g) => g.color))}${patternLink(gizlets)}<section class="band dev-band">
  <div class="wrap dev-hero">
    ${avatar(d, "l")}
    <div>
      <p class="kicker">${c.title}</p>
      <h1 class="display">${name}</h1>
      <p class="dev-facts">${facts.join(" · ")}${d.location ? html` · ${icon("map-pin")}${d.location}` : ""}</p>
      ${d.bio ? html`<p class="lede">${d.bio}</p>` : ""}
      <div class="btns"><a class="btn sun" href="${d.github_url}" rel="noopener" target="_blank">${icon("github-logo")}${c.follow}</a></div>
      ${d.links.length ? linkList(lang, d.links) : ""}
    </div>
  </div>
</section>
<section class="wrap shelf dev-gizlets">
  <div class="row-head"><h2>${fill(c.gizlets, { name })}</h2></div>
  ${gizlets.length ? html`<div class="carts">${gizlets.map((g) => cart(g, t, lang))}</div>` : html`<p class="empty">${c.none}</p>`}
</section>`;
}
