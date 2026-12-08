// The account page's Apps tab (views/account.js): curators find gizlets and set their visibility,
// listed, published, taken down or back to the checks (/api/v1/me/apps, src/api.ts), and mark the
// ones worth a look awesome. Blocking a gizlet for malware, and unblocking it, stay with admins.
import { fmt } from "../auth.js";
import { busy, caller, el, say, strings } from "../staff.js";
import { localized } from "../text.js";

const CHOICES = ["auto", "listed", "published", "unpublished"];
const PILL = { listed: "ok", published: "wait", unpublished: "warn", blocked: "warn" };

export async function mount(root, signal) {
  const list = root.querySelector("#apps-list");
  if (!list) return;
  const all = await strings();
  if (signal.aborted) return;
  const lang = document.documentElement.lang;
  const t = all.staff.apps;
  const api = caller(all.staff);
  const form = root.querySelector("#apps-find");
  const none = root.querySelector("#apps-none");
  const more = root.querySelector("#apps-more");
  let query = { q: "", visibility: "" };
  let offset = 0;
  let admin = false;

  function row(g) {
    const name = localized(g.names, g.name, lang);
    const placeholder = el("span", { class: "ph-icon ph-file", "aria-hidden": true });
    const image = g.icon_url ? el("img", {
      src: g.icon_url,
      alt: "",
      width: "44",
      height: "44",
      loading: "lazy",
      onerror: (event) => event.currentTarget.replaceWith(placeholder),
    }) : null;
    const choices = admin ? [...CHOICES, "blocked"] : CHOICES;
    const select = el("select", { name: "visibility", "aria-label": fmt(t.label, { name }) }, choices.map((v) => el("option", { value: v, selected: (g.locked ? g.visibility : "auto") === v }, t.set[v] ?? t.states[v])));
    const apply = el("button", { type: "submit", class: "small" }, t.save);
    const remove = admin ? el("button", { type: "button", class: "small secondary danger", onclick: () => erase(g, name, remove) }, t.remove) : null;
    const awesome = g.visibility === "blocked"
      ? null
      : el("button", { type: "button", class: `small ${g.awesome ? "" : "secondary "}apps-awesome`, "aria-pressed": String(g.awesome), onclick: () => mark(g, name, li, !g.awesome, awesome) }, g.awesome ? t.unmarkAwesome : t.markAwesome);
    const notes = [g.locked ? t.manual : t.automatic, g.publish ? null : t.optedOut, g.private ? t.private : null].filter(Boolean).join(" · ");
    const li = el(
      "li",
      { class: "apps-row", "data-repo": g.repo },
      el("span", { class: "apps-art" }, image ?? placeholder),
      el(
        "div",
        { class: "apps-who" },
        el("a", { href: g.repo.startsWith("gizlet.io/") ? `/${g.repo.slice(10)}` : `/${g.repo}` }, el("b", {}, name)),
        el("small", {}, g.repo.replace(/^github\.com\//, "")),
        el("p", { class: "apps-state" }, el("span", { class: `pill ${PILL[g.visibility]}` }, t.states[g.visibility]), g.awesome ? el("span", { class: "pill ok" }, t.awesome) : null, el("span", {}, notes)),
        g.reason ? el("p", { class: "apps-reason" }, g.reason) : null,
      ),
      g.visibility === "blocked" && !admin
        ? null
        : el("form", { class: "apps-set", method: "post", onsubmit: (e) => (e.preventDefault(), set(g, name, li, select.value, apply)) }, select, apply, awesome, remove),
    );
    return li;
  }

  function mark(g, name, li, on, button) {
    busy(button, async () => {
      const { gizlet } = await api(on ? "PUT" : "DELETE", `/api/v1/me/apps/${g.repo}/marks/awesome`);
      li.replaceWith(row(gizlet));
      say(fmt(t.saved, { name, state: on ? t.awesome : t.states[gizlet.visibility] }));
    });
  }

  function set(g, name, li, visibility, button) {
    if (visibility === "unpublished" && g.visibility !== "unpublished" && !confirm(fmt(t.confirmTakeDown, { name }))) return;
    if (visibility === "blocked" && g.visibility !== "blocked" && !confirm(fmt(t.confirmBlock, { name, repo: g.repo }))) return;
    busy(button, async () => {
      const { gizlet } = await api("POST", `/api/v1/me/apps/${g.repo}/visibility`, { visibility });
      li.replaceWith(row(gizlet));
      say(fmt(t.saved, { name, state: t.states[gizlet.visibility] }));
    });
  }

  function erase(g, name, button) {
    if (!confirm(fmt(t.confirmDelete, { name, repo: g.repo }))) return;
    busy(button, async () => {
      await api("DELETE", `/api/v1/me/apps/${g.repo}`);
      const entry = [...list.children].find((item) => item.dataset.repo === g.repo);
      if (entry) {
        entry.remove();
        offset--;
        list.hidden = !list.children.length;
        none.hidden = list.children.length > 0;
      }
      say(fmt(t.deleted, { name }));
    });
  }

  async function load(append) {
    const params = new URLSearchParams({ ...query, offset: String(offset) });
    const { gizlets, more: hasMore, admin: isAdmin } = await api("GET", `/api/v1/me/apps?${params}`);
    admin = isAdmin;
    if (!append) list.replaceChildren();
    list.append(...gizlets.map(row));
    offset += gizlets.length;
    list.hidden = !list.children.length;
    none.hidden = list.children.length > 0;
    more.hidden = !hasMore;
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    query = { q: form.elements.q.value.trim(), visibility: form.elements.visibility.value };
    offset = 0;
    busy(form.querySelector('button[type="submit"]'), () => load(false));
  }, { signal });
  form.elements.visibility.addEventListener("change", () => form.requestSubmit(), { signal });
  more.addEventListener("click", () => busy(more, () => load(true)), { signal });

  // Loaded before router.js mounts the next tab's script: one request at a time.
  await load(false).catch((err) => say(err.message));
}
