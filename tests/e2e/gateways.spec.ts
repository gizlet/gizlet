// Account Gateways tab: create a Gateway, join by code, approve, invite, accept, and kick.
import type { BrowserContext, Page } from "@playwright/test";
import { expect, ready, test } from "./helpers";

async function signUp(page: Page, origin: string, email: string, name: string, ip: string) {
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": ip });
  const res = await page.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin },
    data: { email, password: "a gateway test password", name, callbackURL: "/account#gateways" },
  });
  expect(res.status()).toBe(200);
  const mail = (await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json()) as { link: string };
  await page.goto(mail.link);
  await ready(page, "account");
}

test("account Gateways tab handles create, apply, approve, invite, accept and kick", async ({ browser, baseURL, problems }) => {
  const run = Date.now();
  const ownerCtx: BrowserContext = await browser.newContext({ baseURL });
  const aliceCtx: BrowserContext = await browser.newContext({ baseURL });
  const owner = await ownerCtx.newPage();
  const alice = await aliceCtx.newPage();

  try {
    await signUp(owner, baseURL!, `gw-e2e-owner-${run}@example.test`, "Owner", "192.0.2.151");
    await signUp(alice, baseURL!, `gw-e2e-alice-${run}@example.test`, "Alice", "192.0.2.152");

    // Set Alice's handle so Owner can invite her later.
    await alice.locator("#tab-fame").click();
    const aliceHandle = `gwalice${run}`;
    await alice.locator("#handle-input").fill(aliceHandle);
    await alice.locator("#handle-form button[type='submit']").click();
    await expect(alice.locator("#message")).toContainText(aliceHandle);

    // Owner creates a Gateway on #gateways.
    await owner.locator("#tab-gateways").click();
    await owner.locator('#gw-create-form input[name="name"]').fill("Weekend Co-op");
    await owner.locator('#gw-create-form button[type="submit"]').click();
    await expect(owner.locator("#panel-gateways")).toContainText("Weekend Co-op");

    // Extract the join code from the Gateway summary text.
    const summaryText = await owner.locator('#panel-gateways details[id^="gw-"] summary').first().innerText();
    const codeMatch = /GW-[A-Z0-9]{4}-[A-Z0-9]{4}/.exec(summaryText);
    expect(codeMatch, `join code in "${summaryText}"`).not.toBeNull();
    const joinCode = codeMatch![0];

    // Alice applies using the join code.
    await alice.locator("#tab-gateways").click();
    await alice.locator("#gw-apply-fold summary").click();
    await alice.locator('#gw-apply-form input[name="join_code"]').fill(joinCode);
    await alice.locator('#gw-apply-form button[type="submit"]').click();
    await expect(alice.locator("#gw-applications")).toContainText("Weekend Co-op");

    // Owner opens the Gateway fold, sees Alice pending, and approves her.
    await owner.reload();
    await ready(owner, "account");
    await owner.locator("#tab-gateways").click();
    await owner.locator('#panel-gateways details[id^="gw-"] summary').first().click();
    await expect(owner.locator(".gw-members")).toContainText(`@${aliceHandle}`);
    await owner.locator("[data-gw-approve]").first().click();
    await expect(owner.locator("[data-gw-kick]")).toBeVisible();

    // Owner kicks Alice, then re-invites her.
    await owner.locator("[data-gw-kick]").first().click();
    await expect(owner.locator(".gw-members")).toContainText("Kicked");
    await owner.locator('.gw-invite-form input[name="handle"]').fill(`@${aliceHandle}`);
    await owner.locator('.gw-invite-form button[type="submit"]').click();
    await expect(owner.locator(".gw-members")).toContainText("Invited");

    // Alice reloads #gateways and accepts the invite.
    await alice.reload();
    await ready(alice, "account");
    await alice.locator("#tab-gateways").click();
    await expect(alice.locator("#gw-invites")).toContainText("Weekend Co-op");
    await alice.locator(".gw-accept").first().click();
    await expect(alice.locator("#panel-gateways")).toContainText("Weekend Co-op");
    await expect(alice.locator(".gw-leave")).toBeVisible();

    await expect(problems).toEqual([]);
  } finally {
    await ownerCtx.close();
    await aliceCtx.close();
  }
});
