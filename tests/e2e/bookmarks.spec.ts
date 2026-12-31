import { expect, ready, test, waitForSamples } from "./helpers";

const rocket = "github.com/fixture-org/rocket-snail";
const hello = "github.com/fixture-org/hello-gizlet";

test.beforeAll(async ({ baseURL }) => {
  await waitForSamples(baseURL!);
});

test.beforeEach(async ({ request }) => {
  for (const repo of [rocket, hello]) {
    expect((await request.post(`/api/v1/dev/gizlets/${repo}/visibility`, { data: { visibility: "listed" } })).ok()).toBe(true);
    expect((await request.post(`/api/v1/dev/gizlets/${repo}/awesome`, { data: { awesome: true } })).ok()).toBe(true);
  }
});

test.afterEach(async ({ request }) => {
  for (const repo of [rocket, hello]) {
    expect((await request.post(`/api/v1/dev/gizlets/${repo}/awesome`, { data: { awesome: false } })).ok()).toBe(true);
    expect((await request.post(`/api/v1/dev/gizlets/${repo}/visibility`, { data: { visibility: "listed" } })).ok()).toBe(true);
  }
});

test("when browser storage refuses writes, bookmarking alerts explicitly instead of faking a count that resets on reload", async ({ page, problems }) => {
  await page.addInitScript(() => {
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === "gizlet-browser-bookmarks") throw new DOMException("blocked", "SecurityError");
      return originalSetItem.call(this, key, value);
    };
  });
  await page.goto("/explore");
  await ready(page, "explore");

  const heart = page.locator(`#featured [data-bookmark="${rocket}"]`);
  await heart.click();
  await expect(heart).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("[data-saved-open] b")).toBeHidden();
  await expect(page.locator(".toast.bookmarks")).toContainText("Browser storage is unavailable");

  await page.locator("[data-saved-open]").click();
  const saved = page.locator(".saved-dialog");
  await expect(saved.locator("[data-saved-alert]")).toBeVisible();
  await expect(saved.locator("[data-saved-alert]")).toContainText("Browser storage is unavailable");
  await expect(saved.locator("li")).toHaveCount(0);
});

test("legacy mixed-case local bookmarks are normalized instead of silently dropped on reload", async ({ page, problems }) => {
  await page.goto("/explore");
  await ready(page, "explore");
  await page.evaluate((repo) => {
    localStorage.setItem("gizlet-browser-bookmarks", JSON.stringify([repo.toUpperCase(), repo]));
  }, rocket);

  await page.reload();
  await ready(page, "explore");
  await expect(page.locator("[data-saved-open] b")).toHaveText("1");
  await expect(page.locator(`#featured [data-bookmark="${rocket}"]`)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(`.carts [data-bookmark="${rocket}"]`)).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("gizlet-browser-bookmarks") || "[]"))).toEqual([rocket]);

  await page.locator("[data-saved-open]").click();
  await expect(page.locator(".saved-dialog li a")).toHaveAttribute("href", `/${rocket}`);
});

test("signed-out bookmarks merge into the signed-in account, clear localStorage, sync across tabs/reloads, and handle takedown cleanup", async ({ page, context, baseURL, request, problems }) => {
  await context.setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.144" });
  await page.goto("/explore");
  await ready(page, "explore");

  // Save while signed out -> dialog explains local-only scope and links to /login?next=...
  await page.locator(`#featured [data-bookmark="${rocket}"]`).click();
  await expect(page.locator(`.carts [data-bookmark="${rocket}"]`)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("[data-saved-open] b")).toHaveText("1");
  await page.locator("[data-saved-open]").click();
  const saved = page.locator(".saved-dialog");
  await expect(saved.locator("[data-saved-scope-text]")).toContainText("only in this browser");
  await expect(saved.locator("[data-saved-signin]")).toBeVisible();
  await expect(saved.locator("[data-saved-signin]")).toHaveAttribute("href", /^\/login\?next=%2Fexplore/);
  await saved.locator("[data-saved-close]").click();

  // Sign up and verify a fresh account, then return to Explore.
  const email = `bookmarks-e2e-${Date.now()}@example.test`;
  const signup = await page.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin: baseURL! },
    data: { email, password: "a bookmark sync password", name: "Bookmark Tester", callbackURL: "/explore" },
  });
  expect(signup.status()).toBe(200);
  const mail = (await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json()) as { link: string };
  await page.goto(mail.link);
  await ready(page, "explore");

  // Local bookmark merged into cloud and localStorage cleared.
  await expect(page.locator("[data-saved-open] b")).toHaveText("1");
  await expect(page.locator(`.carts [data-bookmark="${rocket}"]`)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gizlet-browser-bookmarks"))).toBeNull();

  // Open a second tab on /explore to confirm BroadcastChannel live sync while signed in.
  const tab2 = await context.newPage();
  try {
    await tab2.goto("/explore");
    await ready(tab2, "explore");
    await expect(tab2.locator("[data-saved-open] b")).toHaveText("1");

    // Bookmark a second gizlet in tab 1 -> tab 2 updates immediately.
    await page.locator(`.carts [data-bookmark="${hello}"]`).click();
    await expect(page.locator("[data-saved-open] b")).toHaveText("2");
    await expect(tab2.locator("[data-saved-open] b")).toHaveText("2");
    await expect(tab2.locator(`.carts [data-bookmark="${hello}"]`)).toHaveAttribute("aria-pressed", "true");
  } finally {
    await tab2.close();
  }

  // Saved dialog shows cloud-synced copy with no sign-in CTA.
  await page.locator("[data-saved-open]").click();
  await expect(saved.locator("[data-saved-scope-text]")).toContainText("Synced to your Gizlet account");
  await expect(saved.locator("[data-saved-signin]")).toBeHidden();
  await expect(saved.locator("li a")).toHaveCount(2);
  await saved.locator("[data-saved-close]").click();

  // Takedown hides metadata, and forgetting removes the cloud bookmark permanently.
  expect((await request.post(`/api/v1/dev/gizlets/${hello}/visibility`, { data: { visibility: "unpublished" } })).ok()).toBe(true);
  await page.reload();
  await ready(page, "explore");
  await expect(page.locator("[data-saved-open] b")).toHaveText("2");
  await page.locator("[data-saved-open]").click();
  await expect(saved.locator("li").first()).toContainText("No longer publicly available");
  await expect(saved.locator("li").first().locator("a, img")).toHaveCount(0);
  await saved.locator(`li [data-forget="${hello}"]`).click();
  await expect(page.locator("[data-saved-open] b")).toHaveText("1");
  await saved.locator("[data-saved-close]").click();

  // Reloading proves the removed item never resurrects and the remaining cloud bookmark persists.
  await page.reload();
  await ready(page, "explore");
  await expect(page.locator("[data-saved-open] b")).toHaveText("1");
  await expect(page.locator(`.carts [data-bookmark="${rocket}"]`)).toHaveAttribute("aria-pressed", "true");

  // Even if accessing window.localStorage itself throws a SecurityError while signed in, cloud bookmarks still work.
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() { throw new DOMException("blocked", "SecurityError"); },
    });
  });
  expect((await request.post(`/api/v1/dev/gizlets/${hello}/visibility`, { data: { visibility: "listed" } })).ok()).toBe(true);
  await page.reload();
  await ready(page, "explore");
  await expect(page.locator("[data-saved-open] b")).toHaveText("1");
  await page.locator(`.carts [data-bookmark="${hello}"]`).click();
  await expect(page.locator("[data-saved-open] b")).toHaveText("2");
  await page.reload();
  await ready(page, "explore");
  await expect(page.locator("[data-saved-open] b")).toHaveText("2");
});

test("concurrent local bookmark written while cloud merge is in flight is preserved and synced", async ({ page, baseURL, problems }) => {
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.145" });
  const email = `bookmarks-race-${Date.now()}@example.test`;
  const signup = await page.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin: baseURL! },
    data: { email, password: "a bookmark race password", name: "Race Tester", callbackURL: "/account" },
  });
  expect(signup.status()).toBe(200);
  const mail = (await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json()) as { link: string };
  await page.goto(mail.link);
  await ready(page, "account");

  // Seed one local bookmark before opening Explore, then simulate a second signed-out tab writing
  // `hello` into localStorage while the first POST /api/v1/me/bookmarks/merge is still in flight.
  await page.evaluate((repo) => {
    localStorage.setItem("gizlet-browser-bookmarks", JSON.stringify([repo]));
  }, rocket);

  let mergeCalls = 0;
  await page.route("**/api/v1/me/bookmarks/merge", async (route) => {
    mergeCalls++;
    if (mergeCalls === 1) {
      await page.evaluate(([first, second]) => {
        localStorage.setItem("gizlet-browser-bookmarks", JSON.stringify([first, second]));
      }, [rocket, hello]);
    }
    await route.continue();
  });

  await page.goto("/explore");
  await ready(page, "explore");

  // Both the original bookmark and the concurrently written one were merged, and localStorage is now empty.
  await expect(page.locator("[data-saved-open] b")).toHaveText("2");
  await expect(page.locator(`.carts [data-bookmark="${rocket}"]`)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(`.carts [data-bookmark="${hello}"]`)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gizlet-browser-bookmarks"))).toBeNull();
  expect(mergeCalls).toBe(2);
});
