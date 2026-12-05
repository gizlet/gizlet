import type { APIRequestContext, Page } from "@playwright/test";
import { expect, ready, test } from "./helpers";

/** Sign a console in through the device flow, approved by the browser's account; its bearer token. */
async function signInDevice(page: Page, device: APIRequestContext, origin: string): Promise<string> {
  const code = await (await device.post("/api/v1/auth/device/code", { data: { client_id: "gizlet-os" } })).json();
  expect((await page.request.get("/api/v1/auth/device", { params: { user_code: code.user_code } })).ok()).toBe(true);
  expect((await page.request.post("/api/v1/auth/device/approve", { headers: { origin }, data: { userCode: code.user_code } })).ok()).toBe(true);
  const token = await (
    await device.post("/api/v1/auth/device/token", {
      data: { client_id: "gizlet-os", device_code: code.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" },
    })
  ).json();
  expect(typeof token.access_token).toBe("string");
  return token.access_token;
}

test("signed-in devices are listed by the name they report", async ({ page, request, baseURL, problems }) => {
  const origin = baseURL!;
  const email = `devices-${Date.now()}@example.com`;
  const signUp = await page.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin },
    data: { email, password: "an e2e password", name: "Devices", callbackURL: "/account#handhelds" },
  });
  expect(signUp.status()).toBe(200);
  const mail = (await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json()) as { link: string };
  await page.goto(mail.link);
  await ready(page, "account");

  // One handheld says what it is; another, on an older system, never does.
  const named = await signInDevice(page, request, origin);
  const said = await request.put("/api/v1/me/device", {
    headers: { authorization: `Bearer ${named}` },
    data: { name: "gizlet-a1b2", model: "R36MAX2 (1024x768)", os_version: "0.4.60-dev.3" },
  });
  expect(said.status()).toBe(200);
  await signInDevice(page, request, origin);

  // The page shows the devices signed in when it loaded.
  await page.reload();
  await ready(page, "account");
  await expect(page.locator("#panel-handhelds")).toBeVisible();
  const devices = page.locator("#devices li");
  await expect(devices).toHaveCount(2);
  const mine = devices.filter({ hasText: "gizlet-a1b2" });
  await expect(mine.locator("b")).toHaveText("gizlet-a1b2");
  await expect(mine.locator("small").first()).toHaveText("R36MAX2 (1024x768) · Gizlet OS 0.4.60-dev.3");
  await expect(mine.locator("small")).toHaveCount(2);
  const older = devices.filter({ hasNotText: "gizlet-a1b2" });
  await expect(older.locator("b")).toHaveText("Gizlet OS");
  await expect(older.locator("small")).toHaveCount(1);

  // Signing it out names it as listed.
  await mine.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("gizlet-a1b2 is signed out.")).toBeVisible();
  await expect(devices).toHaveCount(1);
  expect((await request.get("/api/v1/me", { headers: { authorization: `Bearer ${named}` } })).status()).toBe(401);
  await expect(problems).toEqual([]);
});
