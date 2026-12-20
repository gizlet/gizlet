// Explore's display preferences and private, browser-local bookmarks.
import { html } from "../html.js";
import { fmt } from "../text.js";
import { icon, nameOf, pageOf } from "../ui.js";

const MODE = "gizlet-gallery-view";
const SAVED = "gizlet-browser-bookmarks";
const modes = ["covers", "boxes", "loose"];
const memory = new Map();
function read(key) {
  try { return localStorage.getItem(key) ?? memory.get(key); } catch { return memory.get(key); }
}
function write(key, value) {
  memory.set(key, value);
  try { localStorage.setItem(key, value); } catch { /* Storage disabled. Keep this page usable. */ }
}

function display(shelf, signal) {
  const controls = shelf.querySelector(".gallery-modes");
  if (!controls) return;
  const boxes = shelf.querySelector(".box-slot .gbx-take");
  const buttons = controls.querySelectorAll("[data-mode]");
  controls.querySelector('[data-mode="boxes"]').hidden = !boxes;
  function apply(mode) {
    if (mode === "carts") mode = "boxes";
    if (!modes.includes(mode) || (mode === "boxes" && !boxes)) mode = "covers";
    shelf.dataset.galleryView = mode;
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
    for (const article of shelf.querySelectorAll("[data-feature-item]")) {
      const box = article.querySelector(".box-slot");
      const open = article.querySelector("[data-unbox]");
      const boxed = mode === "boxes" && !!box.querySelector(".gbx-take");
      box.hidden = !boxed;
      if (open) open.hidden = !boxed;
      article.querySelector(".gallery-print").hidden = boxed;
      article.querySelector(".gallery-cover").hidden = mode === "loose";
      article.querySelector(".gallery-loose").hidden = mode !== "loose";
    }
  }
  const requested = new URL(location.href).searchParams.get("view");
  apply(requested ?? read(MODE) ?? (boxes ? "boxes" : "covers"));
  controls.hidden = false;
  controls.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-mode]");
    if (button) {
      write(MODE, button.dataset.mode);
      apply(button.dataset.mode);
    }
  }, { signal });
}

function bookmarks(root, signal) {
  const trigger = root.querySelector("[data-saved-open]");
  const dialog = root.querySelector(".saved-dialog");
  if (!trigger || !dialog?.showModal) return;
  const t = JSON.parse(dialog.dataset.labels);
  const list = dialog.querySelector("ul");
  const notice = dialog.querySelector("[role=status]");
  const more = dialog.querySelector("[data-saved-more]");
  const moreLabel = more.textContent;
  const lang = document.documentElement.lang;
  const saved = new Set();
  let pending, queue;
  function sync() {
    saved.clear();
    try {
      const values = JSON.parse(read(SAVED) || "[]");
      if (Array.isArray(values)) for (const id of values) if (typeof id === "string" && /^(github\.com|gizlet\.io)\/[a-z0-9-]{1,39}\/[a-z0-9._-]{1,100}$/.test(id)) saved.add(id);
    } catch { /* A corrupt preference is not a list of visible works. */ }
    paint();
  }
  function paint() {
    const count = trigger.querySelector("b");
    count.textContent = String(saved.size);
    count.hidden = !saved.size;
    for (const b of root.querySelectorAll("[data-bookmark]")) {
      const on = saved.has(b.dataset.bookmark);
      b.setAttribute("aria-pressed", String(on));
      b.setAttribute("aria-label", on ? b.dataset.remove : b.dataset.save);
      b.title = on ? b.dataset.remove : b.dataset.save;
      b.hidden = false;
    }
  }
  // Never show a saved title based solely on old local data. Resolve only a page of
  // keys at a time, under the catalog's web visibility rules including takedowns.
  async function load() {
    if (pending || !dialog.open) return;
    const batch = queue.slice(0, 24);
    more.hidden = true;
    if (!batch.length) { notice.textContent = list.children.length ? "" : t.emptySaved; return; }
    const request = pending = new AbortController();
    const query = new URLSearchParams({ scope: "web", hosted: "1", channel: "dev", limit: "24" });
    for (const id of batch) query.append("repo", id);
    notice.textContent = t.loading;
    try {
      const result = await fetch(`/api/v1/gizlets?${query}`, { cache: "no-store", signal: request.signal });
      if (!result.ok) throw new Error(String(result.status));
      const { gizlets } = await result.json();
      if (pending !== request || !dialog.open) return;
      const live = new Map(gizlets.map((item) => [item.repo, item]));
      for (const id of batch) {
        if (!saved.has(id)) continue;
        const card = live.get(id);
        const name = card ? nameOf(card, lang) : t.unavailable;
        list.insertAdjacentHTML("beforeend", html`<li>
          ${card ? html`<a href="${pageOf(id)}">${card.icon_url ? html`<img src="${card.icon_url}" alt="" width="44" height="44" loading="lazy">` : icon("game-controller")}<span>${name}</span></a>` : html`<span class="note">${name}</span>`}
          <button type="button" data-forget="${id}" aria-label="${fmt(t.remove, { name })}">${icon("heart")}</button>
        </li>`.toString());
      }
      queue.splice(0, batch.length);
      notice.textContent = list.children.length ? "" : t.emptySaved;
      more.hidden = !queue.length;
      more.textContent = moreLabel;
    } catch {
      if (!request.signal.aborted) { notice.textContent = t.failed; more.textContent = t.retry; more.hidden = false; }
    } finally {
      if (pending === request) pending = undefined;
    }
  }
  function cancel() { pending?.abort(); pending = undefined; }
  function refresh() {
    cancel();
    list.replaceChildren();
    queue = Array.from(saved).reverse();
    load();
  }
  trigger.hidden = false;
  sync();
  trigger.addEventListener("click", () => { dialog.showModal(); refresh(); }, { signal });
  dialog.addEventListener("close", () => { if (!dialog.open) cancel(); }, { signal });
  dialog.querySelector("[data-saved-close]").addEventListener("click", () => dialog.close(), { signal });
  more.addEventListener("click", load, { signal });
  list.addEventListener("click", (e) => {
    if (e.target.closest("a")) dialog.close();
    const b = e.target.closest("[data-forget]");
    if (!b) return;
    saved.delete(b.dataset.forget);
    write(SAVED, JSON.stringify([...saved]));
    paint();
    b.closest("li").remove();
    if (!list.children.length) load();
  }, { signal });
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-bookmark]");
    if (!b) return;
    const key = b.dataset.bookmark;
    if (saved.has(key)) saved.delete(key);
    else saved.add(key);
    write(SAVED, JSON.stringify([...saved]));
    paint();
  }, { signal });
  window.addEventListener("storage", (e) => {
    if (e.key === SAVED || e.key === null) { memory.delete(SAVED); sync(); if (dialog.open) refresh(); }
  }, { signal });
  signal.addEventListener("abort", () => { cancel(); dialog.close(); }, { once: true });
}

export function mount(root, signal) {
  const gallery = root.querySelector("[data-gallery-view]");
  if (gallery) display(gallery, signal);
  bookmarks(root, signal);
  const input = root.querySelector(".explore-search input[type=search]");
  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented || !input || document.querySelector("dialog[open]")) return;
    if (e.target.closest?.("input,textarea,select,[contenteditable]")) return;
    e.preventDefault();
    input.focus();
    input.select();
  }, { signal });
}
