// Compare the site's weight and speed before and after a change, in a fresh Chromium.
//
//   node tests/perf/measure.mjs https://gizlet.io [runs]
//
// For the home page in a cold browser: bytes on the wire (compressed, headers included) until the
// network is idle, and first and largest contentful paint. Then, on an emulated slow connection
// (400 ms round trips, 400 kbit/s), how long a click from the home page to Explore, from Explore to a
// gizlet (its sheet, or its page where there are no sheets), from its sheet to its whole page, and back
// home takes until the new page's heading shows, and how long a second visit to the home page takes.
import { chromium } from "@playwright/test";

const base = (process.argv[2] ?? "https://gizlet.io").replace(/\/$/, "");
const runs = Number(process.argv[3] ?? 3);
const SLOW = { offline: false, latency: 400, downloadThroughput: (400 * 1024) / 8, uploadThroughput: (400 * 1024) / 8 };

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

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

async function coldHome(browser) {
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
  await page.waitForTimeout(500);
  const p = await paints(page);
  await context.close();
  return { bytes, ...p, files };
}

async function slowNavigation(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: "en-US" });
  const page = await context.newPage();
  await page.goto(`${base}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(1500);
  const cdp = await context.newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", SLOW);
  const timed = async (action, ready) => {
    const start = Date.now();
    await action();
    await ready();
    return Date.now() - start;
  };
  const explore = await timed(
    () => page.click('header nav a[href="/explore"]'),
    () => page.waitForURL(/\/explore$/).then(() => page.waitForSelector("section.band h1", { state: "visible" })),
  );
  const cart = await page.$("main a.cart[href^='/github.com/']");
  const href = cart && (await cart.getAttribute("href"));
  const gizlet = href
    ? await timed(
        () => cart.click(),
        () => page.waitForURL(`**${href}`).then(() => page.waitForSelector("dialog.sheet[open] #sheet-title, .gz-hero h1", { state: "visible" })),
      )
    : null;
  const whole = (await page.$("dialog.sheet[open] a.sheet-open"))
    ? await timed(
        () => page.click("dialog.sheet[open] a.sheet-open"),
        () => page.waitForSelector(".gz-hero h1", { state: "visible" }),
      )
    : null;
  const home = await timed(
    () => page.click('header nav a[href="/"]'),
    () => page.waitForURL(`${base}/`).then(() => page.waitForSelector(".stage h1", { state: "visible" })),
  );
  // A second visit in a new tab of the same browser profile.
  const again = await context.newPage();
  const cdp2 = await context.newCDPSession(again);
  await cdp2.send("Network.enable");
  await cdp2.send("Network.emulateNetworkConditions", SLOW);
  const revisit = await timed(
    () => again.goto(`${base}/`, { waitUntil: "commit" }),
    () => again.waitForSelector(".stage h1", { state: "visible" }),
  );
  await context.close();
  return { explore, gizlet, whole, home, revisit };
}

const browser = await chromium.launch();
const cold = [];
const slow = [];
for (let i = 0; i < runs; i++) {
  cold.push(await coldHome(browser));
  slow.push(await slowNavigation(browser));
}
await browser.close();

const last = cold.at(-1);
console.log(`# ${base} (${runs} runs, medians)`);
console.log(`home, cold: ${median(cold.map((c) => c.bytes))} bytes on the wire, FCP ${Math.round(median(cold.map((c) => c.fcp)))} ms, LCP ${Math.round(median(cold.map((c) => c.lcp)))} ms`);
for (const [url, n] of [...last.files].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(8)}  ${url}`);
for (const k of ["explore", "gizlet", "whole", "home", "revisit"]) console.log(`slow network, ${k}: ${median(slow.map((s) => s[k]))} ms`);
