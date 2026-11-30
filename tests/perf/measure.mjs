// Compare the site's weight and speed before and after a change, in a fresh Chromium.
//
//   node tests/perf/measure.mjs https://gizlet.io [runs]
//
// For the home page in a cold browser: bytes on the wire (compressed, headers included) until the
// network is idle, the service worker's included, and first and largest contentful paint. Then, on an
// emulated slow connection (400 ms round trips, 400 kbit/s), how long a click from the home page to
// Explore, from Explore to a gizlet (its sheet, or its page where there are no sheets), from its sheet
// to its whole page, and back home takes until the new page's heading is on screen, and how long a
// second visit to the home page takes.
//
// The slow connection applies to the service worker's own requests too: emulated through CDP on the
// page alone, it would not, and every request the worker answers from the network would look fast.
// Each step is timed in the page (the first frame after the heading appears), so the times are not
// rounded up to Playwright's polls, and full page loads are timed the same way.
import { chromium } from "@playwright/test";

const base = (process.argv[2] ?? "https://gizlet.io").replace(/\/$/, "");
const runs = Number(process.argv[3] ?? 3);
const SLOW = { offline: false, latency: 400, downloadThroughput: (400 * 1024) / 8, uploadThroughput: (400 * 1024) / 8 };
const PORT = 9300 + Math.floor(Math.random() * 600);

const median = (xs) => {
  const s = xs.filter((x) => x != null).sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

async function paints(page) {
  return page.evaluate(
    () =>
      new Promise((resolve) => {
        const fcp = performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? null;
        let lcp = null;
        new PerformanceObserver((list) => {
          for (const e of list.getEntries()) lcp = e.startTime;
        }).observe({ type: "largest-contentful-paint", buffered: true });
        setTimeout(() => resolve({ fcp, lcp }), 200);
      }),
  );
}

// --- The site's service workers, reached over Chromium's debugging port ----------------------------
// Attached as each one starts, before it runs, so none of its requests (the files it keeps as it is
// installed) go unseen.

const workers = new Map();
let workersSlow = false;
let browserCdp;
let calls = 0;
const replies = new Map();

function call(method, params = {}, sessionId) {
  const id = ++calls;
  browserCdp.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  return new Promise((done) => replies.set(id, done));
}

async function watchWorkers() {
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
  browserCdp = new WebSocket(webSocketDebuggerUrl);
  await new Promise((done, fail) => {
    browserCdp.onopen = done;
    browserCdp.onerror = fail;
  });
  browserCdp.onmessage = async (m) => {
    const e = JSON.parse(m.data);
    if (e.id) return replies.get(e.id)?.(e.result), replies.delete(e.id);
    if (e.method === "Target.attachedToTarget") {
      const { sessionId, targetInfo } = e.params;
      if (targetInfo.url.startsWith(base)) {
        const worker = { sessionId, bytes: 0, open: 0, slow: false };
        workers.set(sessionId, worker);
        await call("Network.enable", {}, sessionId);
        if (workersSlow) await slowWorker(worker);
      }
      await call("Runtime.runIfWaitingForDebugger", {}, sessionId);
    } else if (workers.has(e.sessionId)) {
      const worker = workers.get(e.sessionId);
      if (e.method === "Network.requestWillBeSent") worker.open++;
      if (e.method === "Network.loadingFinished") worker.bytes += e.params.encodedDataLength;
      if (e.method === "Network.loadingFinished" || e.method === "Network.loadingFailed") worker.open--;
    }
  };
  await call("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: "service_worker" }] });
}

async function slowWorker(worker) {
  if (worker.slow) return;
  worker.slow = true;
  await call("Network.emulateNetworkConditions", SLOW, worker.sessionId);
}

async function slowWorkers() {
  workersSlow = true;
  await Promise.all([...workers.values()].map(slowWorker));
}

/** Once the page's service worker (if it has one) is active, until none of its requests is out for half a second. */
async function workersSettled(page) {
  await page.evaluate(() =>
    Promise.race([navigator.serviceWorker?.ready ?? Promise.resolve(), new Promise((done) => setTimeout(done, 5000))]),
  );
  let quietSince = Date.now();
  for (const deadline = Date.now() + 30_000; Date.now() < deadline; await sleep(50)) {
    if ([...workers.values()].some((w) => w.open > 0)) quietSince = Date.now();
    else if (Date.now() - quietSince >= 500) return;
  }
}

function forgetWorkers() {
  workers.clear();
  workersSlow = false;
}

// --- Timing in the page ------------------------------------------------------------------------------

/** Runs in every document: notes when each step's page is first on screen, and when a click was made. */
function watch() {
  const now = () => performance.timeOrigin + performance.now();
  const at = () => location.pathname + location.search;
  const has = (selector) => document.querySelector(selector);
  const shown = {
    explore: () => at() === "/explore" && has("section.band h1"),
    gizlet: () => has("dialog.sheet[open] #sheet-title") || (at().startsWith("/github.com/") && has(".gz-hero h1")),
    whole: () => at().startsWith("/github.com/") && has(".gz-hero h1"),
    home: () => at() === "/" && has(".stage h1"),
  };
  window.__shown = {};
  const pending = new Set();
  document.addEventListener("click", () => {
    sessionStorage.setItem("perf-click", String(now()));
    window.__shown = {};
    pending.clear();
  }, true);
  const check = () => {
    const seen = window.__shown;
    for (const [step, test] of Object.entries(shown)) {
      if (step in seen || pending.has(step) || !test()) continue;
      pending.add(step);
      requestAnimationFrame(() => (seen[step] = now()));
    }
  };
  new MutationObserver(check).observe(document, { subtree: true, childList: true, attributes: true });
  const frame = () => {
    check();
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

/** How long after the last click (or, `fromStart`, after the document's navigation began) a step's page showed. */
async function shown(page, step, fromStart = false) {
  for (let i = 0; i < 600; i++) {
    const r = await page
      .evaluate((step) => ({ at: window.__shown?.[step], click: Number(sessionStorage.getItem("perf-click")), start: performance.timeOrigin }), step)
      .catch(() => null);
    if (r?.at) return Math.round(r.at - (fromStart ? r.start : r.click));
    await sleep(50);
  }
  return null;
}

// --- Measurements -----------------------------------------------------------------------------------

async function coldHome(browser) {
  forgetWorkers();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  let bytes = 0;
  const files = new Map();
  const urls = new Map();
  cdp.on("Network.requestWillBeSent", (e) => urls.set(e.requestId, e.request.url));
  cdp.on("Network.loadingFinished", (e) => {
    bytes += e.encodedDataLength;
    files.set(urls.get(e.requestId), e.encodedDataLength);
  });
  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  // Whatever a service worker downloads as it is installed and keeps the first page.
  await workersSettled(page);
  const workerBytes = [...workers.values()].reduce((n, w) => n + w.bytes, 0);
  const p = await paints(page);
  await context.close();
  return { bytes: bytes + workerBytes, pageBytes: bytes, workerBytes, ...p, files };
}

async function slowNavigation(browser) {
  forgetWorkers();
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
  await context.addInitScript(watch);
  const page = await context.newPage();
  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  const slow = async (p) => {
    const cdp = await context.newCDPSession(p);
    await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", SLOW);
  };
  await slow(page);
  await slowWorkers();

  await page.click('header nav a[href="/explore"]');
  const explore = await shown(page, "explore");
  const cart = await page.$("main a.cart[href^='/github.com/']");
  let gizlet = null;
  if (cart) {
    await cart.click();
    gizlet = await shown(page, "gizlet");
  }
  let whole = null;
  if (await page.$("dialog.sheet[open] a.sheet-open")) {
    await page.click("dialog.sheet[open] a.sheet-open");
    whole = await shown(page, "whole");
  }
  await page.click('header nav a[href="/"]');
  const home = await shown(page, "home");
  // A second visit in a new tab of the same browser profile.
  const again = await context.newPage();
  await slow(again);
  await again.goto(`${base}/`, { waitUntil: "commit" });
  const revisit = await shown(again, "home", true);
  await context.close();
  return { explore, gizlet, whole, home, revisit };
}

const browser = await chromium.launch({ args: [`--remote-debugging-port=${PORT}`] });
await watchWorkers();
const cold = [];
const slow = [];
for (let i = 0; i < runs; i++) {
  cold.push(await coldHome(browser));
  slow.push(await slowNavigation(browser));
}
browserCdp.close();
await browser.close();

const last = cold.at(-1);
console.log(`# ${base} (${runs} runs, medians)`);
console.log(
  `home, cold: ${median(cold.map((c) => c.bytes))} bytes on the wire (page ${median(cold.map((c) => c.pageBytes))}, service worker ${median(cold.map((c) => c.workerBytes))}), FCP ${Math.round(median(cold.map((c) => c.fcp)))} ms, LCP ${Math.round(median(cold.map((c) => c.lcp)))} ms`,
);
for (const [url, n] of [...last.files].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(8)}  ${url}`);
for (const k of ["explore", "gizlet", "whole", "home", "revisit"]) console.log(`slow network, ${k}: ${median(slow.map((s) => s[k])) ?? "–"} ms`);
