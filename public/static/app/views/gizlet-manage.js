// gizlet.io/account/gizlets/<host>/<owner>/<repo>: unified management console for both hosted
// (gizlet.io/<owner>/<slug>) and GitHub-linked (github.com/<owner>/<repo>) gizlets.
// Builds, manual uploads, one-click dev-to-stable promotion, GitHub binding/details, and Gizlet ID settings.
// Data: src/account.ts (gizletManagePageData), as src/site.ts sends it; behaviors/gizlet-manage.js drives it.
import { html, raw } from "../html.js";
import { copyButton, icon, pageOf } from "../ui.js";

export const wide = true;

export const title = (d, t) => `${d.state.name} · ${t.account.tabs.gizlets} · Gizlet`;

const safeJson = (value) => raw(JSON.stringify(value).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029"));

export function render(d, { t: all, lang }) {
  const t = all.account;
  const p = all.js.publish;
  const qLabel = lang === "ja" ? "品質" : lang === "en" ? "Quality" : lang === "zh-TW" ? "品質" : "质量";
  const s = d.state;
  const hosted = s.kind === "hosted";
  const currentId = s.gizlet_id ?? "";
  const shortUrl = s.short_url ?? "";
  const webHidden = s.visibility === "unpublished" || s.visibility === "blocked";
  const visLabel = s.taken_down || webHidden
    ? (p.visibility[s.visibility] ?? t.visibility[s.visibility] ?? s.visibility)
    : s.visibility === "listed"
      ? p.visibility.listed
      : s.visibility
        ? p.visibility.published
        : p.visibility.none;
  const visTone = s.taken_down || s.visibility === "blocked" ? "bad" : s.visibility === "unpublished" ? "warn" : s.visibility ? "ok" : "wait";
  const sourceLabel = hosted
    ? (s.github ? t.sourceHostedGithub : t.sourceHosted)
    : t.sourceGithub;
  const typeLabel = s.gizlet_kind === "runtime"
    ? p.kindLabels.runtime
    : s.gizlet_kind === "service"
      ? p.kindLabels.service
      : `${s.category === "game" ? p.kindLabels.game : p.kindLabels.app} · ${p.platformNames[s.platform ?? "native"] ?? (s.platform ?? "native")}`;

  const linkPanel = s.can_manage
    ? html`<div class="pub-card gm-id-card" data-repo="${s.repo}" data-name="${s.name}">
      <div class="gm-card-head">
        <h3>${t.gizletId}</h3>
        <p class="note">${t.gizletIdText(d.host, d.link_min_length)}</p>
      </div>
      <form class="link-form" id="gm-link-form" data-current="${currentId}" method="post" novalidate>
        <label class="visually-hidden" for="gm-link-input">${t.linkFor(s.name)}</label>
        <div class="addr"><span class="prefix">${d.host}/</span><input id="gm-link-input" name="id" value="${currentId}" maxlength="32" autocomplete="off" autocapitalize="off" spellcheck="false"><button type="submit">${t.save}</button></div>
        <p class="link-state" aria-live="polite"></p>
        <div class="link-tools"${currentId ? "" : raw(" hidden")}><a class="link-url" href="/${currentId}">${d.host}/${currentId}</a>${copyButton(shortUrl, all.devices.copy, all.devices.copied)}<button type="button" class="link remove-link">${t.removeLink}</button></div>
      </form>
      <p class="note">${t.linksHold}</p>
    </div>`
    : html`<div class="pub-card gm-id-card">
      <div class="gm-card-head"><h3>${t.gizletId}</h3></div>
      <div class="link-ro">${currentId ? html`<a class="link-url" href="/${currentId}">${d.host}/${currentId}</a>` : html`<span class="note">—</span>`}<p class="note">${s.taken_down ? (s.visibility_reason ?? t.visibility[s.visibility]) : t.notManager}</p></div>
    </div>`;

  const warnings = html`${s.taken_down || s.visibility === "unpublished" ? html`<div class="acct-note warn"><p>${s.visibility_reason ?? p.visibility[s.visibility] ?? t.visibility[s.visibility]}</p></div>` : ""}${d.github_state === "relink"
    ? html`<div class="acct-note warn"><p>${t.relink}</p>${d.githubEnabled ? html`<button type="button" class="btn small link-github">${t.linkGithub}</button>` : ""}</div>`
    : d.github_state === "unavailable"
      ? html`<p class="acct-note warn">${t.githubDown}</p>`
      : ""}`;

  return html`<section class="band acct-band gm-band">
  <div class="wrap acct-hero gm-hero">
    <div class="pub-icon gm-icon" id="pub-icon" aria-hidden="true">${s.icon_url ? html`<img src="${s.icon_url}" alt="" width="56" height="56">` : html`<span>${[...s.name][0]?.toUpperCase() ?? "?"}</span>`}</div>
    <div class="acct-who">
      <p class="kicker"><a class="cloud-back" href="/account#gizlets">${icon("arrow-left")} ${t.tabs.gizlets}</a></p>
      <h1 class="display" id="gm-name">${s.name}</h1>
      <p class="acct-sub gm-sub">
        <code id="pub-key">${s.repo}</code>
        <span class="gm-pill" id="gm-type">${typeLabel}</span>
        <span class="gm-pill" id="gm-source">${sourceLabel}</span>
        <a class="gm-id-pill" id="gm-id-pill" href="/${currentId}"${currentId ? "" : raw(" hidden")}>${d.host}/${currentId}</a>
        <span class="pill ${visTone}" id="pub-visibility">${visLabel}</span>
      </p>
    </div>
    <div class="gm-hero-acts">
      <a class="btn small sun" id="pub-open" href="${pageOf(s.repo)}"${s.visibility && !s.taken_down && !webHidden ? "" : raw(" hidden")}>${icon("arrow-square-out")}${p.openPage}</a>
    </div>
  </div>
</section>
<div class="wrap pub gm-wrap" id="gizlet-manage" data-repo="${s.repo}" data-kind="${s.kind}" data-host="${d.host}" data-min="${d.link_min_length}" data-github-login="${d.github_login ?? ""}" data-github-enabled="${d.githubEnabled ? "1" : ""}">
  ${warnings}
  <section class="pub-body" id="pub-body">
    <div class="tabs pub-tabs" role="tablist" aria-label="${p.tabsLabel}">
      <button type="button" role="tab" aria-selected="true" data-tab="builds">${p.tabs.builds}</button>
      <button type="button" role="tab" aria-selected="false" data-tab="github">${p.tabs.github}<span class="pub-dot" id="pub-bound"${s.github ? "" : raw(" hidden")}></span></button>
      <button type="button" role="tab" aria-selected="false" data-tab="settings">${p.tabs.settings}</button>
      <button type="button" role="tab" aria-selected="false" data-tab="quality">${qLabel}</button>
    </div>
    <div class="pub-panel" data-panel="builds"></div>
    <div class="pub-panel" data-panel="github" hidden></div>
    <div class="pub-panel" data-panel="settings" hidden>
      ${linkPanel}
      <div id="gm-settings-extra"></div>
    </div>
    <div class="pub-panel gm-quality" data-panel="quality" hidden><div class="gm-quality-card" data-gm-quality><p class="note">${qLabel}</p></div></div>
  </section>
  <dialog class="modal pub-dialog" id="pub-dialog"></dialog>
  <input type="file" id="pub-files" multiple hidden>
  <input type="file" id="pub-slot-file" hidden>
  <script type="application/json" id="gm-state">${safeJson(d.state)}</script>
</div>
<p id="message" class="toast" role="status"></p>`;
}
