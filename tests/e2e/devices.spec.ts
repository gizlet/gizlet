import type { APIRequestContext, Page } from "@playwright/test";
import { expect, ready, test } from "./helpers";

/** Sign a console in through the device flow, approved by the browser's account; its bearer token. */
async function signInDevice(page: Page, device: APIRequestContext, origin: string, clientId = "gizlet-os"): Promise<string> {
  const code = await (await device.post("/api/v1/auth/device/code", { data: { client_id: clientId } })).json();
  expect((await page.request.get("/api/v1/auth/device", { params: { user_code: code.user_code } })).ok()).toBe(true);
  expect((await page.request.post("/api/v1/auth/device/approve", { headers: { origin }, data: { userCode: code.user_code } })).ok()).toBe(true);
  const token = await (
    await device.post("/api/v1/auth/device/token", {
      data: { client_id: clientId, device_code: code.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" },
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

test("account handhelds tab lists signed-in handhelds, confirms removal, and stays synced with security", async ({ page, request, baseURL, problems }) => {
  const origin = baseURL!;
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.90" });
  await signInBrowser(page, origin, `handhelds-tab-${Date.now()}@example.com`);

  // Sign in two handhelds (gizlet-os) and one desktop launcher (gizlet-desktop).
  const hh1 = await signInDevice(page, request, origin, "gizlet-os");
  expect((await request.put("/api/v1/me/device", {
    headers: { authorization: `Bearer ${hh1}` },
    data: { name: "gizlet-7c7f", model: "R36S V30", os_version: "0.4.61" },
  })).status()).toBe(200);
  const hh2 = await signInDevice(page, request, origin, "gizlet-os");
  expect((await request.put("/api/v1/me/device", {
    headers: { authorization: `Bearer ${hh2}` },
    data: { name: "gizlet-99aa", model: "R36MAX2", os_version: "0.6.4" },
  })).status()).toBe(200);
  const desktop = await signInDevice(page, request, origin, "gizlet-desktop");
  expect((await request.put("/api/v1/me/device", {
    headers: { authorization: `Bearer ${desktop}` },
    data: { name: "My Laptop", model: null, os_version: null },
  })).status()).toBe(200);

  await page.goto("/account#handhelds");
  await page.reload();
  await ready(page, "account");
  await expect(page.locator("#panel-handhelds")).toBeVisible();
  const handheldRows = page.locator("#panel-handhelds #handheld-devices li");
  const securityRows = page.locator("#panel-security #devices li");
  // Only gizlet-os devices appear under Signed-in handhelds; Security keeps all 3.
  await expect(handheldRows).toHaveCount(2);
  await expect(securityRows).toHaveCount(3);
  await expect(handheldRows.filter({ hasText: "My Laptop" })).toHaveCount(0);
  const first = handheldRows.filter({ hasText: "gizlet-7c7f" });
  await expect(first.locator("b")).toHaveText("gizlet-7c7f");
  await expect(first.locator("small").first()).toHaveText("R36S V30 · Gizlet OS 0.4.61");
  await expect(first.locator("small")).toHaveCount(2);

  // Dismissing the confirm dialog leaves both lists and the session untouched.
  page.once("dialog", (d) => d.dismiss());
  await first.getByRole("button", { name: "Remove / Sign out" }).click();
  await expect(handheldRows).toHaveCount(2);
  await expect(securityRows).toHaveCount(3);
  expect((await request.get("/api/v1/me", { headers: { authorization: `Bearer ${hh1}` } })).status()).toBe(200);

  // Accepting the confirm dialog removes it from both tabs and revokes its session.
  page.once("dialog", async (d) => {
    expect(d.message()).toContain("gizlet-7c7f");
    await d.accept();
  });
  await first.getByRole("button", { name: "Remove / Sign out" }).click();
  await expect(page.getByText("gizlet-7c7f is signed out.")).toBeVisible();
  await expect(handheldRows).toHaveCount(1);
  await expect(securityRows).toHaveCount(2);
  expect((await request.get("/api/v1/me", { headers: { authorization: `Bearer ${hh1}` } })).status()).toBe(401);

  // Signing out the second handheld from #security also clears it from #handhelds.
  await page.locator("#tab-security").click();
  await expect(page.locator("#panel-security")).toBeVisible();
  await securityRows.filter({ hasText: "gizlet-99aa" }).getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("gizlet-99aa is signed out.")).toBeVisible();
  await expect(securityRows).toHaveCount(1);
  await page.locator("#tab-handhelds").click();
  await expect(page.locator("#handheld-devices")).toBeHidden();
  await expect(page.locator("#no-handheld-devices")).toBeVisible();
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
  await expect(page.locator("#device-about")).toContainText("Virtual LAN");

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

test("signed-out /device redirects to /login with context and returns to approve after sign-in", async ({ page, request, playwright, baseURL, problems }) => {
  const origin = baseURL!;
  const email = `device-redirect-${Date.now()}@example.com`;
  const password = "an e2e password";
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.94" });

  // Create and confirm the account in an isolated request context so both the browser and `request` stay signed out.
  const outOfBand = await playwright.request.newContext({ baseURL: origin });
  try {
    const signUp = await outOfBand.post("/api/v1/auth/sign-up/email", {
      headers: { origin, "cf-connecting-ip": "192.0.2.94" },
      data: { email, password, name: "Device Redirect", callbackURL: "/account" },
    });
    expect(signUp.status()).toBe(200);
    const mail = (await (await outOfBand.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json()) as { link: string };
    const verified = await outOfBand.get(mail.link, { maxRedirects: 0 });
    expect(verified.status()).toBe(302);
  } finally {
    await outOfBand.dispose();
  }

  const codeRes = await request.post("/api/v1/auth/device/code", { data: { client_id: "gizlet-desktop" } });
  expect(codeRes.status()).toBe(200);
  const code = (await codeRes.json()) as {
    device_code: string;
    user_code: string;
  };
  expect(typeof code.user_code).toBe("string");

  // Opening /device signed out redirects on the server before rendering the approval form.
  const deviceStatuses: number[] = [];
  page.on("response", (res) => {
    if (new URL(res.url()).pathname === "/device") deviceStatuses.push(res.status());
  });
  await page.goto(`/device?user_code=${encodeURIComponent(code.user_code)}`);
  await ready(page, "login");
  expect(deviceStatuses).toEqual([302]);
  await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(`/device?user_code=${code.user_code}`).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  await expect(page.locator("#login-context")).toHaveText("Sign in to connect your device. You will return to approve the code.");

  // Signing in brings the user back to /device with their account shown and the code pre-claimed.
  const preClaim = page.waitForResponse((r) => r.url().includes(`/api/v1/auth/device?user_code=${code.user_code}`) && r.status() === 200);
  await page.fill('#signin input[name="email"]', email);
  await page.fill('#signin input[name="password"]', password);
  await page.click('#signin button[type="submit"]');
  await ready(page, "device");
  await preClaim;

  await expect(page.locator("#device-account")).toHaveText("Signed in as Device Redirect.");
  await expect(page.locator("#device-about")).toContainText("Gizlet Launcher");
  await expect(page.locator('#device input[name="user_code"]')).toHaveValue(code.user_code);

  await page.click('#device button[value="approve"]');
  await expect(page.locator("#device")).toBeHidden();
  await expect(page.locator("#message")).toHaveText("Your device is signed in. You can close this page.");

  const token = await (
    await request.post("/api/v1/auth/device/token", {
      data: { client_id: "gizlet-desktop", device_code: code.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" },
    })
  ).json();
  expect(typeof token.access_token).toBe("string");
  await expect(problems).toEqual([]);
});

test("/device keeps the user on page on server errors and redirects to /login if signed out mid-flow", async ({ page, request, baseURL, problems }) => {
  const origin = baseURL!;
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.95" });
  await signInBrowser(page, origin, `device-midout-${Date.now()}@example.com`);
  const code = (await (await request.post("/api/v1/auth/device/code", { data: { client_id: "gizlet-desktop" } })).json()) as {
    device_code: string;
    user_code: string;
  };

  const preClaim = page.waitForResponse((r) => r.url().includes(`/api/v1/auth/device?user_code=${code.user_code}`) && r.status() === 200);
  await page.goto(`/device?user_code=${encodeURIComponent(code.user_code)}`);
  await ready(page, "device");
  await preClaim;

  // A transient 500 on approve displays the error without kicking the user out to /login.
  await page.route("**/api/v1/auth/device/approve", (route) =>
    route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ message: "Temporary server error" }) }),
  );
  const allow = page.locator('#device button[value="approve"]');
  await allow.click();
  await expect(page.locator("#message")).toHaveText("Temporary server error");
  await expect(allow).toBeEnabled();
  await expect(page).toHaveURL(/\/device\?user_code=/);
  await page.unroute("**/api/v1/auth/device/approve");

  // Signing out in another tab while /device stays open redirects to /login on submit, keeping the code.
  const signedOut = await page.request.post("/api/v1/auth/sign-out", { headers: { origin }, data: {} });
  expect(signedOut.status()).toBe(200);

  await allow.click();
  await ready(page, "login");
  await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(`/device?user_code=${code.user_code}`).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  await expect(page.locator("#login-context")).toBeVisible();
  await expect(problems).toEqual([]);
});

test("/device displays dynamic X-Retry-After wait times on 429 and falls back cleanly without the header", async ({ page, baseURL, problems }) => {
  const origin = baseURL!;
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.96" });
  await signInBrowser(page, origin, `device-429-${Date.now()}@example.com`);
  await page.goto("/device");
  await ready(page, "device");

  const input = page.locator('#device input[name="user_code"]');
  const allow = page.locator('#device button[value="approve"]');

  let retryHeader: string | null = "45";
  await page.route("**/api/v1/auth/device?*", (route) =>
    route.fulfill({
      status: 429,
      contentType: "application/json",
      headers: retryHeader ? { "x-retry-after": retryHeader } : {},
      body: JSON.stringify({ message: "Too many requests. Please try again later." }),
    }),
  );

  await input.fill("ABCDEFGH");
  await allow.click();
  await expect(page.locator("#message")).toHaveText("Too many requests. Try again in 45 seconds.");
  await expect(allow).toBeEnabled();

  retryHeader = "125";
  await allow.click();
  await expect(page.locator("#message")).toHaveText("Too many requests. Try again in 3 minutes.");

  retryHeader = null;
  await allow.click();
  await expect(page.locator("#message")).toHaveText("Too many requests. Please wait a moment and try again.");
  await expect(problems).toEqual([]);
});

test("/device cancels input pre-claim on submit, skips non-8-char pastes, and preserves info across formatting edits", async ({ page, request, baseURL, problems }) => {
  const origin = baseURL!;
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.97" });
  await signInBrowser(page, origin, `device-dedupe-${Date.now()}@example.com`);
  const code = (await (await request.post("/api/v1/auth/device/code", { data: { client_id: "gizlet-os" } })).json()) as {
    device_code: string;
    user_code: string;
  };

  await page.goto("/device");
  await ready(page, "device");

  const claimRequests: string[] = [];
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (req.method() === "GET" && url.pathname === "/api/v1/auth/device") {
      claimRequests.push(url.searchParams.get("user_code") ?? "");
    }
  });

  const input = page.locator('#device input[name="user_code"]');
  const allow = page.locator('#device button[value="approve"]');

  // Pasting an oversized string does not burn GET /device rate-limit quota.
  await input.fill("https://gizlet.io/device?user_code=TOOLONG");
  await page.waitForTimeout(750);
  expect(claimRequests).toEqual([]);

  // Typing an 8-char code and clicking Allow immediately cancels the debounce timer so only one GET fires.
  await input.fill("NOTACODE");
  await allow.click();
  await expect(page.locator("#message")).toHaveText("Invalid user code");
  await page.waitForTimeout(750);
  expect(claimRequests).toEqual(["NOTACODE"]);

  // Typing a valid 8-char code pre-claims it once and shows #device-about.
  await input.fill(code.user_code);
  await expect(page.locator("#device-about")).toContainText("Virtual LAN");
  expect(claimRequests).toEqual(["NOTACODE", code.user_code]);

  // Formatting-only edits (adding a hyphen) keep #device-about visible and fire zero extra requests.
  const hyphenated = `${code.user_code.slice(0, 4)}-${code.user_code.slice(4)}`;
  await input.fill(hyphenated);
  await page.waitForTimeout(750);
  await expect(page.locator("#device-about")).toContainText("Virtual LAN");
  expect(claimRequests).toEqual(["NOTACODE", code.user_code]);

  // Deleting and re-typing the last character restores #device-about from the cached claim with zero requests.
  await input.fill(hyphenated.slice(0, -1));
  await expect(page.locator("#device-about")).toBeHidden();
  await input.fill(hyphenated);
  await expect(page.locator("#device-about")).toContainText("Virtual LAN");
  expect(claimRequests).toEqual(["NOTACODE", code.user_code]);

  await allow.click();
  await expect(page.locator("#device")).toBeHidden();
  await expect(page.locator("#message")).toHaveText("Your device is signed in. You can close this page.");
  expect(claimRequests).toEqual(["NOTACODE", code.user_code]);
  await expect(problems).toEqual([]);
});
