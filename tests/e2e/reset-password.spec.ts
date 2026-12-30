import type { Page } from "@playwright/test";
import { expect, markDocument, ready, sameDocument, test } from "./helpers";

const oldPassword = "initial fixture password";
const newPassword = "updated secure password";

const mailLink = async (page: Page, email: string): Promise<string> =>
  (await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json()).link;

test("forgot password flow sends email, resets password, revokes other sessions, preserves next, and handles spent tokens", async ({ page, browser, baseURL, problems }) => {
  const origin = baseURL!;
  const suffix = Math.random().toString(36).slice(2, 8);
  const email = `reset-${suffix}@example.test`;
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.91" });

  // Register and verify the account, then sign out so we start from the logged-out login page.
  const signup = await page.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin },
    data: { email, password: oldPassword, name: "Reset Tester", callbackURL: "/account" },
  });
  expect(signup.ok()).toBe(true);
  await page.goto(await mailLink(page, email));
  await ready(page, "account");
  expect((await page.request.post("/api/v1/auth/sign-out", { headers: { origin }, data: {} })).ok()).toBe(true);

  // Another active browser session must be revoked once the password is reset.
  const otherContext = await browser.newContext({ baseURL, extraHTTPHeaders: { "cf-connecting-ip": "192.0.2.92" } });
  try {
    const other = await otherContext.newPage();
    expect((await other.request.post("/api/v1/auth/sign-in/email", { headers: { origin }, data: { email, password: oldPassword } })).ok()).toBe(true);
    expect((await other.request.get("/api/v1/me")).status()).toBe(200);

    // Direct /reset-password headers protect reset tokens from caching and Referer leaks.
    const directRes = await page.request.get("/reset-password");
    expect(directRes.status()).toBe(200);
    expect(directRes.headers()["cache-control"]).toBe("private, no-store");
    expect(directRes.headers()["referrer-policy"]).toBe("no-referrer");

    // Start from /login with ?next=, verify forgot-password link toggles with sign-up mode, then follow it in place.
    await page.goto("/login?next=%2Faccount%23security");
    await ready(page, "login");
    await markDocument(page);
    const forgot = page.locator("#forgot-password");
    await expect(forgot).toBeVisible();
    await page.click("#toggle");
    await expect(forgot).toBeHidden();
    await page.click("#toggle");
    await expect(forgot).toBeVisible();
    await forgot.click();
    await ready(page, "reset-password");
    expect(await sameDocument(page)).toBe(true);
    await expect(page).toHaveURL(/\/reset-password\?next=%2Faccount%23security$/);

    // Request a password reset email.
    await page.fill('#reset-request input[name="email"]', email);
    await page.click('#reset-request button[type="submit"]');
    await expect(page.locator("#message")).toContainText(email);

    // Open the emailed link; Better Auth validates the token and redirects to /reset-password?next=...&token=...
    const resetLink = await mailLink(page, email);
    const rawToken = new URL(resetLink).pathname.split("/").pop()!;
    await page.goto(resetLink);
    await ready(page, "reset-password");
    await expect(page).toHaveURL(/\/reset-password\?.*token=/);
    await expect(page.locator("#reset-confirm")).toBeVisible();
    // Raw token must never be reflected in SSR/rendered main HTML.
    expect(await page.locator("main").innerHTML()).not.toContain(rawToken);

    // Mismatched confirmation passwords stop locally without spending the token.
    await page.fill('#reset-confirm input[name="password"]', newPassword);
    await page.fill('#reset-confirm input[name="confirm"]', "different password 123");
    await page.click('#reset-confirm button[type="submit"]');
    await expect(page.locator("#message")).toContainText("do not match");

    // Matching password completes the reset and navigates cleanly to /login?reset=1&next=...
    await page.fill('#reset-confirm input[name="confirm"]', newPassword);
    await page.click('#reset-confirm button[type="submit"]');
    await ready(page, "login");
    await expect(page).toHaveURL(/\/login\?reset=1&next=%2Faccount%23security$/);
    await expect(page.locator("#message")).toContainText("Your password has been reset");

    // Other browser sessions are revoked immediately.
    expect((await other.request.get("/api/v1/me")).status()).toBe(401);

    // Old password fails; new password signs in and honors ?next=/account#security.
    await page.fill('#signin input[name="email"]', email);
    await page.fill('#signin input[name="password"]', oldPassword);
    await page.click('#signin button[type="submit"]');
    await expect(page.locator("#message")).toContainText("Wrong email or password");

    await page.fill('#signin input[name="password"]', newPassword);
    await page.click('#signin button[type="submit"]');
    await ready(page, "account");
    await expect(page).toHaveURL(/\/account#security$/);

    // Re-opening the consumed reset link redirects to /reset-password?...&error=INVALID_TOKEN with reset-specific guidance.
    await page.goto(resetLink);
    await ready(page, "reset-password");
    await expect(page.locator("#reset-request")).toBeVisible();
    await expect(page.locator("#message")).toContainText("This reset link is invalid or has expired");
    await expect(page.locator("#message")).not.toContainText("Sign in to get a new one");

    // Submitting a bogus token directly on /reset-password?token=... shows the reset-specific error and reveals the retry link.
    await page.goto("/reset-password?token=bogus-invalid-token");
    await ready(page, "reset-password");
    await expect(page.locator("#reset-retry")).toBeHidden();
    await page.fill('#reset-confirm input[name="password"]', newPassword);
    await page.fill('#reset-confirm input[name="confirm"]', newPassword);
    await page.click('#reset-confirm button[type="submit"]');
    await expect(page.locator("#message")).toContainText("This reset link is invalid or has expired");
    await expect(page.locator("#reset-retry")).toBeVisible();
    await page.click("#reset-retry");
    await ready(page, "reset-password");
    await expect(page.locator("#reset-request")).toBeVisible();

    expect(problems).toEqual([]);
  } finally {
    await otherContext.close();
  }
});

test("reset-password renders identically on server and client across all query states and zh-CN", async ({ page, problems }) => {
  for (const path of ["/reset-password", "/reset-password?error=INVALID_TOKEN", "/reset-password?token=preview-only", "/reset-password?lang=zh-CN"]) {
    await page.goto(path);
    await ready(page, "reset-password");
    const [server, client] = await page.evaluate(async () => {
      const sent = new DOMParser().parseFromString(await (await fetch(location.href)).text(), "text/html");
      const root = new URL("./", (document.querySelector('script[type="module"]') as HTMLScriptElement).src).href;
      const lang = document.documentElement.lang;
      const data = await (await fetch(`/_data/${lang}${location.pathname}${location.search}`)).json();
      const [view, layout, t] = await Promise.all([import(`${root}views/${data.view}.js`), import(`${root}layout.js`), import(`${root}i18n/${lang}.js`)]);
      const ctx = { lang, t: t.default, path: location.pathname, search: location.search.slice(1), origin: location.origin, version: "" };
      const out = document.createElement("main");
      out.innerHTML = layout.mainContent(view, view.render(data.data, ctx)).toString();
      return [sent.querySelector("main")!.innerHTML, out.innerHTML];
    });
    expect(client, path).toBe(server);
  }
  await expect(page.locator("main h1")).toHaveText("重置密码");
  expect(problems).toEqual([]);
});
