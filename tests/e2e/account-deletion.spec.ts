import type { Page } from "@playwright/test";
import { expect, ready, test } from "./helpers";

const password = "a verified fixture password";
const me = async (page: Page) => (await page.request.get("/api/v1/me")).json();
const mailLink = async (page: Page, email: string): Promise<string> =>
  (await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json()).link;

async function register(page: Page, origin: string, email: string) {
  const result = await page.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin }, data: { email, password, name: "Same Name", callbackURL: "/account#security" },
  });
  expect(result.ok()).toBe(true);
  await page.goto(await mailLink(page, email));
  await ready(page, "account");
  return (await me(page)).user;
}

async function authorize(page: Page, button: string, choice: string) {
  await page.locator(button).click();
  await page.getByRole("link", { name: choice, exact: true }).click();
  await ready(page, "account");
}

test("delete a same-name GitHub-only user, release its identity and preserve the email admin", async ({ page, browser, baseURL, problems }) => {
  test.setTimeout(150_000);
  const origin = baseURL!;
  const adminEmail = "registry-admin@example.test";
  const githubEmail = "duplicate@fixture.test";
  const githubChoice = "Sign in as fixture-duplicate";
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.81" });
  const adminContext = await browser.newContext({ baseURL, extraHTTPHeaders: { "cf-connecting-ip": "192.0.2.82" } });
  try {
    const admin = await adminContext.newPage();
    const keeper = await register(admin, origin, adminEmail);
    expect((await admin.request.put(`/api/v1/admin/users/${keeper.id}/roles/admin`, { headers: { authorization: "Bearer dev-admin" } })).ok()).toBe(true);

    await page.goto("/login?next=%2Faccount%23security");
    await ready(page, "login");
    await authorize(page, "#github", githubChoice);
    const duplicate = await me(page);
    expect(duplicate.sign_in_methods).toEqual(["github"]);
    expect(duplicate.user).toMatchObject({ name: keeper.name, email: githubEmail });
    expect(duplicate.user.id).not.toBe(keeper.id);
    expect((await page.request.put(`/api/v1/admin/users/${duplicate.user.id}/roles/editor`, { headers: { authorization: "Bearer dev-admin" } })).ok()).toBe(true);
    expect((await me(page)).user.roles).toEqual(["editor"]);
    const oldSave = await page.request.post("/api/v1/me/cloud/profiles", { data: { name: "Duplicate's save" } });
    expect(oldSave.status()).toBe(201);
    const oldProfileId = (await oldSave.json()).id;
    await admin.locator("#tab-security").click();
    await authorize(admin, "#panel-security .link-github", githubChoice);
    expect((await me(admin)).user.github_login).toBeNull();
    await expect(admin.locator("#message")).toContainText("linked to another Gizlet account");

    await page.locator("#delete-account summary").click();
    await expect(page.locator("#delete-account")).toContainText(githubEmail);
    await expect(page.locator("#delete-account")).toContainText("@fixture-duplicate");
    await expect(page.locator("#deletion-password")).toHaveCount(0);
    await authorize(page, '.deletion-social[data-provider="github"]', "Sign in as fixture-viewer");
    await expect(page.locator("#message")).toContainText("Verify again");
    expect((await me(page)).user.id).toBe(duplicate.user.id);
    await expect(page.locator("#delete-permanently")).toBeHidden();

    await page.locator("#delete-account summary").click();
    await authorize(page, '.deletion-social[data-provider="github"]', githubChoice);
    await expect(page.locator("#deletion-confirm")).toContainText(githubEmail);
    expect((await me(page)).sign_in_methods).toEqual(["github"]);
    expect(
      await page.locator("#delete-permanently").evaluate((el) => {
        const s = getComputedStyle(el);
        return { color: s.color, backgroundColor: s.backgroundColor };
      }),
    ).toEqual({ color: "rgb(255, 255, 255)", backgroundColor: "rgb(195, 50, 31)" });
    await page.locator("#delete-permanently").click();
    await ready(page, "login");
    await expect(page.locator("#message")).toContainText("has been deleted");
    expect((await page.request.get("/api/v1/me")).status()).toBe(401);

    await admin.goto("/account#security");
    await ready(admin, "account");
    await authorize(admin, "#panel-security .link-github", githubChoice);
    const linked = await me(admin);
    expect(linked.user).toMatchObject({ id: keeper.id, email: adminEmail, github_login: "fixture-duplicate", roles: ["admin"] });
    expect(linked.sign_in_methods.sort()).toEqual(["email", "github"]);

    await authorize(page, "#github", githubChoice);
    expect((await me(page)).user).toMatchObject({ id: keeper.id, roles: ["admin"] });
    await page.request.post("/api/v1/auth/sign-out", { headers: { origin }, data: {} });
    const emailLogin = await page.request.post("/api/v1/auth/sign-in/email", { headers: { origin }, data: { email: adminEmail, password } });
    expect((await emailLogin.json()).user.id).toBe(keeper.id);
    await page.request.post("/api/v1/auth/sign-out", { headers: { origin }, data: {} });
    const fresh = await register(page, origin, githubEmail);
    expect(fresh).toMatchObject({ email: githubEmail, roles: [], github_login: null });
    expect([duplicate.user.id, keeper.id]).not.toContain(fresh.id);
    expect((await me(page)).sign_in_methods).toEqual(["email"]);
    expect((await (await page.request.get("/api/v1/me/cloud")).json()).profiles).toEqual([]);
    expect((await page.request.get(`/api/v1/me/cloud/profiles/${oldProfileId}`)).status()).toBe(404);
  } finally {
    await adminContext.close();
  }
});

test("password deletion revokes other sessions and resets, clears data and frees an email for verified reassignment", async ({ page, browser, baseURL, problems }) => {
  test.setTimeout(120_000);
  const origin = baseURL!;
  const email = "retired@example.test";
  const social = [
    { provider: "twitter", button: ".link-x", login: "#x-login", choice: "Authorize X as fixtureother", handle: "fixtureother" },
    { provider: "discord", button: ".link-discord", login: "#discord-login", choice: "Authorize Discord as fixtureother", handle: "other.discord" },
  ];
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.83" });
  const user = await register(page, origin, email);
  const second = await browser.newContext({ baseURL, extraHTTPHeaders: { "cf-connecting-ip": "192.0.2.84" } });
  try {
    const other = await second.newPage();
    expect((await other.request.post("/api/v1/auth/sign-in/email", { headers: { origin }, data: { email, password } })).ok()).toBe(true);
    const device = await (await page.request.post("/api/v1/auth/device/code", { headers: { origin }, data: { client_id: "gizlet-os" } })).json();
    expect((await page.request.get("/api/v1/auth/device", { params: { user_code: device.user_code } })).ok()).toBe(true);
    expect((await page.request.post("/api/v1/auth/device/approve", { headers: { origin }, data: { userCode: device.user_code } })).ok()).toBe(true);
    const token = await (await page.request.post("/api/v1/auth/device/token", { headers: { origin }, data: { client_id: "gizlet-os", device_code: device.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" } })).json();
    expect(typeof token.access_token).toBe("string");
    expect((await page.request.post("/api/v1/auth/request-password-reset", { headers: { origin }, data: { email, redirectTo: "/reset" } })).ok()).toBe(true);
    const oldResetLink = await mailLink(page, email);
    const oldReset = new URL(oldResetLink).pathname.split("/").pop()!;
    const beforeDeletion = await page.request.get(oldResetLink, { maxRedirects: 0 });
    expect(beforeDeletion.headers().location).toContain(`token=${oldReset}`);
    const profile = await page.request.post("/api/v1/me/cloud/profiles", { data: { name: "Old saves" } });
    expect(profile.status()).toBe(201);
    const profileId = (await profile.json()).id;
    const repo = "github.com/fixture-org/rocket-snail";
    const stats = async () => {
      const detail = await (await page.request.get(`/api/v1/gizlets/${repo}`)).json();
      return [detail.likes, detail.comments, detail.rating.count];
    };
    const original = await stats();
    expect((await page.request.put(`/api/v1/me/ratings/${repo}`, { data: { stars: 4 } })).ok()).toBe(true);
    expect((await page.request.put(`/api/v1/me/likes/${repo}`)).ok()).toBe(true);
    const comment = await page.request.post(`/api/v1/me/comments/${repo}`, { data: { body: "This leaves with the account." } });
    expect(comment.status()).toBe(201);
    const oldComment = (await comment.json()).id;
    expect(typeof oldComment).toBe("number");
    expect(await stats()).toEqual(original.map((value) => value + 1));

    for (const network of social) {
      await authorize(page, network.button, network.choice);
      await page.locator("#delete-account summary").click();
      await expect(page.locator("#delete-account")).toContainText(network.handle);
      await authorize(page, `.deletion-social[data-provider="${network.provider}"]`, network.choice);
      await expect(page.locator("#delete-permanently")).toBeVisible();
      await page.locator("#deletion-cancel").click();
      expect((await me(page)).user.id).toBe(user.id);
    }
    await page.locator("#delete-account summary").click();
    await page.locator("#deletion-password input").fill("incorrect password");
    await page.locator("#deletion-password button").click();
    await expect(page.locator("#message")).toContainText("Verify again");
    await expect(page.locator("#delete-permanently")).toBeHidden();
    const verified = page.waitForResponse("**/api/v1/me/deletion/verify");
    await page.locator("#deletion-password input").fill(password);
    await page.locator("#deletion-password button").click();
    const { proof } = await (await verified).json();
    await expect(page.locator("#deletion-confirm")).toContainText(email);
    const confirmPath = "/api/v1/me/deletion/confirm";
    expect((await other.request.post(confirmPath, { headers: { origin }, data: { proof, confirm: true } })).status()).toBe(403);
    expect((await page.request.post(confirmPath, { headers: { origin }, data: { proof, confirm: false } })).status()).toBe(403);
    expect((await page.request.post(confirmPath, { headers: { origin: "https://another.example" }, data: { proof, confirm: true } })).status()).toBe(403);
    await page.locator("#delete-permanently").click();
    await ready(page, "login");
    expect((await other.request.get("/api/v1/me")).status()).toBe(401);
    expect((await page.request.get("/api/v1/me", { headers: { authorization: `Bearer ${token.access_token}` } })).status()).toBe(401);
    await expect.poll(async () => (await (await page.request.get(`/api/v1/gizlets/${repo}/comments`)).json()).comments.map((entry: { id: number }) => entry.id)).not.toContain(oldComment);
    await expect.poll(stats).toEqual(original);
    const afterDeletion = await page.request.get(oldResetLink, { maxRedirects: 0 });
    expect(afterDeletion.headers().location).toContain("error=INVALID_TOKEN");

    const otherEmail = "survivor@example.test";
    const survivor = await register(other, origin, otherEmail);
    expect(survivor.id).not.toBe(user.id);
    expect((await other.request.post("/api/v1/auth/change-email", { headers: { origin }, data: { newEmail: email, callbackURL: "/account#profile" } })).ok()).toBe(true);
    expect((await me(other)).user.email).toBe(otherEmail);
    await other.goto(await mailLink(other, email));
    await ready(other, "account");
    expect((await me(other)).user).toMatchObject({ id: survivor.id, email, email_verified: true, roles: [] });
    expect((await other.request.get(`/api/v1/me/cloud/profiles/${profileId}`)).status()).toBe(404);
    const reset = await page.request.post("/api/v1/auth/reset-password", { headers: { origin }, data: { token: oldReset, newPassword: "another long password" } });
    expect((await reset.json()).code).toBe("INVALID_TOKEN");
    for (const network of social) {
      await other.locator("#tab-security").click();
      await authorize(other, network.button, network.choice);
      await page.goto("/login?next=%2Faccount%23security");
      await ready(page, "login");
      await authorize(page, network.login, network.choice);
      expect((await me(page)).user.id).toBe(survivor.id);
      await page.request.post("/api/v1/auth/sign-out", { headers: { origin }, data: {} });
    }
  } finally {
    await second.close();
  }
});
