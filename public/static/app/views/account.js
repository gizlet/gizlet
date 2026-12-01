// gizlet.io/account for the signed-in user: profile, the handhelds they want and the devices signed
// in, their cloud storage, their gizlets as cartridges, short links, and security. The forms work through
// behaviors/account.js. Blog editors and admins also get the Blog editor tab, and admins the Users
// tab, which behaviors/blog-admin.js fills in. Data: src/account.ts (accountData), as src/site.ts sends it.
import { html, raw } from "../html.js";
import { LOCALES, LOCALE_NAMES } from "../locales.js";
import { bytes, day, localized, moment, rich } from "../text.js";
import { gizletStyles, patternClasses } from "../theme.js";
import { art, ghostCart, handheld, icon, shell } from "../ui.js";
import { amount, madeBy } from "./cloud.js";

export const wide = true;

export const title = (d, t) => `${t.account.title} · Gizlet`;

/** The gizlets the page shows, whose colours and patterns it needs. */
export const shows = (d) => d.mine.gizlets;

export const styles = (d) => gizletStyles(shows(d));

export const TABS = ["profile", "handhelds", "cloud", "gizlets", "links", "security"];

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
  const hasPassword = d.methods.some((m) => m.provider === "email");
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
    <p class="acct-email"><b>${user.email}</b>${user.emailVerified ? html` <span class="pill ok">${icon("circle")}${t.confirmed}</span>` : ""}</p>
    <form id="email-form" class="acct-form" method="post">
      <label>${t.newEmail} <input name="email" type="email" autocomplete="email" required></label>
      <button type="submit" class="secondary">${t.sendLink}</button>
    </form>
    <p class="note">${t.emailText}</p>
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
    <span class="pill ${supported ? "ok" : "wait"}">${icon("circle")}${supported ? t.supported : t.wantCount(h.wants)}</span>
  </div>
  <div class="want-acts">
    ${supported ? html`<a class="btn small sun" href="/install/${h.id}">${t.flash}</a>` : ""}
    <button type="button" class="link unwant" data-handheld="${h.id}">${t.remove}</button>
  </div>
</li>`;
  })}</ul>
<div class="empty" id="no-wants"${d.wants.length ? raw(" hidden") : ""}>${icon("game-controller")}<p>${t.noWants}</p><a class="btn" href="/install?status=all#handhelds">${t.findHandhelds}</a></div>
<div class="acct-head"><h2>${t.devices}</h2><p>${t.devicesText}</p></div>
<ul class="device-list" id="devices"${d.devices.length ? "" : raw(" hidden")}>${d.devices.map((s) => {
    const name = t.deviceNames[s.client_id] ?? s.client_id;
    return html`<li>${icon("game-controller")}<div><b>${name}</b><small>${t.deviceTimes(day(lang, s.signed_in_at), day(lang, s.last_active_at))}</small></div><button type="button" class="secondary small signout-device" data-session="${s.id}" data-name="${name}">${t.signOutDevice}</button></li>`;
  })}</ul>
<p class="acct-note" id="no-devices"${d.devices.length ? raw(" hidden") : ""}>${rich(t.noDevices)}</p>`;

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
  : html`<div class="empty cloud-empty">${icon("folder")}<p>${t.noCloud}</p></div>`}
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

  const cartOf = (g) => html`<a class="cart acct-cart ${shell(g)}${patternClasses(g)}" href="/${g.repo}">
  <span class="grip" aria-hidden="true"></span>
  <span class="label">${art(g)}</span>
  <span class="name">${nameOf(g)}</span>
  <span class="repo">${g.repo.replace(/^github\.com\//, "")}</span>
  <span class="meta">${g.version ? html`<span>v${g.version}</span>` : ""}<span>${t.visibility[g.taken_down || g.publish ? g.visibility : "opted_out"] ?? g.visibility}</span></span>
  <span class="check check-${g.checks}"${g.release?.error ? html` title="${g.release.error}"` : ""}>${icon("circle")}${t.status[g.checks]}</span>
</a>`;

  const gizlets = mine.github_login
    ? html`<div class="acct-head"><h2>${t.gizlets}</h2><p>${t.gizletsText(mine.github_login)}</p></div>
${githubNote}
${mine.gizlets.length ? html`<div class="carts">${mine.gizlets.map(cartOf)}</div>` : html`<div class="empty">${ghostCart}<p>${rich(t.noGizlets)}</p></div>`}`
    : html`<div class="empty acct-link">${ghostCart}<div><h2>${t.linkTitle}</h2><p>${t.linkText}</p>${linkButton(t.linkGithub)}</div></div>`;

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
    <div class="link-tools"${current ? "" : raw(" hidden")}><a class="link-url" href="/${current}">${host}/${current}</a><button type="button" class="copy-btn" data-copy="${url}" data-done="${all.devices.copied}">${all.devices.copy}</button><button type="button" class="link remove-link">${t.removeLink}</button></div>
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
    </ul>
    ${github ? html`<p class="note">${t.unlinkText}</p>` : ""}
  </section>
  <section class="acct-card">
    <h2>${t.signOut}</h2>
    <p class="note">${t.signOutText}</p>
    <button type="button" class="secondary" id="signout">${t.signOut}</button>
  </section>
</div>`;

  const tabs = tabsOf(d);
  const panels = { profile, handhelds, cloud, gizlets, links, security, blog: can(d.staff, "blog") && blogPanel(all, host), apps: can(d.staff, "apps") && appsPanel(all), users: can(d.staff, "users") && usersPanel(d.staff, all) };
  return html`<section class="band acct-band">
  <div class="wrap acct-hero">
    ${avatar(user)}
    <div class="acct-who">
      <p class="kicker">${t.title}</p>
      <h1 class="display" id="acct-name">${user.name}</h1>
      <p class="acct-sub"><span id="acct-email">${user.email}</span>${mine.github_login ? html` · <a href="https://github.com/${mine.github_login}">@${mine.github_login}</a>` : ""} · ${t.since(day(lang, user.createdAt))}</p>
    </div>
  </div>
  <div class="wrap"><nav class="acct-tabs" aria-label="${t.tabsLabel}"><div role="tablist">${tabs.map(
    // The first tab is open until behaviors/account.js opens the one the address names, so the page
    // never shows every panel at once while its script loads.
    (id, i) => html`<a role="tab" id="tab-${id}" href="#${id}" aria-controls="panel-${id}" aria-selected="${String(i === 0)}" tabindex="${i === 0 ? "0" : "-1"}">${t.tabs[id]}${id === "handhelds" && d.wants.length ? html`<span class="n">${d.wants.length}</span>` : ""}${id === "cloud" && store.profiles.length ? html`<span class="n">${store.profiles.length}</span>` : ""}${id === "gizlets" && mine.gizlets.length ? html`<span class="n">${mine.gizlets.length}</span>` : ""}</a>`,
  )}</div></nav></div>
</section>
<div class="wrap acct" data-min="${mine.link_min_length}" data-host="${host}">
${tabs.map((id, i) => html`<section class="acct-panel" id="panel-${id}" role="tabpanel" aria-labelledby="tab-${id}"${i ? raw(" hidden") : ""}>${panels[id]}</section>\n`)}
</div>
<p id="message" class="toast" role="status"></p>`;
}

/** The Blog editor panel, which behaviors/blog-admin.js runs. */
function blogPanel(all, host) {
  const b = all.blog;
  const t = b.js;
  const languages = LOCALES.map((locale) => html`<option value="${locale}" lang="${locale}">${LOCALE_NAMES[locale]}</option>`);
  return html`<div class="acct-head"><h2>${b.account.blog}</h2><p>${b.account.blogText}</p></div>
<div class="blog-admin" id="blog-admin">
  <div class="blog-bar"><button type="button" id="blog-new">${icon("plus")}${t.newPost}</button><a href="/blog">${b.index.title} ${icon("arrow-right")}</a></div>
  <ul class="blog-rows" id="blog-posts" hidden></ul>
  <p class="acct-note" id="blog-none" hidden>${t.none}</p>
  <form id="blog-editor" class="acct-card blog-editor" method="post" hidden novalidate>
    <div class="blog-editor-head"><span class="pill" id="blog-state"></span><a id="blog-view" target="_blank" hidden>${t.view} ${icon("arrow-square-out")}</a><button type="button" class="link" id="blog-close">${t.close}</button></div>
    <label>${t.slug} <span class="addr blog-slug"><span class="prefix">${host}/blog/</span><input name="slug" maxlength="80" autocomplete="off" autocapitalize="off" spellcheck="false" required></span><small class="note" id="blog-slug-hint"></small></label>
    <div class="blog-fields">
      <label>${b.topics.category}<input name="category" maxlength="80" placeholder="${b.topics.uncategorized}" list="blog-categories"></label>
      <label>${t.tags}<input name="tags" placeholder="${t.tagsHint}"></label>
      <datalist id="blog-categories"></datalist>
    </div>
    <div class="blog-fields blog-languages">
      ${[["source_locale", t.sourceLanguage], ["edition", t.editLanguage]].map(([name, label]) => html`
        <div class="blog-language"><label for="blog-${name}">${label}</label>
          <select id="blog-${name}" name="${name}" aria-label="${label}">${languages}</select>
        </div>`)}
    </div>
    <label>${t.title} <input name="title" maxlength="200" autocomplete="off"></label>
    <label>${t.summary} <textarea name="summary" rows="2" maxlength="500"></textarea><small class="note">${t.summaryHint}</small></label>
    <div class="blog-field">
      <div class="blog-modes" role="tablist" aria-label="${t.body}"><button type="button" role="tab" id="blog-write" aria-selected="true" aria-controls="blog-body">${t.write}</button><button type="button" role="tab" id="blog-show" aria-selected="false" aria-controls="blog-preview">${t.preview}</button></div>
      <textarea id="blog-body" name="body" rows="22" aria-label="${t.body}"></textarea>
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
  <div class="addr">${icon("magnifying-glass")}<input id="apps-q" name="q" type="search" placeholder="${t.placeholder}" autocomplete="off" spellcheck="false"><select name="visibility" aria-label="${t.filter}"><option value="">${t.all}</option>${Object.entries(t.states).map(([v, label]) => html`<option value="${v}">${label}</option>`)}</select><button type="submit">${t.search}</button></div>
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
