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
    data: { email, password: "an e2e password", name: "Devices", callbackURL: "/account#security" },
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
  await expect(page.locator("#panel-security")).toBeVisible();
  const devices = page.locator("#panel-security #devices li");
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

/** Create and verify an email account in the browser context so cookies authenticate /device. */
async function signInBrowser(page: Page, origin: string, email: string) {
  const signUp = await page.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin },
    data: { email, password: "an e2e password", name: "Device Tester", callbackURL: "/account" },
  });
  expect(signUp.status()).toBe(200);
  const mail = (await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json()) as { link: string };
  await page.goto(mail.link);
  await ready(page, "account");
}

test("/device pre-claims a QR code, shows progress while approving, and approves in one request", async ({ page, request, baseURL, problems }) => {
  const origin = baseURL!;
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.91" });
  await signInBrowser(page, origin, `device-ui-${Date.now()}@example.com`);
  const code = (await (await request.post("/api/v1/auth/device/code", { data: { client_id: "gizlet-os" } })).json()) as {
    device_code: string;
    user_code: string;
  };

  const preClaim = page.waitForResponse((r) => r.url().includes(`/api/v1/auth/device?user_code=${code.user_code}`) && r.status() === 200);
  await page.goto(`/device?user_code=${encodeURIComponent(code.user_code)}`);
  await ready(page, "device");
  const claimResponse = await preClaim;
  expect(claimResponse.headers()["cache-control"]).toBe("no-store");

  // Hold the approval response long enough to verify instant disabled/status feedback and no repeat GET /device.
  const deviceRequestsAfterClick: string[] = [];
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (path === "/api/v1/auth/device" || path === "/api/v1/auth/device/approve") deviceRequestsAfterClick.push(`${req.method()} ${path}`);
  });
  let releaseApprove!: () => void;
  const approveGate = new Promise<void>((resolve) => {
    releaseApprove = resolve;
  });
  await page.route("**/api/v1/auth/device/approve", async (route) => {
    await approveGate;
    await route.continue();
  });

  const allow = page.locator('#device button[value="approve"]');
  const deny = page.locator('#device button[value="deny"]');
  await allow.click();
  await expect(allow).toBeDisabled();
  await expect(deny).toBeDisabled();
  await expect(page.locator("#message")).toHaveText("Approving…");

  releaseApprove();
  await expect(page.locator("#device")).toBeHidden();
  await expect(page.locator("#message")).toHaveText("Your device is signed in. You can close this page.");
  expect(deviceRequestsAfterClick).toEqual(["POST /api/v1/auth/device/approve"]);

  const token = await (
    await request.post("/api/v1/auth/device/token", {
      data: { client_id: "gizlet-os", device_code: code.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" },
    })
  ).json();
  expect(typeof token.access_token).toBe("string");
  await expect(problems).toEqual([]);
});

test("/device replays an Allow press made before router.js and behaviors/device.js load", async ({ page, request, baseURL, problems }) => {
  const origin = baseURL!;
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.92" });
  await signInBrowser(page, origin, `device-early-${Date.now()}@example.com`);
  const code = (await (await request.post("/api/v1/auth/device/code", { data: { client_id: "gizlet-os" } })).json()) as {
    device_code: string;
    user_code: string;
  };

  await page.route("**/router.js", async (route) => {
    await new Promise((r) => setTimeout(r, 500));
    await route.continue();
  });
  await page.route("**/behaviors/device.js", async (route) => {
    await new Promise((r) => setTimeout(r, 400));
    await route.continue();
  });

  await page.goto(`/device?user_code=${encodeURIComponent(code.user_code)}`);
  await expect(page.locator("main[data-ready]")).toHaveCount(0);
  const allow = page.locator('#device button[value="approve"]');
  await allow.click();
  await expect(allow).toBeDisabled();

  await expect(page.locator("#device")).toBeHidden();
  await expect(page.locator("#message")).toHaveText("Your device is signed in. You can close this page.");
  await expect(problems).toEqual([]);
});

test("/device recovers from an invalid code and supports denying a manually entered code", async ({ page, request, baseURL, problems }) => {
  const origin = baseURL!;
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.93" });
  await signInBrowser(page, origin, `device-deny-${Date.now()}@example.com`);
  const code = (await (await request.post("/api/v1/auth/device/code", { data: { client_id: "gizlet-os" } })).json()) as {
    device_code: string;
    user_code: string;
  };

  await page.goto("/device");
  await ready(page, "device");

  const input = page.locator('#device input[name="user_code"]');
  const allow = page.locator('#device button[value="approve"]');
  const deny = page.locator('#device button[value="deny"]');

  await input.fill("NOTACODE");
  await allow.click();
  await expect(page.locator("#message")).toHaveText("Invalid user code");
  await expect(allow).toBeEnabled();
  await expect(deny).toBeEnabled();

  await input.fill(code.user_code);
  await deny.click();
  await expect(page.locator("#device")).toBeHidden();
  await expect(page.locator("#message")).toHaveText("The request was denied.");

  const refused = await (
    await request.post("/api/v1/auth/device/token", {
      data: { client_id: "gizlet-os", device_code: code.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" },
    })
  ).json();
  expect(refused.error).toBe("access_denied");
  await expect(problems).toEqual([]);
});
