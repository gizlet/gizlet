// Parts that gizlet pages, their sheets and developer pages share: like buttons, star ratings, developers
// with their links, comments and a gizlet's recent activity. behaviors/community.js makes them work:
// liking, commenting and signing in; behaviors/rating.js, rating.
import { html } from "./html.js";
import { day, fmt, plural } from "./text.js";
import { isSocialPlatform, socialActionTarget, socialIcon, socialQrAttrs } from "./social-platforms.js";
import { copyButton, icon, pageOf } from "./ui.js";

const LINK_ICONS = {
  website: "globe",
  x: "x-logo",
  bluesky: "butterfly",
  mastodon: "mastodon-logo",
  youtube: "youtube-logo",
  twitch: "twitch-logo",
  discord: "discord-logo",
  bilibili: "play",
  weibo: "chat-circle",
  xiaohongshu: "heart",
  itch: "game-controller",
  steam: "steam-logo",
  patreon: "patreon-logo",
  kofi: "coffee",
  afdian: "heart",
  github: "github-logo",
  linkedin: "linkedin-logo",
  instagram: "instagram-logo",
  facebook: "facebook-logo",
  reddit: "reddit-logo",
  threads: "threads-logo",
  tiktok: "tiktok-logo",
  douyin: "tiktok-logo",
  zhihu: "chat-circle",
};

export const linkIcon = (kind) => (isSocialPlatform(kind) ? socialIcon(kind) : icon(LINK_ICONS[kind] ?? "link"));

export const devName = (d) => d.name ?? d.login;

const AVATAR_PX = { s: 28, m: 56, l: 112 };

/** A developer's picture, or their initial on a plain disc; Gizlet's own organization has its mark. */
export function avatar(d, size) {
  const px = AVATAR_PX[size];
  if (d.kind === "organization" && d.login.toLowerCase() === "gizlet") {
    return html`<img class="dev-avatar ${size} dev-avatar-gizlet" src="/static/icon.svg" alt="" width="${px}" height="${px}" loading="lazy" decoding="async">`;
  }
  if (d.avatar_url) return html`<img class="dev-avatar ${size}" src="${d.avatar_url}" alt="" width="${px}" height="${px}" loading="lazy" decoding="async">`;
  return html`<span class="dev-avatar ${size} ini" aria-hidden="true">${[...devName(d)][0]?.toUpperCase() ?? "?"}</span>`;
}

// A hosted gizlet's developer is a Gizlet account (`href`, its /@<handle> page); others are GitHub accounts.
const developerHref = (d) => d.href ?? (d.page_url ? `/github.com/${d.login}` : d.github_url);

/** A developer's picture and name, opening their page. */
export const developerChip = (d) => html`<a class="dev-chip" href="${developerHref(d)}">${avatar(d, "s")}<span>${devName(d)}</span></a>`;

/** Like a gizlet: its likes, and whether the signed-in user likes it (behaviors/community.js fills that in). */
export function likeButton(t, lang, repo, name, likes, big = false) {
  const c = t.community;
  return html`<button type="button" class="like${big ? " big" : ""}" data-like="${repo}" data-name="${name}" data-likes="${likes}" aria-pressed="false" title="${plural(lang, c.gizlet.likes, likes)}">${icon("heart")}<span class="like-label">${c.gizlet.like}</span><span class="like-n">${new Intl.NumberFormat(lang).format(likes)}</span></button>`;
}

/**
 * Rate a gizlet from 1 to 5 stars: its average and how many rated it, and five stars to press;
 * behaviors/rating.js marks the signed-in user's own rating and sends theirs.
 */
export function ratingStars(t, lang, repo, name, rating) {
  const c = t.community.gizlet;
  const average = rating?.average;
  return html`<div class="rating" data-rate="${repo}" data-name="${name}">
  <span class="rating-avg">${average ? html`<b>${average.toFixed(1)}</b>${icon("star")}` : ""}<small>${rating?.count ? plural(lang, c.ratings, rating.count) : c.noRatings}</small></span>
  <span class="rating-stars" role="group" aria-label="${c.rate}">${[1, 2, 3, 4, 5].map((n) => html`<button type="button" class="star" data-stars="${n}" aria-pressed="false" aria-label="${plural(lang, t.community.js.rateStar, n)}">${icon("star")}</button>`)}</span>
</div>`;
}

/**
 * A gizlet's public activity of the last 30 days (src/fame.ts gizletHistory), newest day first: its
 * downloads counted by day, and likes, comments, ratings, listings and awesome marks with who did them.
 */
export function historySection(t, lang, days) {
  const c = t.community.gizlet;
  const who = (u) => (u?.handle ? html`<a href="/@${u.handle}">@${u.handle}</a>` : u?.name || c.someone);
  const ICONS = { like: "heart", comment: "chat-circle", rate: "star", awesome: "seal-check", unawesome: "seal-check", list: "storefront", unlist: "storefront" };
  const line = (e) => {
    const [before, ...rest] = (c.events[e.action] ?? e.action).split("{who}");
    const text = rest.length ? html`${before}${who(e.user)}${rest.join("")}` : before;
    return html`<li class="history-event history-${e.action}">${icon(ICONS[e.action] ?? "fire")}<span>${text}</span>${e.points ? html`<span class="history-points">+${new Intl.NumberFormat(lang).format(e.points)}</span>` : ""}</li>`;
  };
  return html`<section class="gz-history" id="history">
  <h2 class="section-title">${c.history}</h2>
  <p class="note">${c.historyText}</p>
  ${days.length
    ? html`<ol class="history-days">${days.map((d) => html`<li><time datetime="${d.day}">${day(lang, d.day)}</time>
    <ul>${d.downloads ? html`<li class="history-event history-download">${icon("game-controller")}<span>${plural(lang, c.downloads, d.downloads)}</span></li>` : ""}${d.events.map(line)}</ul></li>`)}</ol>`
    : html`<p class="history-none">${c.noHistory}</p>`}
</section>`;
}

export function linkList(t, links) {
  const c = t.community;
  return html`<ul class="dev-links">${links.map((l) => {
    const label = l.kind === "website" ? c.developer.website : l.name;
    const copyVal = l.copy || l.shown.replace(/^@/, "");
    const target = l.url ? { href: l.url, isSearch: false } : socialActionTarget(l.kind, copyVal, "");
    const qr = isSocialPlatform(l.kind) ? socialQrAttrs(t, l.kind, l.shown, target) : "";
    if (!target.href) {
      return html`<li><div class="dev-link-static link-${l.kind}">${linkIcon(l.kind)}<b>${label}</b><small>${l.shown}</small>${copyButton(copyVal, t.social.copy, t.social.copied)}</div></li>`;
    }
    if (l.kind === "qq") {
      return html`<li class="dev-link-qq"><a href="${target.href}" rel="me nofollow noopener" target="_blank" class="link-qq" title="${t.social.qqAddFriend}"${qr}>${linkIcon("qq")}<b>${label} · ${t.social.qqAddFriend}</b><small>${l.shown}</small></a>${copyButton(copyVal, t.social.copy, t.social.copied)}</li>`;
    }
    if (target.isSearch) {
      const searchTitle = fmt(t.social.searchOn, { name: copyVal, network: label });
      return html`<li class="dev-link-search"><a href="${target.href}" rel="me nofollow noopener" target="_blank" class="link-${l.kind}" title="${searchTitle}"${qr}>${linkIcon(l.kind)}<b>${label}</b><small>${l.shown}</small></a>${copyButton(copyVal, t.social.copy, t.social.copied)}</li>`;
    }
    return html`<li><a href="${target.href}" rel="me nofollow noopener" target="_blank" class="link-${l.kind}"${qr}>${linkIcon(l.kind)}<b>${label}</b><small>${l.shown}</small></a></li>`;
  })}</ul>`;
}

/**
 * Who made a gizlet, and where to follow them: their GitHub account, the gizlet's repository to
 * star (unless it is private), and the links of the gizlet and its developer.
 */
export function developerCard(t, lang, d, links, repoUrl) {
  const c = t.community;
  const facts = [`@${d.login}`, d.kind === "organization" ? c.developer.organization : null, d.followers !== null ? plural(lang, c.developer.followers, d.followers) : null].filter(Boolean);
  return html`<section class="gz-card dev-card">
  <h3>${c.developer.title}</h3>
  <a class="dev-head" href="${developerHref(d)}">${avatar(d, "m")}<span><b>${devName(d)}</b><small>${facts.join(" · ")}</small></span></a>
  ${d.bio ? html`<p class="dev-bio">${d.bio}</p>` : ""}
  <div class="dev-follow">${d.github_url ? html`<a class="btn small" href="${d.github_url}" rel="noopener" target="_blank">${icon("github-logo")}${c.developer.follow}</a>` : ""}${repoUrl
    ? html`<a class="btn small" href="${repoUrl}" rel="noopener" target="_blank">${icon("star")}${c.developer.star}</a>`
    : ""}</div>
  ${links.length ? html`<h4>${c.developer.findThem}</h4>${linkList(t, links)}` : ""}
</section>`;
}

const when = (lang, iso) => html`<time datetime="${iso}">${day(lang, iso)}</time>`;

/** One comment, and its replies. behaviors/community.js builds new ones the same way. */
export function commentItem(t, lang, c) {
  const s = t.community.comments;
  if (c.deleted) {
    return html`<li class="comment deleted" id="c-${c.id}" data-id="${c.id}"><p class="comment-body">${s.deleted}</p>${c.replies?.length ? html`<ol class="replies">${c.replies.map((r) => commentItem(t, lang, r))}</ol>` : ""}</li>`;
  }
  const who = { login: c.author.github_login ?? c.author.name, name: c.author.name, avatar_url: c.author.image };
  return html`<li class="comment" id="c-${c.id}" data-id="${c.id}" data-name="${c.author.name}">
  <div class="comment-head">${avatar(who, "s")}<b>${c.author.name}</b>${c.author.developer ? html`<span class="dev-badge">${icon("seal-check")}${s.developer}</span>` : ""}${when(lang, c.created_at)}</div>
  <p class="comment-body">${c.body}</p>
  <div class="comment-actions"><button type="button" class="link reply" hidden>${icon("arrow-bend-up-left")}${s.reply}</button></div>
  ${c.parent_id === null ? html`<ol class="replies">${(c.replies ?? []).map((r) => commentItem(t, lang, r))}</ol>` : ""}
</li>`;
}

/** A gizlet's comments: the newest page, a form for the signed in, and more on request. */
export function commentsSection(t, lang, repo, name, count, page) {
  const s = t.community.comments;
  return html`<section id="comments" class="comments" data-repo="${repo}" data-name="${name}">
  <h2 class="section-title">${s.title}${count ? html` <span class="comment-count">${new Intl.NumberFormat(lang).format(count)}</span>` : ""}</h2>
  <form class="comment-form" hidden>
    <label class="visually-hidden" for="comment-body">${s.title}</label>
    <textarea class="soft" id="comment-body" name="body" rows="3" maxlength="2000" placeholder="${s.placeholder}" required></textarea>
    <div class="comment-send"><p class="comment-message" role="status"></p><button type="submit" class="btn sun small">${s.post}</button></div>
  </form>
  <div class="comment-signin"><p>${s.signInText}</p><a class="btn small" href="/login?next=${encodeURIComponent(`${pageOf(repo)}#comments`)}">${s.signIn}</a></div>
  <ol class="comment-list">${page.comments.map((c) => commentItem(t, lang, c))}</ol>
  <p class="comment-empty"${page.comments.length ? html` hidden` : ""}>${s.empty}</p>
  ${page.next_cursor ? html`<p class="comment-more"><button type="button" class="btn small" data-cursor="${page.next_cursor}">${s.more}</button></p>` : ""}
</section>`;
}

/** The dialog that asks a signed-out visitor to sign in before liking; behaviors/community.js opens it. */
export function signInDialog(t) {
  const c = t.community;
  return html`<dialog id="community-signin" class="modal" aria-labelledby="community-signin-title">
  <div class="modal-body">
    <h2 id="community-signin-title">${c.js.signInComment}</h2>
    <p>${c.comments.signInText}</p>
    <form method="dialog" class="btns"><a class="btn sun" href="/login">${c.js.signIn}</a><button class="btn" value="cancel">${c.js.notNow}</button></form>
  </div>
</dialog>`;
}
