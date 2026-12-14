// Account page layout: grouped sidebar rail, single-column settings groups, narrow folder strip,
// keyboard navigation, no-JS disclosure/anchors, staff group visibility, and /controllers spacing.
import type { Page } from "@playwright/test";
import { expect, ready, test } from "./helpers";

async function signUpAccount(page: Page, origin: string, email: string, callbackURL = "/account#security") {
  const res = await page.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin },
    data: { email, password: "a layout test password", name: "Layout Tester", callbackURL },
  });
  expect(res.status()).toBe(200);
  const mail = (await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json()) as { link: string };
  await page.goto(mail.link);
  await ready(page, "account");
}

test("sidebar rail uses vertical keyboard navigation and aligns Security groups in one column", async ({ page, baseURL, problems }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.131" });
  await signUpAccount(page, baseURL!, `layout-kbd-${Date.now()}@example.test`, "/account#profile");

  const rail = page.locator(".acct-tabs .tablist.rail");
  await expect(rail).toHaveAttribute("aria-orientation", "vertical");
  // Ordinary accounts see 3 groups (Personal, Create, Account) and no Staff group.
  await expect(rail.locator(".tablist-group")).toHaveCount(3);

  // Only the selected tab is in the tab order.
  await expect(rail.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  await expect(rail.locator("#tab-profile")).toHaveAttribute("aria-selected", "true");

  // ArrowDown moves to the next tab (Fame); ArrowLeft/ArrowRight do nothing on a vertical rail.
  await rail.locator("#tab-profile").focus();
  await page.keyboard.press("ArrowRight");
  await expect(rail.locator("#tab-profile")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(rail.locator("#tab-profile")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowDown");
  await expect(rail.locator("#tab-fame")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#panel-fame")).toBeVisible();
  await expect(rail.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  await page.keyboard.press("ArrowUp");
  await expect(rail.locator("#tab-profile")).toHaveAttribute("aria-selected", "true");

  // End jumps to the last tab (Security); Home jumps back to the first (Profile).
  await page.keyboard.press("End");
  await expect(rail.locator("#tab-security")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#panel-security")).toBeVisible();
  await page.keyboard.press("Home");
  await expect(rail.locator("#tab-profile")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("End");
  await expect(rail.locator("#tab-security")).toHaveAttribute("aria-selected", "true");

  // At 1440px, all four Security settings panels share the same left edge and width (760px), stacked vertically.
  const boxes = await page.locator("#panel-security .set-panel").evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { left: Math.round(r.left), top: Math.round(r.top), bottom: Math.round(r.bottom), width: Math.round(r.width) };
    }),
  );
  expect(boxes).toHaveLength(4);
  for (let i = 0; i < boxes.length; i++) {
    expect(boxes[i]!.left).toBe(boxes[0]!.left);
    expect(boxes[i]!.width).toBe(boxes[0]!.width);
    expect(boxes[i]!.width).toBeLessThanOrEqual(760);
    if (i > 0) expect(boxes[i]!.top).toBeGreaterThan(boxes[i - 1]!.bottom);
  }

  // Long labels in English and Japanese stay within the 208px rail and wrap to at most two lines.
  for (const lang of ["en", "ja"]) {
    await page.goto(`/account?lang=${lang}#security`);
    await ready(page, "account");
    const metrics = await page.locator('.acct-tabs [role="tab"]').evaluateAll((tabs) => {
      const railRect = tabs[0]!.closest(".tablist")!.getBoundingClientRect();
      return tabs.map((tab) => {
        const r = tab.getBoundingClientRect();
        const lh = parseFloat(getComputedStyle(tab).lineHeight);
        return { overflow: r.right > railRect.right + 1 || tab.scrollWidth > tab.clientWidth + 1, lines: Math.round((r.height - 16) / lh) };
      });
    });
    for (const m of metrics) {
      expect(m.overflow).toBe(false);
      expect(m.lines).toBeLessThanOrEqual(2);
    }
  }

  await expect(problems).toEqual([]);
});

test("layout: account panels keep one gutter and the handle form stays inside its card", async ({ page, baseURL, problems }) => {
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.136" });
  await signUpAccount(page, baseURL!, `layout-insets-${Date.now()}@example.test`, "/account#fame");
  for (const lang of ["en", "zh-CN", "zh-TW", "ja"]) {
    await page.goto(`/account?lang=${lang}#fame`);
    await ready(page, "account");
    for (const width of [320, 375, 720, 721, 768, 1440]) {
      await page.setViewportSize({ width, height: 844 });
      await page.locator("#tab-fame").click();
      await page.evaluate(() => document.fonts.ready);
      const metrics = await page.locator("#handle-form").evaluate((form) => {
        const pad = form.parentElement!, rail = document.querySelector(".acct-tabs")!.getBoundingClientRect();
        const box = pad.getBoundingClientRect(), field = form.getBoundingClientRect();
        return {
          gutters: [rail.left, innerWidth - rail.right, box.left - 1, innerWidth - box.right - 1],
          insets: [field.left - box.left, box.right - field.right],
          input: form.querySelector("input")!.clientWidth,
          buttonInside: form.querySelector("button")!.getBoundingClientRect().right <= field.right,
        };
      });
      const label = `${lang} at ${width}px`, gutter = width <= 720 ? 18 : 32, inset = width < 600 ? 16 : 24;
      if (width < 960) expect(metrics.gutters, label).toEqual([0, 0, gutter, gutter]);
      expect(metrics.insets, label).toEqual([inset, inset]);
      expect(metrics.input, label).toBeGreaterThan(0);
      expect(metrics.buttonInside, label).toBe(true);
      await page.locator("#tab-gizlets").click();
      const empty = page.locator(".empty.acct-link");
      await expect(empty).toBeVisible();
      expect(await empty.evaluate((el) => el.scrollWidth <= el.clientWidth), label).toBe(true);
    }
  }
  await page.goto("/device");
  await ready(page, "device");
  expect(await page.locator("#device").evaluate((form) => document.querySelector("footer")!.getBoundingClientRect().top - form.getBoundingClientRect().bottom)).toBe(72);
});

test("narrow viewports render one scrollable tab row with zero page overflow and keep the selected tab in view", async ({ page, baseURL, problems }) => {
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.132" });
  await signUpAccount(page, baseURL!, `layout-narrow-${Date.now()}@example.test`, "/account#security");

  for (const width of [1024, 768, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/account#security");
    await ready(page, "account");
    const pageOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(pageOverflow, `no horizontal page overflow at ${width}px`).toBe(false);

    if (width < 960) {
      // Group labels are hidden; all tabs share one horizontal row; the selected tab is visible in the rail.
      const strip = await page.locator(".acct-tabs .tablist.rail").evaluate((el) => {
        const railRect = el.getBoundingClientRect();
        const tabs = [...el.querySelectorAll('[role="tab"]')].map((t) => {
          const r = t.getBoundingClientRect();
          return { id: t.id, selected: t.getAttribute("aria-selected") === "true", top: Math.round(r.top), left: r.left, right: r.right };
        });
        const groupsHidden = [...el.querySelectorAll(".tablist-group")].every((g) => getComputedStyle(g).display === "none");
        const selected = tabs.find((t) => t.selected)!;
        const singleRow = new Set(tabs.map((t) => t.top)).size === 1;
        const selectedInView = selected.left >= railRect.left - 1 && selected.right <= railRect.right + 1;
        return { groupsHidden, singleRow, selectedInView };
      });
      expect(strip.groupsHidden, `groups hidden at ${width}px`).toBe(true);
      expect(strip.singleRow, `single row at ${width}px`).toBe(true);
      expect(strip.selectedInView, `selected tab in view at ${width}px`).toBe(true);
      await expect(page.locator(".acct-tabs .tablist.rail")).toHaveAttribute("aria-orientation", "horizontal");
      // Horizontal strip uses ArrowLeft/ArrowRight and ignores ArrowDown.
      await page.locator("#tab-security").focus();
      await page.keyboard.press("ArrowDown");
      await expect(page.locator("#tab-security")).toHaveAttribute("aria-selected", "true");
      await page.keyboard.press("ArrowLeft");
      await expect(page.locator("#tab-gizlets")).toHaveAttribute("aria-selected", "true");
      await page.keyboard.press("ArrowRight");
      await expect(page.locator("#tab-security")).toHaveAttribute("aria-selected", "true");
    } else {
      await expect(page.locator(".acct-tabs .tablist.rail")).toHaveAttribute("aria-orientation", "vertical");
    }

    // Check every other tab for horizontal page overflow too.
    for (const tab of ["profile", "fame", "handhelds", "cloud", "gizlets"]) {
      await page.locator(`#tab-${tab}`).click();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
      expect(overflow, `no overflow on #${tab} at ${width}px`).toBe(false);
    }
  }

  // Legacy #links hash redirects smoothly to the unified Gizlets tab.
  await page.goto("/account#links");
  await ready(page, "account");
  await expect(page.locator("#tab-gizlets")).toHaveAttribute("aria-selected", "true");
  expect(new URL(page.url()).hash).toBe("#gizlets");

  await expect(problems).toEqual([]);
});

test("disclosure rows open and sidebar links jump to sections without JavaScript", async ({ browser, baseURL }) => {
  // First sign up in a normal context to get a verified session cookie.
  const authContext = await browser.newContext({ baseURL, extraHTTPHeaders: { "cf-connecting-ip": "192.0.2.133" } });
  let cookies;
  try {
    const authPage = await authContext.newPage();
    await signUpAccount(authPage, baseURL!, `layout-nojs-${Date.now()}@example.test`, "/account");
    cookies = await authContext.cookies();
  } finally {
    await authContext.close();
  }

  const noJs = await browser.newContext({ baseURL, javaScriptEnabled: false });
  try {
    await noJs.addCookies(cookies);
    const page = await noJs.newPage();
    await page.goto("/account");

    // Sidebar tabs remain anchor links targeting each section anchor without scripts.
    await expect(page.locator('#tab-security')).toHaveAttribute("href", "#security");
    await page.locator("#tab-security").click();
    expect(new URL(page.url()).hash).toBe("#security");
    await expect(page.locator("#panel-security")).toBeVisible();

    // Expandable rows (change email, change password, create new key, delete account) work purely via <details>.
    for (const selector of [
      '#panel-profile details.set-fold:has(#email-form)',
      '#panel-security details.set-fold:has(#password-form)',
      '#api-key-fold',
      '#delete-account',
    ]) {
      const details = page.locator(selector);
      await expect(details).not.toHaveAttribute("open", "");
      await details.locator("> summary").click();
      await expect(details).toHaveAttribute("open", "");
    }
  } finally {
    await noJs.close();
  }
});

test("staff accounts see a Staff Dashboard link without inline staff tabs and /controllers keeps its card spacing", async ({ page, baseURL, problems }) => {
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.134" });
  await signUpAccount(page, baseURL!, `layout-staff-${Date.now()}@example.test`, "/account");
  const me = await (await page.request.get("/api/v1/me")).json();

  await expect(page.locator("#staff-dashboard-link")).toHaveCount(0);
  expect((await page.request.put(`/api/v1/dev/users/${me.user.id}/roles/editor`)).ok()).toBe(true);
  await page.reload();
  await ready(page, "account");
  await expect(page.locator(".acct-tabs .tablist-group")).toHaveCount(3);
  await expect(page.locator("#tab-blog")).toHaveCount(0);
  await expect(page.locator("#tab-apps")).toHaveCount(0);
  await expect(page.locator("#tab-users")).toHaveCount(0);
  await expect(page.locator("#staff-dashboard-link")).toBeVisible();
  await expect(page.locator("#staff-dashboard-link")).toHaveAttribute("href", "https://dashboard.gizlet.io");

  // /controllers still keeps the 18px spacing between its stacked cards.
  await page.goto("/controllers");
  await ready(page, "controllers");
  const marginTop = await page.locator(".ctl-page .acct-card").nth(1).evaluate((el) => getComputedStyle(el).marginTop);
  expect(marginTop).toBe("18px");
  await expect(problems).toEqual([]);
});
