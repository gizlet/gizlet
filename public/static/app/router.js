// The browser side of the site: one page that changes in place. router.js starts it once the page has painted.
//
// The Worker sends whichever page is opened whole, rendered by the views in ./views. From then on
// this script handles the site's links, its search forms and the back and forward buttons: it asks
// for the next page's data (/_data/<lang>/<path>?<query>, src/site.ts) and renders it with the same
// views, keeping the current page on screen, under a progress bar, until the next one is ready.
// A failed load leaves the page as it was and offers to try again.
//
// Pages seen before show at once from what was kept of them (here, and in the service worker's
// caches, ./sw.js), then are brought up to date if they changed. Offline, the service worker opens
// kept pages; ones never seen say so, with a button to try again.
import { readMessages, t } from "./auth.js";
import { matchLocale } from "./locales.js";
import { router } from "./nav.js";
import { watch } from "./components.js";
import { startSounds } from "./sfx.js";

const APP = new URL("./", import.meta.url).href;
/** This deploy (src/version.ts): the data of another deploy's pages is rendered by a fresh load instead. */
const VERSION = /\/static\/v-([a-z0-9]+)\//.exec(import.meta.url)?.[1] ?? "dev";
const DATA_CACHE = `gizlet-data-${VERSION}`;
/** What each view does once on screen (./behaviors). */
const BEHAVIORS = {
  home: ["ticker", "hero", "sheet", "community"],
  explore: ["explore-filters", "explore-tags", "sheet", "community", "platform-gallery", "game-box", "featured"],
  developer: ["sheet", "community"],
  card: ["card", "sheet", "community"],
  gizlet: ["devices", "community", "code-copy"],
  "quality-report": ["quality-report"],
  install: ["devices", "install-fan"],
  handheld: ["flash-steps"],
  create: ["details-target"],
  login: ["login"],
  "reset-password": ["reset-password"],
  device: ["device"],
  lan: ["lan"],
  account: ["account", "code-copy"],
  cloud: ["cloud"],
  controllers: ["controllers"],
  "gizlet-manage": ["gizlet-manage"],
  post: ["blog-toc", "blog-frame", "blog-helpful", "code-copy"],
};
/** Paths that are not pages of this site: downloads, the API, files, redirects elsewhere. */
const NOT_PAGES = /^\/(?:assets|api|static|sdk\/|play\/|blog-frame\/|_[a-z]|status(?:$|[/?])|flash\/|blog\/feed\.xml|blog\/[a-z0-9-]+\.md$|llms\.txt$|sw\.js|favicon\.ico)/;
/** Kept data newer than this is shown without asking again; older data is shown and then refreshed. */
const FRESH_MS = 15_000;
const LOAD_TIMEOUT_MS = 30_000;

const main = document.querySelector("main");
// Drop-downs, tabs and menus get their scripts wherever they are on the page (components.js).
watch(document.body);
// Pointing at and pressing things sounds like a handheld's menus (sfx.js).
startSounds();
let here = location.pathname + location.search;
/** This history entry's place in the session, so a Back or Forward the page refuses can be undone. */
let at = history.state?.at ?? 0;
let seq = 0;
let mounted = null;
let pendingSubmit = null;
function clearPendingSubmit() {
  pendingSubmit?.undo();
  pendingSubmit = null;
}
const memory = new Map();

// --- Loading ---------------------------------------------------------------------------------------

const langOf = (url) => matchLocale(url.searchParams.get("lang")) ?? document.documentElement.lang ?? "en";
const dataUrl = (url, lang = langOf(url)) => `/_data/${lang}${url.pathname}${url.search}`;

const imports = new Map();
const load = (path) => {
  if (!imports.has(path)) imports.set(path, import(`${APP}${path}`).catch((e) => (imports.delete(path), Promise.reject(e))));
  return imports.get(path);
};
const viewModule = (name) => load(`views/${name}.js`);
const messages = (lang) => load(`i18n/${lang}.js`).then((m) => m.default);

async function cached(key) {
  const kept = memory.get(key);
  if (kept) return kept;
  try {
    const res = await (await caches.open(DATA_CACHE)).match(key);
    if (res) return { text: await res.text(), at: Date.parse(res.headers.get("date") ?? "") || 0 };
  } catch {
    // No Cache API (an insecure origin): only what this page kept.
  }
  return null;
}

class LoadError extends Error {
  constructor(kind) {
    super(kind);
    this.kind = kind;
  }
}

/**
 * A page's data from the network (through the service worker, which keeps a copy). A request already
 * out for it (its link was pointed at, say) is answered with the same answer, not sent again, unless
 * someone signed in or out since it was sent (router.forget).
 */
const asking = new Map();
let signedInAs = 0;
function fetchData(key) {
  let answer = asking.get(key);
  if (!answer) {
    answer = requestData(key).finally(() => asking.get(key) === answer && asking.delete(key));
    asking.set(key, answer);
  }
  return answer;
}

async function requestData(key) {
  const asker = signedInAs;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), LOAD_TIMEOUT_MS);
  try {
    const res = await fetch(key, { headers: { accept: "application/json" }, credentials: "same-origin", cache: "no-cache", signal: abort.signal });
    if (!(res.headers.get("content-type") ?? "").startsWith("application/json")) throw new LoadError(res.status >= 500 ? "failed" : "page");
    const text = await res.text();
    const kept = { text, at: Date.now() };
    // Someone's own page (the account page's data is `no-store`) is shown, never kept; nor is an
    // answer for whoever was signed in before.
    if (asker === signedInAs && !/no-store/.test(res.headers.get("cache-control") ?? "")) {
      memory.set(key, kept);
      if (memory.size > 60) memory.delete(memory.keys().next().value);
    }
    return kept;
  } catch (e) {
    if (e instanceof LoadError) throw e;
    throw new LoadError(navigator.onLine === false ? "offline" : "failed");
  } finally {
    clearTimeout(timer);
  }
}

// --- Progress and errors ---------------------------------------------------------------------------

const bar = document.createElement("div");
bar.className = "nav-progress";
bar.setAttribute("aria-hidden", "true");
document.body.append(bar);
let barTimer;
function busy(on) {
  clearTimeout(barTimer);
  if (on) {
    barTimer = setTimeout(() => {
      bar.classList.remove("done");
      bar.classList.add("on");
    }, 120);
  } else if (bar.classList.contains("on")) {
    // Run to the end, then fade.
    bar.classList.replace("on", "done");
  }
}

const notice = document.createElement("div");
notice.className = "nav-error";
notice.setAttribute("role", "alert");
notice.hidden = true;
document.body.append(notice);
let retry = null;
let retryTimer;
let retries = 0;
function fail(kind, again) {
  retry = again;
  // It also tries again by itself, less and less often, for connections that come back without saying so.
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => retry?.(), Math.min(5000 * 2 ** retries++, 30_000));
  const s = t.nav ?? {};
  notice.replaceChildren(Object.assign(document.createElement("span"), { textContent: kind === "offline" ? s.offline : s.failed }));
  const button = Object.assign(document.createElement("button"), { type: "button", textContent: s.retry, className: "small" });
  button.addEventListener("click", () => retry?.());
  notice.append(button);
  notice.hidden = false;
}
function clearFailure() {
  notice.hidden = true;
  retry = null;
  clearTimeout(retryTimer);
}
// Back online: try again by itself, once the connection has had a moment to come up.
addEventListener("online", () => setTimeout(() => retry?.(), 1000));

// --- Rendering ---------------------------------------------------------------------------------------

/**
 * The colours and patterns of the gizlets a page shows. The page sent whole links them as stylesheets
 * (/_theme/..., /_patterns.css?...); a page changed in place gets the same rules written here from its
 * data (theme.js), which needs no request. Browsers without constructed stylesheets link them instead.
 */
const pageSheet = typeof CSSStyleSheet === "function" && "adoptedStyleSheets" in document && "replaceSync" in CSSStyleSheet.prototype ? new CSSStyleSheet() : null;

/** Link the page's stylesheets (gizlets' colours and patterns) and wait for them, so nothing shows unstyled. */
function linkStyles(hrefs) {
  const have = new Map([...document.head.querySelectorAll("link[data-page]")].map((l) => [l.getAttribute("href"), l]));
  const waits = [];
  for (const href of hrefs) {
    if (have.has(href)) continue;
    const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href });
    link.dataset.page = "";
    waits.push(new Promise((done) => {
      link.onload = link.onerror = done;
      setTimeout(done, 3000);
    }));
    document.head.append(link);
  }
  return Promise.all(waits);
}
function unlinkStyles(hrefs) {
  for (const link of document.head.querySelectorAll("link[data-page]")) if (!hrefs.includes(link.getAttribute("href"))) link.remove();
}

function unmount() {
  clearPendingSubmit();
  mounted?.abort();
  mounted = null;
  delete main.dataset.ready;
}
/** Attach the view's page scripts; `<main data-ready>` says they are (tests wait for it). */
async function mount(view) {
  unmount();
  const controller = new AbortController();
  mounted = controller;
  const pending = (BEHAVIORS[view] ?? []).map((name) => [
    name,
    load(`behaviors/${name}.js`).then(
      (behavior) => ({ behavior }),
      (error) => ({ error }),
    ),
  ]);
  for (const [name, promise] of pending) {
    const result = await promise;
    if (controller.signal.aborted) return;
    try {
      if ("error" in result) throw result.error;
      await result.behavior.mount(main, controller.signal);
    } catch (e) {
      if (name === "install-fan") {
        const choose = main.querySelector("#choose");
        choose?.classList.remove("fan-enhanced");
        choose?.classList.add("fan-failed");
      }
      console.error("page script failed", name, e);
    }
  }
  if (!controller.signal.aborted) {
    main.dataset.ready = "";
    const queued = pendingSubmit;
    clearPendingSubmit();
    if (queued && queued.form.isConnected && (!queued.submitter || queued.submitter.isConnected)) {
      queued.submitter ? queued.form.requestSubmit(queued.submitter) : queued.form.requestSubmit();
    }
    syncCompanion();
  }
}

function scrollFor(url, scroll) {
  if (scroll != null) return scrollTo(0, scroll);
  const id = decodeURIComponent(url.hash.slice(1));
  const target = id && document.getElementById(id);
  if (target) target.scrollIntoView();
  else scrollTo(0, 0);
}

const still = matchMedia("(prefers-reduced-motion: reduce)");
let companion;
function syncCompanion() {
  if (still.matches) {
    companion?.abort();
    companion = null;
  } else if (!companion) {
    const controller = new AbortController();
    companion = controller;
    load("peetty.js").then(({ start }) => start(controller.signal)).catch((error) => {
      if (companion !== controller) return;
      controller.abort();
      companion = null;
      console.warn("Peetty could not start", error);
    });
  }
}
still.addEventListener("change", syncCompanion);
let latest = null;

/**
 * Change what is on screen with `update`. Another page of the site (`motion` true: a link, Back or
 * Forward to another path) fades in where the old one fades out, and nothing else on screen moves
 * (site.css, "Motion"): through a view transition where the browser has them, else by fading the new
 * page in. The same page with other filters, refreshes of the page on screen, and anyone who asks for
 * less motion get the change at once.
 */
async function change(update, motion) {
  if (!motion || still.matches || document.visibilityState !== "visible") return update();
  const root = document.documentElement;
  if (typeof document.startViewTransition === "function") {
    root.dataset.motion = "";
    const before = main.getBoundingClientRect().top;
    const transition = document.startViewTransition(() => {
      update();
      // The old page is drawn where the new one starts: move it back to where it was on screen.
      root.style.setProperty("--page-shift", `${Math.round(before - main.getBoundingClientRect().top)}px`);
    });
    transition.ready.catch(() => {});
    transition.finished.catch(() => {}).then(() => {
      if (transition !== latest) return;
      delete root.dataset.motion;
      root.style.removeProperty("--page-shift");
    });
    latest = transition;
    // A transition the browser skips (another one started) still runs `update`.
    return transition.updateCallbackDone;
  }
  update();
  main.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: "ease-out" });
}

/** Whether going to `url` leaves this page for another one (and so moves), or shows this one with another query. */
const elsewhere = (url) => url.pathname !== new URL(here, location.href).pathname;

/**
 * Show a page's data: `how.history` is "push", "replace" or "none" (back and forward, refreshes);
 * `how.motion` is whether it moves in (`change`).
 */
async function show(url, page, how, n) {
  const langChanged = document.documentElement.lang !== page.lang;
  const [view, layout, strings, community, theme] = await Promise.all([
    viewModule(page.view),
    load("layout.js"),
    messages(page.lang),
    langChanged ? load("behaviors/community.js") : null,
    load("theme.js"),
  ]);
  const ctx = { lang: page.lang, t: strings, path: url.pathname, search: url.search.slice(1), origin: location.origin, version: VERSION };
  const styles = layout.viewSheets(page.view, VERSION);
  const css = pageSheet ? theme.pageCss(view.shows?.(page.data) ?? []) : null;
  if (css === null) styles.push(...(view.styles?.(page.data) ?? []));
  if (styles.length) await linkStyles(styles);
  if (n !== seq) return;
  const keepScroll = how.history === "none" && how.scroll === "keep" ? scrollY : null;
  const pushing = how.history === "push" && !history.state?.sheet;
  // Where the page being left was scrolled to, before the change moves anything.
  if (pushing) history.replaceState({ ...history.state, scroll: scrollY }, "");
  let shown = false;
  await change(() => {
    if (n !== seq) return;
    shown = true;
    unmount();
    // A gizlet's sheet (behaviors/sheet.js) is not a page of its own: what opens from it takes its place.
    if (pushing) history.pushState({ scroll: 0, at: ++at }, "", url);
    else if (how.history !== "none") history.replaceState({ scroll: 0, at }, "", url);
    here = location.pathname + location.search;
    document.title = view.title(page.data, strings, page.lang);
    layout.syncAlternates(view, page.data, strings);
    if (langChanged) {
      document.documentElement.lang = page.lang;
      document.querySelector("#i18n").textContent = JSON.stringify(strings.js);
      document.querySelector("#community-i18n").textContent = JSON.stringify(strings.community.js);
      readMessages();
      community.readMessages();
      document.querySelector("body > footer").outerHTML = layout.footer(ctx).toString();
      navigator.serviceWorker?.controller?.postMessage({ type: "language" });
    }
    document.querySelector("body > header").outerHTML = layout.header(ctx).toString();
    main.dataset.view = page.view;
    main.dataset.rendered = String(Date.now());
    if (css !== null) {
      pageSheet.replaceSync(css);
      if (!document.adoptedStyleSheets.includes(pageSheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, pageSheet];
    }
    main.innerHTML = layout.mainContent(view, view.render(page.data, ctx)).toString();
    unlinkStyles(styles);
    scrollFor(url, keepScroll ?? how.scroll ?? null);
  }, how.motion);
  if (shown) mount(page.view);
}

/**
 * Open a page of the site in place. Kept data shows at once (then is refreshed if old); otherwise the
 * current page stays until the new one arrives. `how.history`: "push" (a link), "replace" or "none".
 */
async function go(href, how = { history: "push" }) {
  const url = new URL(href, location.href);
  const key = dataUrl(url, how.lang);
  const n = ++seq;
  clearFailure();
  busy(false);
  // Choosing a language is remembered as the server remembers it, even when the page comes from what was kept.
  const chosen = matchLocale(url.searchParams.get("lang"));
  if (chosen) document.cookie = `lang=${chosen}; Path=/; Max-Age=31536000; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  const kept = how.fresh ? null : await cached(key);
  if (n !== seq) return;
  const keptPage = kept && JSON.parse(kept.text);
  // A kept redirect may be stale (one to sign in, say): ask again.
  if (keptPage && !keptPage.redirect) {
    try {
      await open(url, keptPage, how, n);
    } catch (e) {
      console.error(e);
      return location.assign(url);
    }
    if (kept.early || Date.now() - kept.at > FRESH_MS || memory.get(key) !== kept) refresh(url, key, kept.text, n);
    return;
  }
  busy(true);
  try {
    const fresh = await fetchData(key);
    if (n !== seq) return;
    retries = 0;
    await open(url, JSON.parse(fresh.text), how, n);
  } catch (e) {
    if (n !== seq) return;
    if (e instanceof LoadError && e.kind !== "page") return fail(e.kind, () => go(href, how));
    // Not a page this script can show (or this deploy's views failed): load it the ordinary way.
    if (!(e instanceof LoadError)) console.error(e);
    location.assign(url);
  } finally {
    if (n === seq) busy(false);
  }
}

async function open(url, page, how, n) {
  if (page.redirect) {
    const to = new URL(page.redirect, url);
    if (to.origin !== location.origin || NOT_PAGES.test(to.pathname)) return location.assign(to);
    // Keep the hash the link asked for, as a browser does through a redirect.
    if (!to.hash && url.hash) to.hash = url.hash;
    return go(to.href, { ...how, history: how.history === "none" ? "replace" : how.history, motion: how.motion && elsewhere(to) });
  }
  if (page.version !== VERSION) {
    await forgetKeptPage(url);
    // Another page was asked for meanwhile: that one is shown instead.
    if (n !== seq) return;
    return location.assign(url);
  }
  await show(url, page, how, n);
}

/**
 * Another deploy is out, whose views this page does not have, so `url` is about to be loaded whole.
 * This deploy's service worker would open the copy of it that it kept (sw.js, `PAGES`): that copy is
 * dropped, so the page comes from the network as the new deploy renders it. It registers the new
 * deploy's worker, which replaces this one's caches, and the pages after it change in place again.
 * The other kept pages and the empty page stay for offline use until then.
 */
async function forgetKeptPage(url) {
  const page = new URL(url);
  page.hash = "";
  try {
    const name = `gizlet-pages-${VERSION}`;
    if (await caches.has(name)) await (await caches.open(name)).delete(page.href, { ignoreVary: true });
  } catch {
    // No Cache API (an insecure origin), so no service worker either: the page comes from the network.
  }
}

/**
 * Bring a page shown from kept data up to date; it is shown again only if it changed and nobody is
 * typing. Data from another deploy is not loaded whole by itself: the next page opened is.
 */
async function refresh(url, key, text, n) {
  try {
    const fresh = await fetchData(key);
    if (n !== seq || fresh.text === text || here !== url.pathname + url.search) return;
    const typing = main.contains(document.activeElement) && document.activeElement.matches("input, textarea, select");
    if (typing || document.querySelector("dialog[open]")) return;
    const page = JSON.parse(fresh.text);
    // Data from another deploy: the next page opened is loaded whole (`open`), not this one by itself.
    if (!page.redirect && page.version !== VERSION) return;
    await open(url, page, { history: "none", scroll: "keep" }, n);
  } catch {
    // Offline, or the data could not be had: what was shown stays.
  }
}

// --- Links, forms and history --------------------------------------------------------------------------

const ours = (url) => url.origin === location.origin && !NOT_PAGES.test(url.pathname);

document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest?.("a[href]");
  if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
  const url = new URL(a.href, location.href);
  if (!ours(url)) return;
  const same = url.pathname + url.search === here;
  // A link within the page scrolls, as the browser does it.
  if (same && url.hash) return;
  e.preventDefault();
  if (!router.mayLeave()) return;
  const list = url.pathname === location.pathname && !url.hash && a.closest("[data-filter-list]");
  // Tags beside a gallery should keep the results in view, without jumping back above the stage.
  const anchor = list && (document.getElementById(list.dataset.filterList) ?? list);
  const scroll = anchor ? Math.min(scrollY, scrollY + anchor.getBoundingClientRect().top) : undefined;
  a.closest("details[open]")?.removeAttribute("open");
  a.closest("dialog.social-modal[open]")?.close();
  go(url.href, { history: same ? "replace" : "push", motion: elsewhere(url), scroll });
});

document.addEventListener("submit", (e) => {
  if (e.defaultPrevented) return;
  const form = e.target;
  const method = (e.submitter?.getAttribute("formmethod") ?? form.getAttribute("method") ?? "").toLowerCase();
  if (method === "dialog") return;
  // Only forms that say they are searches open a page. The others (signing in, approving a device,
  // the account) are sent by their page scripts; one sent before its script is attached waits for
  // it and replays once mounted, and never puts what was typed into an address.
  if (method !== "get") {
    e.preventDefault();
    if (!main.hasAttribute("data-ready") && main.contains(form)) {
      clearPendingSubmit();
      const submitter = e.submitter;
      const buttons = [...form.querySelectorAll('button[type="submit"]:not(:disabled), button:not([type]):not(:disabled), input[type="submit"]:not(:disabled)')];
      for (const b of buttons) b.disabled = true;
      pendingSubmit = {
        form,
        submitter,
        undo: () => {
          for (const b of buttons) b.disabled = false;
        },
      };
    }
    return;
  }
  const url = new URL(e.submitter?.getAttribute("formaction") ?? form.getAttribute("action") ?? here, location.href);
  if (!ours(url)) return;
  e.preventDefault();
  if (!router.mayLeave()) return;
  url.search = new URLSearchParams(new FormData(form, e.submitter)).toString();
  go(url.href, { history: url.pathname + url.search === here ? "replace" : "push", motion: elsewhere(url) });
});

/** The entry the browser made for a link within the page (a fragment) gets its place too. */
function placeEntry() {
  if (typeof history.state?.at === "number") at = history.state.at;
  else history.replaceState({ ...history.state, scroll: history.state?.scroll ?? 0, at: ++at }, "");
}
addEventListener("hashchange", placeEntry);

addEventListener("popstate", (e) => {
  // Only the hash changed (the browser has scrolled already), a sheet over this page opened or closed,
  // or Forward came back here before the page Back asked for arrived: this page stays, and that one is dropped.
  if (location.pathname + location.search === here || (e.state?.sheet && e.state.under === here)) {
    if (!e.state?.sheet) placeEntry();
    seq++;
    busy(false);
    clearFailure();
    return;
  }
  // The page asked to stay (unsaved work): undo Back or Forward. Its own entry comes back, which the
  // first case above keeps. An entry without a place gets this page's address back instead.
  const to = e.state?.at;
  if (to !== at && !router.mayLeave()) {
    if (typeof to === "number") return history.go(at - to);
    return history.pushState({ scroll: scrollY, at: ++at }, "", here);
  }
  const motion = elsewhere(new URL(location.href));
  if (typeof to === "number") at = to;
  go(location.href, { history: "none", scroll: e.state?.scroll ?? 0, motion });
});

// Ask for a page's data as soon as its link is pointed at, so it is there by the time it is pressed.
const asked = new Map();
/** `early`: fetched before anyone pointed at it, so it may have changed since; shown, it is asked for again. */
function prefetch(a, early = false) {
  if (navigator.connection?.saveData) return;
  const url = new URL(a.href, location.href);
  // A language link chooses the language (the server remembers it) only when it is followed.
  if (!ours(url) || url.pathname + url.search === here || url.searchParams.has("lang")) return;
  const key = dataUrl(url);
  if (Date.now() - (asked.get(key) ?? 0) < FRESH_MS) return;
  asked.set(key, Date.now());
  fetchData(key)
    .then((kept) => {
      if (early) kept.early = true;
      const { view } = JSON.parse(kept.text);
      if (view) return viewModule(view);
    })
    .catch(() => asked.delete(key));
}
let hover;
document.addEventListener("pointerover", (e) => {
  const a = e.target.closest?.("a[href]");
  clearTimeout(hover);
  if (a) hover = setTimeout(() => prefetch(a), 80);
});
document.addEventListener("touchstart", (e) => {
  const a = e.target.closest?.("a[href]");
  if (a) prefetch(a);
}, { passive: true });
document.addEventListener("focusin", (e) => {
  if (e.target.matches?.("a[href]")) prefetch(e.target);
});

// --- Starting ------------------------------------------------------------------------------------------

router.navigate = (url, { replace = false } = {}) =>
  router.mayLeave() ? go(url, { history: replace ? "replace" : "push", motion: elsewhere(new URL(url, location.href)) }) : undefined;
router.reload = () => (router.mayLeave() ? go(location.href, { history: "none", scroll: "keep", fresh: true }) : undefined);
router.forget = async () => {
  signedInAs++;
  asking.clear();
  for (const key of memory.keys()) if (/^\/_data\/[^/]+\/(?:account|device|fame|@)\b|^\/_data\/[^/]+\/@/.test(key)) memory.delete(key);
  try {
    const cache = await caches.open(DATA_CACHE);
    for (const req of await cache.keys()) if (/^\/_data\/[^/]+\/(?:account|device|fame)\b|^\/_data\/[^/]+\/@/.test(new URL(req.url).pathname)) await cache.delete(req);
  } catch {
    // No Cache API.
  }
};

history.scrollRestoration = "manual";
if (!history.state) history.replaceState({ scroll: 0, at }, "");
// Where each history entry was scrolled to, for back and forward.
let scrolled;
addEventListener("scroll", () => {
  clearTimeout(scrolled);
  scrolled = setTimeout(() => history.replaceState({ ...history.state, scroll: scrollY }, ""), 200);
}, { passive: true });

if (main.dataset.view === "shell") {
  // The service worker had no copy of this page and the network did not answer: show what is kept.
  go(location.href, { history: "none" });
} else {
  mount(main.dataset.view);
  // A copy the service worker kept, or one from before the language changed elsewhere: bring it up to date.
  const cookieLang = matchLocale(/(?:^|;\s*)lang=([^;]+)/.exec(document.cookie)?.[1]);
  const stale = Date.now() - Number(main.dataset.rendered) > FRESH_MS;
  if (cookieLang && cookieLang !== document.documentElement.lang && !new URL(location.href).searchParams.has("lang")) {
    go(location.href, { history: "none", scroll: "keep", fresh: true, lang: cookieLang });
  } else if (stale) {
    const url = new URL(location.href);
    refresh(url, dataUrl(url), "", seq);
  }
}

/**
 * This page loaded before the service worker took over (a first visit): once it has, have it keep the
 * page and its data like any page opened since, so it opens offline too.
 */
async function keepFirstPage() {
  const sw = navigator.serviceWorker;
  if (!sw || sw.controller || main.dataset.view === "shell") return;
  await new Promise((done) => sw.addEventListener("controllerchange", done, { once: true }));
  sw.controller?.postMessage({ type: "keep", url: location.href });
  const url = new URL(location.href);
  fetchData(dataUrl(url)).catch(() => {});
}

function loaded() {
  keepFirstPage();
  navigator.serviceWorker?.register(`/sw.js?v=${VERSION}`).catch(() => {});
  // Fetch the views and strings the next page needs while nothing else is loading, and the data of
  // the pages the header links to (a few hundred bytes each), so the first press of one shows at once,
  // as a page seen before does, and is then brought up to date.
  const idle = globalThis.requestIdleCallback ?? ((f) => setTimeout(f, 1500));
  idle(() => {
    for (const path of ["layout.js", "views/home.js", "views/explore.js", "views/gizlet.js", "views/install.js", "views/blog.js"]) load(path).catch(() => {});
    messages(document.documentElement.lang).catch(() => {});
    for (const a of document.querySelectorAll("header nav a[href]")) prefetch(a, true);
  });
}
// The router may start after the page has loaded.
if (document.readyState === "complete") loaded();
else addEventListener("load", loaded);
