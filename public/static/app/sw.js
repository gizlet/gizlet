// The site's service worker, served at /sw.js?v=<version> (src/index.ts) and registered by router.js.
//
// - A deploy's scripts and stylesheet (/static/v-<version>/...), fonts and colour stylesheets never
//   change under their names: kept, and served from the cache.
// - Pages: a page seen before opens from its kept copy at once while a fresh copy is fetched for next
//   time (router.js brings the page on screen up to date). Offline, a page never opened directly opens
//   as an empty page that router.js fills in from the page's kept data, or says it is not saved.
// - Page data (/_data/...): from the network, kept for offline use; router.js shows kept data first.
// - Gizlets' art: served from the cache, and fetched again behind it (a re-indexed release can change it).
// Nothing the server marks `no-store` is kept: the account page's data is not.
// Each deploy starts its own caches and drops the previous deploy's; art is kept across deploys. The
// deploy's own files are kept as the worker is installed, so pages work offline whatever the browser's
// own cache holds.
const VERSION = new URL(location.href).searchParams.get("v") || "dev";
const DEV = VERSION === "dev";
const STATIC = `gizlet-static-${VERSION}`;
const PAGES = `gizlet-pages-${VERSION}`;
const DATA = `gizlet-data-${VERSION}`;
const ART = "gizlet-art-v1";
const LIMITS = { [STATIC]: 120, [PAGES]: 60, [DATA]: 200, [ART]: 400 };
const SHELL = "/_shell";
/** Requests that are not the site's pages: downloads, the API, redirects elsewhere. */
// Games' files (/play/github.com/<owner>/<repo>/<tag>/...) are never kept: a blocked gizlet stops at once.
// Nor blog posts' frames (/blog-frame/...), sandboxed documents of their own, not the site's pages.
const NOT_PAGES = /^\/(?:assets|api|static|blog-frame\/|_[a-z]|status(?:$|[/?])|flash\/|blog\/feed\.xml|blog\/[a-z0-9-]+\.md$|llms\.txt$|sw\.js|favicon\.ico|play\/github\.com\/[^/]+\/[^/]+\/[^/]+\/)/;

/** The scripts pages load and render with (public/static/app); the empty page names the rest. */
const APP_FILES = [
  "main.js", "router.js", "auth.js", "nav.js", "locales.js", "html.js", "text.js", "theme.js", "ui.js", "social-platforms.js", "qr.js", "qr-popover.js", "components.js", "picker.js", "tabs.js", "menu.js", "copy.js", "dialog.js", "layout.js", "community.js", "sfx.js", "contributors.js", "client.js", "zip-patch.js",
  ...["home", "explore", "gizlet", "gizlet-manage", "developer", "install", "handheld", "create", "os", "dmca", "account", "login", "reset-password", "device", "lan", "leaderboard", "message", "shell"].map((v) => `views/${v}.js`),
  "views/featured.js", "views/launcher-notice.js", "views/launcher-notice-messages.js",
  "cases/messages.js", "cases/model.js", "cases/viewer.js", "galerie/messages.js",
  ...["ticker", "hero", "explore-filters", "explore-tags", "featured", "game-box", "platform-gallery", "sheet", "community", "devices", "install-fan", "flash-steps", "details-target", "login", "reset-password", "device", "lan", "account", "gizlet-manage", "api-keys"].map((b) => `behaviors/${b}.js`),
];

/** Keep the empty page, and this deploy's files: the scripts, and what the empty page links (stylesheet, fonts, its language's strings). */
async function keepTheSite() {
  const files = new Set(APP_FILES.map((f) => `/static/v-${VERSION}/app/${f}`));
  // The platform meshes and case textures stay on demand, like other artwork.
  for (const file of ["explore.css", "platform-gallery.css", "game-box.css", "launcher-notice.css", "leaderboard.css"]) files.add(`/static/v-${VERSION}/${file}`);
  const shell = await fetch(new Request(SHELL, { cache: "reload" })).catch(() => null);
  if (shell?.ok) {
    const text = await shell.clone().text();
    await (await caches.open(PAGES)).put(SHELL, shell);
    for (const [, path] of text.matchAll(/(?:href|src)="(\/static\/[^"]+\.(?:css|js|woff2|svg))"/g)) files.add(path);
    const lang = /<html lang="([^"]+)"/.exec(text)?.[1];
    if (lang) files.add(`/static/v-${VERSION}/app/i18n/${lang}.js`);
  }
  // Mostly from the browser's own cache: the page that registered the worker has just loaded them.
  const cache = await caches.open(STATIC);
  await Promise.all([...files].map((file) => cache.add(file).catch(() => {})));
}

addEventListener("install", (event) => {
  event.waitUntil(keepTheSite().catch(() => {}).then(() => skipWaiting()));
});

addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC, PAGES, DATA, ART]);
      for (const name of await caches.keys()) if (name.startsWith("gizlet-") && !keep.has(name)) await caches.delete(name);
      await clients.claim();
    })(),
  );
});

addEventListener("message", (event) => {
  // The page that was open before this worker took over (router.js): keep it like any page opened since.
  if (event.data?.type === "keep" && typeof event.data.url === "string") {
    const url = new URL(event.data.url);
    if (url.origin === location.origin && !NOT_PAGES.test(url.pathname)) {
      event.waitUntil(
        fetch(url, { credentials: "same-origin" })
          .then(async (res) => {
            if (!keepablePage(res)) return;
            const cache = await caches.open(PAGES);
            await cache.put(url, res);
            await trim(cache, PAGES);
          })
          .catch(() => {}),
      );
    }
  }
  // The language changed: kept pages are in the other one, and so is the empty page.
  if (event.data?.type === "language") {
    event.waitUntil(caches.delete(PAGES).then(() => caches.open(PAGES)).then((cache) => cache.add(new Request(SHELL, { cache: "reload" }))).catch(() => {}));
  }
});

async function trim(cache, name) {
  const keys = await cache.keys();
  for (const req of keys.slice(0, Math.max(0, keys.length - LIMITS[name]))) await cache.delete(req);
}

/** What may be kept: whole, and not marked `no-store` (someone's own, such as the account page's data). */
const keepable = (res) => res.ok && !/no-store/.test(res.headers.get("cache-control") ?? "");

/** Gone for good (taken down, removed, failed): a kept copy goes too. */
const gone = (res) => res.status === 403 || res.status === 404 || res.status === 410;

/** Keep a fresh answer, or forget the kept one when the server says it is gone. */
async function settle(name, req, res) {
  if (keepable(res)) await put(name, req, res.clone());
  else if (gone(res)) await (await caches.open(name)).delete(req, { ignoreVary: true });
}

async function put(name, req, res) {
  const cache = await caches.open(name);
  await cache.put(req, res);
  await trim(cache, name);
}

async function fromCacheFirst(event, name) {
  const hit = await caches.match(event.request, { cacheName: name, ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(event.request);
  if (keepable(res)) event.waitUntil(put(name, event.request, res.clone()));
  return res;
}

async function fromNetworkFirst(event, name) {
  try {
    const res = await fetch(event.request);
    event.waitUntil(settle(name, event.request, res));
    return res;
  } catch (e) {
    const hit = await caches.match(event.request, { cacheName: name, ignoreVary: true });
    if (hit) return hit;
    throw e;
  }
}

async function fromCacheThenRefresh(event, name) {
  const hit = await caches.match(event.request, { cacheName: name, ignoreVary: true });
  const fresh = fetch(event.request).then((res) => {
    event.waitUntil(settle(name, event.request, res));
    return res;
  });
  if (!hit) return fresh;
  event.waitUntil(fresh.catch(() => {}));
  return hit;
}

/** Pages worth keeping: whole, and not someone's own (the account page is not kept). */
const keepablePage = (res) =>
  res.ok && !res.redirected && (res.headers.get("content-type") ?? "").startsWith("text/html") && !/no-store|private/.test(res.headers.get("cache-control") ?? "");

async function page(event) {
  const cache = await caches.open(PAGES);
  const hit = await cache.match(event.request, { ignoreVary: true });
  const fresh = fetch(event.request).then(async (res) => {
    if (keepablePage(res)) {
      await cache.put(event.request, res.clone());
      await trim(cache, PAGES);
    } else if (gone(res)) await cache.delete(event.request, { ignoreVary: true });
    return res;
  });
  if (hit) {
    event.waitUntil(fresh.catch(() => {}));
    return hit;
  }
  try {
    return await fresh;
  } catch {
    const shell = await cache.match(SHELL, { ignoreVary: true });
    if (shell) return shell;
    return new Response("<!doctype html><meta charset=utf-8><title>Gizlet</title><p>Offline.", { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
  }
}

addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  const path = url.pathname;
  if (req.mode === "navigate") {
    if (!NOT_PAGES.test(path)) event.respondWith(page(event));
    return;
  }
  if (path.startsWith("/_data/")) return event.respondWith(fromNetworkFirst(event, DATA));
  // This deploy's files; another deploy's (a page from before this worker) go to the network, unkept.
  if (path.startsWith("/static/v-") && !path.startsWith(`/static/v-${VERSION}/`)) return;
  if (path.startsWith("/static/v-") || path.startsWith("/static/fonts/") || path.startsWith("/_theme/")) {
    return event.respondWith(DEV ? fromNetworkFirst(event, STATIC) : fromCacheFirst(event, STATIC));
  }
  if (path === "/_patterns.css" || path.startsWith("/static/")) return event.respondWith(fromCacheThenRefresh(event, STATIC));
  if (path.startsWith("/assets/github.com/") && req.destination === "image") return event.respondWith(fromCacheThenRefresh(event, ART));
});
