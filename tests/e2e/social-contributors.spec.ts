import { expect, markDocument, ready, sameDocument, test } from "./helpers";
import type { Page } from "@playwright/test";

async function githubSignIn(page: Page, login: string) {
  await page.goto("/login?next=%2Faccount%23security");
  await ready(page, "login");
  await page.locator("#github").click();
  await page.getByRole("link", { name: `Sign in as ${login}`, exact: true }).click();
  await ready(page, "account");
}

async function bindX(page: Page) {
  await page.locator("#tab-security").click();
  await page.locator(".link-x").click();
  await page.getByRole("link", { name: "Authorize X as fixturedev", exact: true }).click();
  await ready(page, "account");
  await expect(page.locator("#unlink-x")).toBeVisible();
}

test("verified X accounts inherit only their GitHub owner's season Fame and lose it on unlink", async ({ page, browser, baseURL, problems }) => {
  test.setTimeout(120_000);
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.10" });
  await githubSignIn(page, "fixture-dev");
  const me = () => page.request.get("/api/v1/me").then((response) => response.json());
  const board = (platform: string) => page.request.get(`/api/v1/social/contributors/${platform}`).then((response) => response.json());
  const visibility = async (repo: string, value: string) => {
    const response = await page.request.post(`/api/v1/admin/gizlets/github.com/fixture-dev/${repo}/visibility`, {
      headers: { authorization: "Bearer dev-admin" }, data: { visibility: value },
    });
    expect(response.ok()).toBe(true);
  };

  for (const repo of ["contribution-a", "contribution-b", "contribution-opt-out", "contribution-private"]) {
    expect((await page.request.get(`/api/v1/gizlets/github.com/fixture-dev/${repo}`)).ok()).toBe(true);
    await expect.poll(async () => (await (await page.request.get(`/api/v1/gizlets/github.com/fixture-dev/${repo}/releases/v1.0.0`)).json()).status).toBe("ready");
    // Listed, so what people do on them earns Fame (src/fame.ts); the opt-out stays out of every list.
    await visibility(repo, repo === "contribution-opt-out" ? "published" : "listed");
  }
  for (const repo of ["contribution-a", "contribution-b"]) {
    await page.request.delete(`/api/v1/me/likes/github.com/fixture-dev/${repo}`);
    const comments = await (await page.request.get(`/api/v1/me/comments/github.com/fixture-dev/${repo}`)).json();
    for (const commentId of comments.comments) await page.request.delete(`/api/v1/me/comments/${commentId}`);
  }
  const original = (await board("github")).contributors.find((entry: { login: string }) => entry.login === "fixture-dev");
  expect(original.gizlets).toBe(2);
  // The developer's own like counts nothing; a fan's like (+5) and comment (+10) count for them.
  expect((await page.request.put("/api/v1/me/likes/github.com/fixture-dev/contribution-a")).ok()).toBe(true);
  const fans = await browser.newContext({ baseURL, extraHTTPHeaders: { "cf-connecting-ip": "192.0.2.12" } });
  try {
    const fan = await fans.newPage();
    await githubSignIn(fan, "fixture-loner");
    expect((await fan.request.put("/api/v1/me/likes/github.com/fixture-dev/contribution-a")).ok()).toBe(true);
    expect((await fan.request.post("/api/v1/me/comments/github.com/fixture-dev/contribution-b", { data: { body: "A contribution test comment." } })).ok()).toBe(true);
  } finally {
    await fans.close();
  }
  const total = original.fame + 15;
  await expect.poll(async () => (await board("github")).contributors.find((entry: { login: string }) => entry.login === "fixture-dev")?.fame).toBe(total);

  await page.reload();
  await ready(page, "account");
  if (await page.locator("#unlink-x").count()) {
    await page.locator("#unlink-x").click();
    await expect(page.locator(".link-x")).toBeVisible();
  }
  await bindX(page);
  expect((await me()).user.x_login).toBe("fixturedev");
  expect((await me()).contribution).toEqual({ gizlets: 2, fame: total });
  const xEntry = (await board("x")).contributors.find((entry: { login: string }) => entry.login === "fixturedev");
  expect(xEntry).toMatchObject({ url: "https://x.com/fixturedev", gizlets: 2, fame: total });
  // Both boards open the account's own page on the site.
  const handle = (await me()).user.handle;
  expect(handle).toBeTruthy();
  expect(xEntry.page).toBe(`/@${handle}`);
  expect((await board("github")).contributors.find((entry: { login: string }) => entry.login === "fixture-dev").page).toBe(`/@${handle}`);
  expect(xEntry.fame).toBe((await board("github")).contributors.find((entry: { login: string }) => entry.login === "fixture-dev").fame);
  await page.request.post("/api/v1/auth/update-user", { headers: { origin: baseURL! }, data: { xLogin: "someone_else", githubLogin: "fixture-org" } });
  expect((await me()).user).toMatchObject({ x_login: "fixturedev", github_login: "fixture-dev" });

  await page.locator("header .x-link").click();
  const dialog = page.getByRole("dialog", { name: "X", exact: true });
  const row = dialog.locator(".social-links li").filter({ has: page.locator('a.contributor-social[href="https://x.com/fixturedev"]') });
  await expect(row.locator(".contributor-fame b")).toHaveText(String(total));
  await expect(row.locator(".contributor-page")).toHaveAttribute("href", `/@${handle}`);
  await expect(dialog.locator("h3")).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Taken down, a gizlet stops adding to its developer's Fame: here its listing (+50) and the fan's like (+5).
  await visibility("contribution-a", "unpublished");
  expect((await board("x")).contributors.find((entry: { login: string }) => entry.login === "fixturedev")).toMatchObject({ gizlets: 1, fame: total - 55 });
  await visibility("contribution-b", "blocked");
  expect((await board("x")).contributors.some((entry: { login: string }) => entry.login === "fixturedev")).toBe(false);
  await visibility("contribution-a", "published");
  await visibility("contribution-b", "published");

  const other = await browser.newContext({ baseURL, extraHTTPHeaders: { "cf-connecting-ip": "192.0.2.11" } });
  try {
    const otherPage = await other.newPage();
    await githubSignIn(otherPage, "fixture-loner");
    await otherPage.locator(".link-x").click();
    await otherPage.getByRole("link", { name: "Authorize X as fixturedev", exact: true }).click();
    await ready(otherPage, "account");
    const otherMe = await (await otherPage.request.get("/api/v1/me")).json();
    expect(otherMe.user.x_login).toBeNull();
    expect(otherMe.sign_in_methods).not.toContain("twitter");
    expect((await me()).user.x_login).toBe("fixturedev");
  } finally {
    await other.close();
  }

  await page.locator("#unlink-x").click();
  await expect(page.locator(".link-x")).toBeVisible();
  expect((await board("x")).contributors.some((entry: { login: string }) => entry.login === "fixturedev")).toBe(false);
  await bindX(page);
  await page.locator("#unlink-github").click();
  await expect(page.locator("#unlink-github")).toHaveCount(0);
  expect((await me()).contribution).toEqual({ gizlets: 0, fame: 0 });
  expect((await board("x")).contributors.some((entry: { login: string }) => entry.login === "fixturedev")).toBe(false);

  expect((await page.request.post("/api/v1/auth/sign-out", { headers: { origin: baseURL! }, data: {} })).ok()).toBe(true);
  await page.goto("/login?next=%2Faccount%23security");
  await ready(page, "login");
  await page.locator("#x-login").click();
  await page.getByRole("link", { name: "Authorize X as fixturedev", exact: true }).click();
  await ready(page, "account");
  expect((await me()).user.x_login).toBe("fixturedev");
  await page.locator(".link-github").last().click();
  await page.getByRole("link", { name: "Sign in as fixture-dev", exact: true }).click();
  await ready(page, "account");
  expect((await board("x")).contributors.find((entry: { login: string }) => entry.login === "fixturedev")?.fame).toBe(total);
});

test("contributor dialogs recover from failed requests and refresh on reopening", async ({ page, problems }) => {
  let requests = 0;
  await page.route("**/api/v1/social/contributors/x", async (route) => {
    requests++;
    if (requests === 1) return route.fulfill({ status: 503, json: { error: "unavailable" } });
    await route.fulfill({ json: { platform: "x", contributors: requests === 2 ? [] : [{ rank: 1, name: "Creator", login: "creator", url: "https://x.com/creator", page: "/@creator", gizlets: 3, fame: 42 }] } });
  });
  await page.goto("/");
  await ready(page, "home");
  expect(requests).toBe(0);
  await page.locator("header .x-link").click();
  const dialog = page.getByRole("dialog", { name: "X", exact: true });
  await expect(dialog.getByText("The contributor list could not load.")).toBeVisible();
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog.getByText("No contributors to show yet.")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.locator("header .x-link").click();
  await expect(dialog.locator(".contributor-fame b")).toHaveText("42");
  await expect(dialog.locator(".contributor-identity")).toContainText("3 gizlets");
  expect(requests).toBe(3);
});

test("official entries are pinned before higher-scoring contributors and survive request failures", async ({ page, problems }) => {
  await page.route("**/api/v1/social/contributors/github", async (route) => route.fulfill({ json: {
    platform: "github",
    official: { official: true, name: "Gizlet", login: "gizlet", url: "https://github.com/gizlet", page: "/github.com/gizlet", gizlets: 1, fame: 1 },
    contributors: [{ rank: 1, name: "Creator", login: "creator", url: "https://github.com/creator", page: "/github.com/creator", gizlets: 3, fame: 200 }],
  } }));
  await page.route("**/api/v1/social/contributors/discord", async (route) => route.fulfill({ status: 503, json: {} }));
  await page.goto("/");
  await ready(page, "home");
  await page.locator("header .github-link").click();
  const github = page.locator("#github-dialog");
  await expect(github.locator(".contributor-list")).toHaveAttribute("aria-busy", "false");
  await expect(github.locator(".social-links .contributor-page").first()).toHaveAttribute("href", "/github.com/gizlet");
  await expect(github.locator(".social-links .contributor-social").first()).toHaveAttribute("href", "https://github.com/gizlet");
  await expect(github.locator(".official-contributor")).toContainText("Official");
  await expect(github.locator(".official-contributor .contributor-rank")).toHaveText("0");
  await expect(github.locator(".official-contributor .contributor-fame b")).toHaveCount(0);
  await expect(github.locator(".official-contributor .contributor-identity small")).toHaveText("Official");
  await expect(github.locator(".social-links .contributor-page").nth(1)).toContainText("200");
  await expect(github.locator(".social-links .contributor-page").nth(1)).toHaveAttribute("href", "/github.com/creator");
  await expect(github.locator(".social-links .contributor-social").nth(1)).toHaveAccessibleName("Open Creator on GitHub");
  await page.keyboard.press("Escape");
  await page.locator("header .discord-link").click();
  const discord = page.locator("#discord-dialog");
  await expect(discord.getByText("The contributor list could not load.")).toBeVisible();
  await expect(discord.locator(".social-links .contributor-page").first()).toHaveAttribute("href", "/github.com/gizlet");
  await expect(discord.locator(".social-links .contributor-social").first()).toHaveAttribute("href", "https://discord.gg/G4yxaAPPfa");
  await discord.locator(".social-help summary").click();
  await expect(discord.locator(".social-steps")).toBeVisible();
});

test("Discord binding adds ranked personal profile links after the official server", async ({ page, browser, baseURL, problems }) => {
  test.setTimeout(120_000);
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.20" });
  await githubSignIn(page, "fixture-dev");
  const me = () => page.request.get("/api/v1/me").then((response) => response.json());
  const board = () => page.request.get("/api/v1/social/contributors/discord").then((response) => response.json());
  const bindDiscord = async () => {
    await page.locator(".link-discord").click();
    await page.getByRole("link", { name: "Authorize Discord as fixturedev", exact: true }).click();
    await ready(page, "account");
    await expect(page.locator("#unlink-discord")).toBeVisible();
  };
  for (const repo of ["contribution-a", "contribution-b"]) {
    await page.request.get(`/api/v1/gizlets/github.com/fixture-dev/${repo}`);
    await expect.poll(async () => (await (await page.request.get(`/api/v1/gizlets/github.com/fixture-dev/${repo}/releases/v1.0.0`)).json()).status).toBe("ready");
  }
  if (await page.locator("#unlink-discord").count()) {
    await page.locator("#unlink-discord").click();
    await expect(page.locator(".link-discord")).toBeVisible();
  }
  const before = await me();
  await bindDiscord();
  const linkedUser = await me();
  expect(linkedUser.user.email).toBe(before.user.email);
  expect(linkedUser.user.discord_username).toBe("fixture.discord");
  const listing = await board();
  expect(listing.official.url).toBe("https://discord.gg/G4yxaAPPfa");
  expect(listing.contributors.find((entry: { login: string }) => entry.login === "fixture.discord")).toMatchObject({
    url: "https://discord.com/users/123456789012345678", page: `/@${linkedUser.user.handle}`, ...linkedUser.contribution,
  });
  await page.request.post("/api/v1/auth/update-user", { headers: { origin: baseURL! }, data: { discordUsername: "impostor" } });
  expect((await me()).user.discord_username).toBe("fixture.discord");
  await page.locator("header .discord-link").click();
  const dialog = page.locator("#discord-dialog");
  await expect(dialog.locator(".contributor-list")).toHaveAttribute("aria-busy", "false");
  await expect(dialog.locator(".social-links .contributor-social").first()).toHaveAttribute("href", "https://discord.gg/G4yxaAPPfa");
  await expect(dialog.locator('a.contributor-social[href="https://discord.com/users/123456789012345678"]')).toBeVisible();
  await page.keyboard.press("Escape");

  const other = await browser.newContext({ baseURL, extraHTTPHeaders: { "cf-connecting-ip": "192.0.2.21" } });
  try {
    const otherPage = await other.newPage();
    await githubSignIn(otherPage, "fixture-loner");
    await otherPage.locator(".link-discord").click();
    await otherPage.getByRole("link", { name: "Authorize Discord as fixturedev", exact: true }).click();
    await ready(otherPage, "account");
    const otherMe = await (await otherPage.request.get("/api/v1/me")).json();
    expect(otherMe.user.discord_username).toBeNull();
    expect(otherMe.sign_in_methods).not.toContain("discord");
  } finally {
    await other.close();
  }
  await page.locator("#unlink-discord").click();
  await expect(page.locator(".link-discord")).toBeVisible();
  expect((await board()).contributors.some((entry: { login: string }) => entry.login === "fixture.discord")).toBe(false);
  expect((await board()).official.url).toBe("https://discord.gg/G4yxaAPPfa");
  await bindDiscord();
  const hadX = await page.locator("#unlink-x").count();
  if (hadX) {
    await page.locator("#unlink-x").click();
    await expect(page.locator(".link-x")).toBeVisible();
  }
  await page.locator("#unlink-github").click();
  await expect(page.locator("#unlink-github")).toHaveCount(0);
  expect((await board()).contributors.some((entry: { login: string }) => entry.login === "fixture.discord")).toBe(false);
  expect((await page.request.post("/api/v1/auth/sign-out", { headers: { origin: baseURL! }, data: {} })).ok()).toBe(true);
  await page.goto("/login?next=%2Faccount%23security");
  await ready(page, "login");
  await page.locator("#discord-login").click();
  await page.getByRole("link", { name: "Authorize Discord as fixturedev", exact: true }).click();
  await ready(page, "account");
  expect((await me()).user.discord_username).toBe("fixture.discord");
  await page.locator(".link-github").last().click();
  await page.getByRole("link", { name: "Sign in as fixture-dev", exact: true }).click();
  await ready(page, "account");
  if (hadX) await bindX(page);
  expect((await board()).contributors.find((entry: { login: string }) => entry.login === "fixture.discord")?.fame).toBe(linkedUser.contribution.fame);
});

test("the Fame guide opens in place from each ranked dialog and keeps the chosen language", async ({ page, problems }) => {
  const titles = [
    ["en", "Earn Fame: seasons, cards and the contributor leaderboard"],
    ["zh-CN", "获得 Fame：赛季、卡片和贡献榜"],
    ["zh-TW", "獲得 Fame：賽季、卡片和貢獻榜"],
    ["ja", "Fame を獲得する：シーズン、カード、貢献ランキング"],
  ];
  for (const [locale, title] of titles) {
    for (const platform of ["github", "x", "discord"]) {
      await page.goto(`/?lang=${locale}`);
      await ready(page, "home");
      await markDocument(page);
      await page.locator(`header .${platform}-link`).click();
      const dialog = page.locator(`#${platform}-dialog`);
      const guide = dialog.locator('a[href="/blog/earn-fame"]');
      await expect(guide).toBeVisible();
      await guide.click();
      await ready(page, "post");
      expect(await sameDocument(page)).toBe(true);
      await expect(dialog).toBeHidden();
      await expect(page.locator("main h1")).toHaveText(title!);
      await expect(page.locator(".blog-body")).toContainText("1 + 5 + 10");
      await expect(page.locator('.blog-body a[href="/account#security"]')).toBeVisible();
    }
  }
});

test("an entry opens its page on Gizlet in place, and its icon the profile on the network", async ({ page, problems }) => {
  await page.goto("/");
  await ready(page, "home");
  await markDocument(page);
  await page.locator("header .github-link").click();
  const dialog = page.locator("#github-dialog");
  await expect(dialog.locator(".contributor-list")).toHaveAttribute("aria-busy", "false");
  // fixture-org is an organization with no account here, so its page is its developer page.
  const row = dialog.locator(".social-links li").filter({ has: page.locator('a.contributor-social[href="https://github.com/fixture-org"]') });
  await expect(row.locator(".contributor-social")).toHaveAttribute("target", "_blank");
  await expect(row.locator(".contributor-social")).toHaveAccessibleName(/^Open .+ on GitHub$/);
  await expect(row.locator(".contributor-page")).toHaveAttribute("href", "/github.com/fixture-org");
  await row.locator(".contributor-page").click();
  await ready(page, "developer");
  expect(await sameDocument(page)).toBe(true);
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/github\.com\/fixture-org$/);
});

test("Gizlet user Fame leaderboard opens from the header on desktop and mobile, toggles scope, recovers from errors, and navigates in place", async ({ page, problems }) => {
  const scopes: string[] = [];
  let calls = 0;
  await page.route("**/api/v1/fame/leaderboard*", async (route) => {
    calls++;
    const scope = new URL(route.request().url()).searchParams.get("scope") ?? "season";
    scopes.push(scope);
    if (calls === 1) return route.fulfill({ status: 503, json: { error: "unavailable" } });
    if (calls === 2) return route.fulfill({ json: { scope, season: 0, users: [] } });
    if (scope === "total") {
      return route.fulfill({
        json: {
          scope: "total",
          season: null,
          users: [
            { rank: 1, handle: "pixel-runner", name: "Pixel Runner", page: "/@pixel-runner", fame: 325, tier: null, gizlets: 0, verified: false },
            { rank: 2, handle: "fixture-dev", name: "Fixture Dev", page: "/@fixture-dev", fame: 250, tier: null, gizlets: 2, verified: true },
          ],
        },
      });
    }
    return route.fulfill({
      json: {
        scope: "season",
        season: 0,
        users: [
          { rank: 1, handle: "fixture-dev", name: "Fixture Dev", page: "/@fixture-dev", fame: 166, tier: "bronze", gizlets: 2, verified: true },
          { rank: 2, handle: "pixel-runner", name: "Pixel Runner", page: "/@pixel-runner", fame: 42, tier: "graphite", gizlets: 0, verified: false },
          { rank: 3, handle: "nightowl", name: "nightowl", page: "/@nightowl", fame: 12, tier: "graphite", gizlets: 0, verified: false },
        ],
      },
    });
  });

  // Opening the home page does not wake the leaderboard API (preserves Neon sleep).
  await page.goto("/");
  await ready(page, "home");
  expect(calls).toBe(0);

  // First button in .header-social is the Gizlet Fame button.
  await expect(page.locator("header .header-social .social-link").first()).toHaveClass(/fame-link/);
  await page.locator("header .fame-link").click();
  const dialog = page.locator("#fame-dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("The leaderboard could not load.")).toBeVisible();

  // Retry returns empty state.
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog.getByText("No ranked accounts yet.")).toBeVisible();

  // Close and reopen loads season rows: creator + pure player + same-name handle, no external arrows.
  await page.keyboard.press("Escape");
  await page.locator("header .fame-link").click();
  await expect(dialog.locator(".contributor-list")).toHaveAttribute("aria-busy", "false");
  await expect(dialog.locator(".contributor-social")).toHaveCount(0);
  const rows = dialog.locator(".social-links li");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).locator(".contributor-identity")).toContainText("Fixture Dev");
  await expect(rows.nth(0).locator(".contributor-identity")).toContainText("@fixture-dev · 2 gizlets");
  await expect(rows.nth(0).locator(".fame-tier-dot")).toHaveClass(/tier-bronze/);
  await expect(rows.nth(0).locator(".contributor-fame b")).toHaveText("166");
  // Pure player (0 gizlets) omits gizlet count.
  await expect(rows.nth(1).locator(".contributor-identity")).toContainText("Pixel Runner");
  await expect(rows.nth(1).locator(".contributor-identity small")).toHaveText("@pixel-runner");
  // Same-name handle does not duplicate name and @handle.
  await expect(rows.nth(2).locator(".contributor-identity b")).toHaveText("@nightowl");
  await expect(rows.nth(2).locator(".contributor-identity small")).toHaveCount(0);

  // Toggle to All time: requests scope=total and hides season tier dots.
  await dialog.locator('[data-scope="total"]').click();
  await expect(dialog.locator(".contributor-list")).toHaveAttribute("aria-busy", "false");
  await expect(dialog.locator(".fame-tier-dot")).toHaveCount(0);
  await expect(rows.nth(0).locator(".contributor-fame b")).toHaveText("325");
  expect(scopes).toEqual(["season", "season", "season", "total"]);

  // Clicking the Fame guide or handle link navigates in place and closes the dialog.
  await markDocument(page);
  await dialog.locator('a[href="/blog/earn-fame"]').click();
  await ready(page, "post");
  expect(await sameDocument(page)).toBe(true);
  await expect(dialog).toBeHidden();

  // Mobile popover (375px) also opens #fame-dialog and switches languages cleanly.
  await page.setViewportSize({ width: 375, height: 720 });
  await page.goto("/?lang=zh-CN");
  await ready(page, "home");
  await page.locator("header .site-toggle").click();
  await page.locator("header .fame-link").click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("#fame-title")).toHaveText("Gizlet Fame 排行榜");
  await expect(dialog.locator(".contributor-list")).toHaveAttribute("aria-busy", "false");
  await expect(dialog.locator(".fame-tier-dot").first()).toHaveAttribute("title", "青铜");
  await page.keyboard.press("Escape");
});

test("clicking a Gizlet Fame leaderboard row opens the user's card page in place", async ({ page, problems }) => {
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.30" });
  await githubSignIn(page, "fixture-dev");
  const me = await (await page.request.get("/api/v1/me")).json();
  const handle = me.user.handle;
  expect(handle).toBeTruthy();
  await page.route("**/api/v1/fame/leaderboard*", async (route) =>
    route.fulfill({
      json: {
        scope: "season",
        season: 0,
        users: [{ rank: 1, handle, name: "Fixture Dev", page: `/@${handle}`, fame: 166, tier: "bronze", gizlets: 1, verified: true }],
      },
    }),
  );
  await page.goto("/");
  await ready(page, "home");
  await markDocument(page);
  await page.locator("header .fame-link").click();
  const dialog = page.locator("#fame-dialog");
  await expect(dialog.locator(".contributor-list")).toHaveAttribute("aria-busy", "false");
  await dialog.locator(".contributor-page").first().click();
  await ready(page, "card");
  expect(await sameDocument(page)).toBe(true);
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/@${handle}$`));
});
