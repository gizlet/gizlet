// Personal API keys in Account > Security. Only the read-only input holds a revealed secret.
import { fmt, t } from "../auth.js";
import { caller, el } from "../staff.js";
import { moment } from "../text.js";

const PATH = "/api/v1/me/api-keys";
const LIMIT = 10;

export function manageKeys(root, signal, say) {
  const s = t.apiKeys;
  const api = caller({ requestFailed: t.requestFailed, errors: { bad_name: s.badName, too_many: s.full } });
  const form = root.querySelector("#api-key-create");
  const input = form.elements.name;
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
    for (const button of list.querySelectorAll("button")) button.disabled = !loaded || !!pendingWrite;
  }

  function row({ id, name, prefix, created_at }) {
    return el("li", { "data-id": id },
      el("div", {}, el("b", {}, name), el("small", {}, el("code", {}, `${prefix}…`)),
        el("small", {}, fmt(s.created, { date: moment(lang, created_at) }))),
      el("button", { type: "button", class: "secondary small", "aria-label": fmt(s.revokeFor, { name }) }, s.revoke));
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
      if (visit === here) say(err.code === "too_many" ? s.full : err.code === "bad_name" ? s.badName : s.writeFailed);
    }).finally(() => {
      pendingWrite = null;
      if (visit === here) load(here);
    });
    controls();
  }

  retry.addEventListener("click", () => load(visit), { signal });
  input.addEventListener("input", () => input.setCustomValidity(""), { signal });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (create.disabled || !reveal.hidden) return;
    const name = input.value.trim();
    if (!name || [...name].length > 64) {
      input.setCustomValidity(s.badName);
      input.reportValidity();
      return;
    }
    write("POST", PATH, { name }, ({ key, id }) => {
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
