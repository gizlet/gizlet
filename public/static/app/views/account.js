// gizlet.io/account for the signed-in user: profile, their Fame this season with their handle and what
// Fame recorded of them, the handhelds they want and the devices signed in, their cloud storage, their
// gizlets as cartridges, short links, and security. The forms work through
// behaviors/account.js. Blog editors and admins also get the Blog editor tab, and admins the Users
// tab, which behaviors/blog-admin.js fills in. Data: src/account.ts (accountData), as src/site.ts sends it.
import { html, raw } from "../html.js";
import { LOCALES, LOCALE_NAMES } from "../locales.js";
import { bytes, day, fmt, localized, moment, rich } from "../text.js";
import { gizletStyles, patternClasses } from "../theme.js";
import { art, copyButton, count, dropdown, empty, ghostCart, handheld, icon, pageOf, pill, shell, tablist } from "../ui.js";
import { CATEGORIES } from "../blog-categories.js";
import { chip } from "./blog.js";
import { amount, madeBy } from "./cloud.js";

export const wide = true;

export const title = (d, t) => `${t.account.title} · Gizlet`;

/** The gizlets the page shows, whose colours and patterns it needs. */
export const shows = (d) => d.mine.gizlets;

export const styles = (d) => gizletStyles(shows(d));

export const TABS = ["profile", "fame", "handhelds", "cloud", "gizlets", "links", "security"];

/** What a staff role allows (src/roles.ts): admins may do everything. */
const ABILITY = { blog: "editor", apps: "curator", users: null };
export const can = (staff, what) => Boolean(staff?.roles.includes("admin") || (ABILITY[what] && staff?.roles.includes(ABILITY[what])));

/** The tabs an account has: staff roles add Blog editor, Apps and Users. */
export const tabsOf = (d) => [...TABS, ...["blog", "apps", "users"].filter((tab) => can(d.staff, tab))];

const BODIES = ["body-sun", "body-coral", "body-mint", "body-sky"];

function avatar(user, size = "") {
  const initial = [...(user.name.trim() || user.email)][0].toUpperCase();
  return user.image
    ? html`<img class="avatar ${size}" src="${user.image}" alt="" width="96" height="96" referrerpolicy="no-referrer">`
    : html`<span class="avatar initial ${size}" aria-hidden="true">${initial}</span>`;
}

export function render(d, { t: all, lang }) {
  const t = all.account;
  const { user, mine, host } = d;
  const github = d.methods.find((m) => m.provider === "github");
  const x = d.methods.find((m) => m.provider === "twitter");
  const discord = d.methods.find((m) => m.provider === "discord");
  const hasPassword = d.methods.some((m) => m.provider === "email");
  const linked = {
    github: ["GitHub", mine.github_login, d.githubEnabled],
    twitter: ["X", user.x_login, d.xEnabled],
    discord: ["Discord", user.discord_username, d.discordEnabled],
  };
  const socialMethods = d.methods.filter((method) => linked[method.provider]);
  const socialLabel = (method) => {
    const [network, handle] = linked[method.provider];
    const unique = socialMethods.filter((other) => other.provider === method.provider).length === 1;
    return unique && handle ? `${network} · @${handle}` : `${network} · ${method.subject}`;
  };
  const linkButton = (label, cls = "btn cobalt") =>
    d.githubEnabled ? html`<button type="button" class="${cls} link-github">${label}</button>` : html`<p class="note">${t.githubOff}</p>`;
  const nameOf = (g) => localized(g.names, g.name, lang);

  const profile = html`<div class="acct-grid">
  <section class="acct-card">
    <h2>${t.tabs.profile}</h2>
    <form id="name-form" class="acct-form" method="post">
      <label>${t.name} <input name="name" value="${user.name}" maxlength="80" autocomplete="nickname" required></label>
      <button type="submit">${t.save}</button>
    </form>
    <div class="acct-picture">${avatar(user, "small")}<div><b>${t.picture}</b><p>${user.image ? t.pictureGithub : t.pictureNone}</p></div></div>
  </section>
  <section class="acct-card">
    <h2>${t.email}</h2>
    <p class="acct-email"><b>${user.email}</b>${user.emailVerified ? html` ${pill("ok", t.confirmed, "circle")}` : ""}</p>
    <form id="email-form" class="acct-form" method="post">
      <label>${t.newEmail} <input name="email" type="email" autocomplete="email" required></label>
      <button type="submit" class="secondary">${t.sendLink}</button>
    </form>
    <p class="note">${t.emailText}</p>
  </section>
  <section class="acct-card" id="openrouter">
    <h2>OpenRouter</h2>
    <p>${d.openrouter ? t.openrouterConnected : t.openrouterOff}</p>
    <button type="button" id="openrouter-action" data-connected="${d.openrouter ? "true" : "false"}">${d.openrouter ? t.unlinkGithub : t.openrouterConnect}</button>
    <a href="/api/v1/ai/docs" data-native>Swagger UI</a>
  </section>
</div>`;

  const handhelds = html`<div class="acct-head"><h2>${t.wants}</h2><p>${t.wantsText}</p></div>
<ul class="want-cards" id="wants"${d.wants.length ? "" : raw(" hidden")}>${d.wants.map((h, i) => {
    const supported = h.status === "released";
    return html`<li class="want-card">
  <div class="want-art">${handheld(html`<span class="hh-label">${h.name}</span>`, BODIES[i % BODIES.length], "tiny")}</div>
  <div class="want-txt">
    <h3>${h.name}</h3>
    ${h.maker || h.soc ? html`<p>${[h.maker, h.soc].filter(Boolean).join(" · ")}</p>` : ""}
    ${supported ? pill("ok", t.supported, "circle") : pill("wait", t.wantCount(h.wants), "circle")}
  </div>
  <div class="want-acts">
    ${supported ? html`<a class="btn small sun" href="/install/${h.id}">${t.flash}</a>` : ""}
    <button type="button" class="link unwant" data-handheld="${h.id}">${t.remove}</button>
  </div>
</li>`;
  })}</ul>
${empty("game-controller", t.noWants, { id: "no-wants", hidden: d.wants.length > 0, action: html`<a class="btn" href="/install?status=all#handhelds">${t.findHandhelds}</a>` })}
<div class="acct-head"><h2>${t.devices}</h2><p>${t.devicesText}</p></div>
<ul class="device-list" id="devices"${d.devices.length ? "" : raw(" hidden")}>${d.devices.map((s) => {
    // The device's own name (its hostname) once it has said it, else the client it signed in as;
    // under it the model and system it reports, as it reports them.
    const client = t.deviceNames[s.client_id] ?? s.client_id;
    const name = s.name || client;
    const about = [s.model, s.os_version ? `${client} ${s.os_version}` : null].filter(Boolean).join(" · ");
    return html`<li>${icon("game-controller")}<div><b>${name}</b>${about ? html`<small>${about}</small>` : ""}<small>${t.deviceTimes(day(lang, s.signed_in_at), day(lang, s.last_active_at))}</small></div><button type="button" class="secondary small signout-device" data-session="${s.id}" data-name="${name}">${t.signOutDevice}</button></li>`;
  })}</ul>
<p class="acct-note" id="no-devices"${d.devices.length ? raw(" hidden") : ""}>${rich(t.noDevices)}</p>`;

  const fame = famePanel(all, lang, d.fame, host);

  const { cloud: store } = d;
  const cloud = html`<div class="acct-head"><h2>${t.cloud}</h2><p>${t.cloudText(store.keep_revisions)}</p><p class="note">${t.cloudOs}</p></div>
<div class="acct-card cloud-usage">
  <div class="cloud-usage-top"><b>${t.cloudUsed(bytes(lang, store.used_bytes), bytes(lang, store.quota_bytes))}</b><small>${t.cloudProfiles(store.profiles.length, store.max_profiles)}</small></div>
  <meter min="0" max="${store.quota_bytes}" value="${store.used_bytes}" high="${Math.floor(store.quota_bytes * 0.9)}" aria-label="${t.cloudUsedLabel}"></meter>
</div>
${store.profiles.length
  ? html`<ul class="cloud-cards">${store.profiles.map(
      (p) => html`<li><a class="cloud-card" href="/account/cloud/${p.id}">${icon("folder")}<div><b>${p.name}</b><small>${amount(all, lang, p.files, p.bytes)}</small><small>${p.synced_at ? all.cloud.synced(moment(lang, p.synced_at), madeBy(all, p)) : all.cloud.never}</small></div>${icon("arrow-right")}</a></li>`,
    )}</ul>`
  : empty("folder", t.noCloud, { cls: "cloud-empty" })}
${store.profiles.length < store.max_profiles
  ? html`<form id="cloud-new" class="acct-card acct-form cloud-new" method="post">
  <label>${t.cloudNew} <input name="name" maxlength="24" autocomplete="off" placeholder="${t.cloudNewPlaceholder}" required></label>
  <button type="submit">${t.cloudCreate}</button>
</form>`
  : html`<p class="acct-note">${t.cloudFull(store.max_profiles)}</p>`}`;

  const githubNote =
    mine.github === "relink"
      ? html`<div class="acct-note warn"><p>${t.relink}</p>${linkButton(t.linkGithub, "btn small")}</div>`
      : mine.github === "unavailable"
        ? html`<p class="acct-note warn">${t.githubDown}</p>`
        : "";

  const cartOf = (g) => html`<a class="cart acct-cart ${shell(g)}${patternClasses(g)}" href="${pageOf(g.repo)}">
  <span class="grip" aria-hidden="true"></span>
  <span class="label">${art(g)}</span>
  <span class="name">${nameOf(g)}</span>
  <span class="repo">${g.repo.replace(/^github\.com\//, "")}</span>
  <span class="meta">${g.version ? html`<span>v${g.version}</span>` : ""}<span>${t.visibility[g.taken_down || g.publish ? g.visibility : "opted_out"] ?? g.visibility}</span></span>
  <span class="check check-${g.checks}"${g.release?.error ? html` title="${g.release.error}"` : ""}>${icon("circle")}${t.status[g.checks]}</span>
</a>`;

  // Hosted gizlets (src/hosted.ts) need no GitHub, so their console is offered either way.
  const publishCard = html`<section class="acct-card acct-publish"><div><h2>${t.publishTitle}</h2><p class="note">${t.publishText}</p></div><a class="btn small cobalt" href="/publish">${icon("upload-simple")}${t.publishOpen}</a></section>`;
  const gizlets = html`${publishCard}${mine.github_login
    ? html`<div class="acct-head"><h2>${t.gizlets}</h2><p>${t.gizletsText(mine.github_login)}</p></div>
${githubNote}
${mine.gizlets.length ? html`<div class="carts">${mine.gizlets.map(cartOf)}</div>` : empty(ghostCart, rich(t.noGizlets))}`
    : html`<div class="empty acct-link">${ghostCart}<div><h2>${t.linkTitle}</h2><p>${t.linkText}</p>${linkButton(t.linkGithub)}</div></div>`}`;

  const linkRow = (g, i) => {
    const name = nameOf(g);
    const current = g.link?.id ?? "";
    const url = current ? g.link.url : "";
    return html`<li class="link-row" data-repo="${g.repo}" data-name="${name}">
  <span class="link-art ${shell(g)}">${art(g)}</span>
  <div class="link-who"><b>${name}</b><small>${g.repo.replace(/^github\.com\//, "")}</small></div>
  ${g.can_link
    ? html`<form class="link-form" data-current="${current}" method="post" novalidate>
    <label class="visually-hidden" for="link-${i}">${t.linkFor(name)}</label>
    <div class="addr"><span class="prefix">${host}/</span><input id="link-${i}" name="id" value="${current}" maxlength="32" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="submit">${t.save}</button></div>
    <p class="link-state" aria-live="polite"></p>
    <div class="link-tools"${current ? "" : raw(" hidden")}><a class="link-url" href="/${current}">${host}/${current}</a>${copyButton(url, all.devices.copy, all.devices.copied)}<button type="button" class="link remove-link">${t.removeLink}</button></div>
  </form>`
    : html`<div class="link-ro">${current ? html`<a class="link-url" href="/${current}">${host}/${current}</a>` : ""}<p class="note">${t.notManager}</p></div>`}
</li>`;
  };
  // A short link opens the gizlet's page, which needs a release that passed its checks.
  const linkable = mine.gizlets.filter((g) => !g.taken_down && g.tag);
  const links = html`<div class="acct-head"><h2>${t.links}</h2><p>${t.linksText(host, mine.link_min_length)}</p><p class="note">${t.linksHold}</p></div>
${!mine.github_login
  ? html`<p class="acct-note">${t.linksGithub} <a href="#gizlets">${t.tabs.gizlets} ${icon("arrow-right")}</a></p>`
  : linkable.length
    ? html`<ul class="link-rows">${linkable.map(linkRow)}</ul>`
    : html`<p class="acct-note">${t.linksEmpty}</p>`}`;

  const security = html`<div class="acct-grid">
  <section class="acct-card">
    <h2>${t.password}</h2>
    ${hasPassword
      ? html`<form id="password-form" class="acct-form" method="post">
      <label>${t.currentPassword} <input name="current" type="password" autocomplete="current-password" required></label>
      <label>${t.newPassword} <input name="next" type="password" autocomplete="new-password" minlength="10" required></label>
      <button type="submit">${t.changePassword}</button>
    </form>`
      : html`<p class="note">${t.noPassword}</p>`}
  </section>
  <section class="acct-card">
    <h2>${t.methods}</h2>
    <ul class="methods">
      ${hasPassword ? html`<li><span class="method-icon mail">${icon("envelope-simple")}</span><div><b>${t.methodEmail}</b><small>${user.email}</small></div></li>` : ""}
      <li><span class="method-icon gh">${icon("github-logo")}</span><div><b>GitHub</b><small>${mine.github_login ? `@${mine.github_login}` : "—"}</small></div>
        ${github ? html`<button type="button" class="secondary small" id="unlink-github" data-account="${github.id}">${t.unlinkGithub}</button>` : d.githubEnabled ? html`<button type="button" class="small link-github">${t.linkGithub}</button>` : ""}</li>
      <li><span class="method-icon gh">${icon("x-logo")}</span><div><b>X</b><small>${user.x_login ? `@${user.x_login}` : "—"}</small></div>
        ${x ? html`<button type="button" class="secondary small" id="unlink-x" data-account="${x.id}">${t.unlinkX}</button>` : d.xEnabled ? html`<button type="button" class="small link-x">${t.linkX}</button>` : html`<small>${t.xOff}</small>`}</li>
      <li><span class="method-icon gh">${icon("discord-logo")}</span><div><b>Discord</b><small>${user.discord_username ? `@${user.discord_username}` : "—"}</small></div>
        ${discord ? html`<button type="button" class="secondary small" id="unlink-discord" data-account="${discord.id}">${t.unlinkDiscord}</button>` : d.discordEnabled ? html`<button type="button" class="small link-discord">${t.linkDiscord}</button>` : html`<small>${t.discordOff}</small>`}</li>
    </ul>
    ${github ? html`<p class="note">${t.unlinkText}</p>` : ""}
    <p class="note">${t.socialLinkText}</p>
    <p class="note account-contribution">${t.contribution(d.contribution?.gizlets ?? 0, new Intl.NumberFormat(lang).format(d.contribution?.fame ?? 0))}</p>
  </section>
  <section class="acct-card" id="api-keys" aria-labelledby="api-keys-title">
    <h2 id="api-keys-title">${t.apiKeys.title}</h2>
    <p class="note">${t.apiKeys.access} <a href="/blog/agent-user-api">${t.apiKeys.guide}</a></p>
    <form id="api-key-create" class="acct-form" method="post">
      <label>${t.apiKeys.name}<input name="name" autocomplete="off" placeholder="${t.apiKeys.example}" required disabled></label>
      <fieldset class="api-key-scopes"><legend>${t.apiKeys.scopes}</legend>
        <label><input type="checkbox" name="scope" value="account" checked disabled>${t.apiKeys.scopeAccount}</label>
        <label><input type="checkbox" name="scope" value="publish" disabled>${t.apiKeys.scopePublish}</label>
      </fieldset>
      <button type="submit" disabled>${t.apiKeys.create}</button>
    </form>
    <div id="api-key-reveal" class="acct-form" hidden>
      <label>${t.apiKeys.once}<input id="api-key-secret" type="text" autocomplete="off" spellcheck="false" readonly></label>
      <div class="api-key-actions"><button type="button" id="api-key-copy">${all.js.copy}</button><button type="button" class="secondary" id="api-key-done">${t.apiKeys.done}</button></div>
    </div>
    <p class="note" id="api-key-state" role="status"></p>
    <button type="button" class="secondary small" id="api-key-retry" hidden>${all.js.nav.retry}</button>
    <ul class="methods" id="api-key-list" hidden></ul>
  </section>
  <section class="acct-card">
    <h2>${t.signOut}</h2>
    <p class="note">${t.signOutText}</p>
    <button type="button" class="secondary" id="signout">${t.signOut}</button>
  </section>
  <section class="acct-card deletion-card">
    <details id="delete-account"><summary>${t.deletion.title}</summary>
      <p><b>${user.name}</b> · ${user.email}</p>
      ${socialMethods.length ? html`<ul>${socialMethods.map((method) => html`<li>${socialLabel(method)}</li>`)}</ul>` : html`<p class="note">${t.deletion.noSocial}</p>`}
      <p>${t.deletion.impact}</p><p>${t.deletion.reuse}</p>
      <div id="deletion-verify">
        <p>${t.deletion.verify}</p>
        ${d.methods.map((method) => method.provider === "email"
          ? html`<form class="acct-form" id="deletion-password" data-account="${method.id}" method="post">
            <label>${t.currentPassword}<input type="password" name="password" autocomplete="current-password" required></label>
            <button type="submit" class="secondary">${t.deletion.verifyPassword}</button></form>`
          : linked[method.provider]?.[2]
            ? html`<button type="button" class="secondary deletion-social" data-account="${method.id}" data-provider="${method.provider}">${t.deletion.verifyWith(socialLabel(method))}</button>` : "")}
      </div>
      <div id="deletion-confirm" hidden>
        <p>${t.deletion.confirm(user.email)}</p>
        <button type="button" class="danger" id="delete-permanently">${t.deletion.permanent}</button>
      </div>
      <button type="button" class="link" id="deletion-cancel">${t.deletion.cancel}</button>
    </details>
  </section>
</div>`;

  const tabs = tabsOf(d);
  const counts = { handhelds: d.wants.length, cloud: store.profiles.length, gizlets: mine.gizlets.length };
  const panels = { profile, fame, handhelds, cloud, gizlets, links, security, blog: can(d.staff, "blog") && blogPanel(all, host), apps: can(d.staff, "apps") && appsPanel(all), users: can(d.staff, "users") && usersPanel(d.staff, all) };
  return html`<section class="band acct-band">
  <div class="wrap acct-hero">
    ${avatar(user)}
    <div class="acct-who">
      <p class="kicker">${t.title}</p>
      <h1 class="display" id="acct-name">${user.name}</h1>
      <p class="acct-sub"><span id="acct-email">${user.email}</span>${mine.github_login ? html` · <a href="https://github.com/${mine.github_login}">@${mine.github_login}</a>` : ""} · ${t.since(day(lang, user.createdAt))}</p>
    </div>
  </div>
  <div class="wrap acct-tabs">${tablist(
    t.tabsLabel,
    // The first tab is open until behaviors/account.js opens the one the address names, so the page
    // never shows every panel at once while its script loads.
    tabs.map((id) => ({ id: `tab-${id}`, href: `#${id}`, panel: `panel-${id}`, text: html`${t.tabs[id]}${count(counts[id] || null)}` })),
    { variant: "folder" },
  )}</div>
</section>
<div class="wrap acct" data-min="${mine.link_min_length}" data-host="${host}">
${tabs.map((id, i) => html`<section class="acct-panel" id="panel-${id}" role="tabpanel" aria-labelledby="tab-${id}"${i ? raw(" hidden") : ""}>${panels[id]}</section>\n`)}
</div>
<p id="message" class="toast" role="status"></p>`;
}

/**
 * The Fame panel: this season's Fame and tier, the handle the account's page and card go by
 * (behaviors/account.js sets it), and what Fame recorded of the account in the last 30 days, each
 * with how it was judged (src/fame.ts accountHistory).
 */
function famePanel(all, lang, fame, host) {
  const t = all.account.fame;
  const card = fame.card;
  const number = (n) => new Intl.NumberFormat(lang).format(n);
  const row = (e) => html`<li class="fame-row outcome-${e.outcome}">
  <div><b>${t.actions[e.action] ?? e.action} <a href="${pageOf(e.repo)}">${e.name ?? e.repo.replace(/^(?:github\.com|gizlet\.io)\//, "")}</a></b>
    <small>${[moment(lang, e.at), e.device ? t.device(e.device) : null, e.reply ? t.reply : null, e.stars ? "★".repeat(e.stars) : null].filter(Boolean).join(" · ")}</small></div>
  <span class="fame-outcome">${t.outcomes[e.outcome] ?? e.outcome}</span>
  <span class="fame-points">${e.points ? `+${number(e.points)}` : ""}</span>
</li>`;
  return html`<div class="acct-grid">
  <section class="acct-card acct-fame tier-${card.tier.key}">
    <h2>${t.title}</h2>
    <p class="acct-fame-figure"><b>${number(card.fame)}</b><span>${all.card.tiers[card.tier.key]} · ${fmt(all.card.season, { n: card.season })}</span></p>
    <p class="note">${card.next ? fmt(all.card.next, { n: number(card.next.minimum - card.fame), tier: all.card.tiers[card.next.key] }) : all.card.top}</p>
    <p class="note">${t.text}</p>
    <p class="btns"><a class="btn sun" id="fame-page" href="${fame.handle ? `/@${fame.handle}` : "#fame"}"${fame.handle ? "" : raw(" hidden")}>${t.open}</a><a class="btn" href="/blog/earn-fame">${all.card.guide}</a></p>
  </section>
  <section class="acct-card">
    <h2>${t.handle}</h2>
    <form id="handle-form" class="acct-form" method="post" data-current="${fame.handle ?? ""}">
      <label for="handle-input" class="visually-hidden">${t.handle}</label>
      <div class="addr"><span class="prefix">${host}/@</span><input id="handle-input" name="handle" value="${fame.handle ?? ""}" maxlength="39" autocomplete="username" autocapitalize="off" spellcheck="false" required><button type="submit">${t.save}</button></div>
    </form>
    ${fame.handle ? "" : html`<p class="acct-note">${t.handleNone}</p>`}
    <p class="note">${t.handleText(host)}</p>
    ${fame.next_change_at ? html`<p class="note">${t.handleNext(day(lang, fame.next_change_at))}</p>` : ""}
  </section>
</div>
<div class="acct-head"><h2>${t.history}</h2><p>${t.historyText}</p></div>
${fame.history.events.length ? html`<ul class="fame-history">${fame.history.events.map(row)}</ul>` : empty("fire", t.noHistory)}`;
}

/** The Blog editor panel, which behaviors/blog-admin.js runs. */
function blogPanel(all, host) {
  const b = all.blog;
  const t = b.js;
  const languages = LOCALES.map((locale) => [locale, LOCALE_NAMES[locale], locale]);
  return html`<div class="acct-head"><h2>${b.account.blog}</h2><p>${b.account.blogText}</p></div>
<div class="blog-admin" id="blog-admin">
  <div class="blog-bar"><button type="button" id="blog-new">${icon("plus")}${t.newPost}</button><a href="/blog">${b.index.title} ${icon("arrow-right")}</a></div>
  <section class="blog-pins" aria-labelledby="blog-pins-title">
    <h3 id="blog-pins-title">${t.pins}</h3>
    <p class="note">${t.pinsText}</p>
    <ol class="blog-rows" id="blog-pins" hidden></ol>
    <p class="acct-note" id="blog-pins-none" hidden>${t.pinsNone}</p>
  </section>
  <h3 class="blog-all-title">${t.allPosts}</h3>
  <ul class="blog-rows" id="blog-posts" hidden></ul>
  <p class="acct-note" id="blog-none" hidden>${t.none}</p>
  <form id="blog-editor" class="acct-card blog-editor" method="post" hidden novalidate>
    <div class="blog-editor-head"><span class="pill" id="blog-state"></span><a id="blog-view" target="_blank" hidden>${t.view} ${icon("arrow-square-out")}</a><button type="button" class="link" id="blog-close">${t.close}</button></div>
    <label>${t.slug} <span class="addr field blog-slug"><span class="prefix">${host}/blog/</span><input name="slug" maxlength="80" autocomplete="off" autocapitalize="off" spellcheck="false" required></span><small class="note" id="blog-slug-hint"></small></label>
    <fieldset class="blog-categories" id="blog-categories">
      <legend>${t.category} <span class="req" aria-hidden="true">*</span></legend>
      ${CATEGORIES.map((c) => html`<label class="cat-${c}"><input type="radio" name="category" value="${c}" required>${chip(c, "small")}${b.sections[c].name}</label>`)}
    </fieldset>
    <fieldset class="blog-format" id="blog-format">
      <legend>${t.format}</legend>
      ${[["markdown", "Markdown"], ["html", "HTML"]].map(([value, name]) => html`<label><input type="radio" name="format" value="${value}">${name}</label>`)}
      <small class="note">${t.formatShared}</small>
    </fieldset>
    <label>${t.tags}<input name="tags" placeholder="${t.tagsHint}"></label>
    <div class="blog-fields blog-languages">
      ${[["source_locale", t.sourceLanguage], ["edition", t.editLanguage]].map(([name, label]) => html`
        <div class="blog-language"><label for="blog-${name}">${label}</label>
          ${dropdown(name, languages, { id: `blog-${name}`, label })}
        </div>`)}
    </div>
    <label>${t.title} <input name="title" maxlength="200" autocomplete="off"></label>
    <label>${t.summary} <textarea name="summary" rows="2" maxlength="500"></textarea><small class="note">${t.summaryHint}</small></label>
    <div class="blog-field">
      <div class="blog-body-bar">
        ${tablist(t.body, [{ id: "blog-write", panel: "blog-body", text: t.write }, { id: "blog-show", panel: "blog-preview", text: t.preview }], { variant: "segmented" })}
        <button type="button" class="secondary small" id="blog-image">${icon("image")}${t.image}</button>
        <input type="file" id="blog-image-file" accept="image/png,image/jpeg,image/webp,image/avif,image/gif" multiple hidden>
      </div>
      <textarea id="blog-body" name="body" rows="22" aria-label="${t.body}"></textarea>
      <small class="note" id="blog-image-hint">${t.imageHint}</small>
      <details class="blog-syntax"><summary>${t.syntax}</summary><dl>${t.syntaxItems.map(([lines, use]) => html`<div><dt><code>${lines.map((line) => html`<span>${line}</span>`)}</code></dt><dd>${use}</dd></div>`)}</dl></details>
      <div class="prose blog-body blog-preview" id="blog-preview" role="tabpanel" hidden></div>
    </div>
    <p class="blog-problem" id="blog-problem" role="alert"></p>
    <div class="blog-actions"><button type="submit" class="secondary">${t.save}</button><button type="button" id="blog-publish">${t.publish}</button><button type="button" class="secondary" id="blog-withdraw">${t.withdraw}</button><button type="button" class="link danger" id="blog-delete">${icon("trash")}${t.remove}</button></div>
  </form>
</div>`;
}

/** The Apps panel: gizlets' visibility, which behaviors/apps-admin.js lists and sets. */
function appsPanel(all) {
  const t = all.staff.apps;
  return html`<div class="acct-head"><h2>${t.title}</h2><p>${t.text}</p></div>
<form id="apps-find" class="apps-find" method="post" novalidate>
  <label for="apps-q" class="visually-hidden">${t.search}</label>
  <div class="addr">${icon("magnifying-glass")}<input id="apps-q" name="q" type="search" placeholder="${t.placeholder}" autocomplete="off" spellcheck="false">${dropdown("visibility", [["", t.all], ...Object.entries(t.states)], { label: t.filter })}<button type="submit">${t.search}</button></div>
</form>
<ul class="apps-rows" id="apps-list" hidden></ul>
<p class="acct-note" id="apps-none" hidden>${t.none}</p>
<p class="apps-more"><button type="button" class="secondary" id="apps-more" hidden>${t.more}</button></p>`;
}

/** The Users panel: who has which role, which behaviors/staff-admin.js lists and changes. */
function usersPanel(staff, all) {
  const t = all.staff.users;
  return html`<div class="acct-head"><h2>${t.title}</h2><p>${t.text}</p></div>
<form id="staff-find" class="blog-find" method="post" novalidate>
  <label for="staff-find-email" class="visually-hidden">${t.email}</label>
  <div class="addr">${icon("magnifying-glass")}<input id="staff-find-email" name="email" type="email" placeholder="${t.email}" autocomplete="off" required><button type="submit">${t.find}</button></div>
</form>
<div id="staff-found" class="blog-found" aria-live="polite"></div>
<ul class="blog-members" id="staff-members" data-me="${staff.me}" hidden></ul>
<p class="acct-note" id="staff-none" hidden>${t.none}</p>`;
}
