// The web player (/play/..., src/player-page.ts, public/static/app/player.js) and the controls page
// (/controllers). The local Worker serves one host only, so the game frame's host, gameplay.localhost,
// is answered here: a stand-in game with the gameplay host's CSP (src/play.ts, tested in
// tests/hurl/19-web-play.hurl), and /sdk/ from the site. The stand-in reports what it receives.
import { expect, test, waitForSamples } from "./helpers";
import type { Page } from "@playwright/test";

const PLAY = "/play/github.com/fixture-org/web-game";
const A = 1 << 4;
const B = 1 << 5;
const SAVES = "gizlet.saves.v1.github.com/fixture-org/web-game";

const GAME = `<!doctype html><meta charset="utf-8"><title>stand-in</title>
<script type="module">
  import { guest } from "/sdk/input/1.js";
  const input = guest();
  await input.ready;
  // A game asks for the focus on its first screen; the player keeps it.
  document.body.tabIndex = 0;
  document.body.focus();
  const seen = { bits: 0, presses: 0, restored: input.storage.getItem("best"), storage: "unknown" };
  try { localStorage.getItem("x"); seen.storage = "available"; } catch { seen.storage = "blocked"; }
  input.storage.setItem("best", String(Number(seen.restored ?? 0) + 1));
  (function frame() {
    const s = input.poll();
    seen.bits = s.bits;
    seen.presses |= s.pressBits;
    parent.postMessage({ test: seen }, "*");
    requestAnimationFrame(frame);
  })();
</script>`;

async function standIn(page: Page, baseURL: string) {
  await page.route(/^http:\/\/gameplay\.localhost(:\d+)?\//, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/sdk/")) {
      const res = await route.fetch({ url: `${baseURL}${url.pathname}` });
      return route.fulfill({ response: res });
    }
    const self = url.origin;
    return route.fulfill({
      body: GAME,
      contentType: "text/html",
      headers: {
        "access-control-allow-origin": "*",
        "content-security-policy": `sandbox allow-scripts allow-pointer-lock; default-src ${self} data: blob:; script-src ${self} blob: 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval'; style-src ${self} 'unsafe-inline'`,
      },
    });
  });
  await page.addInitScript(() => {
    window.addEventListener("message", (event) => {
      if ((event.data as { test?: unknown })?.test) (window as unknown as { seen: unknown }).seen = (event.data as { test: unknown }).test;
    });
  });
}

const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen?: { bits: number; presses: number; restored: string | null; storage: string } }).seen);

test.beforeAll(async ({ baseURL }) => {
  await waitForSamples(baseURL!);
  // Index the sample with a web package and wait until its release is ready.
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const res = await fetch(`${baseURL}/api/v1/gizlets/github.com/fixture-org/web-game`).catch(() => null);
    const g = res?.ok ? ((await res.json()) as { play_url?: string | null }) : null;
    if (g?.play_url === PLAY) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("the web-game sample has no player");
});

test("the gizlet page's Play online opens the player", async ({ page }) => {
  await page.goto("/github.com/fixture-org/web-game");
  await expect(page.locator("a.gz-play")).toHaveAttribute("href", PLAY);
});

test("the player runs the game in a sandboxed frame on the gameplay host and keeps the keys", async ({ page, baseURL }) => {
  await standIn(page, baseURL!);
  const port = new URL(baseURL!).port;
  await page.goto(PLAY);
  const frame = page.locator("iframe#game");
  await expect(frame).toHaveAttribute("src", `http://gameplay.localhost:${port}/github.com/fixture-org/web-game/v1.0.0/index.html`);
  await expect(frame).toHaveAttribute("sandbox", "allow-scripts allow-pointer-lock");
  await expect.poll(() => seen(page)).toBeTruthy();
  expect((await seen(page))!.storage).toBe("blocked");
  // The game asked for the focus; the page has it back, so its keys reach the player.
  await expect.poll(() => page.evaluate(() => document.activeElement?.id !== "game" && document.hasFocus())).toBe(true);

  await page.keyboard.down("KeyK");
  await expect.poll(async () => (await seen(page))!.bits & A).toBe(A);
  await page.keyboard.up("KeyK");
  await expect.poll(async () => (await seen(page))!.bits).toBe(0);

  // Escape is the browser's: it presses nothing.
  await page.keyboard.press("Escape");
  await page.waitForTimeout(150);
  expect((await seen(page))!.bits).toBe(0);

  // The case's buttons are Gizlet buttons.
  const box = (await page.locator('[data-button="b"]').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect.poll(async () => (await seen(page))!.bits & B).toBe(B);
  await page.mouse.up();
  await expect.poll(async () => (await seen(page))!.bits).toBe(0);

  // Key labels follow the mapping.
  await page.locator("#keys").click();
  await expect(page.locator('[data-button="a"] kbd')).toBeVisible();
  await expect(page.locator('[data-button="select"] kbd')).toHaveText("O");
});

test("the player keeps the game's saves for it", async ({ page, baseURL }) => {
  await standIn(page, baseURL!);
  await page.goto(PLAY);
  await expect.poll(() => seen(page)).toBeTruthy();
  expect((await seen(page))!.restored).toBeNull();
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), SAVES)).toBe(JSON.stringify({ best: "1" }));
  await page.reload();
  await expect.poll(async () => (await seen(page))?.restored).toBe("1");
});

test("a mapping saved signed out applies in the player", async ({ page, baseURL }) => {
  await standIn(page, baseURL!);
  await page.addInitScript(() => localStorage.setItem("gizlet.input.v1", JSON.stringify({ version: 1, keyboard: { a: ["Space", "Enter"], b: ["Backspace", "KeyJ", "KeyK"] } })));
  await page.goto(PLAY);
  await expect.poll(() => seen(page)).toBeTruthy();
  await page.keyboard.down("KeyK");
  await expect.poll(async () => (await seen(page))!.bits & (A | B)).toBe(B);
  await page.keyboard.up("KeyK");
});

test("the controls page binds keys, refuses reserved ones and keeps the mapping", async ({ page }) => {
  await page.goto("/controllers");
  const select = page.locator(".ctl-key-row").filter({ has: page.locator(".ctl-name", { hasText: /^Select$/ }) });
  await expect(select.locator(".ctl-chip kbd")).toHaveText(["O"]);
  await select.locator(".ctl-add").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#ctl-status")).toContainText("Escape");
  await expect(select.locator(".ctl-chip kbd")).toHaveText(["O"]);
  await select.locator(".ctl-add").click();
  await page.keyboard.press("KeyL");
  await expect(select.locator(".ctl-chip kbd")).toHaveText(["O", "L"]);
  await expect(page.locator("#ctl-status")).toHaveText("Saved");
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("gizlet.input.v1") ?? "null"));
  expect(stored.keyboard.select).toEqual(["KeyO", "KeyL"]);
  // The test lights the buttons the keys press.
  await page.keyboard.down("KeyL");
  await expect(page.locator(".ctl-light.on")).toHaveText(["Select"]);
  await page.keyboard.up("KeyL");
  await page.locator("#ctl-restore").click();
  await expect(select.locator(".ctl-chip kbd")).toHaveText(["O"]);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gizlet.input.v1"))).toBeNull();
});
