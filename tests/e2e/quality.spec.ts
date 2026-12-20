import { expect, ready, test, waitForSamples } from "./helpers";

const repo = 'github.com/fixture-org/hello-gizlet';
test.beforeAll(async ({ baseURL }) => waitForSamples(baseURL!));
for (const width of [375, 1280]) {
  test(`quality report and badge stay on the selected package at ${width}px`, async ({ page, problems }) => {
    await page.setViewportSize({ width, height: 840 });
    await expect.poll(async () => {
      const res = await page.request.get(`/api/v1/gizlets/${repo}/review`);
      if (!res.ok()) return false;
      const { packages } = await res.json();
      return packages.length > 1 && packages.every((p: {report:unknown}) => !!p.report);
    }, {timeout: 60000}).toBe(true);
    await page.goto(`/${repo}?lang=zh-CN`);
    await page.locator('.gz-quality-link').first().click();
    await ready(page, 'quality-report');
    await expect(page.locator('.quality-facts')).toContainText('Firefly');
    const next = page.locator('.quality-package:not(.is-selected) a').first();
    const expected = new URL((await next.getAttribute('href'))!, page.url());
    await next.click();
    await expect(page).toHaveURL(expected.href);
    await expect(page.locator('[data-quality-report]')).toHaveAttribute('data-file', expected.searchParams.get('file')!);
    const badge = new URL((await page.locator('.quality-badge-link').getAttribute('href'))!, page.url());
    for (const field of ['tag','file','revision']) expect(badge.searchParams.get(field)).toBe(expected.searchParams.get(field));
    const image = await page.request.get(badge.href);
    expect(image.ok()).toBe(true);
    expect(await image.text()).toContain('Gizlet Quality');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(problems).toEqual([]);
  });
}
