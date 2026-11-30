/**
 * Pieces of pages that gizlet pages, their sheets and developer pages share: like buttons,
 * developers with their links, and comments. The page scripts (public/static/community.js) make
 * them work: liking, commenting and signing in.
 */
import { html } from "hono/html";
import type { Comment } from "./community";
import { COMMUNITY, plural } from "./community-i18n";
import type { Developer, Link } from "./developers";
import { icon } from "./icons";
import type { Locale } from "./i18n";

type IconName = Parameters<typeof icon>[0];

const LINK_ICONS: Record<string, IconName> = {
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

export const linkIcon = (kind: string) => icon(LINK_ICONS[kind] ?? "link");

export const devName = (d: Pick<Developer, "name" | "login">) => d.name ?? d.login;

const AVATAR_PX = { s: 28, m: 56, l: 112 } as const;

/** A developer's picture, or their initial on a plain disc. */
export function avatar(
  d: Pick<Developer, "login" | "name" | "avatar_url"> & Partial<Pick<Developer, "kind">>,
  size: keyof typeof AVATAR_PX,
) {
  const px = AVATAR_PX[size];
  if (d.kind === "organization" && d.login.toLowerCase() === "gizlet") {
    return html`<img class="dev-avatar ${size} dev-avatar-gizlet" src="/static/icon.svg" alt="" width="${px}" height="${px}" loading="lazy" decoding="async">`;
  }
  if (d.avatar_url) return html`<img class="dev-avatar ${size}" src="${d.avatar_url}" alt="" width="${px}" height="${px}" loading="lazy" decoding="async">`;
  return html`<span class="dev-avatar ${size} ini" aria-hidden="true">${[...devName(d)][0]?.toUpperCase() ?? "?"}</span>`;
}

const developerHref = (d: Developer) => d.page_url ? `/github.com/${d.login}` : d.github_url;

/** A developer's picture and name, opening their page. */
export const developerChip = (d: Developer) => html`<a class="dev-chip" href="${developerHref(d)}">${avatar(d, "s")}<span>${devName(d)}</span></a>`;

/** Like a gizlet: its likes, and whether the signed-in user likes it (community.js fills that in). */
export function likeButton(lang: Locale, repo: string, name: string, likes: number, big = false) {
  const t = COMMUNITY[lang];
  return html`<button type="button" class="like${big ? " big" : ""}" data-like="${repo}" data-name="${name}" data-likes="${likes}" aria-pressed="false" title="${plural(lang, t.gizlet.likes, likes)}">${icon("heart")}<span class="like-label">${t.gizlet.like}</span><span class="like-n">${new Intl.NumberFormat(lang).format(likes)}</span></button>`;
}

export function linkList(lang: Locale, links: Link[]) {
  const t = COMMUNITY[lang];
  return html`<ul class="dev-links">${links.map(
    (l) => html`<li><a href="${l.url}" rel="me nofollow noopener" target="_blank" class="link-${l.kind}">${linkIcon(l.kind)}<b>${l.kind === "website" ? t.developer.website : l.name}</b><small>${l.shown}</small></a></li>`,
  )}</ul>`;
}

/**
 * Who made a gizlet, and where to follow them: their GitHub account, the gizlet's repository to
 * star (unless it is private), and the links of the gizlet and its developer.
 */
export function developerCard(lang: Locale, d: Developer, links: Link[], repoUrl: string | null) {
  const t = COMMUNITY[lang];
  const facts = [`@${d.login}`, d.kind === "organization" ? t.developer.organization : null, d.followers !== null ? plural(lang, t.developer.followers, d.followers) : null].filter(Boolean);
  return html`<section class="gz-card dev-card">
  <h3>${t.developer.title}</h3>
  <a class="dev-head" href="${developerHref(d)}">${avatar(d, "m")}<span><b>${devName(d)}</b><small>${facts.join(" · ")}</small></span></a>
  ${d.bio ? html`<p class="dev-bio">${d.bio}</p>` : ""}
  <div class="dev-follow"><a class="btn small" href="${d.github_url}" rel="noopener" target="_blank">${icon("github-logo")}${t.developer.follow}</a>${repoUrl
    ? html`<a class="btn small" href="${repoUrl}" rel="noopener" target="_blank">${icon("star")}${t.developer.star}</a>`
    : ""}</div>
  ${links.length ? html`<h4>${t.developer.findThem}</h4>${linkList(lang, links)}` : ""}
</section>`;
}

const when = (lang: Locale, iso: string) => html`<time datetime="${iso}">${new Intl.DateTimeFormat(lang, { dateStyle: "medium" }).format(new Date(iso))}</time>`;

/** One comment, and its replies. community.js builds new ones the same way. */
export function commentItem(lang: Locale, c: Comment): ReturnType<typeof html> {
  const t = COMMUNITY[lang];
  if (c.deleted) {
    return html`<li class="comment deleted" id="c-${c.id}" data-id="${c.id}"><p class="comment-body">${t.comments.deleted}</p>${c.replies?.length ? html`<ol class="replies">${c.replies.map((r) => commentItem(lang, r))}</ol>` : ""}</li>`;
  }
  const who = { login: c.author.github_login ?? c.author.name, name: c.author.name, avatar_url: c.author.image };
  return html`<li class="comment" id="c-${c.id}" data-id="${c.id}" data-name="${c.author.name}">
  <div class="comment-head">${avatar(who, "s")}<b>${c.author.name}</b>${c.author.developer ? html`<span class="dev-badge">${icon("seal-check")}${t.comments.developer}</span>` : ""}${when(lang, c.created_at)}</div>
  <p class="comment-body">${c.body}</p>
  <div class="comment-actions"><button type="button" class="link reply" hidden>${icon("arrow-bend-up-left")}${t.comments.reply}</button></div>
  ${c.parent_id === null ? html`<ol class="replies">${(c.replies ?? []).map((r) => commentItem(lang, r))}</ol>` : ""}
</li>`;
}

/** A gizlet's comments: the newest page, a form for the signed in, and more on request. */
export function commentsSection(lang: Locale, repo: string, name: string, count: number, page: { comments: Comment[]; next_cursor: string | null }) {
  const t = COMMUNITY[lang];
  return html`<section id="comments" class="comments" data-repo="${repo}" data-name="${name}">
  <h2 class="section-title">${t.comments.title}${count ? html` <span class="comment-count">${new Intl.NumberFormat(lang).format(count)}</span>` : ""}</h2>
  <form class="comment-form" hidden>
    <label class="visually-hidden" for="comment-body">${t.comments.title}</label>
    <textarea id="comment-body" name="body" rows="3" maxlength="2000" placeholder="${t.comments.placeholder}" required></textarea>
    <div class="comment-send"><p class="comment-message" role="status"></p><button type="submit" class="btn sun small">${t.comments.post}</button></div>
  </form>
  <div class="comment-signin"><p>${t.comments.signInText}</p><a class="btn small" href="/login?next=${encodeURIComponent(`/${repo}#comments`)}">${t.comments.signIn}</a></div>
  <ol class="comment-list">${page.comments.map((c) => commentItem(lang, c))}</ol>
  ${page.comments.length ? "" : html`<p class="comment-empty">${t.comments.empty}</p>`}
  ${page.next_cursor ? html`<p class="comment-more"><button type="button" class="btn small" data-cursor="${page.next_cursor}">${t.comments.more}</button></p>` : ""}
</section>`;
}

/** The dialog that asks a signed-out visitor to sign in before liking; community.js opens it. */
export function signInDialog(lang: Locale) {
  const t = COMMUNITY[lang];
  return html`<dialog id="community-signin" class="modal" aria-labelledby="community-signin-title">
  <div class="modal-body">
    <h2 id="community-signin-title">${t.js.signInComment}</h2>
    <p>${t.comments.signInText}</p>
    <form method="dialog" class="btns"><a class="btn sun" href="/login">${t.js.signIn}</a><button class="btn" value="cancel">${t.js.notNow}</button></form>
  </div>
</dialog>`;
}

