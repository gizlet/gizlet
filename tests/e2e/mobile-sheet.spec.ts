import { expect, ready, test, waitForSamples } from "./helpers";

const rocket = "/github.com/fixture-org/rocket-snail";

test.beforeAll(async ({ baseURL }) => waitForSamples(baseURL!));
test.use({ viewport: { width: 320, height: 568 }, reducedMotion: "reduce" });

test("the mobile sheet scrolls between the title and actions, including in landscape", async ({ page, problems }) => {
  await page.goto("/explore?q=rocket");
  await ready(page, "explore");
  const cart = page.locator(`main a.cart[href="${rocket}"]`);
  await cart.click();
  const dialog = page.getByRole("dialog", { name: "Rocket Snail" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".sheet-version")).toHaveText("v0.1.0");
  await expect(dialog.locator(".dev-chip")).toBeInViewport();
  await expect(dialog.locator(".sheet-shots img")).toHaveCount(3);
  await expect(dialog.locator(".like")).toHaveAttribute("data-like", rocket.slice(1));
  await expect(dialog.locator(".gz-comments")).toHaveAttribute("href", `${rocket}?view=page#comments`);
  const bar = dialog.locator(".sheet-actions");
  await expect(bar.locator(".sheet-open")).toHaveAttribute("href", rocket);
  await expect(bar.locator("[data-player-window]")).toHaveCount(1);
  const scroll = dialog.locator(".sheet-scroll");
  for (const viewport of [{ width: 320, height: 568 }, { width: 568, height: 320 }]) {
    await page.setViewportSize(viewport);
    await scroll.evaluate((el) => { el.scrollTop = 0; });
    const before = await bar.boundingBox();
    await scroll.evaluate((el) => { el.scrollTop = el.scrollHeight; });
    expect(await scroll.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    expect(await bar.boundingBox()).toEqual(before);
    // 92dvh can end at a fractional pixel on WebKit.
    await expect(bar).toBeInViewport({ ratio: 0.99 });
    expect(Math.abs(before!.y + before!.height - viewport.height)).toBeLessThanOrEqual(1);
    await expect(dialog.locator(".sheet-close")).toBeInViewport({ ratio: 1 });
    await expect(dialog.locator(".dev-card")).toBeInViewport();
    expect(await dialog.evaluate((el) => el.getBoundingClientRect().height)).toBeLessThanOrEqual(viewport.height * 0.92 + 1);
    const fits = await dialog.evaluate((el) => [el, ...el.querySelectorAll(".sheet-scroll, .sheet-actions, .sheet-head")]
      .every((box) => box.scrollWidth <= box.clientWidth));
    expect(fits).toBe(true);
  }
  await dialog.locator(".copy-btn").scrollIntoViewIfNeeded();
  await expect(dialog.locator(".copy-btn")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(/\/explore\?q=rocket$/);
  await expect(cart).toBeFocused();
});

test("Back and Forward keep the original catalog position and opener", async ({ page, problems }) => {
  await page.goto("/explore");
  await ready(page, "explore");
  const cart = page.locator("main a.cart").last();
  await cart.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const position = await page.evaluate(() => scrollY);
  expect(position).toBeGreaterThan(0);
  await cart.click();
  const title = page.locator("dialog.sheet[open] #sheet-title");
  await expect(title).toBeVisible();
  await page.goBack();
  await expect(cart).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(position);
  await page.goForward();
  await expect(title).toBeVisible();
  await page.locator(".sheet-close").click();
  await expect(page).toHaveURL(/\/explore$/);
  await expect(cart).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(position);
});

test("a failed preview retries in place and a long title leaves room for the only action", async ({ page, problems }) => {
  let offline = true;
  const name = "LongTitle".repeat(12);
  await page.route(/\/_data\/.*\/rocket-snail\?view=sheet$/, async (route) => {
    if (offline) return route.abort();
    const response = await route.fetch();
    const json = await response.json();
    Object.assign(json.data, { name, names: {}, screenshots: [], play_url: null, dev_only: true, version: "1.0.0-dev.123456789" });
    await route.fulfill({ response, json });
  });
  await page.goto("/explore?q=rocket");
  await ready(page, "explore");
  await page.click("main a.cart");
  const sheet = page.locator("dialog.sheet[open]");
  const retry = sheet.getByRole("button", { name: "Try again" });
  await expect(retry).toBeInViewport();
  offline = false;
  await retry.click();
  await expect(sheet.locator("#sheet-title")).toHaveText(name);
  await expect(sheet.locator(".sheet-shots, [data-player-window]")).toHaveCount(0);
  await expect(sheet.locator(".gz-dev")).toBeVisible();
  await expect(sheet.locator(".sheet-open")).toBeInViewport({ ratio: 1 });
  await expect(sheet.locator(".sheet-close")).toBeInViewport({ ratio: 1 });
  await sheet.locator(".sheet-open").click();
  await ready(page, "gizlet");
  await page.goBack();
  await ready(page, "explore");
  await expect(page).toHaveURL(/\/explore\?q=rocket$/);
});
