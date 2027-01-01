// Explore's display preferences and private bookmarks (browser-local when signed out, account-synced when signed in).
import { html } from "../html.js";
import { fmt } from "../text.js";
import { icon, nameOf, pageOf } from "../ui.js";

const MODE = "gizlet-gallery-view";
export const SAVED_KEY = "gizlet-browser-bookmarks";
const MAX_BOOKMARKS = 500;
const modes = ["covers", "boxes", "loose"];

// Display mode is purely an ephemeral view toggle, so an in-memory fallback is fine when storage is disabled.
let modeMemory;
function readMode() {
  try { return localStorage.getItem(MODE) ?? modeMemory; } catch { return modeMemory; }
}
function writeMode(value) {
  modeMemory = value;
  try { localStorage.setItem(MODE, value); } catch { /* View preference only. */ }
}

const GITHUB_OWNER = /^[a-z0-9](?:[a-z0-9-]{0,38})$/;
const HOSTED_HANDLE = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/;
const REPO_NAME = /^[a-z0-9._-]{1,100}$/;

/** Normalize a bookmark key to canonical lowercase (`github.com/<owner>/<repo>` or `gizlet.io/<handle>/<slug>`). */
export function normalizeBookmarkKey(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 200) return null;
  const parts = trimmed.split("/");
  if (parts.length !== 3) return null;
  const host = parts[0].toLowerCase();
  const owner = parts[1].toLowerCase();
  const name = parts[2].toLowerCase();
  if (name === "." || name === ".." || !REPO_NAME.test(name)) return null;
  if (host === "github.com") return GITHUB_OWNER.test(owner) ? `github.com/${owner}/${name}` : null;
  if (host === "gizlet.io") return HOSTED_HANDLE.test(owner) ? `gizlet.io/${owner}/${name}` : null;
  return null;
}

/** Parse serialized local bookmarks (oldest-to-newest) into canonical unique keys. */
export function parseLocalBookmarks(raw) {
  if (!raw) return { keys: [], normalized: false };
  try {
    const values = JSON.parse(raw);
    if (!Array.isArray(values)) return { keys: [], normalized: false };
    const seen = new Set();
    let normalized = false;
    for (const item of values) {
      const key = normalizeBookmarkKey(item);
      if (!key) { normalized = true; continue; }
      if (key !== item || seen.has(key)) normalized = true;
      seen.add(key);
    }
    return { keys: [...seen], normalized };
  } catch {
    return { keys: [], normalized: false };
  }
}

/** Read local bookmarks from storage without inventing a silent in-memory fallback. */
export function readLocalBookmarks(storage) {
  try {
    const store = storage === undefined ? globalThis.localStorage : storage;
    if (!store) return { keys: [], unreadable: true };
    const raw = store.getItem(SAVED_KEY) ?? null;
    const parsed = parseLocalBookmarks(raw);
    if (parsed.normalized && raw !== null) {
      try {
        if (parsed.keys.length) store.setItem(SAVED_KEY, JSON.stringify(parsed.keys));
        else store.removeItem(SAVED_KEY);
      } catch { /* Storage is read-only; keep normalized keys for this render. */ }
    }
    return { keys: parsed.keys, unreadable: false };
  } catch {
    return { keys: [], unreadable: true };
  }
}

/** Write local bookmarks (oldest-to-newest) to storage. Returns false when storage rejects writes. */
export function writeLocalBookmarks(keys, storage) {
  try {
    const store = storage === undefined ? globalThis.localStorage : storage;
    if (!store) return false;
    if (!keys.length) store.removeItem(SAVED_KEY);
    else store.setItem(SAVED_KEY, JSON.stringify(keys));
    return true;
  } catch {
    return false;
  }
}

/** Remove only `consumed` canonical keys from localStorage, preserving any keys added concurrently. */
export function pruneLocalBookmarks(consumed, storage) {
  const local = readLocalBookmarks(storage);
  if (local.unreadable) return { remaining: [], pruned: false, failed: false };
  const drop = new Set(consumed);
  const remaining = local.keys.filter((item) => !drop.has(item));
  if (remaining.length === local.keys.length) return { remaining, pruned: false, failed: false };
  if (!writeLocalBookmarks(remaining, storage)) return { remaining: local.keys, pruned: false, failed: true };
  return { remaining, pruned: true, failed: false };
}

/** Apply a single cross-tab bookmark delta without clobbering concurrent writes from other tabs. */
export function applyBookmarkDelta(current, delta) {
  if (!delta || delta.type !== "set") return null;
  const key = normalizeBookmarkKey(delta.key);
  if (!key) return null;
  const next = new Set(current);
  if (delta.saved) return new Set([key, ...next]);
  next.delete(key);
  return next;
}

let toastTimer;
function toast(text) {
  let el = document.querySelector(".toast.bookmarks");
  if (!el) el = Object.assign(document.createElement("p"), { className: "toast bookmarks", role: "alert" });
  const host = document.querySelector("dialog[open]") ?? document.body;
  if (el.parentElement !== host) host.append(el);
  el.textContent = text;
  el.classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("on"), 5500);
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
  apply(requested ?? readMode() ?? (boxes ? "boxes" : "covers"));
  controls.hidden = false;
  controls.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-mode]");
    if (button) {
      writeMode(button.dataset.mode);
      apply(button.dataset.mode);
    }
  }, { signal });
}

function bookmarks(root, signal) {
  const trigger = root.querySelector("[data-saved-open]");
  const dialog = root.querySelector(".saved-dialog");
  if (!trigger || !dialog?.showModal) return;
  const t = JSON.parse(dialog.dataset.labels);
  const scopeEl = dialog.querySelector("[data-saved-scope]");
  const scopeText = dialog.querySelector("[data-saved-scope-text]");
  const signInLink = dialog.querySelector("[data-saved-signin]");
  const alertEl = dialog.querySelector("[data-saved-alert]");
  const list = dialog.querySelector("ul");
  const notice = dialog.querySelector("[role=status]");
  const more = dialog.querySelector("[data-saved-more]");
  const moreLabel = more.textContent;
  const lang = document.documentElement.lang;

  // Kept newest-first so dialog rendering and cloud responses share one order.
  let saved = new Set();
  let mode = "local";
  let storageBlocked = false;
  let hasUnmergedLocal = false;
  let needsLocalPrune = false;
  let cloudSyncSeq = 0;
  const inFlight = new Set();
  let pending, queue;

  let channel = null;
  try {
    if (typeof BroadcastChannel === "function") channel = new BroadcastChannel("gizlet-bookmarks");
  } catch { /* Restricted browsing contexts may disallow BroadcastChannel. */ }

  function setAlert(text) {
    if (!alertEl) return;
    alertEl.textContent = text;
    alertEl.hidden = !text;
  }

  function paintScope() {
    if (signInLink) signInLink.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
    const synced = mode === "cloud";
    if (scopeText) scopeText.textContent = synced ? t.synced : t.local;
    if (signInLink) signInLink.hidden = synced;
    scopeEl?.classList.toggle("is-synced", synced);
  }

  function paint() {
    const count = trigger.querySelector("b");
    count.textContent = String(saved.size);
    count.hidden = !saved.size;
    for (const b of root.querySelectorAll("[data-bookmark]")) {
      const key = normalizeBookmarkKey(b.dataset.bookmark);
      const on = key !== null && saved.has(key);
      b.setAttribute("aria-pressed", String(on));
      b.setAttribute("aria-label", on ? b.dataset.remove : b.dataset.save);
      b.title = on ? b.dataset.remove : b.dataset.save;
      b.hidden = false;
    }
  }

  function syncLocal() {
    const local = readLocalBookmarks();
    storageBlocked = local.unreadable;
    saved = new Set(local.keys.slice().reverse());
    if (storageBlocked && mode === "local") setAlert(t.storageBlocked);
    paint();
    return local;
  }

  async function init() {
    syncLocal();
    paintScope();
    try {
      const res = await fetch("/api/v1/me/bookmarks", { credentials: "same-origin", cache: "no-store", signal });
      if (signal.aborted) return;
      if (res.status === 401) {
        mode = "local";
        paintScope();
        if (storageBlocked) setAlert(t.storageBlocked);
        return;
      }
      if (!res.ok) {
        mode = "offline";
        paintScope();
        return;
      }
      const data = await res.json();
      if (signal.aborted) return;
      const cloudKeys = Array.isArray(data.bookmarks) ? data.bookmarks.map(normalizeBookmarkKey).filter(Boolean) : [];
      mode = "cloud";
      storageBlocked = false;
      setAlert("");
      const latestLocal = readLocalBookmarks().keys;
      if (latestLocal.length > 0) {
        let pendingLocal = latestLocal;
        let currentCloud = cloudKeys;
        let limitAlerted = false;
        let mergeFailed = false;
        let pruneFailed = false;
        for (let pass = 0; pass < 3 && pendingLocal.length > 0; pass++) {
          const localOverflow = pendingLocal.length > MAX_BOOKMARKS;
          const mergeKeys = localOverflow ? pendingLocal.slice(-MAX_BOOKMARKS) : pendingLocal;
          try {
            const mergeRes = await fetch("/api/v1/me/bookmarks/merge", {
              method: "POST",
              credentials: "same-origin",
              cache: "no-store",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ repos: mergeKeys }),
              signal,
            });
            if (signal.aborted) return;
            if (!mergeRes.ok) { mergeFailed = true; break; }
            const merged = await mergeRes.json();
            if (signal.aborted) return;
            currentCloud = Array.isArray(merged.bookmarks) ? merged.bookmarks.map(normalizeBookmarkKey).filter(Boolean) : currentCloud;
            // Remove only the submitted batch from localStorage so concurrent writes from another
            // signed-out tab are preserved and picked up on the next pass (or next load).
            const prune = pruneLocalBookmarks(pendingLocal);
            if ((merged.limit_reached || localOverflow) && !limitAlerted) {
              limitAlerted = true;
              const msg = fmt(t.tooMany, { n: String(MAX_BOOKMARKS) });
              setAlert(msg);
              toast(msg);
            }
            if (prune.failed) {
              pruneFailed = true;
              break;
            }
            pendingLocal = prune.remaining;
          } catch {
            if (signal.aborted) return;
            mergeFailed = true;
            break;
          }
        }
        hasUnmergedLocal = mergeFailed || (!pruneFailed && pendingLocal.length > 0);
        needsLocalPrune = hasUnmergedLocal || pruneFailed;
        saved = hasUnmergedLocal ? new Set([...pendingLocal.slice().reverse(), ...currentCloud]) : new Set(currentCloud);
        if (mergeFailed) setAlert(t.syncFailed);
        else if (pruneFailed && !limitAlerted) setAlert(t.storageBlocked);
        channel?.postMessage({ type: "refresh" });
      } else {
        saved = new Set(cloudKeys);
      }
      paintScope();
      paint();
    } catch {
      if (signal.aborted) return;
      mode = "offline";
      paintScope();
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
    queue = [...saved];
    load();
  }

  async function setSaved(key, wantSaved, button) {
    await ready;
    if (signal.aborted || !key || inFlight.has(key)) return false;
    if (mode === "cloud") {
      inFlight.add(key);
      if (button) button.disabled = true;
      try {
        const res = await fetch(`/api/v1/me/bookmarks/${key}`, {
          method: wantSaved ? "PUT" : "DELETE",
          credentials: "same-origin",
          cache: "no-store",
          signal,
        });
        if (signal.aborted) return false;
        if (res.status === 401) {
          mode = "local";
          saved = new Set();
          paintScope();
          paint();
          setAlert(t.sessionExpired);
          toast(t.sessionExpired);
          if (dialog.open) refresh();
          return false;
        }
        if (res.status === 409) {
          const data = await res.json().catch(() => null);
          const msg = fmt(t.tooMany, { n: String(data?.error?.max ?? MAX_BOOKMARKS) });
          setAlert(msg);
          toast(msg);
          return false;
        }
        if (!res.ok) {
          const msg = res.status === 403 ? t.unavailable : t.syncFailed;
          toast(msg);
          return false;
        }
        setAlert("");
        if (wantSaved) saved = new Set([key, ...saved]);
        else {
          saved.delete(key);
          if (needsLocalPrune) {
            const prune = pruneLocalBookmarks([key]);
            if (prune.failed) setAlert(t.storageBlocked);
            else if (!prune.remaining.length) {
              needsLocalPrune = false;
              hasUnmergedLocal = false;
            }
          }
        }
        paint();
        channel?.postMessage({ type: "set", key, saved: wantSaved });
        return true;
      } catch {
        if (!signal.aborted) toast(t.syncFailed);
        return false;
      } finally {
        inFlight.delete(key);
        if (button) button.disabled = false;
      }
    }

    const next = wantSaved ? new Set([key, ...saved]) : new Set(saved);
    if (!wantSaved) next.delete(key);
    if (!writeLocalBookmarks([...next].reverse())) {
      storageBlocked = true;
      setAlert(t.storageBlocked);
      toast(t.storageBlocked);
      return false;
    }
    storageBlocked = false;
    setAlert("");
    saved = next;
    paint();
    return true;
  }

  trigger.hidden = false;
  const ready = init();

  trigger.addEventListener("click", async () => {
    dialog.showModal();
    await ready;
    if (dialog.open) refresh();
  }, { signal });
  dialog.addEventListener("close", () => { if (!dialog.open) cancel(); }, { signal });
  dialog.querySelector("[data-saved-close]").addEventListener("click", () => dialog.close(), { signal });
  signInLink?.addEventListener("click", () => dialog.close(), { signal });
  more.addEventListener("click", load, { signal });
  list.addEventListener("click", async (e) => {
    if (e.target.closest("a")) dialog.close();
    const b = e.target.closest("[data-forget]");
    if (!b) return;
    const key = normalizeBookmarkKey(b.dataset.forget);
    if (!key) return;
    const ok = await setSaved(key, false, b);
    if (!ok) return;
    b.closest("li")?.remove();
    if (!list.children.length) load();
  }, { signal });
  root.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-bookmark]");
    if (!b) return;
    const key = normalizeBookmarkKey(b.dataset.bookmark);
    if (!key) return;
    await ready;
    if (signal.aborted) return;
    await setSaved(key, !saved.has(key), b);
  }, { signal });
  window.addEventListener("storage", (e) => {
    if (mode === "cloud") return;
    if (e.key === SAVED_KEY || e.key === null) {
      syncLocal();
      if (dialog.open) refresh();
    }
  }, { signal });
  async function reloadCloud() {
    const seq = ++cloudSyncSeq;
    try {
      const res = await fetch("/api/v1/me/bookmarks", { credentials: "same-origin", cache: "no-store", signal });
      if (signal.aborted || seq !== cloudSyncSeq || mode !== "cloud") return;
      if (res.status === 401) {
        mode = "local";
        saved = new Set();
        paintScope();
        paint();
        if (dialog.open) refresh();
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      if (signal.aborted || seq !== cloudSyncSeq || mode !== "cloud") return;
      const cloudKeys = Array.isArray(data.bookmarks) ? data.bookmarks.map(normalizeBookmarkKey).filter(Boolean) : [];
      if (hasUnmergedLocal) {
        const local = readLocalBookmarks();
        saved = new Set([...local.keys.slice().reverse(), ...cloudKeys]);
      } else {
        saved = new Set(cloudKeys);
      }
      paint();
      if (dialog.open) refresh();
    } catch { /* Keep current state if the background refresh failed. */ }
  }

  channel?.addEventListener("message", (e) => {
    if (mode !== "cloud") return;
    if (e.data?.type === "refresh") {
      void reloadCloud();
      return;
    }
    const next = applyBookmarkDelta(saved, e.data);
    if (!next) return;
    saved = next;
    paint();
    if (dialog.open) refresh();
  }, { signal });
  signal.addEventListener("abort", () => {
    cancel();
    dialog.close();
    channel?.close();
  }, { once: true });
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
