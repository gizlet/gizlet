import { expect, markDocument, ready, sameDocument, test } from "./helpers";

for (const width of [1280, 375]) {
  test(`the header opens the regional shop at ${width}px`, async ({ page, problems }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/?lang=zh-CN");
    await ready(page, "home");
    await markDocument(page);
    const shop = page.getByRole("link", { name: "Shop · 地区购买链接" });
    await expect(shop).toBeInViewport();
    await shop.focus();
    await page.keyboard.press("Enter");
    await ready(page, "shop");
    expect(await sameDocument(page)).toBe(true);
    await expect(shop).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: "按地区找购买链接" })).toBeVisible();
    const invite = page.getByRole("link", { name: "加入 Discord 联系群主" });
    await expect(invite).toHaveAttribute("href", await page.locator("header .discord-link").getAttribute("href") as string);
    await expect(invite).toBeVisible();
    expect(problems).toEqual([]);
  });
}
