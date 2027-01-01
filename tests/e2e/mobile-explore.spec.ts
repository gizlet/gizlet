import { expect, markDocument, ready, sameDocument, test, waitForSamples } from "./helpers";

test.beforeAll(async ({ baseURL }) => waitForSamples(baseURL!));
test.use({ viewport: { width: 390, height: 844 } });

test("the first screen starts with cartridges, only categories stick and the desktop wheel returns", async ({ page, problems }) => {
  await page.goto("/explore?lang=zh-CN");
  await ready(page, "explore");
  const cards = page.locator(".explore .carts a");
  for (const [width, height, columns, visible] of [[320, 568, 2, 2], [375, 667, 2, 2], [390, 844, 2, 4], [430, 932, 2, 4], [539, 844, 2, 2], [540, 844, 3, 3], [720, 844, 3, 3]]) {
    await page.setViewportSize({ width, height });
    const rects = await cards.evaluateAll((nodes) => nodes.map((card) => card.getBoundingClientRect().toJSON()));
    expect(rects[0].top).toBe(208);
    expect(rects.filter((r) => r.top === rects[0].top)).toHaveLength(columns);
    expect(rects.filter((r) => r.bottom <= height).length).toBeGreaterThanOrEqual(visible);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.explore-categories [href*="category=game"]').click();
  await expect(page).toHaveURL(/category=game$/);
  await expect(page.locator(".explore-tags")).toBeHidden();
  expect((await cards.first().boundingBox())!.y).toBe(208);
  await expect(cards.nth(3)).toBeInViewport({ ratio: 1 });
  await page.evaluate(() => window.scrollTo(0, 360));
  await expect(page.locator(".explore-side")).toHaveCSS("height", "48px");
  expect((await page.locator(".explore-side").boundingBox())!.y).toBe(0);
  await page.locator(".filter-toggle").click();
  await expect(page.locator(".filter-panel")).toBeVisible();
  await page.setViewportSize({ width: 721, height: 844 });
  await expect(page.locator(".filter-panel")).toBeHidden();
  await expect(page.locator(".tag-scroll")).toHaveAttribute("data-wheel", "");
  await expect(page.locator(".explore-platforms")).toBeVisible();
  await expect(page.locator("html")).not.toHaveCSS("overflow-y", "hidden");
});

test("draft filters dismiss with Back and Escape, apply once, and preserve search and sort", async ({ page, problems }) => {
  const base = "/explore?q=rocket&kind=app&category=game&sort=downloads";
  await page.goto(base + "&cursor=2");
  await ready(page, "explore");
  await markDocument(page);
  const toggle = page.locator(".filter-toggle");
  const panel = page.locator(".filter-panel");
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  await toggle.click();
  await expect(button("PortMaster")).toHaveCount(0);
  await button("Port").click();
  await expect(button("Racing")).toBeHidden();
  await expect(panel.locator("[data-apply]")).toContainText("(0)");
  await page.goBack();
  await expect(panel).toBeHidden();
  await expect(toggle).toBeFocused();
  await toggle.click();
  await expect(button("All platforms")).toHaveAttribute("aria-pressed", "true");
  await button("Native").click();
  await page.keyboard.press("Escape");
  await expect.poll(() => page.evaluate(() => !!history.state?.filters)).toBe(false);
  await toggle.click();
  await button("Racing").click();
  await button("Reset").click();
  await expect(button("All tags")).toHaveAttribute("aria-pressed", "true");
  await button("Native").click();
  await button("Listed only").click();
  await button("Racing").click();
  await expect(panel.locator("[data-apply]")).toContainText("(1)");
  await panel.locator("[data-apply]").click();
  const applied = "/explore?q=rocket&kind=app&category=game&platform=native&genre=racing&sort=downloads&picks=1";
  await expect(page).toHaveURL(applied);
  await expect(page.locator(".filter-count")).toHaveText("3");
  await expect(page.locator(".explore-count")).toHaveText("1 gizlet");
  await page.goBack();
  await expect(page).toHaveURL(base + "&cursor=2");
  await expect(panel).toBeHidden();
  await page.goForward();
  await expect(page).toHaveURL(applied);
  await page.locator(".active-filters").getByText("Racing").click();
  await expect(page.locator(".filter-count")).toHaveText("2");
  await page.locator('.explore-categories [href*="category=app"]').click();
  await expect(page).toHaveURL("/explore?q=rocket&kind=app&category=app&sort=downloads&picks=1");
  await toggle.click();
  await expect(panel.getByRole("group", { name: "Platforms" }).getByRole("button")).toHaveCount(36); // All + 35 platforms (PortMaster hidden)
  await panel.locator("[data-close]").click();
  await expect(panel).toBeHidden();
  await page.locator(".empty").getByText("Clear filters").click();
  await expect(page).toHaveURL("/explore?q=rocket&sort=downloads");
  await page.locator("#q").fill("absenttitle987");
  await page.locator("#q").press("Enter");
  await page.getByRole("link", { name: "Clear search" }).click();
  await expect(page).toHaveURL("/explore?sort=downloads");
  expect(await sameDocument(page)).toBe(true);
});

test("four languages keep account, menu and selected category reachable on the narrowest phone", async ({ page, problems }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  for (const lang of ["en", "zh-CN", "zh-TW", "ja"]) {
    await page.goto(`/explore?kind=service&lang=${lang}`);
    await ready(page, "explore");
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator("header .login")).toBeInViewport({ ratio: 1 });
    // IntersectionObserver in WebKit rounds the edge of a horizontally scrolled link.
    const selected = page.locator(".explore-categories [aria-current]");
    await expect(selected).toBeInViewport({ ratio: 0.99 });
    expect(await selected.evaluate((link) => {
      const item = link.getBoundingClientRect();
      const strip = link.closest("nav")!.getBoundingClientRect();
      return item.left >= strip.left - 1 && item.right <= strip.right + 1;
    })).toBe(true);
    await page.locator(".site-toggle").click();
    await expect(page.locator("header nav a")).toHaveCount(5);
    await expect(page.locator("header .social-link")).toHaveCount(11);
    await page.locator("header .langs summary").click();
    await expect(page.locator('header [hreflang="ja"]')).toHaveAttribute("href", "?kind=service&lang=ja");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.locator("#site-menu")).toBeHidden();
    await page.locator(".filter-toggle").click();
    expect(await page.locator(".filter-panel").evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.locator(".filter-panel [data-close]").click();
    await expect.poll(() => page.evaluate(() => !!history.state?.filters)).toBe(false);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  }
});

test.describe("plain links", () => {
  test.use({ javaScriptEnabled: false });
  test("search, tag, platform, cartridge and header work without the router", async ({ page }) => {
    await page.goto("/explore?kind=app&category=game");
    await page.locator("#q").fill("rocket");
    await page.locator(".search button").click();
    await page.locator(".filter-menu summary").click();
    await page.locator(".filter-menu").getByText("Native", { exact: true }).click();
    await page.locator(".filter-menu summary").click();
    await page.locator(".filter-menu").getByText("Racing", { exact: true }).click();
    await expect(page).toHaveURL("/explore?q=rocket&kind=app&category=game&platform=native&genre=racing");
    await page.locator("a.cart").first().click();
    await expect(page.locator("main h1")).toHaveText("Rocket Snail");
    await page.locator(".site-toggle").click();
    await page.locator('header nav a[href="/explore"]').click();
    await expect(page).toHaveURL("/explore");
  });
});
