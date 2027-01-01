// Standalone Gizlet Fame overall leaderboard (/fame) and per-social-platform themed leaderboards
// (/fame/<platform>): each social platform renders in its own signature visual style (leaderboard.css).
// Data: src/pages.ts (leaderboardData).
import { html, raw } from "../html.js";
import { fmt } from "../text.js";
import { platformLabel, SOCIAL_PLATFORMS, socialActionTarget, socialIcon, socialQrAttrs } from "../social-platforms.js";
import { copyButton, icon, QQ_GROUP } from "../ui.js";

export const wide = true;

export function title(d, t) {
  const lb = t.social.leaderboard;
  return d.platform === "all"
    ? `${lb.allTitle} · Gizlet`
    : `${lb.title(platformLabel(t, d.platform))} · Gizlet`;
}

export function description(d, t) {
  const lb = t.social.leaderboard;
  return d.platform === "all" ? lb.allLede : (lb.taglines[d.platform] ?? t.social.ranking);
}

const initialOf = (name) => [...String(name || "?").trim()][0]?.toUpperCase() ?? "?";

function creatorAvatar(entry, extraCls = "") {
  const cls = `lb-avatar${extraCls ? ` ${extraCls}` : ""}`;
  return entry.avatar_url
    ? html`<img class="${cls}" src="${entry.avatar_url}" alt="" width="48" height="48" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
    : html`<span class="${cls} lb-avatar-ini" aria-hidden="true">${initialOf(entry.name || entry.login || entry.handle)}</span>`;
}

function platformHref(platform, scope) {
  const base = platform === "all" ? "/fame" : `/fame/${platform}`;
  return scope === "total" ? `${base}?scope=total` : base;
}

function scopeHref(platform, nextScope) {
  const base = platform === "all" ? "/fame" : `/fame/${platform}`;
  return nextScope === "total" ? `${base}?scope=total` : base;
}

function gizletCountLabel(s, numbers, n) {
  return (n === 1 ? s.gizletOne : s.gizletMany).replace("{count}", numbers.format(n));
}

/** Platform-specific decorative badge beside a creator row/card. */
function platformTag(platform, rank, lb, verified) {
  if (platform === "bilibili") return html`<span class="lb-badge lb-badge-up">${lb.upTag}</span>`;
  if (platform === "weibo") {
    if (rank === 1) return html`<span class="lb-badge lb-badge-burst">${lb.hotBadges.burst}</span>`;
    if (rank <= 3) return html`<span class="lb-badge lb-badge-hot">${lb.hotBadges.hot}</span>`;
    if (rank <= 5) return html`<span class="lb-badge lb-badge-fresh">${lb.hotBadges.fresh}</span>`;
    return "";
  }
  if (platform === "discord") {
    return rank <= 3
      ? html`<span class="lb-badge lb-badge-role lb-role-top"><i aria-hidden="true"></i>${lb.roleTop}</span>`
      : html`<span class="lb-badge lb-badge-role"><i aria-hidden="true"></i>${lb.roleCreator}</span>`;
  }
  if (platform === "xiaohongshu") return rank <= 3 ? html`<span class="lb-badge lb-badge-note">${lb.noteTag}</span>` : "";
  if (platform === "github" && verified) return html`<span class="lb-badge lb-badge-verified">${icon("seal-check")}${lb.verifiedBadge}</span>`;
  return "";
}

/** Format rank number in platform style (e.g. #01 on GitHub, 01 on Douyin/TikTok, 1 elsewhere). */
function rankLabel(platform, rank) {
  if (platform === "github") return `#${String(rank).padStart(2, "0")}`;
  if (platform === "douyin" || platform === "tiktok") return String(rank).padStart(2, "0");
  return String(rank);
}

function switcher(d, t) {
  const s = t.social;
  return html`<nav class="lb-switcher" aria-label="${s.leaderboard.switcherLabel}">
    <div class="wrap lb-switcher-inner">
      <a class="lb-pill lb-pill-all" href="${platformHref("all", d.scope)}"${d.platform === "all" ? raw(' aria-current="page"') : ""}>${icon("fire")}<span>${s.allPlatforms}</span></a>
      ${SOCIAL_PLATFORMS.map((p) => html`<a class="lb-pill lb-pill-${p}" href="${platformHref(p, d.scope)}"${d.platform === p ? raw(' aria-current="page"') : ""}>${socialIcon(p)}<span>${platformLabel(t, p)}</span></a>`)}
    </div>
  </nav>`;
}

function heroSection(d, t, numbers, totalCount) {
  const s = t.social;
  const lb = s.leaderboard;
  const isAll = d.platform === "all";
  const name = isAll ? lb.allTitle : platformLabel(t, d.platform);
  const heading = isAll ? lb.allTitle : lb.title(name);
  const tagline = isAll ? lb.allLede : (lb.taglines[d.platform] ?? s.ranking);
  const scopeBadge = d.scope === "total"
    ? lb.allTimeBadge
    : d.season !== null && d.season !== undefined
      ? lb.seasonBadge(d.season)
      : s.scope.season;

  let kickerContent;
  if (d.platform === "github") {
    kickerContent = html`<code class="lb-gh-path">gizlet / fame / github</code>`;
  } else if (d.platform === "discord") {
    kickerContent = html`<span class="lb-dc-channel">${lb.channelName}</span>`;
  } else {
    kickerContent = html`<span class="lb-kicker">${lb.kicker}</span>`;
  }

  return html`<section class="lb-hero">
    <div class="lb-hero-bg" aria-hidden="true"></div>
    <div class="wrap lb-hero-inner">
      <div class="lb-hero-copy">
        <div class="lb-hero-eyebrow">
          <span class="lb-hero-emblem" aria-hidden="true">${isAll ? icon("fire") : socialIcon(d.platform)}</span>
          ${kickerContent}
          <span class="lb-meta-chip">${scopeBadge}</span>
          <span class="lb-meta-chip">${lb.creatorsCount(numbers.format(totalCount))}</span>
        </div>
        <h1 class="lb-title" data-text="${heading}">${heading}</h1>
        <p class="lb-tagline">${tagline}</p>
      </div>
      <div class="lb-hero-controls">
        <div class="lb-scope-switch" role="group" aria-label="${s.scope.label}">
          <a class="lb-scope-btn" href="${scopeHref(d.platform, "season")}"${d.scope === "season" ? raw(' aria-current="true"') : ""}>${s.scope.season}</a>
          <a class="lb-scope-btn" href="${scopeHref(d.platform, "total")}"${d.scope === "total" ? raw(' aria-current="true"') : ""}>${s.scope.total}</a>
        </div>
        <a class="lb-join-btn" href="/account#profile">${icon("plus")}<span>${s.joinBoard}</span></a>
      </div>
    </div>
  </section>`;
}

function officialCard(d, t) {
  const s = t.social;
  const lb = s.leaderboard;
  if (!d.official && d.platform === "qq") {
    return html`<div class="lb-official">
      <div class="lb-official-main">
        <img class="lb-avatar lb-avatar-gizlet" src="/static/icon.svg" alt="" width="44" height="44">
        <span class="lb-official-txt">
          <span class="lb-official-top"><b>${s.qq.title}</b><span class="lb-badge lb-badge-official">${lb.officialBadge}</span></span>
          <small>${s.qq.number} ${QQ_GROUP}</small>
        </span>
      </div>
      <div class="lb-official-acts">${copyButton(QQ_GROUP, s.copy, s.copied)}</div>
    </div>`;
  }
  if (!d.official) return "";
  const network = platformLabel(t, d.platform);
  const openLabel = fmt(s.openOn, { name: d.official.name, network });
  return html`<div class="lb-official">
    <a class="lb-official-main" href="${d.official.page}">
      <img class="lb-avatar lb-avatar-gizlet" src="/static/icon.svg" alt="" width="44" height="44">
      <span class="lb-official-txt">
        <span class="lb-official-top"><b>${d.official.name}</b><span class="lb-badge lb-badge-official">${lb.officialBadge}</span></span>
        <small>@${d.official.login} · ${lb.gizletCard}</small>
      </span>
    </a>
    <a class="lb-ext-btn" href="${d.official.url}" target="_blank" rel="noopener noreferrer" aria-label="${openLabel}"${socialQrAttrs(t, d.platform, `@${d.official.login}`, { href: d.official.url, isSearch: false })}>
      ${socialIcon(d.platform)}<span>${lb.ctaVerbs[d.platform] ?? lb.openProfile}</span>${icon("arrow-square-out")}
    </a>
  </div>`;
}

function platformActionButtons(entry, platform, t, compact = false) {
  const s = t.social;
  const lb = s.leaderboard;
  const network = platformLabel(t, platform);
  const target = socialActionTarget(platform, entry.login, entry.url);
  const sm = compact ? " lb-ext-sm" : "";
  if (target.href) {
    const label = target.isSearch
      ? fmt(s.searchOn, { name: entry.login || entry.name, network })
      : (platform === "qq"
        ? fmt(s.qqAddFriendTitle, { qq: entry.login })
        : fmt(s.openOn, { name: entry.name, network }));
    const verb = target.isSearch ? lb.searchProfile : (lb.ctaVerbs[platform] ?? lb.openProfile);
    const glyph = target.isSearch ? "magnifying-glass" : "arrow-square-out";
    const showCopy = platform === "qq" || target.isSearch;
    const qr = socialQrAttrs(t, platform, entry.mention ?? `@${entry.login}`, target);
    return html`<a class="lb-ext-btn${sm}" href="${target.href}" target="_blank" rel="noopener noreferrer" aria-label="${label}" title="${label}"${qr}>${socialIcon(platform)}<span>${verb}</span>${icon(glyph)}</a>${showCopy ? html`<span class="lb-copy-wrap">${copyButton(entry.login, s.copy, s.copied)}</span>` : ""}`;
  }
  return html`<span class="lb-copy-wrap">${copyButton(entry.login, lb.copyHandle, s.copied)}</span>`;
}

function podiumCards(d, t, numbers, entries, isAll) {
  const top = entries.slice(0, 3);
  if (!top.length) return "";
  const s = t.social;
  const lb = s.leaderboard;
  const tiers = t.card.tiers;
  return html`<section class="lb-podium lb-podium-n${top.length}" aria-label="Top ${top.length}">
    ${top.map((entry) => {
      const rank = entry.rank;
      const handleText = isAll ? `@${entry.handle}` : (entry.mention ?? `@${entry.login}`);
      const worksText = entry.gizlets > 0 ? gizletCountLabel(s, numbers, entry.gizlets) : "";
      const tierName = isAll && entry.tier && Object.hasOwn(tiers, entry.tier) ? tiers[entry.tier] : "";
      return html`<article class="lb-pod lb-pod-${rank}">
        <div class="lb-pod-head">
          <span class="lb-pod-rank">${rankLabel(d.platform, rank)}</span>
          ${isAll
            ? (tierName ? html`<span class="lb-tier-pill"><span class="fame-tier-dot tier-${entry.tier}" aria-hidden="true"></span>${tierName}</span>` : "")
            : platformTag(d.platform, rank, lb, entry.verified)}
        </div>
        <a class="lb-pod-who" href="${entry.page}">
          <span class="lb-avatar-wrap">${creatorAvatar(entry, "lb-avatar-lg")}${d.platform === "discord" ? html`<span class="lb-online-dot" aria-hidden="true"></span>` : ""}</span>
          <b class="lb-pod-name">${entry.name}</b>
          <small class="lb-pod-handle">${handleText}</small>
        </a>
        <div class="lb-pod-stats">
          <span class="lb-fame-val" title="${s.fameHelp}">${icon("fire")}<b>${numbers.format(entry.fame)}</b></span>
          ${worksText ? html`<span class="lb-works-val">${worksText}</span>` : ""}
        </div>
        <div class="lb-pod-actions">
          ${isAll
            ? html`<a class="lb-ext-btn" href="${entry.page}"><span>${lb.gizletCard}</span>${icon("arrow-right")}</a>`
            : platformActionButtons(entry, d.platform, t, false)}
        </div>
      </article>`;
    })}
  </section>`;
}

function platformRow(entry, d, t, numbers, maxFame) {
  const s = t.social;
  const lb = s.leaderboard;
  const mention = entry.mention ?? `@${entry.login}`;
  return html`<li class="lb-row${entry.rank <= 3 ? ` lb-row-top lb-row-${entry.rank}` : ""}">
    <span class="lb-col-rank">${rankLabel(d.platform, entry.rank)}</span>
    <a class="lb-col-who" href="${entry.page}">
      <span class="lb-avatar-wrap">${creatorAvatar(entry)}${d.platform === "discord" ? html`<span class="lb-online-dot" aria-hidden="true"></span>` : ""}</span>
      <span class="lb-who-txt">
        <span class="lb-who-top"><b>${entry.name}</b>${platformTag(d.platform, entry.rank, lb, entry.verified)}</span>
        <small>${mention}</small>
      </span>
    </a>
    <span class="lb-col-works">${gizletCountLabel(s, numbers, entry.gizlets)}</span>
    <span class="lb-col-fame" title="${s.fameHelp}">
      <meter class="lb-meter" min="0" max="${maxFame}" value="${entry.fame}" aria-hidden="true"></meter>
      <span class="lb-fame-num">${icon("fire")}<b>${numbers.format(entry.fame)}</b></span>
    </span>
    <span class="lb-col-act">
      ${platformActionButtons(entry, d.platform, t, true)}
    </span>
  </li>`;
}

function allUserRow(entry, t, numbers, maxFame) {
  const s = t.social;
  const lb = s.leaderboard;
  const tiers = t.card.tiers;
  const tierName = entry.tier && Object.hasOwn(tiers, entry.tier) ? tiers[entry.tier] : "";
  const socials = Array.isArray(entry.socials) ? entry.socials : [];
  return html`<li class="lb-row${entry.rank <= 3 ? ` lb-row-top lb-row-${entry.rank}` : ""}">
    <span class="lb-col-rank">${entry.rank}</span>
    <a class="lb-col-who" href="${entry.page}">
      <span class="lb-avatar-wrap">${creatorAvatar(entry)}</span>
      <span class="lb-who-txt">
        <span class="lb-who-top">
          <b>${entry.name}</b>
          ${tierName ? html`<span class="fame-tier-dot tier-${entry.tier}" title="${tierName}" aria-label="${tierName}"></span>` : ""}
        </span>
        <small>@${entry.handle}</small>
      </span>
    </a>
    <span class="lb-col-works">${entry.gizlets > 0 ? gizletCountLabel(s, numbers, entry.gizlets) : "—"}</span>
    <span class="lb-col-fame" title="${s.fameHelp}">
      <meter class="lb-meter" min="0" max="${maxFame}" value="${entry.fame}" aria-hidden="true"></meter>
      <span class="lb-fame-num">${icon("fire")}<b>${numbers.format(entry.fame)}</b></span>
    </span>
    <span class="lb-col-act lb-col-socials">
      ${socials.length
        ? socials.slice(0, 5).map((item) => {
            const pName = platformLabel(t, item.platform);
            const target = socialActionTarget(item.platform, item.handle, item.url);
            const label = target.isSearch
              ? fmt(s.searchOn, { name: item.handle, network: pName })
              : fmt(s.openOn, { name: entry.name, network: pName });
            return target.href
              ? html`<a class="lb-mini-social lb-mini-${item.platform}" href="${target.href}" target="_blank" rel="noopener noreferrer" aria-label="${label}" title="${pName} · ${item.mention}"${socialQrAttrs(t, item.platform, item.mention, target)}>${socialIcon(item.platform)}</a>`
              : html`<a class="lb-mini-social lb-mini-${item.platform}" href="${entry.page}" aria-label="${pName} · ${item.mention}" title="${pName} · ${item.mention}">${socialIcon(item.platform)}</a>`;
          })
        : html`<a class="lb-ext-btn lb-ext-sm" href="${entry.page}"><span>${lb.gizletCard}</span>${icon("arrow-right")}</a>`}
    </span>
  </li>`;
}

function portalsGrid(d, t) {
  const lb = t.social.leaderboard;
  return html`<section class="lb-portals" aria-labelledby="lb-portals-title">
    <h2 id="lb-portals-title" class="lb-section-heading">${lb.portalsTitle}</h2>
    <div class="lb-portal-grid">
      ${SOCIAL_PLATFORMS.map((p) => html`<a class="lb-portal lb-portal-${p}" href="${platformHref(p, d.scope)}">
        <span class="lb-portal-head">
          <span class="lb-portal-ic">${socialIcon(p)}</span>
          <b>${platformLabel(t, p)}</b>
          ${icon("arrow-right")}
        </span>
        <small>${lb.taglines[p]}</small>
      </a>`)}
    </div>
  </section>`;
}

function ctaBanner(d, t) {
  const s = t.social;
  const lb = s.leaderboard;
  const name = d.platform === "all" ? "Gizlet" : platformLabel(t, d.platform);
  return html`<section class="lb-cta">
    <div class="lb-cta-copy">
      <h2>${lb.ctaTitle}</h2>
      <p>${lb.ctaText(name)}</p>
    </div>
    <div class="lb-cta-acts">
      <a class="lb-cta-primary" href="/account#profile">${lb.ctaAction}${icon("arrow-right")}</a>
      <a class="lb-cta-secondary" href="/blog/earn-fame">${s.earnFame}</a>
    </div>
  </section>`;
}

export function render(d, { t, lang }) {
  const s = t.social;
  const lb = s.leaderboard;
  const numbers = new Intl.NumberFormat(lang);
  const isAll = d.platform === "all";
  const entries = isAll ? (d.users ?? []) : (d.contributors ?? []);
  const maxFame = Math.max(1, ...entries.map((e) => e.fame ?? 0));

  return html`<div class="lb-stage lb-theme-${d.platform}" data-platform="${d.platform}" data-scope="${d.scope}">
    ${switcher(d, t)}
    ${heroSection(d, t, numbers, entries.length)}
    <div class="wrap lb-body">
      ${isAll ? portalsGrid(d, t) : ""}
      ${officialCard(d, t)}
      ${podiumCards(d, t, numbers, entries, isAll)}
      ${entries.length
        ? html`<section class="lb-board" aria-label="${isAll ? lb.allTitle : lb.title(platformLabel(t, d.platform))}">
            <div class="lb-board-head" aria-hidden="true">
              <span>${lb.rankCol}</span>
              <span>${lb.creatorCol}</span>
              <span>${lb.worksCol}</span>
              <span>${lb.fameCol}</span>
              <span>${lb.actionCol}</span>
            </div>
            <ol class="lb-list">
              ${entries.map((entry) => (isAll ? allUserRow(entry, t, numbers, maxFame) : platformRow(entry, d, t, numbers, maxFame)))}
            </ol>
          </section>`
        : html`<div class="lb-empty">
            <span class="lb-empty-ic" aria-hidden="true">${isAll ? icon("fire") : socialIcon(d.platform)}</span>
            <p>${isAll ? s.fame.empty : s.empty}</p>
          </div>`}
      ${ctaBanner(d, t)}
    </div>
  </div>`;
}
