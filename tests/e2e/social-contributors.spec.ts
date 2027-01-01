import { expect, markDocument, ready, sameDocument, test } from "./helpers";
import type { Page } from "@playwright/test";

async function githubSignIn(page: Page, login: string, next = "/account#profile") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await ready(page, "login");
  await page.locator("#github").click();
  await page.getByRole("link", { name: `Sign in as ${login}`, exact: true }).click();
  await ready(page, "account");
}

async function setSocial(page: Page, platform: string, handle: string, url?: string) {
  await page.locator("#tab-profile").click();
  const fold = page.locator(`#social-fold-${platform}`);
  if (!(await fold.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await fold.locator("> summary").click();
  }
  const form = fold.locator(`form.social-profile-form[data-platform="${platform}"]`);
  await form.locator('input[name="handle"]').fill(handle);
  if (url !== undefined) await form.locator('input[name="url"]').fill(url);
  await form.locator('button[type="submit"]').click();
  await expect(fold).not.toHaveAttribute("open", "");
  if (platform === "qq") {
    await expect(fold.locator("> summary")).toContainText(`QQ ${handle}`);
  } else if (!/^https?:\/\//i.test(handle)) {
    await expect(fold.locator("> summary")).toContainText(`@${handle.replace(/^@/, "")}`);
  }
}

async function removeSocial(page: Page, platform: string) {
  await page.locator("#tab-profile").click();
  const fold = page.locator(`#social-fold-${platform}`);
  if (!(await fold.evaluate((el) => (el as HTMLDetailsElement).open))) {
    await fold.locator("> summary").click();
  }
  const removeBtn = fold.locator(`button.social-profile-remove[data-platform="${platform}"]`);
  if (await removeBtn.isVisible()) {
    await removeBtn.click();
    await expect(fold).not.toHaveAttribute("open", "");
  }
}

test("self-declared social profiles (Bilibili, Xiaohongshu, Douyin, X, Discord) rank by Fame, show on card & standalone themed pages, and clear on remove", async ({ page, browser, baseURL, problems }) => {
  test.setTimeout(120_000);
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.10" });
  await githubSignIn(page, "fixture-dev");
  const me = () => page.request.get("/api/v1/me").then((response) => response.json());
  const board = (platform: string) => page.request.get(`/api/v1/social/contributors/${platform}`).then((response) => response.json());
  const visibility = async (repo: string, value: string) => {
    const response = await page.request.post(`/api/v1/dev/gizlets/github.com/fixture-dev/${repo}/visibility`, {
      data: { visibility: value },
    });
    expect(response.ok()).toBe(true);
  };

  for (const repo of ["contribution-a", "contribution-b", "contribution-opt-out", "contribution-private"]) {
    expect((await page.request.get(`/api/v1/gizlets/github.com/fixture-dev/${repo}`)).ok()).toBe(true);
    await expect.poll(async () => (await (await page.request.get(`/api/v1/gizlets/github.com/fixture-dev/${repo}/releases/v1.0.0`)).json()).status).toBe("ready");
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

  // Fill Bilibili (nickname-only first, then with share URL), Xiaohongshu & Douyin (nickname-only),
  // QQ (5-12 digit number), X (URL in single field), and Discord (username-only, then with user URL).
  await page.reload();
  await ready(page, "account");
  await setSocial(page, "bilibili", "毛毛多了就是草原");
  expect((await board("bilibili")).contributors.find((entry: { login: string }) => entry.login === "毛毛多了就是草原")).toMatchObject({ url: "", mention: "@毛毛多了就是草原" });
  await setSocial(page, "bilibili", "掌机UP主", "欢迎关注 https://space.bilibili.com/946974?spm_id_from=333");
  await setSocial(page, "xiaohongshu", "小红书创作者");
  await setSocial(page, "douyin", "抖音掌机君");
  await setSocial(page, "qq", "123456789");
  await setSocial(page, "x", "https://twitter.com/fixturedev?s=20");
  await setSocial(page, "discord", "fixture.discord");
  expect((await board("discord")).contributors.find((entry: { login: string }) => entry.login === "fixture.discord")).toMatchObject({ url: "", mention: "@fixture.discord" });
  await setSocial(page, "discord", "fixture.discord", "https://discord.com/users/123456789012345678");

  const handle = (await me()).user.handle;
  expect(handle).toBeTruthy();
  expect((await me()).contribution).toEqual({ gizlets: 2, fame: total });

  const xEntry = (await board("x")).contributors.find((entry: { login: string }) => entry.login === "fixturedev");
  expect(xEntry).toMatchObject({ url: "https://x.com/fixturedev", mention: "@fixturedev", verified: false, gizlets: 2, fame: total, page: `/@${handle}` });
  const biliEntry = (await board("bilibili")).contributors.find((entry: { login: string }) => entry.login === "掌机UP主");
  expect(biliEntry).toMatchObject({ url: "https://space.bilibili.com/946974", mention: "@掌机UP主", verified: false, gizlets: 2, fame: total, page: `/@${handle}` });
  const qqEntry = (await board("qq")).contributors.find((entry: { login: string }) => entry.login === "123456789");
  expect(qqEntry).toMatchObject({ url: "https://wpa.qq.com/msgrd?v=3&uin=123456789&site=qq&menu=yes", mention: "QQ 123456789", verified: false, gizlets: 2, fame: total, page: `/@${handle}` });
  const discordEntry = (await board("discord")).contributors.find((entry: { login: string }) => entry.login === "fixture.discord");
  expect(discordEntry).toMatchObject({ url: "https://discord.com/users/123456789012345678", page: `/@${handle}`, fame: total });

  // Header QQ dialog keeps official QQ group visible and lists ranked QQ creators with direct add-friend link & hover QR.
  await page.locator("header .qq-link").click();
  const qqDialog = page.locator("#qq-dialog");
  await expect(qqDialog.getByText("1139381995", { exact: true })).toBeVisible();
  await expect(qqDialog.locator(".contributor-list")).toHaveAttribute("aria-busy", "false");
  const qqAction = qqDialog.locator('a.contributor-social[href="https://wpa.qq.com/msgrd?v=3&uin=123456789&site=qq&menu=yes"]');
  await expect(qqAction).toBeVisible();
  await expect(qqDialog.locator(".social-links")).toContainText("QQ 123456789");
  await qqAction.hover();
  const qrPop = page.locator("#social-qr-popover");
  await expect(qrPop).toBeVisible();
  await expect(qrPop.locator(".qr-svg path")).toHaveCount(1);
  await expect(qrPop).toContainText("QQ 123456789");
  await page.keyboard.press("Escape");
  await expect(qrPop).toBeHidden();
  if (await qqDialog.isVisible()) await page.keyboard.press("Escape");

  // Header X dialog shows the saved X profile, centered action icon, and links straight to /fame/x.
  await page.locator("header .x-link").click();
  const xDialog = page.getByRole("dialog", { name: "X", exact: true });
  const row = xDialog.locator(".social-links li").filter({ has: page.locator('a.contributor-social[href="https://x.com/fixturedev"]') });
  await expect(row.locator(".contributor-fame b")).toHaveText(String(total));
  await expect(row.locator(".contributor-page")).toHaveAttribute("href", `/@${handle}`);
  const centerDelta = await row.locator("a.contributor-social").evaluate((el) => {
    const box = el.getBoundingClientRect();
    const ic = el.firstElementChild!.getBoundingClientRect();
    return {
      dx: Math.abs((ic.left + ic.width / 2) - (box.left + box.width / 2)),
      dy: Math.abs((ic.top + ic.height / 2) - (box.top + box.height / 2)),
    };
  });
  expect(centerDelta.dx).toBeLessThanOrEqual(1.5);
  expect(centerDelta.dy).toBeLessThanOrEqual(1.5);
  await page.keyboard.press("Escape");

  // Header Discord dialog keeps official invite first, followed by personal profile.
  await page.locator("header .discord-link").click();
  const discordDialog = page.locator("#discord-dialog");
  await expect(discordDialog.locator(".contributor-list")).toHaveAttribute("aria-busy", "false");
  await expect(discordDialog.locator(".social-links .contributor-social").first()).toHaveAttribute("href", "https://discord.gg/G4yxaAPPfa");
  await expect(discordDialog.locator('a.contributor-social[href="https://discord.com/users/123456789012345678"]')).toBeVisible();
  await page.keyboard.press("Escape");

  // #fame-dialog switches to Bilibili chip and navigates to standalone /fame/bilibili in place.
  await markDocument(page);
  await page.locator("header .fame-link").click();
  const fameDialog = page.locator("#fame-dialog");
  await expect(fameDialog.locator(".contributor-list")).toHaveAttribute("aria-busy", "false");
  await fameDialog.locator('.fame-plat-chip[data-pick-platform="bilibili"]').click();
  await expect(fameDialog.locator(".contributor-list")).toHaveAttribute("aria-busy", "false");
  await expect(fameDialog.locator('a.contributor-social[href="https://space.bilibili.com/946974"]')).toBeVisible();
  await expect(fameDialog.locator("a.fame-board-link")).toHaveAttribute("href", "/fame/bilibili");
  await fameDialog.locator("a.fame-board-link").click();
  await ready(page, "leaderboard");
  expect(await sameDocument(page)).toBe(true);
  await expect(fameDialog).toBeHidden();
  await expect(page).toHaveURL(/\/fame\/bilibili$/);
  await expect(page.locator(".lb-stage.lb-theme-bilibili")).toBeVisible();
  await expect(page.locator(".lb-stage")).toContainText("掌机UP主");

  // Switch through standalone themed boards (Xiaohongshu handle-only search + copy, Douyin search, QQ add-friend).
  await page.locator('.lb-switcher a[href="/fame/xiaohongshu"]').click();
  await ready(page, "leaderboard");
  await expect(page.locator(".lb-stage.lb-theme-xiaohongshu")).toBeVisible();
  await expect(page.locator(".lb-stage")).toContainText("小红书创作者");
  await expect(page.locator('.lb-stage a.lb-ext-btn[href^="https://www.xiaohongshu.com/search_result/?keyword="]').first()).toBeVisible();
  await expect(page.locator('.lb-stage button.copy-btn[data-copy="小红书创作者"]').first()).toBeVisible();
  await page.locator('.lb-switcher a[href="/fame/douyin"]').click();
  await ready(page, "leaderboard");
  await expect(page.locator(".lb-stage.lb-theme-douyin")).toBeVisible();
  await expect(page.locator(".lb-stage")).toContainText("抖音掌机君");
  await expect(page.locator('.lb-stage a.lb-ext-btn[href^="https://www.douyin.com/search/"]').first()).toBeVisible();
  await page.locator('.lb-switcher a[href="/fame/qq"]').click();
  await ready(page, "leaderboard");
  await expect(page.locator(".lb-stage.lb-theme-qq")).toBeVisible();
  await expect(page.locator('.lb-stage a[href="https://wpa.qq.com/msgrd?v=3&uin=123456789&site=qq&menu=yes"]').first()).toBeVisible();
  await expect(page.locator('.lb-stage button.copy-btn[data-copy="123456789"]').first()).toBeVisible();

  // Creator's /@handle card displays social pills, QQ add-friend + copy, clickable search + copy pills, and hover QR popover.
  await page.goto(`/@${handle}`);
  await ready(page, "card");
  await expect(page.locator('.card-socials a[href="https://space.bilibili.com/946974"]')).toBeVisible();
  const qqPill = page.locator('.card-socials a[href="https://wpa.qq.com/msgrd?v=3&uin=123456789&site=qq&menu=yes"]');
  await expect(qqPill).toContainText("QQ 123456789");
  await qqPill.hover();
  await expect(page.locator("#social-qr-popover .qr-svg")).toBeVisible();
  await expect(page.locator("#social-qr-popover")).toContainText("QQ 123456789");
  await expect(page.locator('.card-socials button.copy-btn[data-copy="123456789"]')).toBeVisible();
  const xhsPill = page.locator('.card-socials a[href^="https://www.xiaohongshu.com/search_result/?keyword="]');
  await expect(xhsPill).toBeVisible();
  await xhsPill.hover();
  await expect(page.locator("#social-qr-popover")).toContainText("@小红书创作者");
  // Moving directly to a link whose URL exceeds QR capacity hides the previous creator's QR instead of keeping it stale.
  await page.evaluate(() => {
    const overs = document.createElement("a");
    overs.id = "oversized-qr-test";
    overs.href = `https://search.bilibili.com/upuser?keyword=${encodeURIComponent("掌".repeat(60))}`;
    overs.dataset.qr = overs.href;
    overs.dataset.qrPlatform = "bilibili";
    overs.textContent = "Oversized";
    document.querySelector(".card-socials")!.append(overs);
  });
  await page.locator("#oversized-qr-test").hover();
  await expect(page.locator("#social-qr-popover")).toBeHidden();
  await page.evaluate(() => document.getElementById("oversized-qr-test")?.remove());
  await expect(page.locator('.card-socials button.copy-btn[data-copy="小红书创作者"]')).toBeVisible();
  await expect(page.locator('.card-socials a[href="https://x.com/fixturedev"]')).toBeVisible();

  // Taking down gizlets drops Fame on social boards immediately.
  await visibility("contribution-a", "unpublished");
  expect((await board("x")).contributors.find((entry: { login: string }) => entry.login === "fixturedev")).toMatchObject({ gizlets: 1, fame: total - 55 });
  await visibility("contribution-b", "blocked");
  expect((await board("x")).contributors.some((entry: { login: string }) => entry.login === "fixturedev")).toBe(false);
  await visibility("contribution-a", "published");
  await visibility("contribution-b", "published");

  // Removing social links takes them off the boards immediately.
  await page.goto("/account#profile");
  await ready(page, "account");
  for (const platform of ["bilibili", "xiaohongshu", "douyin", "qq", "x", "discord"]) {
    await removeSocial(page, platform);
  }
  expect((await board("bilibili")).contributors.some((entry: { login: string }) => entry.login === "掌机UP主")).toBe(false);
  expect((await board("qq")).contributors.some((entry: { login: string }) => entry.login === "123456789")).toBe(false);
  expect((await board("x")).contributors.some((entry: { login: string }) => entry.login === "fixturedev")).toBe(false);
  expect((await board("discord")).contributors.some((entry: { login: string }) => entry.login === "fixture.discord")).toBe(false);
  expect((await board("discord")).official.url).toBe("https://discord.gg/G4yxaAPPfa");
  expect(problems).toEqual([]);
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

test("the Fame guide opens in place from each ranked dialog and keeps the chosen language", async ({ page, problems }) => {
  const titles = [
    ["en", "Earn Fame: seasons, cards and the contributor leaderboard"],
    ["zh-CN", "获得 Fame：赛季、卡片和贡献榜"],
    ["zh-TW", "獲得 Fame：賽季、卡片和貢獻榜"],
    ["ja", "Fame を獲得する：シーズン、カード、貢献ランキング"],
  ];
  for (const [locale, title] of titles) {
    for (const platform of ["github", "bilibili", "xiaohongshu", "douyin", "qq", "weibo", "x", "discord", "youtube", "tiktok"]) {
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

test("all 10 standalone themed leaderboards and /fame hub render cleanly with zero horizontal overflow", async ({ page, problems }) => {
  const routes = [
    ["/fame", "lb-theme-all"],
    ["/fame/github", "lb-theme-github"],
    ["/fame/bilibili", "lb-theme-bilibili"],
    ["/fame/xiaohongshu", "lb-theme-xiaohongshu"],
    ["/fame/douyin", "lb-theme-douyin"],
    ["/fame/qq", "lb-theme-qq"],
    ["/fame/x", "lb-theme-x"],
    ["/fame/youtube", "lb-theme-youtube"],
    ["/fame/tiktok", "lb-theme-tiktok"],
    ["/fame/discord", "lb-theme-discord"],
    ["/fame/weibo", "lb-theme-weibo"],
  ] as const;
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 800 });
    for (const [path, themeClass] of routes) {
      await page.goto(`${path}?lang=zh-CN`);
      await ready(page, "leaderboard");
      await expect(page.locator(`.lb-stage.${themeClass}`)).toBeVisible();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(1);
    }
  }
  expect(problems).toEqual([]);
});
