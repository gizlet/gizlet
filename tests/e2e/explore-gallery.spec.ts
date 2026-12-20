import { expect, markDocument, ready, sameDocument, test, waitForSamples } from "./helpers";

// An empty launcher published by the local fixture server. Restore the shared
// catalog before leaving each test, including on assertion failures.
const gba = "github.com/fixture-org/rom-gba-fixture";
const rocket = "github.com/fixture-org/rocket-snail";
const path = "/explore?kind=app&category=game&platform=gba";

test.beforeAll(async ({ baseURL, request }) => {
  await waitForSamples(baseURL!);
  expect((await request.get(`/api/v1/gizlets/${gba}`)).ok()).toBe(true);
  await expect.poll(async () => (await (await request.get(`/api/v1/gizlets/${gba}/releases/v1.0.0`)).json()).status).toBe("ready");
});
test.beforeEach(async ({ request }) => {
  expect((await request.post(`/api/v1/dev/gizlets/${gba}/visibility`, { data: { visibility: "listed" } })).ok()).toBe(true);
  for (const repo of [gba, rocket]) {
    expect((await request.post(`/api/v1/dev/gizlets/${repo}/awesome`, { data: { awesome: true } })).ok()).toBe(true);
  }
});
test.afterEach(async ({ request }) => {
  for (const repo of [gba, rocket]) {
    expect((await request.post(`/api/v1/dev/gizlets/${repo}/awesome`, { data: { awesome: false } })).ok()).toBe(true);
  }
  expect((await request.post(`/api/v1/dev/gizlets/${gba}/visibility`, { data: { visibility: "unpublished" } })).ok()).toBe(true);
});

test("the platform gallery follows real links, works on a phone and opens a case and a sheet", async ({ page, problems }) => {
  await page.goto("/explore?lang=zh-CN");
  await ready(page, "explore");
  await markDocument(page);
  const hall = page.locator(".gallery-hall");
  await expect(hall.locator("canvas")).toBeVisible();
  await expect(page.locator("[data-feature-item]")).toHaveCount(2);
  await hall.locator(".gallery-lamp").click();
  await hall.locator('[data-machine="gba"]').click();
  await expect(page).toHaveURL(path);
  await expect(page.locator(".platform-gallery")).toHaveAttribute("data-light", "night");
  await expect(page.locator("#featured-heading")).toContainText("GBA");
  await expect(page.locator("#featured [data-feature-detail]")).toHaveText("晓月圆舞曲空壳");
  await expect(page.locator(`.carts a[data-sheet="${gba}"]`)).toBeVisible();
  await expect(page.locator(".launcher-note")).toContainText("不提供下载");
  await expect(page.locator(".note-policy")).toHaveAttribute("href", "/dmca?lang=zh-CN#copyright-contact");
  await expect(page.locator('.launcher-note a[href^="mailto:"]')).toHaveAttribute("href", "mailto:dmca@gizlet.io");
  await hall.locator('[aria-pressed="true"][data-machine="gba"]').click();
  const inspect = page.locator(".gallery-inspect");
  await expect(inspect).toBeVisible();
  await inspect.locator(".gallery-flip").click();
  await inspect.locator(".gallery-reset").click();
  await inspect.locator(".gallery-close").click();
  await hall.locator(".gallery-list").click();
  await expect(page.locator('[data-platform="gba"]')).toBeVisible();
  await page.locator(".gallery-launch").click();
  await expect(hall).toBeVisible();
  for (const width of [320, 390, 720, 1280]) {
    await page.setViewportSize({ width, height: 820 });
    await expect(page.locator(".gbx-take")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const geometry = await hall.evaluate((node) => {
      const rect = (q: string) => node.querySelector(q)!.getBoundingClientRect();
      const label = rect('[aria-pressed="true"] .gallery-caption');
      return [label.top - rect(".gallery-pad").bottom, node.getBoundingClientRect().bottom - label.bottom];
    });
    expect(geometry[0]).toBeGreaterThan(3);
    expect(geometry[1]).toBeGreaterThan(8);
  }
  await page.locator('[data-mode="covers"]').click();
  const cover = page.locator(".gallery-cover img");
  await expect(cover).toBeVisible();
  await expect(cover).toHaveAttribute("src", /~web\/cover\.webp/);
  await page.locator('[data-mode="loose"]').click();
  await expect(page.locator(".gallery-loose img")).toHaveAttribute("src", /~web\/icon\.webp/);
  await page.locator('[data-mode="boxes"]').click();
  await page.locator(".gbx-take").click();
  const viewer = page.locator(".gbx-viewer");
  const control = (command: string) => viewer.locator(`[data-case-action="${command}"]`);
  await expect(viewer).toHaveAttribute("data-case", "closed");
  await expect(viewer.locator('img[src*="screenshot-1.webp"]').first()).toBeAttached();
  await control("flip").click();
  await control("reset").click();
  await control("hinge").click();
  await expect(viewer).toHaveAttribute("data-case", "open");
  await control("draw").click();
  await expect(viewer).toHaveAttribute("data-case", "out");
  await control("hinge").click();
  await expect(viewer).toHaveAttribute("data-case", "open");
  await control("dismiss").click();
  await page.setViewportSize({ width: 320, height: 640 });
  await page.locator("[data-unbox]").click();
  await expect(viewer).toHaveAttribute("data-case", "open");
  await expect(control("draw")).toBeInViewport();
  await page.keyboard.press("Escape");
  await page.locator("[data-feature-detail]").click();
  await expect(page.locator(".sheet .launcher-note")).toBeVisible();
  await page.goBack();
  await expect(page.locator(".sheet")).toBeHidden();
  await page.locator("#q").fill("Shell");
  await page.locator("#q").press("Enter");
  await expect(page).toHaveURL(/q=Shell.*platform=gba/);
  await expect(page.locator("#featured")).toHaveCount(0);
  await expect(page.locator(`.carts a[data-sheet="${gba}"]`)).toBeVisible();
  expect(await sameDocument(page)).toBe(true);
});

test("saved titles are private to the browser and disappear on takedown, even from the featured shelf", async ({ page, request, problems }) => {
  await page.goto(path);
  await ready(page, "explore");
  await page.locator("#featured [data-bookmark]").click();
  await expect(page.locator(".carts [data-bookmark]")).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await ready(page, "explore");
  await page.locator("[data-saved-open]").click();
  const saved = page.locator(".saved-dialog");
  await expect(saved.locator("li a")).toHaveAttribute("href", `/${gba}`);
  await saved.locator("[data-saved-close]").click();
  expect((await request.post(`/api/v1/dev/gizlets/${gba}/visibility`, { data: { visibility: "unpublished" } })).ok()).toBe(true);
  await page.reload();
  await ready(page, "explore");
  await expect(page.locator("#featured")).toHaveCount(0);
  await expect(page.locator(".carts [data-bookmark]")).toHaveCount(0);
  await page.locator("[data-saved-open]").click();
  await expect(saved.locator("li")).toContainText("No longer publicly available");
  await expect(saved.locator("li a, li img")).toHaveCount(0);
  await saved.locator("[data-forget]").click();
  await expect(saved.locator("[role=status]")).toContainText("Use the heart");
});

test("without scripting the platform list, covers, rights notice and both sets of links still work", async ({ browser, baseURL }) => {
  const page = await browser.newPage({ javaScriptEnabled: false, baseURL, viewport: { width: 375, height: 667 } });
  try {
    await page.goto(path);
    await expect(page.locator('[data-platform="gba"]')).toBeVisible();
    await expect(page.locator(".gallery-cover")).toBeVisible();
    await expect(page.locator(".gallery-print")).toHaveAttribute("href", `/${gba}`);
    await expect(page.locator(".launcher-note")).toBeVisible();
    await expect(page.locator(".carts .cart")).toHaveAttribute("href", `/${gba}`);
    await expect(page.locator(".gallery-modes")).toBeHidden();
  } finally { await page.close(); }
});
