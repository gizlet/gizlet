/**
 * A gizlet's page, gizlet.io/github.com/<owner>/<repo>: a band in the gizlet's own colour with its
 * cartridge going into a handheld, the link to install it and a like button, screenshots, the
 * about page from its repository, comments, its controls, its developer with their links and its
 * details. `gizletSheet` is the same gizlet in short, which Explore and the home page open over
 * themselves (public/static/sheet.js). Everything comes from the Worker and the download host, so
 * the page works the same through a mirror that cannot reach GitHub. design/README.md describes the look.
 */
import { html, raw } from "hono/html";
import type { Comment } from "./community";
import { COMMUNITY, plural } from "./community-i18n";
import { commentsSection, developerCard, developerChip, likeButton } from "./community-ui";
import { gizletDetail, parse, type GizletRow, type summary } from "./db";
import type { Developer, Link } from "./developers";
import { handheld } from "./devices";
import type { Env } from "./env";
import { art, cart, shell } from "./home";
import { localized, MESSAGES, rich, type Locale, type Messages } from "./i18n";
import { renderMarkdown } from "./markdown";
import { icon } from "./icons";
import { AWAITING_APPROVAL } from "./registry";
import { patternClasses, themeClass } from "./theme";
import { artKey } from "./mirror";
import { BUTTONS, type Control } from "./schema";

type Detail = Awaited<ReturnType<typeof gizletDetail>>;

/** What a gizlet's page shows besides the gizlet: who made it and where to follow them, what people say, and their other gizlets. */
export interface Around {
  developer: Developer;
  /** The gizlet's links, then its developer's. */
  links: Link[];
  comments: { comments: Comment[]; next_cursor: string | null };
  /** Other gizlets by the same developer that Explore shows. */
  more: ReturnType<typeof summary>[];
}

const MAX_ABOUT_BYTES = 64 * 1024;

/** The about page in this language, rendered from the mirrored Markdown; null without one. */
async function aboutHtml(env: Env, g: GizletRow, lang: Locale): Promise<string | null> {
  const about = parse<Record<string, string>>(g.about, {});
  const path = localized(about, about.en ?? Object.values(about)[0] ?? null, lang);
  if (!path || !g.latest_tag) return null;
  const obj = await env.BUCKET.get(artKey(g.repo, g.latest_tag, path));
  if (!obj || obj.size > MAX_ABOUT_BYTES) return null;
  return renderMarkdown(await obj.text());
}

const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** A button as the handheld labels it: face buttons by letter, the D-pad as a cross. */
function glyph(b: Control["button"], t: Messages) {
  if (b === "dpad") return html`<span class="key dpad" role="img" aria-label="${t.share.buttons.dpad}">${icon("plus")}</span>`;
  if (b === "start" || b === "select") return html`<span class="key wide">${t.share.buttons[b]}</span>`;
  if (b === "l" || b === "r") return html`<span class="key shoulder">${b.toUpperCase()}</span>`;
  return html`<span class="key face${b === "a" ? " a" : ""}">${b.toUpperCase()}</span>`;
}

/** What to type on a device: the repository address; the launcher's GitHub source fills in github.com/. */
function installBox(d: Detail, t: Messages) {
  const [source, path] = [d.repo.slice(0, d.repo.indexOf("/")), d.repo.slice(d.repo.indexOf("/") + 1)];
  return html`<div class="cmd gz-get">
        <div class="cmd-head"><span>${t.share.installText}</span><button type="button" class="copy-btn" data-copy="${d.repo}" data-done="${t.devices.copied}" hidden>${t.devices.copy}</button></div>
        <pre><code><span class="p">${source}/</span>${path}</code></pre>
      </div>`;
}

/** Listed in the handheld Store, published on the web only and why not listed yet, or kept out of the lists by its developer. */
function status(d: Detail, g: GizletRow, lang: Locale) {
  const c = COMMUNITY[lang].gizlet;
  if (!d.publish) return html`<p class="gz-status"><span class="pill wait">${icon("circle")}${c.optedOut}</span>${c.optedOutText}</p>`;
  if (d.visibility === "listed") return html`<p class="gz-status"><span class="pill ok">${icon("storefront")}${c.pick}</span>${c.pickText}</p>`;
  const why = g.visibility_reason && g.visibility_reason !== AWAITING_APPROVAL ? html` <code>${g.visibility_reason}</code>` : "";
  return html`<p class="gz-status"><span class="pill wait">${icon("circle")}${c.published}</span>${c.publishedText}${why}</p>`;
}

const commentsLink = (lang: Locale, d: Detail, href: string) =>
  html`<a class="gz-comments" href="${href}">${icon("chat-circle")}${plural(lang, COMMUNITY[lang].gizlet.comments, d.comments)}</a>`;

/** `short` is the gizlet's short link id (src/links.ts), if it has one. */
export async function gizletPage(env: Env, g: GizletRow, d: Detail, lang: Locale, short: string | null, around: Around) {
  const t = MESSAGES[lang];
  const s = t.share;
  const c = COMMUNITY[lang];
  const shortShown = short ? `${new URL(env.SITE_ORIGIN).host}/${short}` : null;
  const name = localized(d.names, d.name, lang);
  const description = localized(d.descriptions, d.description, lang);
  const about = await aboutHtml(env, g, lang);
  const installable = d.packages.some((p) => p.url);
  const controls = d.controls.slice().sort((a, b) => BUTTONS.indexOf(a.button) - BUTTONS.indexOf(b.button));
  const updated = new Intl.DateTimeFormat(lang, { dateStyle: "medium" }).format(new Date(d.updated_at));
  const category = t.home.category[d.category ?? d.kind] ?? t.home.category.app;
  const theme = themeClass(d.color) ? ` ${themeClass(d.color)}` : "";
  const screen = d.screenshots[0] ? html`<img class="shot" src="${d.screenshots[0]}" alt="">` : html`<span class="now">${art(d, true)}</span>`;
  const dev = around.developer;

  return html`<section class="band gz-band${theme}${patternClasses(d)}">
  <div class="wrap gz-hero">
    <div class="copy">
      <a class="back" href="/explore">${icon("arrow-left")} ${t.explore.title}</a>
      <p class="kicker">${category}</p>
      <h1 class="display">${name}</h1>
      <p class="gz-by">${developerChip(dev)}</p>
      ${description ? html`<p class="lede">${description}</p>` : ""}
      ${installBox(d, t)}
      ${installable ? "" : html`<p class="gz-wait">${s.checking}</p>`}
      <div class="gz-social">${likeButton(lang, d.repo, name, d.likes, true)}${commentsLink(lang, d, "#comments")}</div>
      <p class="gz-facts">${shortShown ? html`<a class="gz-short" href="/${short}">${shortShown}</a>` : ""}${d.version ? html`<span>${s.version(d.version)}</span>` : ""}${d.license ? html`<span>${d.license}</span>` : ""}<span>${updated}</span></p>
    </div>
    <div class="rig gz-rig">
      <span class="cart rig-cart ${shell(d)}${patternClasses(d)}" aria-hidden="true"><span class="grip"></span><span class="label">${art(d)}</span></span>
      ${handheld(screen, "body-smoke", "big")}
    </div>
  </div>
</section>

<div class="wrap gz-page">
${status(d, g, lang)}

${d.screenshots.length
  ? html`<h2 class="section-title">${s.screenshots}</h2>
<div class="gz-shots">${d.screenshots.map((u) => html`<a href="${u}"><img src="${u}" alt="" width="640" height="480" loading="lazy" decoding="async"></a>`)}</div>`
  : ""}

<div class="gz-body">
  <div class="gz-main">
    <section class="gz-about">
      <h2 class="section-title">${s.about}</h2>
      <div class="prose">${about ? raw(about) : html`<p>${description ?? ""}</p>`}</div>
    </section>
    ${commentsSection(lang, d.repo, name, d.comments, around.comments)}
  </div>
  <aside class="gz-side">
    ${developerCard(lang, dev, around.links, d.private ? null : d.github_url)}
    ${controls.length
      ? html`<section class="gz-card">
      <h3>${s.controls}</h3>
      <ul class="gz-controls">${controls.map((ctl) => html`<li>${glyph(ctl.button, t)}<span>${localized(ctl.actions, ctl.action, lang)}</span></li>`)}</ul>
    </section>`
      : ""}
    <section class="gz-card">
      <h3>${s.details}</h3>
      <dl class="gz-details">
        ${d.version ? html`<div><dt>${s.versionTitle}</dt><dd>${d.version}</dd></div>` : ""}
        <div><dt>${s.updated}</dt><dd>${updated}</dd></div>
        ${d.license ? html`<div><dt>${s.license}</dt><dd>${d.license}</dd></div>` : ""}
        <div><dt>${s.downloads}</dt><dd>${d.downloads}</dd></div>
        ${d.tags.length ? html`<div><dt>${s.tags}</dt><dd class="gz-tags">${d.tags.map((tag) => html`<span>${tag}</span>`)}</dd></div>` : ""}
        <div><dt>${s.source}</dt><dd><a href="${d.github_url}">${d.repo.replace(/^github\.com\//, "")}</a></dd></div>
        ${shortShown ? html`<div><dt>${s.shortLink}</dt><dd><a href="/${short}">${shortShown}</a></dd></div>` : ""}
      </dl>
    </section>
    <section class="gz-card">
      <h3>${s.packages}</h3>
      <ul class="gz-pkgs">${d.packages.map(
        (p) => html`<li>${p.url ? html`<a href="${p.url}">${p.target}</a>` : html`<span>${p.target}</span>`}<small>${s.tier[p.tier] ?? p.tier}${p.size ? ` · ${size(p.size)}` : ""}</small></li>`,
      )}</ul>
      <p class="note">${rich(s.packagesText)}</p>
    </section>
  </aside>
</div>

${around.more.length
  ? html`<section class="gz-more">
  <div class="row-head"><h2>${c.developer.more.replace("{name}", dev.name ?? dev.login)}</h2><a href="/github.com/${dev.login}">${c.developer.seeAll}</a></div>
  <div class="carts">${around.more.map((m) => cart(m, t, lang))}</div>
</section>`
  : ""}
</div>`;
}

/**
 * The gizlet in short, in a sheet over Explore or the home page: what it is, who made it and
 * where to follow them, a like button, how to install it and a few screenshots, with the way to
 * its full page and comments.
 */
export function gizletSheet(env: Env, d: Detail, lang: Locale, around: Pick<Around, "developer" | "links">) {
  const t = MESSAGES[lang];
  const c = COMMUNITY[lang];
  const name = localized(d.names, d.name, lang);
  const description = localized(d.descriptions, d.description, lang);
  const category = t.home.category[d.category ?? d.kind] ?? t.home.category.app;
  const theme = themeClass(d.color) ? ` ${themeClass(d.color)}` : "";
  const dev = around.developer;
  const page = `/${d.repo}`;
  return html`<article class="sheet-body" data-repo="${d.repo}" aria-labelledby="sheet-title">
  <header class="sheet-head gz-band${theme}${patternClasses(d)}">
    ${d.cover_url ? html`<img class="sheet-cover" src="${d.cover_url}" alt="" loading="lazy" decoding="async">` : ""}
    <div class="sheet-id">
      <span class="cart sheet-cart ${shell(d)}${patternClasses(d)}" aria-hidden="true"><span class="label">${art(d)}</span></span>
      <div>
        <p class="kicker">${category}${d.visibility === "listed" ? html` · ${c.gizlet.pick}` : ""}</p>
        <h2 id="sheet-title" class="display">${name}</h2>
        <p class="gz-by">${developerChip(dev)}</p>
      </div>
    </div>
  </header>
  <div class="sheet-main">
    <div class="sheet-social">${likeButton(lang, d.repo, name, d.likes, true)}${commentsLink(lang, d, `${page}?view=page#comments`)}<a class="btn small sheet-open" href="${page}">${c.gizlet.openPage}${icon("arrow-right")}</a></div>
    ${description ? html`<p class="sheet-text">${description}</p>` : ""}
    ${d.screenshots.length ? html`<div class="sheet-shots">${d.screenshots.slice(0, 3).map((u) => html`<img src="${u}" alt="" width="640" height="480" loading="lazy" decoding="async">`)}</div>` : ""}
    ${installBox(d, t)}
    ${developerCard(lang, dev, around.links, d.private ? null : d.github_url)}
  </div>
</article>`;
}
