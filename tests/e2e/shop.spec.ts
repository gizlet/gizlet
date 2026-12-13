import { expect, markDocument, ready, sameDocument, test } from "./helpers";

test("layout: the shop stripe leaves 22px above the heading at the card breakpoint", async ({ page, problems }) => {
  await page.goto("/shop");
  await ready(page, "shop");
  for (const width of [375, 720, 721, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const gaps = await page.locator(".shop-partner").evaluate((card) => {
      const bounds = card.getBoundingClientRect();
      const heading = card.querySelector("h2")!.getBoundingClientRect();
      const footer = document.querySelector("footer")!.getBoundingClientRect();
      return [heading.top - bounds.top - card.clientTop - 8, footer.top - bounds.bottom];
    });
    expect(gaps, `shop at ${width}px`).toEqual([22, 72]);
  }
});

for (const width of [1280, 375]) {
  test(`the header opens the regional shop at ${width}px`, async ({ page, problems }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/?lang=zh-CN");
    await ready(page, "home");
    await markDocument(page);
    if (width <= 720) await page.locator(".site-toggle").click();
    const shop = page.getByRole("link", { name: "Shop · 地区购买链接" });
    await expect(shop).toBeInViewport();
    await shop.focus();
    await page.keyboard.press("Enter");
    await ready(page, "shop");
    expect(await sameDocument(page)).toBe(true);
    await expect(page.locator("header .shop-link")).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: "按地区找购买链接" })).toBeVisible();
    const invite = page.getByRole("link", { name: "加入 Discord 联系群主" });
    await expect(invite).toHaveAttribute("href", await page.locator("header .discord-link").getAttribute("href") as string);
    await expect(invite).toBeVisible();
    expect(problems).toEqual([]);
  });
}
