import { expect, test as base, type Page } from "@playwright/test";

/** A page that fails its test on a script error or a blocked resource (the CSP). */
export const test = base.extend<{ problems: string[] }>({
  problems: async ({ page }, use) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(`script error: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error" && /Content Security Policy|Refused to/.test(m.text())) problems.push(m.text());
    });
    await use(problems);
    expect(problems).toEqual([]);
  },
});
export { expect };

/** The sample gizlets scripts/dev.sh publishes once the Worker answers. */
export async function waitForSamples(baseURL: string) {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    const res = await fetch(`${baseURL}/api/v1/gizlets?q=rocket`).catch(() => null);
    const body = res?.ok ? ((await res.json()) as { gizlets?: { repo: string }[] }) : null;
    if (body?.gizlets?.some((g) => g.repo === "github.com/fixture-org/rocket-snail")) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("the sample gizlets were not published");
}

/** Mark the document, so a full page load (which would lose the mark) shows up. */
export const markDocument = (page: Page) => page.evaluate(() => ((window as unknown as { gizletTest: number }).gizletTest = 1));
export const sameDocument = (page: Page) => page.evaluate(() => (window as unknown as { gizletTest?: number }).gizletTest === 1);

/** The page's view, once main.js has taken over. */
export async function ready(page: Page, view: string) {
  await expect(page.locator("main")).toHaveAttribute("data-view", view);
  await page.waitForFunction(() => document.querySelector(".nav-progress") !== null);
}
