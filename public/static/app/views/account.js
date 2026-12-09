// gizlet.io/account for the signed-in user: profile, their Fame this season with their handle and what
// Fame recorded of them, the handhelds they want, their cloud storage, their gizlets as cartridges,
// short links, and security (sign-in methods, devices and sessions, API keys, account deletion). The
// forms work through behaviors/account.js and behaviors/api-keys.js. Blog editors, curators and admins
// also get the Staff tabs, which behaviors/blog-admin.js, apps-admin.js and staff-admin.js fill in.
// Data: src/account.ts (accountData), as src/site.ts sends it.
import { html, raw } from "../html.js";
import { LOCALES, LOCALE_NAMES } from "../locales.js";
import { bytes, day, fmt, localized, moment, rich } from "../text.js";
import { gizletStyles, patternClasses } from "../theme.js";
import { art, copyButton, count, dropdown, empty, ghostCart, handheld, icon, pageOf, pill, setFold, setFoot, setGroup, setRow, shell, tablist } from "../ui.js";
import { CATEGORIES } from "../blog-categories.js";
import { chip } from "./blog.js";
import { amount, madeBy } from "./cloud.js";

export const wide = true;

export const title = (d, t) => `${t.account.title} · Gizlet`;

/** The gizlets the page shows, whose colours and patterns it needs. */
export const shows = (d) => d.mine.gizlets;

export const styles = (d) => gizletStyles(shows(d));

export const TABS = ["profile", "fame", "handhelds", "cloud", "gizlets", "links", "security"];

/** Which group each tab sits in on the sidebar rail. */
const GROUPS = {
  profile: "mine", fame: "mine", handhelds: "mine", cloud: "mine",
  gizlets: "make", links: "make",
  security: "account",
  blog: "staff", apps: "staff", users: "staff",
};

/** Panels that hold single-column settings groups cap at 760 px; grids and staff tables fill the right column. */
const NARROW = new Set(["profile", "fame", "links", "security"]);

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

const deviceIcon = (clientId) =>
  clientId === "gizlet-desktop" ? "laptop" : clientId === "gizlet-cli" ? "code" : clientId === "gizlet-publish" ? "robot" : "game-controller";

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

  const profile = html`${setGroup(t.tabs.profile, {}, html`${setRow({
    icon: avatar(user, "small"),
    title: t.picture,
    sub: user.image ? t.pictureGithub : t.pictureNone,
  })}${setRow({
    icon: ["user", "grey"],
    title: t.name,
    end: html`<form id="name-form" class="set-inline" method="post"><input name="name" value="${user.name}" maxlength="80" autocomplete="nickname" aria-label="${t.name}" required><button type="submit" class="small">${t.save}</button></form>`,
  })}`)}${setGroup(t.email, {}, html`${setRow({
    icon: ["envelope-simple", "sun"],
    title: html`${user.email}${user.emailVerified ? html` ${pill("ok", t.confirmed, "circle")}` : ""}`,
  })}${setFold({
    icon: ["pencil-simple", "soft"],
    title: t.changeEmail,
    sub: t.emailText,
    button: t.change,
  }, html`<form id="email-form" class="set-form" method="post">
    <label class="set-field wide">${t.newEmail}<input name="email" type="email" autocomplete="email" required></label>
    <div class="set-acts"><button type="submit" class="secondary small">${t.sendLink}</button></div>
  </form>`)}`)}${setGroup(t.services, {}, setRow({
    id: "openrouter",
    icon: ["robot", "grey"],
    title: "OpenRouter",
    sub: d.openrouter ? t.openrouterConnected : t.openrouterOff,
    end: html`<a class="set-link" href="/api/v1/ai/docs" data-native>Swagger UI</a><button type="button" class="${d.openrouter ? "secondary " : ""}small" id="openrouter-action" data-connected="${d.openrouter ? "true" : "false"}">${d.openrouter ? t.unlinkGithub : t.openrouterConnect}</button>`,
  }))}`;

  const handhelds = setGroup(t.wants, { lede: t.wantsText, panel: false }, html`<ul class="want-cards" id="wants"${d.wants.length ? "" : raw(" hidden")}>${d.wants.map((h, i) => {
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
${empty("game-controller", t.noWants, { id: "no-wants", hidden: d.wants.length > 0, action: html`<a class="btn" href="/install?status=all#handhelds">${t.findHandhelds}</a>` })}`);

  const fame = famePanel(all, lang, d.fame, d.contribution, host);

  const { cloud: store } = d;
  const cloud = setGroup(t.cloud, { lede: t.cloudText(store.keep_revisions), note: t.cloudOs, panel: false }, html`<div class="acct-card cloud-usage">
  <div class="cloud-usage-top"><b>${t.cloudUsed(bytes(lang, store.used_bytes), bytes(lang, store.quota_bytes))}</b><small>${t.cloudProfiles(store.profiles.length, store.max_profiles)}</small></div>
  <meter min="0" max="${store.quota_bytes}" value="${store.used_bytes}" high="${Math.floor(store.quota_bytes * 0.9)}" aria-label="${t.cloudUsedLabel}"></meter>
</div>
${store.profiles.length
  ? html`<ul class="cloud-cards">${store.profiles.map(
      (p) => html`<li><a class="cloud-card" href="/account/cloud/${p.id}">${icon("folder")}<div><b>${p.name}</b><small>${amount(all, lang, p.files, p.bytes)}</small><small>${p.synced_at ? all.cloud.synced(moment(lang, p.synced_at), madeBy(all, p)) : all.cloud.never}</small></div>${icon("arrow-right")}</a></li>`,
    )}</ul>`
  : empty("folder", t.noCloud, { cls: "cloud-empty" })}
${store.profiles.length < store.max_profiles
  ? setGroup("", {}, setFold({
      icon: ["plus", "soft"],
      title: t.cloudNew,
      button: t.cloudCreate,
      buttonCls: "pri",
      open: store.profiles.length === 0,
    }, html`<form id="cloud-new" class="set-form" method="post">
  <label class="set-field wide">${t.cloudNew}<input name="name" maxlength="24" autocomplete="off" placeholder="${t.cloudNewPlaceholder}" required></label>
  <div class="set-acts"><button type="submit" class="small">${t.cloudCreate}</button></div>
</form>`))
  : html`<p class="acct-note">${t.cloudFull(store.max_profiles)}</p>`}`);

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

  // Hosted gizlets (src/hosted.ts) need no GitHub, so the publish console stays in the group header either way.
  const publishAction = html`<a class="btn small cobalt" href="/publish">${icon("upload-simple")}${t.publishOpen}</a>`;
  const gizlets = setGroup(
    t.gizlets,
    { lede: mine.github_login ? t.gizletsText(mine.github_login) : t.publishText, action: publishAction, panel: false },
    mine.github_login
      ? html`${githubNote}${mine.gizlets.length ? html`<div class="carts">${mine.gizlets.map(cartOf)}</div>` : empty(ghostCart, rich(t.noGizlets))}`
      : html`<div class="empty acct-link">${ghostCart}<div><h2>${t.linkTitle}</h2><p>${t.linkText}</p>${linkButton(t.linkGithub)}</div></div>`,
  );

  const linkRow = (g, i) => {
    const name = nameOf(g);
    const current = g.link?.id ?? "";
    const url = current ? g.link.url : "";
    return setRow({
      tag: "li",
      cls: "link-row",
      attrs: html` data-repo="${g.repo}" data-name="${name}"`,
      icon: html`<span class="link-art ${shell(g)}">${art(g)}</span>`,
      title: name,
      sub: html`<span class="set-mono-sub">${g.repo.replace(/^github\.com\//, "")}</span>`,
      end: g.can_link
        ? html`<form class="link-form" data-current="${current}" method="post" novalidate>
    <label class="visually-hidden" for="link-${i}">${t.linkFor(name)}</label>
    <div class="addr"><span class="prefix">${host}/</span><input id="link-${i}" name="id" value="${current}" maxlength="32" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="submit">${t.save}</button></div>
    <p class="link-state" aria-live="polite"></p>
    <div class="link-tools"${current ? "" : raw(" hidden")}><a class="link-url" href="/${current}">${host}/${current}</a>${copyButton(url, all.devices.copy, all.devices.copied)}<button type="button" class="link remove-link">${t.removeLink}</button></div>
  </form>`
        : html`<div class="link-ro">${current ? html`<a class="link-url" href="/${current}">${host}/${current}</a>` : ""}<p class="note">${t.notManager}</p></div>`,
    });
  };
  // A short link opens the gizlet's page, which needs a release that passed its checks.
  const linkable = mine.gizlets.filter((g) => !g.taken_down && g.tag);
  const links = setGroup(
    t.links,
    { lede: t.linksText(host, mine.link_min_length), note: t.linksHold, panel: Boolean(mine.github_login && linkable.length) },
    !mine.github_login
      ? html`<p class="acct-note">${t.linksGithub} <a href="#gizlets">${t.tabs.gizlets} ${icon("arrow-right")}</a></p>`
      : linkable.length
        ? html`<ul class="link-rows">${linkable.map(linkRow)}</ul>`
        : html`<p class="acct-note">${t.linksEmpty}</p>`,
  );

  const methodRow = ({ glyph, title: label, connected, handle, enabled, unlinkId, unlinkText, linkCls, linkText, note = "" }) => {
    if (connected) {
      return setRow({
        icon: [glyph, "ink"],
        title: label,
        sub: handle ? `@${handle}` : "—",
        note,
        end: html`<button type="button" class="secondary small" id="${unlinkId}" data-account="${connected.id}">${unlinkText}</button>`,
      });
    }
    if (enabled) {
      return setRow({
        icon: [glyph, "ink"],
        title: label,
        end: html`<button type="button" class="small ${linkCls}">${linkText}</button>`,
      });
    }
    return setRow({ icon: [glyph, "ink"], title: label, sub: t.notOpen, off: true });
  };

  const security = html`${setGroup(t.methods, { lede: t.methodsText }, html`${hasPassword
    ? setFold({
        icon: ["envelope-simple", "sun"],
        title: t.methodEmail,
        sub: user.email,
        button: t.changePassword,
      }, html`<form id="password-form" class="set-form" method="post">
        <div class="set-fields">
          <label class="set-field">${t.currentPassword}<input name="current" type="password" autocomplete="current-password" required></label>
          <label class="set-field">${t.newPassword}<input name="next" type="password" autocomplete="new-password" minlength="10" placeholder="${t.passwordHint}" required></label>
        </div>
        <div class="set-acts"><button type="submit" class="small">${t.changePassword}</button></div>
      </form>`)
    : ""}${methodRow({
      glyph: "github-logo", title: "GitHub", connected: github, handle: mine.github_login, enabled: d.githubEnabled,
      unlinkId: "unlink-github", unlinkText: t.unlinkGithub, linkCls: "link-github", linkText: t.linkGithub, note: t.unlinkText,
    })}${methodRow({
      glyph: "x-logo", title: "X", connected: x, handle: user.x_login, enabled: d.xEnabled,
      unlinkId: "unlink-x", unlinkText: t.unlinkX, linkCls: "link-x", linkText: t.linkX,
    })}${methodRow({
      glyph: "discord-logo", title: "Discord", connected: discord, handle: user.discord_username, enabled: d.discordEnabled,
      unlinkId: "unlink-discord", unlinkText: t.unlinkDiscord, linkCls: "link-discord", linkText: t.linkDiscord,
    })}`)}${setGroup(t.sessions, { lede: t.devicesText }, html`${setRow({
    icon: ["globe", "grey"],
    title: t.thisBrowser,
    sub: t.inUse,
    end: html`<button type="button" class="secondary small" id="signout">${t.signOut}</button>`,
  })}<ul id="devices"${d.devices.length ? "" : raw(" hidden")}>${d.devices.map((s) => {
    // The device's own name (its hostname) once it has said it, else the client it signed in as;
    // under it the model and system it reports, as it reports them.
    const client = t.deviceNames[s.client_id] ?? s.client_id;
    const name = s.name || client;
    const about = [s.model, s.os_version ? `${client} ${s.os_version}` : null].filter(Boolean).join(" · ");
    return setRow({
      tag: "li",
      icon: [deviceIcon(s.client_id), "grey"],
      title: name,
      sub: about,
      note: t.deviceTimes(day(lang, s.signed_in_at), day(lang, s.last_active_at)),
      end: html`<button type="button" class="secondary small signout-device" data-session="${s.id}" data-name="${name}">${t.signOutDevice}</button>`,
    });
  })}</ul>${setFoot(rich(t.noDevices), { id: "no-devices", hidden: d.devices.length > 0 })}`)}${setGroup(
    t.apiKeys.title,
    { id: "api-keys", titleId: "api-keys-title", lede: html`${t.apiKeys.lede} <a href="/blog/agent-user-api">${t.apiKeys.guide}<span aria-hidden="true"> →</span></a>` },
    html`<ul id="api-key-list" hidden></ul>${setFold({
      id: "api-key-fold",
      icon: ["plus", "soft"],
      title: t.apiKeys.new,
      sub: t.apiKeys.newText,
      button: t.apiKeys.newButton,
      buttonCls: "pri",
    }, html`<p class="set-warn">${icon("warning")}<span>${t.apiKeys.access}</span></p>
      <form id="api-key-create" class="set-form" method="post">
        <label class="set-field wide">${t.apiKeys.name}<input name="name" autocomplete="off" placeholder="${t.apiKeys.example}" required disabled></label>
        <fieldset class="set-scopes"><legend>${t.apiKeys.scopes}</legend>
          <label class="set-scope"><input type="checkbox" name="scope" value="account" checked disabled><span><b>${t.apiKeys.scopeAccount.title}</b><small>${t.apiKeys.scopeAccount.text}</small></span></label>
          <label class="set-scope"><input type="checkbox" name="scope" value="publish" disabled><span><b>${t.apiKeys.scopePublish.title}</b><small>${t.apiKeys.scopePublish.text}</small></span></label>
        </fieldset>
        <div class="set-acts"><button type="submit" class="small" disabled>${t.apiKeys.create}</button></div>
      </form>
      <div id="api-key-reveal" class="set-form" hidden>
        <label class="set-field wide">${t.apiKeys.once}<input id="api-key-secret" type="text" autocomplete="off" spellcheck="false" readonly></label>
        <div class="set-acts"><button type="button" class="small" id="api-key-copy">${all.js.copy}</button><button type="button" class="secondary small" id="api-key-done">${t.apiKeys.done}</button></div>
      </div>`)}${setFoot(html`<span id="api-key-state" role="status"></span><button type="button" class="secondary small" id="api-key-retry" hidden>${all.js.nav.retry}</button>`)}`,
  )}${setGroup("", { tone: "danger" }, setFold({
    id: "delete-account",
    icon: ["trash", "danger"],
    title: t.deletion.title,
    sub: t.deletion.row,
    button: t.deletion.open,
    buttonCls: "dgr",
  }, html`<p><b>${user.name}</b> · ${user.email}${socialMethods.length ? ` · ${socialMethods.map(socialLabel).join(" · ")}` : ""}</p>
    ${socialMethods.length ? "" : html`<p class="set-dim">${t.deletion.noSocial}</p>`}
    <p class="set-dim">${t.deletion.impact}</p>
    <p class="set-dim">${t.deletion.reuse}</p>
    <div id="deletion-verify" class="set-form">
      <p><b>${t.deletion.verify}</b></p>
      ${d.methods.map((method) => method.provider === "email"
        ? html`<form class="set-form" id="deletion-password" data-account="${method.id}" method="post">
          <div class="set-fields"><label class="set-field">${t.currentPassword}<input type="password" name="password" autocomplete="current-password" required></label></div>
          <div class="set-acts"><button type="submit" class="secondary small">${t.deletion.verifyPassword}</button></div>
        </form>`
        : "")}
      ${socialMethods.some((method) => linked[method.provider]?.[2])
        ? html`<div class="set-acts">${socialMethods.map((method) => linked[method.provider]?.[2]
            ? html`<button type="button" class="secondary small deletion-social" data-account="${method.id}" data-provider="${method.provider}">${t.deletion.verifyWith(socialLabel(method))}</button>`
            : "")}</div>`
        : ""}
    </div>
    <div id="deletion-confirm" class="set-form" hidden>
      <p>${t.deletion.confirm(user.email)}</p>
      <div class="set-acts"><button type="button" class="danger small" id="delete-permanently">${t.deletion.permanent}</button></div>
    </div>
    <div class="set-acts"><button type="button" class="link" id="deletion-cancel">${t.deletion.cancel}</button></div>`))}`;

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
</section>
<div class="wrap acct" data-min="${mine.link_min_length}" data-host="${host}">
  <div class="acct-tabs">${tablist(
    t.tabsLabel,
    // The first tab is open until behaviors/account.js opens the one the address names, so the page
    // never shows every panel at once while its script loads.
    tabs.map((id) => ({ id: `tab-${id}`, href: `#${id}`, panel: `panel-${id}`, group: t.groups[GROUPS[id]], text: html`${t.tabs[id]}${count(counts[id] || null)}` })),
    { variant: "rail" },
  )}</div>
  <div class="acct-main">
${tabs.map((id, i) => html`<section class="acct-panel${NARROW.has(id) ? " acct-narrow" : ""}" id="panel-${id}" role="tabpanel" aria-labelledby="tab-${id}"${i ? raw(" hidden") : ""}><span class="acct-anchor" id="${id}" aria-hidden="true"></span>${panels[id]}</section>\n`)}
  </div>
</div>
<p id="message" class="toast" role="status"></p>`;
}

/**
 * The Fame panel: this season's Fame and tier with GitHub contribution stats, the handle the
 * account's page and card go by (behaviors/account.js sets it), and what Fame recorded of the
 * account in the last 30 days, each with how it was judged (src/fame.ts accountHistory).
 */
function famePanel(all, lang, fame, contribution, host) {
  const t = all.account.fame;
  const card = fame.card;
  const number = (n) => new Intl.NumberFormat(lang).format(n);
  const row = (e) => html`<li class="fame-row outcome-${e.outcome}">
  <div><b>${t.actions[e.action] ?? e.action} <a href="${pageOf(e.repo)}">${e.name ?? e.repo.replace(/^(?:github\.com|gizlet\.io)\//, "")}</a></b>
    <small>${[moment(lang, e.at), e.device ? t.device(e.device) : null, e.reply ? t.reply : null, e.stars ? "★".repeat(e.stars) : null].filter(Boolean).join(" · ")}</small></div>
  <span class="fame-outcome">${t.outcomes[e.outcome] ?? e.outcome}</span>
  <span class="fame-points">${e.points ? `+${number(e.points)}` : ""}</span>
</li>`;
  return html`${setGroup(t.title, { lede: t.text }, html`<div class="set-pad acct-fame tier-${card.tier.key}">
    <p class="acct-fame-figure"><b>${number(card.fame)}</b><span>${all.card.tiers[card.tier.key]} · ${fmt(all.card.season, { n: card.season })}</span></p>
    <p class="set-dim">${card.next ? fmt(all.card.next, { n: number(card.next.minimum - card.fame), tier: all.card.tiers[card.next.key] }) : all.card.top}</p>
    <div class="set-acts"><a class="btn small sun" id="fame-page" href="${fame.handle ? `/@${fame.handle}` : "#fame"}"${fame.handle ? "" : raw(" hidden")}>${t.open}</a><a class="btn small" href="/blog/earn-fame">${all.card.guide}</a></div>
  </div>${setRow({
    icon: ["github-logo", "ink"],
    title: all.account.contribution(contribution?.gizlets ?? 0, number(contribution?.fame ?? 0)),
    sub: t.contributionNote,
  })}`)}${setGroup(t.handle, { lede: t.handleText(host) }, html`<div class="set-pad">
    <form id="handle-form" method="post" data-current="${fame.handle ?? ""}">
      <label for="handle-input" class="visually-hidden">${t.handle}</label>
      <div class="addr"><span class="prefix">${host}/@</span><input id="handle-input" name="handle" value="${fame.handle ?? ""}" maxlength="39" autocomplete="username" autocapitalize="off" spellcheck="false" required><button type="submit">${t.save}</button></div>
    </form>
  </div>${fame.handle ? "" : setFoot(t.handleNone)}${fame.next_change_at ? setFoot(t.handleNext(day(lang, fame.next_change_at))) : ""}`)}${setGroup(
    t.history,
    { lede: t.historyText, panel: fame.history.events.length > 0 },
    fame.history.events.length ? html`<ul class="fame-history">${fame.history.events.map(row)}</ul>` : empty("fire", t.noHistory),
  )}`;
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
