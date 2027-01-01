// gizlet.io/account for the signed-in user: profile, their Fame this season with their handle and what
// Fame recorded of them, the handhelds they want, their cloud storage, their gizlets as cartridges,
// short links, and security (sign-in methods, devices and sessions, API keys, account deletion). The
// forms work through behaviors/account.js and behaviors/api-keys.js. Staff members get a single link
// to the standalone Staff Dashboard (dashboard.gizlet.io).
// Data: src/account.ts (accountData), as src/site.ts sends it.
import { html, raw } from "../html.js";
import { bytes, day, fmt, localized, moment, rich } from "../text.js";
import { gizletStyles, patternClasses } from "../theme.js";
import { art, copyButton, count, empty, ghostCart, handheld, icon, pageOf, pill, setFold, setFoot, setGroup, setRow, shell, tablist } from "../ui.js";
import { EDITABLE_SOCIAL_PLATFORMS, formatSocialMention, platformLabel, SOCIAL_META, socialIcon, socialQrAttrs } from "../social-platforms.js";
import { amount, madeBy } from "./cloud.js";

export const wide = true;

export const title = (d, t) => `${t.account.title} · Gizlet`;

/** The gizlets the page shows, whose colours and patterns it needs. */
export const shows = (d) => d.mine.gizlets;

export const styles = (d) => gizletStyles(shows(d));

export const TABS = ["profile", "fame", "handhelds", "cloud", "gateways", "gizlets", "security"];

/** Which group each tab sits in on the sidebar rail. */
const GROUPS = {
  profile: "mine", fame: "mine", handhelds: "mine", cloud: "mine", gateways: "mine",
  gizlets: "make",
  security: "account",
};

/** Panels that hold single-column settings groups cap at 760 px; grids fill the right column. */
const NARROW = new Set(["profile", "fame", "gateways", "security"]);

/** The tabs an account has. */
export const tabsOf = () => [...TABS];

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
  const legacyMethods = d.methods.filter((m) => m.provider === "twitter" || m.provider === "discord");
  const hasPassword = d.methods.some((m) => m.provider === "email");
  const linked = {
    github: ["GitHub", mine.github_login, d.githubEnabled],
    twitter: ["X", null, Boolean(d.xEnabled)],
    discord: ["Discord", null, Boolean(d.discordEnabled)],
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
  const socialByPlatform = new Map((d.socials ?? []).map((entry) => [entry.platform, entry]));
  const sp = t.socials;

  const socialRows = EDITABLE_SOCIAL_PLATFORMS.map((platform) => {
    const current = socialByPlatform.get(platform);
    const meta = SOCIAL_META[platform];
    const label = platformLabel(all, platform);
    const ph = sp.placeholders[platform];
    const hint = sp.hints[platform];
    const isQq = meta.mode === "qq_number";
    const isSingle = isQq || meta.mode === "handle_or_url";
    const handleFieldLabel = isQq
      ? sp.qqLabel
      : meta.mode === "handle_or_url"
        ? sp.handleOrUrlLabel
        : (sp.handleLabels?.[platform] ?? sp.handleLabel);
    const urlFieldLabel = sp.urlOptionalLabels?.[platform] ?? sp.urlOptionalLabel;
    const openLabel = isQq ? sp.openFriend : sp.open;
    const urlSlugMatchesHandle = (u, h) => {
      if (!u || !h) return true;
      const tail = u.replace(/\/$/, "").split("/").pop()?.replace(/^@/, "") ?? "";
      return tail.toLowerCase() === h.toLowerCase();
    };
    const handleInitial = meta.mode === "handle_or_url" && current?.url && !urlSlugMatchesHandle(current.url, current.handle)
      ? current.url
      : (current?.handle ?? "");
    return setFold({
      id: `social-fold-${platform}`,
      icon: html`<span class="set-icon social-set-icon social-tone-${platform}">${socialIcon(platform)}</span>`,
      title: label,
      sub: current ? formatSocialMention(platform, current.handle) : sp.notSet,
      button: current ? sp.edit : sp.add,
    }, html`<form class="set-form social-profile-form" data-platform="${platform}" data-platform-name="${label}" data-mode="${meta.mode}" method="post">
      <div class="set-fields">
        <label class="set-field${isSingle ? " wide" : ""}">${handleFieldLabel}<input name="handle" type="text"${isQq ? raw(' inputmode="numeric"') : ""} value="${handleInitial}" maxlength="${isSingle && !isQq ? "300" : "80"}" autocomplete="off" placeholder="${ph.handle}" required></label>
        ${isSingle
          ? ""
          : html`<label class="set-field">${urlFieldLabel}<input name="url" type="text" value="${current?.url ?? ""}" maxlength="300" autocomplete="url" placeholder="${ph.url}"></label>`}
      </div>
      <p class="social-form-hint">${hint}</p>
      <div class="set-acts">
        <button type="submit" class="small">${sp.save}</button>
        <a class="set-link social-profile-open" href="${current?.url || "#"}" target="_blank" rel="noopener noreferrer"${current?.url ? socialQrAttrs(all, platform, formatSocialMention(platform, current.handle), { href: current.url, isSearch: false }) : raw(" hidden")}>${openLabel}${icon("arrow-square-out")}</a>
        ${isQq ? html`<span class="social-profile-copy-wrap"${current?.handle ? "" : raw(" hidden")}>${copyButton(current?.handle ?? "", all.social.copy, all.social.copied)}</span>` : ""}
        <button type="button" class="secondary small social-profile-remove" data-platform="${platform}" data-platform-name="${label}"${current ? "" : raw(" hidden")}>${sp.remove}</button>
      </div>
    </form>`);
  });

  const profile = html`${setGroup(t.tabs.profile, {}, html`${setRow({
    icon: avatar(user, "small"),
    title: t.picture,
    sub: user.image ? t.pictureGithub : t.pictureNone,
  })}${setRow({
    icon: ["user", "grey"],
    title: t.name,
    end: html`<form id="name-form" class="set-inline" method="post"><input name="name" value="${user.name}" maxlength="80" autocomplete="nickname" aria-label="${t.name}" required><button type="submit" class="small">${t.save}</button></form>`,
  })}`)}${setGroup(sp.title, { id: "social-profiles", lede: sp.lede }, html`${socialRows}`)}${setGroup(t.email, {}, html`${setRow({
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

  const deviceRow = (s, buttonText, buttonCls) => {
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
      end: html`<button type="button" class="secondary small ${buttonCls}" data-session="${s.id}" data-name="${name}">${buttonText}</button>`,
    });
  };
  const boundHandhelds = d.devices.filter((s) => s.client_id === "gizlet-os");

  const handhelds = html`${setGroup(t.boundHandhelds, { id: "bound-handhelds", lede: t.boundHandheldsText }, html`<ul id="handheld-devices"${boundHandhelds.length ? "" : raw(" hidden")}>${boundHandhelds.map((s) =>
    deviceRow(s, t.removeHandheld, "remove-handheld"),
  )}</ul>${setFoot(rich(t.noBoundHandhelds), { id: "no-handheld-devices", hidden: boundHandhelds.length > 0 })}`)}${setGroup(t.wants, { lede: t.wantsText, panel: false }, html`<ul class="want-cards" id="wants"${d.wants.length ? "" : raw(" hidden")}>${d.wants.map((h, i) => {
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
${empty("game-controller", t.noWants, { id: "no-wants", hidden: d.wants.length > 0, action: html`<a class="btn" href="/install?status=all#handhelds">${t.findHandhelds}</a>` })}`)}`;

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

  const gt = t.gateways;
  const gwData = d.gateways ?? { gateways: [], invites: [], applications: [] };
  const ownerLabel = (g) => (g.owner_handle ? `@${g.owner_handle}` : g.owner_name);
  const gwInvites = gwData.invites.length
    ? setGroup(gt.invitesTitle, { id: "gw-invites" }, html`${gwData.invites.map((inv) => setRow({
        icon: ["globe", "sun"],
        title: html`${inv.gateway_name} ${inv.online ? pill("ok", gt.online, "circle") : pill("wait", gt.offline, "circle")}`,
        sub: gt.invitedBy(inv.invited_by_handle ? `@${inv.invited_by_handle}` : (inv.invited_by_name || ownerLabel(inv))),
        end: html`<button type="button" class="small gw-accept" data-gw="${inv.gateway_id}" data-name="${inv.gateway_name}">${gt.accept}</button><button type="button" class="secondary small gw-decline" data-gw="${inv.gateway_id}" data-name="${inv.gateway_name}">${gt.decline}</button>`,
      }))}`)
    : "";
  const gwApplications = gwData.applications.length
    ? setGroup(gt.applicationsTitle, { id: "gw-applications" }, html`${gwData.applications.map((app) => setRow({
        icon: ["globe", "grey"],
        title: app.gateway_name,
        sub: `${ownerLabel(app)} · ${gt.waitingAdmin}`,
        end: html`<button type="button" class="secondary small gw-withdraw" data-gw="${app.gateway_id}" data-name="${app.gateway_name}">${gt.withdraw}</button>`,
      }))}`)
    : "";
  const gwRows = gwData.gateways.length
    ? html`${gwData.gateways.map((g) => {
        const meta = [
          g.role === "admin" ? gt.admin : `${gt.member} · ${ownerLabel(g)}`,
          gt.membersCount(g.member_count),
          g.pending_count ? gt.pendingCount(g.pending_count) : null,
          g.join_code ? gt.joinCode(g.join_code) : null,
        ].filter(Boolean).join(" · ");
        const statusPill = g.online ? pill("ok", gt.online, "circle") : pill("wait", gt.offline, "circle");
        if (g.role === "admin") {
          return setFold({
            id: `gw-${g.id}`,
            icon: ["globe", g.online ? "ok" : "grey"],
            title: html`${g.name} ${statusPill}`,
            sub: meta,
            button: gt.manage,
          }, html`<div class="set-form gw-admin" data-gw="${g.id}" data-name="${g.name}" data-applies="${g.accept_applies ? "1" : "0"}">
            <ul class="gw-members" data-gw-members="${g.id}"><li class="set-dim">${gt.loadingMembers}</li></ul>
            <form class="set-inline gw-invite-form" data-gw="${g.id}" method="post">
              <input name="handle" maxlength="40" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${gt.invitePlaceholder}" aria-label="${gt.invitePlaceholder}" required>
              <button type="submit" class="small">${gt.inviteButton}</button>
            </form>
            <div class="set-acts">
              <button type="button" class="secondary small gw-reset-code" data-gw="${g.id}">${gt.resetCode}</button>
              <button type="button" class="secondary small gw-toggle-applies" data-gw="${g.id}" data-applies="${g.accept_applies ? "1" : "0"}">${g.accept_applies ? gt.toggleAppliesOn : gt.toggleAppliesOff}</button>
              <button type="button" class="danger small gw-delete" data-gw="${g.id}" data-name="${g.name}">${gt.deleteGateway}</button>
            </div>
          </div>`);
        }
        return setRow({
          icon: ["globe", g.online ? "ok" : "grey"],
          title: html`${g.name} ${statusPill}`,
          sub: meta,
          end: html`<button type="button" class="secondary small gw-leave" data-gw="${g.id}" data-name="${g.name}">${gt.leaveGateway}</button>`,
        });
      })}`
    : empty("globe", gt.empty, { id: "no-gateways" });
  const gateways = html`${gwInvites}${gwApplications}${setGroup(gt.title, { lede: gt.lede, panel: gwData.gateways.length > 0 }, gwRows)}${setGroup("", {}, html`${setFold({
    id: "gw-create-fold",
    icon: ["plus", "soft"],
    title: gt.createTitle,
    button: gt.createButton,
    buttonCls: "pri",
    open: gwData.gateways.length === 0 && gwData.invites.length === 0,
  }, html`<form id="gw-create-form" class="set-form" method="post">
    <label class="set-field wide">${gt.createTitle}<input name="name" maxlength="48" autocomplete="off" placeholder="${gt.createPlaceholder}" required></label>
    <div class="set-acts"><button type="submit" class="small">${gt.createButton}</button></div>
  </form>`)}${setFold({
    id: "gw-apply-fold",
    icon: ["globe", "soft"],
    title: gt.applyTitle,
    button: gt.applyButton,
  }, html`<form id="gw-apply-form" class="set-form" method="post">
    <label class="set-field wide">${gt.applyTitle}<input name="join_code" maxlength="32" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="${gt.applyPlaceholder}" required></label>
    <div class="set-acts"><button type="submit" class="small">${gt.applyButton}</button></div>
  </form>`)}`)}`;

  const githubNote =
    mine.github === "relink"
      ? html`<div class="acct-note warn"><p>${t.relink}</p>${linkButton(t.linkGithub, "btn small")}</div>`
      : mine.github === "unavailable"
        ? html`<p class="acct-note warn">${t.githubDown}</p>`
        : "";

  const cartOf = (g) => {
    const src = g.hosted ? (g.bound_github ? t.sourceHostedGithub : t.sourceHosted) : t.sourceGithub;
    const typeLabel = g.kind === "runtime"
      ? all.home.category.runtime
      : g.kind === "service"
        ? all.home.category.service
        : g.category === "game"
          ? (all.community.explore.platformNames[g.platform ?? "native"] ?? all.home.category.game)
          : g.platform && g.platform !== "native"
            ? (all.community.explore.platformNames[g.platform] ?? g.platform)
            : all.home.category.app;
    return html`<a class="cart acct-cart ${shell(g)}${patternClasses(g)}" href="/account/gizlets/${g.repo}" data-repo="${g.repo}">
  <span class="grip" aria-hidden="true"></span>
  <span class="label">${art(g)}</span>
  <span class="name">${nameOf(g)}</span>
  <span class="repo">${g.repo.replace(/^github\.com\//, "")}</span>
  <span class="cart-id${g.link?.id ? "" : " unset"}">${g.link?.id ? `${host}/${g.link.id}` : t.noGizletId}</span>
  <span class="meta"><span>${typeLabel}</span>${g.version ? html`<span>v${g.version}</span>` : ""}<span>${t.visibility[g.taken_down || g.publish ? g.visibility : "opted_out"] ?? g.visibility}</span><span>${src}</span></span>
  <span class="check check-${g.checks}"${g.release?.error ? html` title="${g.release.error}"` : ""}>${icon("circle")}${t.status[g.checks]}</span>
</a>`;
  };

  const createAction = html`<button type="button" class="btn small cobalt" id="gizlet-new-btn">${icon("plus")}${t.createGizlet}</button>`;
  const ghBanner = !mine.github_login && mine.gizlets.length
    ? html`<div class="acct-note gm-gh-banner"><p>${t.linkBannerText}</p>${linkButton(t.linkGithub, "btn small secondary")}</div>`
    : "";
  const gizletsBody = mine.gizlets.length
    ? html`${githubNote}${ghBanner}<div class="carts">${mine.gizlets.map(cartOf)}</div>`
    : mine.github_login
      ? html`${githubNote}${empty(ghostCart, rich(t.noGizlets), { action: html`<button type="button" class="btn cobalt gizlet-new-trigger">${icon("plus")}${t.createGizlet}</button>` })}`
      : html`<div class="empty acct-link">${ghostCart}<div><h2>${t.gizletsEmptyTitle}</h2><p>${t.gizletsEmptyText}</p><div class="gm-empty-acts"><button type="button" class="btn cobalt gizlet-new-trigger">${icon("plus")}${t.createGizlet}</button>${linkButton(t.linkGithub, "btn secondary")}</div></div></div>`;

  const gizlets = setGroup(
    t.gizlets,
    { lede: mine.github_login ? t.gizletsText(mine.github_login) : t.publishText, action: createAction, panel: false },
    html`${gizletsBody}<dialog class="modal pub-dialog" id="gizlet-create-dialog"></dialog><input type="file" id="gizlet-create-file" accept=".toml,text/plain" hidden>`,
  );

  const methodRow = ({ glyph, title: label, connected, handle, enabled, unlinkId, unlinkText, linkCls, linkText, note = "" }) => {
    if (connected) {
      return setRow({
        icon: [glyph, "ink"],
        title: label,
        sub: handle ? `@${handle}` : "—",
        note,
        end: html`<button type="button" class="secondary small unlink-method" id="${unlinkId}" data-account="${connected.id}" data-provider="${connected.provider}">${unlinkText}</button>`,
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
    })}${legacyMethods.map((m) => setRow({
      icon: [m.provider === "twitter" ? "x-logo" : "discord-logo", "ink"],
      title: m.provider === "twitter" ? "X" : "Discord",
      sub: m.subject,
      end: html`<button type="button" class="secondary small unlink-method" id="unlink-${m.provider === "twitter" ? "x" : "discord"}" data-account="${m.id}" data-provider="${m.provider}">${t.unlinkGithub}</button>`,
    }))}`)}${setGroup(t.sessions, { lede: t.devicesText }, html`${setRow({
    icon: ["globe", "grey"],
    title: t.thisBrowser,
    sub: t.inUse,
    end: html`<button type="button" class="secondary small" id="signout">${t.signOut}</button>`,
  })}<ul id="devices"${d.devices.length ? "" : raw(" hidden")}>${d.devices.map((s) =>
    deviceRow(s, t.signOutDevice, "signout-device"),
  )}</ul>${setFoot(rich(t.noDevices), { id: "no-devices", hidden: d.devices.length > 0 })}`)}${setGroup(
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

  const tabs = tabsOf();
  const counts = {
    handhelds: d.wants.length,
    cloud: store.profiles.length,
    gateways: gwData.gateways.length + gwData.invites.length,
    gizlets: mine.gizlets.length,
  };
  const panels = { profile, fame, handhelds, cloud, gateways, gizlets, security };
  const staffLink = d.staff?.roles?.length && d.staff.dashboardUrl
    ? html`<a class="btn small sun acct-staff-link" id="staff-dashboard-link" href="${d.staff.dashboardUrl}${lang === "zh-CN" ? "/?lang=zh-CN" : ""}" target="_blank" rel="noopener">${t.staffDashboard} ${icon("arrow-square-out")}</a>`
    : "";
  return html`<section class="band acct-band">
  <div class="wrap acct-hero">
    ${avatar(user)}
    <div class="acct-who">
      <p class="kicker">${t.title}</p>
      <h1 class="display" id="acct-name">${user.name}</h1>
      <p class="acct-sub"><span id="acct-email">${user.email}</span>${mine.github_login ? html` · <a href="https://github.com/${mine.github_login}">@${mine.github_login}</a>` : ""} · ${t.since(day(lang, user.createdAt))}</p>
    </div>
    ${staffLink}
  </div>
</section>
<div class="wrap acct" data-user-id="${user.id}" data-min="${mine.link_min_length}" data-host="${host}" data-handle="${d.fame.handle ?? ""}" data-github="${mine.github_login ?? ""}" data-github-enabled="${d.githubEnabled ? "1" : ""}">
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
