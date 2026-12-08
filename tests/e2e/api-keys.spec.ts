import type { Page } from "@playwright/test";
import { expect, ready, test } from "./helpers";

const path = "/api/v1/me/api-keys";

async function openSecurity(page: Page, origin: string, ip: string) {
  const email = `keys-${crypto.randomUUID()}@example.test`;
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": ip });
  const signup = await page.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin }, data: { email, password: "a local test password", name: "Key tester", callbackURL: "/account#security" },
  });
  expect(signup.ok()).toBe(true);
  const mail = await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json();
  await page.goto(mail.link);
  await ready(page, "account");
  await page.getByRole("tab", { name: "Security" }).click();
  await expect(page.locator("#api-key-state")).toHaveText("No active keys.");
}

test("create, dismiss and revoke a personal key from Security", async ({ page, baseURL, problems }) => {
  await openSecurity(page, baseURL!, "192.0.2.111");
  const card = page.getByRole("region", { name: "Personal API keys" });
  await expect(card.getByRole("link", { name: "Read the user API guide" })).toHaveAttribute("href", "/blog/agent-user-api");
  await expect(card).toContainText("spend credits on your linked OpenRouter account");
  await expect(card).toContainText("publish blog posts");
  const name = card.getByLabel("Tool name");
  await name.fill("   ");
  await card.getByRole("button", { name: "Create key" }).click();
  expect(await name.evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(false);
  const tool = "Backup <nightly>";
  await name.fill(`  ${tool}  `);
  await card.getByRole("button", { name: "Create key" }).click();
  const secret = card.locator("#api-key-secret");
  await expect(secret).toBeVisible();
  const key = await secret.inputValue();
  const list = page.locator("#api-key-list");
  await expect(list.getByText(tool, { exact: true })).toBeVisible();
  const { keys } = await (await page.request.get(path)).json();
  expect(Object.keys(keys[0]).sort()).toEqual(["created_at", "id", "name", "prefix", "scopes"]);
  expect(key.startsWith(keys[0].prefix) && key.length > keys[0].prefix.length).toBe(true);
  await expect(list).toContainText(`${keys[0].prefix}…`);
  await expect(list).toContainText("Created");
  const useKey = () => page.evaluate(async (value) => (await fetch("/api/v1/me/wants", {
    headers: { authorization: `Bearer ${value}` }, credentials: "omit",
  })).status, key);
  expect(await useKey()).toBe(200);
  expect(await page.evaluate((value) => [location.href, JSON.stringify(localStorage), JSON.stringify(sessionStorage), document.cookie].some((s) => s.includes(value)), key)).toBe(false);
  // Exercise the copy button without putting a test credential on the system clipboard.
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => {
    if (!text || text !== document.querySelector<HTMLInputElement>("#api-key-secret")?.value) throw new Error("Wrong clipboard text");
  } } }));
  await card.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(card.getByRole("button", { name: "Copied" })).toBeVisible();
  await card.getByRole("button", { name: "Done" }).click();
  expect(await secret.inputValue() === "").toBe(true);
  await page.reload();
  await ready(page, "account");
  await expect(list.getByText(tool, { exact: true })).toBeVisible();
  await expect(secret).toBeHidden();
  expect(await secret.inputValue() === "").toBe(true);
  const revoke = list.getByRole("button", { name: `Revoke ${tool}` });
  page.once("dialog", (dialog) => dialog.dismiss());
  await revoke.click();
  await expect(revoke).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await revoke.click();
  await expect(card.getByRole("status")).toHaveText("No active keys.");
  expect(await useKey()).toBe(401);
  expect(problems).toEqual([]);
});

test("leaving Security discards a late one-time key and refreshes the list on return", async ({ page, baseURL, problems }) => {
  await openSecurity(page, baseURL!, "192.0.2.112");
  const received = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  await page.route(`**${path}`, async (route) => {
    if (route.request().method() !== "POST") return route.continue();
    const response = await route.fetch();
    received.resolve();
    await release.promise;
    await route.fulfill({ response });
  });
  await page.getByLabel("Tool name").fill("Slow client");
  await page.getByRole("button", { name: "Create key" }).click();
  try {
    await received.promise;
    await page.getByRole("tab", { name: "Profile" }).click();
    await page.getByRole("tab", { name: "Security" }).click();
  } finally {
    release.resolve();
  }
  await expect(page.locator("#api-key-list")).toContainText("Slow client");
  await expect(page.locator("#api-key-secret")).toBeHidden();
  expect(await page.locator("#api-key-secret").inputValue() === "").toBe(true);

  // Another client fills the remaining slots after this page listed the keys.
  for (let n = 1; n < 10; n++) {
    const res = await page.request.post(path, { headers: { origin: baseURL! }, data: { name: `Tool ${n}` } });
    expect(res.status()).toBe(201);
  }
  await page.getByLabel("Tool name").fill("One too many");
  await page.getByRole("button", { name: "Create key" }).click();
  await expect(page.locator("#message")).toContainText("10 active keys");
  await expect(page.locator("#api-key-list li")).toHaveCount(10);
  await expect(page.getByRole("button", { name: "Create key" })).toBeDisabled();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Revoke Slow client" }).click();
  await expect(page.getByRole("button", { name: "Create key" })).toBeEnabled();
  await expect(page.locator("#api-key-list li")).toHaveCount(9);
  expect(problems).toEqual([]);
});
