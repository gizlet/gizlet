import { expect, ready, test } from "./helpers";

test("connect OpenRouter, use Swagger with a Gizlet token and disconnect", async ({ page, baseURL, problems }) => {
  const email = `ai-${Date.now()}@example.com`;
  const password = "a local test password";
  const signup = await page.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin: baseURL! }, data: { email, password, name: "AI Player", callbackURL: "/account" },
  });
  expect(signup.status()).toBe(200);
  const mail = await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json();
  await page.goto(mail.link);
  await ready(page, "account");
  await page.getByRole("button", { name: "Connect OpenRouter" }).click();
  await expect(page.locator("#openrouter")).toContainText("Connected.");
  const login = await page.request.post("/api/v1/auth/sign-in/email", { headers: { origin: baseURL! }, data: { email, password } });
  const token = login.headers()["set-auth-token"];
  expect(token).toBeTruthy();
  await page.getByRole("link", { name: "Swagger UI" }).click();
  await expect(page.getByRole("heading", { name: /Gizlet AI/ })).toBeVisible();
  await page.getByRole("button", { name: "Authorize", exact: true }).first().click();
  await page.locator(".auth-container input").fill(token!);
  await page.getByRole("button", { name: "Apply credentials" }).click();
  await page.locator(".modal-ux").getByRole("button", { name: "Close", exact: true }).last().click();
  const models = page.locator("#operations-default-listModels");
  await models.locator(".opblock-summary").click();
  await models.getByRole("button", { name: "Try it out" }).click();
  await models.getByRole("button", { name: "Execute" }).click();
  await expect(models.locator(".live-responses-table")).toContainText("fixture/tts");
  await page.goto("/account");
  await ready(page, "account");
  await page.locator("#openrouter-action").click();
  await expect(page.getByRole("button", { name: "Connect OpenRouter" })).toBeVisible();
  await expect(problems).toEqual([]);
});
