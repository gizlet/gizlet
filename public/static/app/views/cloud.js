// gizlet.io/account/cloud/<id>: one of the signed-in user's cloud profiles (src/cloud.ts). Its files
// at the newest revision or an older one (?revision=), grouped as a Gizlet OS profile holds them, its
// kept revisions, and renaming, restoring and deleting it through behaviors/cloud.js.
// Data: src/site.ts (the /account/cloud/:id route).
import { html } from "../html.js";
import { bytes, moment } from "../text.js";
import { icon } from "../ui.js";

export const wide = true;

export const title = (d, t) => `${d.profile.name} · ${t.cloud.title} · Gizlet`;

/** Who made a revision: Gizlet OS and the handheld's own name, or the web. */
export function madeBy(t, r) {
  const client = r.client_id ? (t.account.deviceNames[r.client_id] ?? r.client_id) : null;
  return [client, r.device].filter(Boolean).join(" · ") || t.cloud.web;
}

/** Files, then how much they hold: "2 files · 10 B". */
export const amount = (t, lang, files, size) => `${t.cloud.files(files, new Intl.NumberFormat(lang).format(files))} · ${bytes(lang, size)}`;

/** Files in the groups a profile holds them in: its own files, the Launcher's, each app's, each service's, the home folder. */
function groups(files) {
  const out = new Map();
  for (const f of files) {
    const parts = f.path.split("/");
    const depth = (parts[0] === "apps" || parts[0] === "services") && parts.length > 2 ? 2 : parts.length > 1 ? 1 : 0;
    const key = parts.slice(0, depth).join("/");
    if (!out.has(key)) out.set(key, []);
    out.get(key).push({ ...f, rest: parts.slice(depth).join("/") });
  }
  return [...out].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

function groupLabel(t, key) {
  if (!key) return t.groups.profile;
  const [top, id] = key.split("/");
  if (top === "apps" && id) return t.groups.app(id);
  if (top === "services" && id) return t.groups.service(id);
  return t.groups[top] ?? key;
}

/** Files listed per group; a handheld still restores them all. */
const SHOWN_PER_GROUP = 500;

export function render(d, { t: all, lang }) {
  const t = all.cloud;
  const { profile, revisions, shown } = d;
  const newest = profile.revision;
  const base = `/api/v1/me/cloud/profiles/${profile.id}/files`;

  const fileList = (n, list) => {
    const items = list.slice(0, SHOWN_PER_GROUP).map(
      (f) => html`<li><a href="${base}?path=${encodeURIComponent(f.path)}&revision=${n}" download>${icon("file")}<span class="path">${f.rest}</span></a><small>${bytes(lang, f.size)}${f.mtime ? ` · ${moment(lang, f.mtime)}` : ""}</small></li>`,
    );
    const more = list.length > SHOWN_PER_GROUP ? html`<p class="note">${t.more(list.length - SHOWN_PER_GROUP)}</p>` : "";
    return html`<ul class="cloud-files">${items}</ul>${more}`;
  };

  const files = !shown
    ? html`<p class="acct-note warn">${t.notKept(d.revision)}</p>`
    : !shown.files.length
      ? html`<div class="empty">${icon("folder")}<p>${t.noFiles}</p></div>`
      : groups(shown.files).map(
          ([key, list]) => html`<details class="cloud-group" open>
  <summary>${icon("caret-down")}${icon("folder")}<b>${groupLabel(t, key)}</b><small>${amount(all, lang, list.length, list.reduce((n, f) => n + f.size, 0))}</small></summary>
  ${fileList(shown.revision, list)}
</details>`,
        );

  const viewing = shown?.revision ?? d.revision;
  const older = shown && shown.revision !== newest;
  const history = revisions.length
    ? html`<ol class="cloud-revs">${revisions.map(
        (r) => html`<li${r.revision === viewing ? html` class="on"` : ""}>
  <div class="rev-top"><a href="/account/cloud/${profile.id}${r.revision === newest ? "" : `?revision=${r.revision}`}"${r.revision === viewing ? html` aria-current="page"` : ""}>${t.revision(r.revision)}</a>${r.revision === newest ? html`<span class="pill ok">${t.newest}</span>` : ""}</div>
  <small>${moment(lang, r.created_at)} · ${madeBy(all, r)}</small>
  <small>${amount(all, lang, r.files, r.bytes)}${r.restored_from ? ` · ${t.restoredFrom(r.restored_from)}` : ""}</small>
  ${r.revision === newest ? "" : html`<button type="button" class="secondary small restore" data-revision="${r.revision}">${t.restore}</button>`}
</li>`,
      )}</ol>`
    : html`<p class="note">${t.noHistory}</p>`;

  return html`<section class="band acct-band cloud-band">
  <div class="wrap acct-hero">
    <div class="acct-who">
      <p class="kicker"><a class="cloud-back" href="/account#cloud">${icon("arrow-left")} ${all.account.cloud}</a></p>
      <h1 class="display" id="cloud-name">${profile.name}</h1>
      <p class="acct-sub">${amount(all, lang, profile.files, profile.bytes)} · ${profile.synced_at ? t.synced(moment(lang, profile.synced_at), madeBy(all, profile)) : t.never}</p>
    </div>
  </div>
</section>
<div class="wrap cloud" data-id="${profile.id}" data-revision="${newest}">
  <div class="cloud-main">
    <div class="acct-head"><h2>${t.filesTitle}</h2><p>${older ? t.older(shown.revision, moment(lang, shown.created_at)) : t.filesText}</p></div>
    ${older ? html`<div class="acct-note warn"><p>${t.olderNote}</p><button type="button" class="btn small restore" data-revision="${shown.revision}">${t.restoreThis(shown.revision)}</button></div>` : ""}
    ${files}
  </div>
  <aside class="cloud-side">
    <section class="acct-card">
      <h2>${t.history}</h2>
      <p class="note">${t.historyText(d.keep_revisions)}</p>
      ${history}
    </section>
    <section class="acct-card">
      <h2>${t.rename}</h2>
      <form id="cloud-rename" class="acct-form" method="post">
        <label>${t.name} <input name="name" value="${profile.name}" maxlength="24" autocomplete="off" required></label>
        <button type="submit">${all.account.save}</button>
      </form>
    </section>
    <section class="acct-card">
      <h2>${t.delete}</h2>
      <p class="note">${t.deleteText}</p>
      <button type="button" class="secondary" id="cloud-delete">${t.delete}</button>
    </section>
  </aside>
</div>
<p id="message" class="toast" role="status"></p>`;
}
