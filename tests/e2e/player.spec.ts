// The web player (/play/..., src/player-page.ts, public/static/app/player.js) and the controls page
// (/controllers). The fixture's web game (tests/fixtures/server.mjs) is served by the Worker like any
// game, sandboxed (src/play.ts, tests/hurl/19-web-play.hurl), and posts what it receives to the page.
import { expect, test, waitForSamples } from "./helpers";
import type { Page } from "@playwright/test";

const PLAY = "/play/github.com/fixture-org/web-game";
const A = 1 << 4;
const B = 1 << 5;
const SAVES = "gizlet.saves.v1.github.com/fixture-org/web-game";


async function listen(page: Page) {
  await page.addInitScript(() => {
    window.addEventListener("message", (event) => {
      if ((event.data as { test?: unknown })?.test) (window as unknown as { seen: unknown }).seen = (event.data as { test: unknown }).test;
    });
  });
}

/** Key caps that cover a button, the screen or another button's caps, or that something covers. */
function overlaps(page: Page) {
  return page.evaluate(() => {
    const hit = (a: DOMRect, b: DOMRect) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    const name = (el: Element) => (el.closest("[data-button]") as HTMLElement).dataset.button;
    const buttons = [...document.querySelectorAll<HTMLElement>(".pad-btn")];
    const caps = [...document.querySelectorAll(".pad-btn .keys kbd")];
    const screen = document.querySelector(".screen")!.getBoundingClientRect();
    const found: string[] = [];
    for (const cap of caps) {
      const r = cap.getBoundingClientRect();
      for (const b of buttons) if (b.dataset.button !== name(cap) && hit(r, b.getBoundingClientRect())) found.push(`${name(cap)} ${cap.textContent} on ${b.dataset.button}`);
      for (const other of caps) if (name(other) !== name(cap) && hit(r, other.getBoundingClientRect())) found.push(`${name(cap)} ${cap.textContent} on ${name(other)}'s keys`);
      if (hit(r, screen)) found.push(`${name(cap)} ${cap.textContent} on the screen`);
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (top !== cap) found.push(`${name(cap)} ${cap.textContent} under ${top?.className}`);
    }
    return found;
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

test("the player runs the game in a sandboxed frame and keeps the keys", async ({ page }) => {
  await listen(page);
  await page.goto(PLAY);
  const frame = page.locator("iframe#game");
  await expect(frame).toHaveAttribute("src", `${PLAY}/v1.0.0/index.html`);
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

  // A tapped ▼ stays where it is: its pressed look is a class of its own, not its "down" place.
  const arm = page.locator('[data-button="down"]');
  const before = (await arm.boundingBox())!;
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await expect(arm).toHaveClass(/pressed/);
  await page.mouse.up();
  await expect(arm).not.toHaveClass(/pressed/);
  // Once its 50 ms release has run.
  await expect.poll(() => arm.boundingBox()).toEqual(before);

  // Key labels follow the mapping, one cap per key, and showing them moves nothing.
  const caseBox = await page.locator(".case").boundingBox();
  await page.locator("#keys").click();
  await expect(page.locator('[data-button="a"] .keys kbd')).toHaveText(["Space", "Enter", "K"]);
  await expect(page.locator('[data-button="select"] .keys kbd')).toHaveText(["O"]);
  expect(await page.locator(".case").boundingBox()).toEqual(caseBox);
  expect(await overlaps(page)).toEqual([]);
  // Full screen on a landscape display, the grips go beside the screen; everything still fits the
  // window and no key is covered. (Headless Chromium does not go full screen: the arrangement is set.)
  await page.evaluate(() => document.querySelector(".case")!.classList.add("wide"));
  await expect.poll(() => page.evaluate(() => {
    const r = document.querySelector(".case")!.getBoundingClientRect();
    return r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1;
  })).toBe(true);
  expect(await overlaps(page)).toEqual([]);
});

test("the player keeps the game's saves for it", async ({ page, baseURL }) => {
  await listen(page);
  await page.goto(PLAY);
  await expect.poll(() => seen(page)).toBeTruthy();
  expect((await seen(page))!.restored).toBeNull();
  await expect.poll(() => page.evaluate((k) => localStorage.getItem(k), SAVES)).toBe(JSON.stringify({ best: "1" }));
  await page.reload();
  await expect.poll(async () => (await seen(page))?.restored).toBe("1");
  // The service worker keeps pages for offline use, never a game's files: a blocked gizlet stops at once.
  const kept = await page.evaluate(async () => {
    const urls: string[] = [];
    for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname);
    return urls;
  });
  expect(kept.filter((p) => p.startsWith("/play/github.com/fixture-org/web-game/"))).toEqual([]);
});

test("a mapping saved signed out applies in the player", async ({ page, baseURL }) => {
  await listen(page);
  await page.addInitScript(() => localStorage.setItem("gizlet.input.v1", JSON.stringify({ version: 1, keyboard: { a: ["Space", "Enter"], b: ["Backspace", "KeyJ", "KeyK", "KeyL"] } })));
  await page.goto(PLAY);
  await expect.poll(() => seen(page)).toBeTruthy();
  await page.keyboard.down("KeyK");
  await expect.poll(async () => (await seen(page))!.bits & (A | B)).toBe(B);
  await page.keyboard.up("KeyK");
  // A long list shows its first keys and how many more.
  await page.locator("#keys").click();
  await expect(page.locator('[data-button="b"] .keys kbd')).toHaveText(["⌫", "J", "+2"]);
  await expect(page.locator('[data-button="a"] .keys kbd')).toHaveText(["Space", "Enter"]);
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
