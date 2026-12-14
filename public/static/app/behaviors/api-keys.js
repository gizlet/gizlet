// Personal API keys in Account > Security. Only the read-only input holds a revealed secret.
import { fmt, t } from "../auth.js";
import { caller, el } from "../client.js";
import { moment } from "../text.js";

const PATH = "/api/v1/me/api-keys";
const LIMIT = 10;

export function manageKeys(root, signal, say) {
  const s = t.apiKeys;
  const api = caller({ requestFailed: t.requestFailed, errors: { bad_name: s.badName, too_many: s.full, bad_scopes: s.noScope } });
  const fold = root.querySelector("#api-key-fold");
  const form = root.querySelector("#api-key-create");
  const input = form.elements.name;
  // What the key may do (src/api-keys.ts KEY_SCOPES): the user's own APIs, publishing hosted gizlets, or both.
  const scopes = [...form.querySelectorAll('input[name="scope"]')];
  const create = form.querySelector("button");
  const reveal = root.querySelector("#api-key-reveal");
  const secret = reveal.querySelector("input");
  const copy = reveal.querySelector("#api-key-copy");
  const status = root.querySelector("#api-key-state");
  const retry = root.querySelector("#api-key-retry");
  const list = root.querySelector("#api-key-list");
  const lang = root.ownerDocument.documentElement.lang;
  let visit = null;
  let pendingWrite = null;
  let loaded = false;
  let revealedId = null;

  function clearSecret() {
    revealedId = null;
    secret.value = "";
    reveal.hidden = true;
    form.hidden = false;
    copy.textContent = t.copy;
  }

  function controls() {
    create.disabled = input.disabled = !loaded || !!pendingWrite || list.children.length >= LIMIT;
    for (const box of scopes) box.disabled = input.disabled;
    for (const button of list.querySelectorAll("button")) button.disabled = !loaded || !!pendingWrite;
  }

  function row({ id, name, prefix, scopes: can = ["account"], created_at }) {
    return el("li", { class: "set-row", "data-id": id },
      el("span", { class: "set-icon grey" }, el("span", { class: "ph-icon ph-key", "aria-hidden": "true" })),
      el("span", { class: "set-lab" },
        el("span", { class: "set-title" },
          el("b", {}, name),
          ...can.map((x) => el("span", { class: "set-chip" }, s.scopeNames[x] ?? x))),
        el("small", {}, el("code", {}, `${prefix}…`), ` · ${fmt(s.created, { date: moment(lang, created_at) })}`)),
      el("span", { class: "set-ctl" },
        el("button", { type: "button", class: "secondary small", "aria-label": fmt(s.revokeFor, { name }) }, s.revoke)));
  }

  async function load(here) {
    loaded = false;
    controls();
    retry.hidden = list.hidden = true;
    status.textContent = s.loading;
    try {
      // A create or revoke from an earlier visit may still be committing. List after it settles.
      await pendingWrite;
      if (visit !== here) return;
      const { keys } = await api("GET", PATH);
      if (visit !== here) return;
      list.replaceChildren(...keys.map(row));
      list.hidden = keys.length === 0;
      if (fold && keys.length === 0) fold.open = true;
      status.textContent = keys.length >= LIMIT ? s.full : keys.length ? fmt(s.count, { n: keys.length }) : s.empty;
      loaded = true;
      controls();
    } catch {
      if (visit !== here) return;
      status.textContent = s.loadFailed;
      retry.hidden = false;
    }
  }

  function activate(open) {
    if (!!visit === open) return;
    visit = open ? {} : null;
    if (open) return void load(visit);
    clearSecret();
    form.reset();
    input.setCustomValidity("");
    list.replaceChildren();
    loaded = false;
    controls();
  }
  signal.addEventListener("abort", () => activate(false), { once: true });
  addEventListener("pagehide", () => activate(false), { signal });
  addEventListener("pageshow", (e) => {
    if (e.persisted) activate(!root.querySelector("#panel-security").hidden);
  }, { signal });

  function write(method, path, body, success) {
    if (!visit || !loaded || pendingWrite) return;
    const here = visit;
    pendingWrite = api(method, path, body).then((data) => {
      if (visit === here) success(data);
    }).catch((err) => {
      if (visit === here) say(err.code === "too_many" ? s.full : err.code === "bad_name" ? s.badName : err.code === "bad_scopes" ? s.noScope : s.writeFailed);
    }).finally(() => {
      pendingWrite = null;
      if (visit === here) load(here);
    });
    controls();
  }

  retry.addEventListener("click", () => load(visit), { signal });
  input.addEventListener("input", () => input.setCustomValidity(""), { signal });
  for (const box of scopes) box.addEventListener("change", () => scopes[0].setCustomValidity(""), { signal });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (create.disabled || !reveal.hidden) return;
    const name = input.value.trim();
    if (!name || [...name].length > 64) {
      input.setCustomValidity(s.badName);
      input.reportValidity();
      return;
    }
    const chosen = scopes.filter((box) => box.checked).map((box) => box.value);
    if (!chosen.length) {
      scopes[0].setCustomValidity(s.noScope);
      scopes[0].reportValidity();
      return;
    }
    write("POST", PATH, { name, scopes: chosen }, ({ key, id }) => {
      revealedId = id;
      form.reset();
      form.hidden = true;
      secret.value = key;
      reveal.hidden = false;
      secret.focus();
      secret.select();
    });
  }, { signal });
  root.querySelector("#api-key-done").addEventListener("click", () => {
    clearSecret();
    (input.disabled ? list.querySelector("button") : input)?.focus();
  }, { signal });
  copy.addEventListener("click", async () => {
    const id = revealedId;
    if (!id) return;
    try {
      await navigator.clipboard.writeText(secret.value);
      if (revealedId === id) copy.textContent = t.copied;
    } catch {
      if (revealedId === id) {
        secret.focus();
        secret.select();
      }
    }
  }, { signal });
  list.addEventListener("click", (e) => {
    const item = e.target.closest("button")?.closest("li");
    if (!item || !confirm(fmt(s.confirm, { name: item.querySelector("b").textContent }))) return;
    const id = item.dataset.id;
    write("DELETE", `${PATH}/${encodeURIComponent(id)}`, undefined, () => {
      if (revealedId === id) clearSecret();
    });
  }, { signal });
  return activate;
}
