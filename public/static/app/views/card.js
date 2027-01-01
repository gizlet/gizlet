// A person's page, gizlet.io/@<handle>: their season's Fame card, which turns over and catches the light
// as it is moved (behaviors/card.js), its PNGs, the seasons before, their gizlets and what they did
// lately. `capture` is the bare page Cloudflare Browser Run photographs for the PNGs (card-capture.js).
// Data: src/site.ts (cardPageData).
import { html, raw } from "../html.js";
import { day, fmt, plural } from "../text.js";
import { gizletStyles } from "../theme.js";
import { cart, copyButton, disambiguationContext, empty, icon, pageOf, pill } from "../ui.js";
import { platformLabel, socialActionTarget, socialIcon, socialQrAttrs } from "../social-platforms.js";

export const wide = true;

export const title = (d) => `@${d.card.handle} · Gizlet`;

const number = (lang, n) => new Intl.NumberFormat(lang).format(n);

export const description = (d, t) => fmt(t.card.description, { handle: d.card.handle, fame: number("en", d.card.fame), tier: t.card.tiers[d.card.tier.key], season: d.card.season });

/** Link previews show the card: its PNG for previews, by version, so a new one shows when it changes. */
export const meta = (d) => html`<meta property="og:type" content="profile">
<meta property="og:title" content="@${d.card.handle} · Gizlet">
<meta property="og:url" content="${d.card.page_url}">
<meta property="og:image" content="${d.card.png.og}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${d.card.png.og}">
`;

/** The gizlets the page shows, whose colours and patterns it needs. */
export const shows = (d) => d.works;

export const styles = (d) => gizletStyles(shows(d));

const json = (id, value) => raw(`<script type="application/json" id="${id}">${JSON.stringify(value).replace(/</g, "\\u003c")}</script>`);

const face = (side) => html`<span class="card-face card-${side}"><canvas class="print"></canvas><canvas class="foil"></canvas><span class="glint"></span></span>`;

/** A link to the card in another season, or the season shown. */
const seasonLink = (d, t, n) =>
  n === d.card.season
    ? html`<span aria-current="page">${fmt(t.card.season, { n })}</span>`
    : html`<a href="/@${d.card.handle}${n === d.seasons[d.seasons.length - 1] ? "" : `?season=${n}`}">${fmt(t.card.season, { n })}</a>`;

function activityItem(t, lang, a) {
  const what = fmt(t.card.activity[a.action] ?? a.action, { name: a.name ?? a.repo.replace(/^github\.com\//, "") });
  return html`<li><a href="${pageOf(a.repo)}">${what}</a>${a.points ? html`<span class="card-points">+${number(lang, a.points)}</span>` : ""}<time datetime="${a.at}">${day(lang, a.at)}</time></li>`;
}

export function render(d, { t, lang }) {
  const c = t.card;
  const card = d.card;
  const tier = c.tiers[card.tier.key];
  const png = (side) => card.png[side];
  const disambiguate = disambiguationContext(d.works, lang);
  return html`<section class="band card-band tier-${card.tier.key}">
  <div class="wrap card-hero">
    <div class="card-bench" data-side="${d.side}">
      <div class="card-scene">
        <span class="card-shadow"></span>
        <button type="button" class="fame-card" aria-label="${fmt(c.label, { handle: card.handle, tier, fame: number(lang, card.fame), season: card.season })}">
          <span class="card-turn">${face("front")}${face("back")}</span>
        </button>
      </div>
      <noscript><img class="card-still" src="${png(d.side)}" alt="${fmt(c.label, { handle: card.handle, tier, fame: number(lang, card.fame), season: card.season })}" width="2000" height="1262"></noscript>
      <p class="card-hint">${c.hint}</p>
    </div>
    <div class="card-copy">
      <p class="kicker">${fmt(c.kicker, { season: card.season })}</p>
      <h1 class="display">@${card.handle}</h1>
      <p class="card-facts">${card.verified ? pill("ok", c.verified, "seal-check") : ""}<span class="card-tier">${tier}</span><span>${plural(lang, c.fame, card.fame)}</span></p>
      ${card.socials?.length
        ? html`<ul class="card-socials">${card.socials.map((s) => {
            if (s.platform === "qq") {
              const titleText = fmt(t.social.qqAddFriendTitle, { qq: s.handle });
              const qr = socialQrAttrs(t, "qq", s.mention, { href: s.url, isSearch: false });
              return html`<li class="card-social-group card-social-qq"><a class="card-social-pill card-social-qq" href="${s.url}" target="_blank" rel="noopener noreferrer" title="${titleText}"${qr}>${socialIcon("qq")}<span>${s.mention}</span><span class="card-social-act">${t.social.qqAddFriend}</span></a>${copyButton(s.handle, t.social.copy, t.social.copied)}</li>`;
            }
            const target = socialActionTarget(s.platform, s.handle, s.url);
            const network = platformLabel(t, s.platform);
            if (!target.href) {
              return html`<li class="card-social-group"><span class="card-social-pill card-social-static card-social-${s.platform}" title="${network}">${socialIcon(s.platform)}<span>${s.mention}</span></span>${copyButton(s.handle, t.social.copy, t.social.copied)}</li>`;
            }
            const qr = socialQrAttrs(t, s.platform, s.mention, target);
            if (target.isSearch) {
              const searchTitle = fmt(t.social.searchOn, { name: s.handle, network });
              return html`<li class="card-social-group"><a class="card-social-pill card-social-${s.platform}" href="${target.href}" target="_blank" rel="noopener noreferrer" title="${searchTitle}"${qr}>${socialIcon(s.platform)}<span>${s.mention}</span></a>${copyButton(s.handle, t.social.copy, t.social.copied)}</li>`;
            }
            return html`<li><a class="card-social-pill card-social-${s.platform}" href="${target.href}" target="_blank" rel="noopener noreferrer" title="${network}"${qr}>${socialIcon(s.platform)}<span>${s.mention}</span></a></li>`;
          })}</ul>`
        : ""}
      ${card.next ? html`<p class="note">${fmt(c.next, { n: number(lang, card.next.minimum - card.fame), tier: c.tiers[card.next.key] })}</p>` : html`<p class="note">${c.top}</p>`}
      <div class="btns card-actions">
        <button type="button" class="btn sun card-flip">${c.flip}</button>
        <a class="btn" href="${png("front")}" download="gizlet-${card.handle}-s${card.season}-front.png">${icon("image")}${c.downloadFront}</a>
        <a class="btn" href="${png("back")}" download="gizlet-${card.handle}-s${card.season}-back.png">${icon("image")}${c.downloadBack}</a>
      </div>
      ${d.seasons.length > 1 ? html`<nav class="card-seasons" aria-label="${c.seasons}">${d.seasons.map((n) => seasonLink(d, t, n))}</nav>` : ""}
      <p class="note"><a href="/blog/earn-fame">${c.guide}</a></p>
    </div>
  </div>
</section>
<div class="wrap card-page">
  <section class="card-works">
    <div class="row-head"><h2>${fmt(c.works, { handle: card.handle })}</h2>${card.github_login && d.works.length ? html`<a href="/github.com/${card.github_login}">${c.allWorks}</a>` : ""}</div>
    ${d.works.length ? html`<div class="carts">${d.works.map((g) => cart(g, t, lang, { disambiguate }))}</div>` : empty("game-controller", c.noWorks)}
  </section>
  <section class="card-activity">
    <div class="row-head"><h2>${c.recent}</h2></div>
    ${d.activity.length ? html`<ul class="card-events">${d.activity.map((a) => activityItem(t, lang, a))}</ul>` : empty("fire", c.noActivity)}
  </section>
</div>
${json("card-data", card)}`;
}

/**
 * The page Browser Run photographs for a PNG (src/card.ts): only the face, at the PNG's size, still,
 * marked `<html data-ready>` once it is drawn. `frame` is "card" or "og".
 */
export function capture(d, { root }) {
  const { width, height } = d.size;
  return html`<!doctype html>
<html lang="en" class="card-capture">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=${width}, initial-scale=1">
<meta name="robots" content="noindex">
<title>@${d.card.handle} · Gizlet</title>
<link rel="stylesheet" href="${root}/site.css">
${json("card-data", { card: d.card, side: d.side, frame: d.frame })}
<script type="module" src="${root}/app/card-capture.js"></script>
</head>
<body class="card-capture frame-${d.frame}"><canvas class="capture" width="${width}" height="${height}"></canvas></body>
</html>`;
}
