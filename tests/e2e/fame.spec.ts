// Seasons of Fame in the browser (src/fame.ts, src/card.ts): a person's page and card, its PNGs drawn
// from the same page, rating and marking gizlets, the account's Fame tab and the ranking's seasons.
// Signs in as fixture-maintainer, whom no other test uses, so its Fame is only what this file does.
import { expect, ready, test } from "./helpers";
import type { Page } from "@playwright/test";

async function githubSignIn(page: Page, login: string, next = "/account#fame") {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  await ready(page, "login");
  await page.locator("#github").click();
  await page.getByRole("link", { name: `Sign in as ${login}`, exact: true }).click();
}

test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.40" });
});

test("rating and liking listed gizlets earns Fame, which the account's Fame tab and card show", async ({ page, problems }) => {
  await githubSignIn(page, "fixture-maintainer", "/github.com/fixture-org/rocket-snail");
  await ready(page, "gizlet");
  await page.locator("button.like.big").click();
  await expect(page.locator("button.like.big")).toHaveAttribute("aria-pressed", "true");
  const stars = page.locator(".rating button.star");
  await expect(stars).toHaveCount(5);
  await stars.nth(3).click();
  await expect(stars.nth(3)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".toast.community")).toContainText("4");
  // The average beside the stars counts the rating at once.
  await expect(page.locator(".rating .rating-avg small")).not.toHaveText("No ratings yet");
  await expect(page.locator(".rating .rating-avg b")).toBeVisible();
  await expect(stars.nth(2)).toHaveClass(/\bon\b/);
  await expect(stars.nth(4)).not.toHaveClass(/\bon\b/);

  // Like +1 and rating +1: logged after the answers, so asked until they show.
  await expect.poll(async () => (await (await page.request.get("/api/v1/me/fame")).json()).card.fame).toBe(2);
  await page.goto("/account#fame");
  await ready(page, "account");
  await expect(page.locator("#panel-fame")).toBeVisible();
  await expect(page.locator(".acct-fame-figure b")).toHaveText("2");
  await expect(page.locator(".fame-history li")).toHaveCount(2);
  await expect(page.locator(".fame-history li").first()).toContainText("Counted");
  await expect(page.locator("#handle-input")).toHaveValue("fixture-maintainer");

  // The gizlet's page shows the like in its activity.
  await page.goto("/github.com/fixture-org/rocket-snail");
  await ready(page, "gizlet");
  await expect(page.locator("#history .history-like", { hasText: "@fixture-maintainer" })).toHaveCount(1);
  await expect(stars.nth(3)).toHaveAttribute("aria-pressed", "true");
});

test("the card turns over, and its PNGs are the page's own drawing", async ({ page, problems }) => {
  await page.goto("/@fixture-maintainer");
  await ready(page, "card");
  await expect(page.locator(".card-bench.drawn")).toHaveCount(1);
  await expect(page.locator("h1")).toHaveText("@fixture-maintainer");
  await expect(page.locator(".card-facts")).toContainText("GitHub verified");
  const visible = (side: string) => page.locator(`.card-face.card-${side}`).evaluate((e) => getComputedStyle(e).visibility);
  expect(await visible("front")).toBe("visible");
  await page.locator(".card-flip").click();
  await expect.poll(() => visible("back")).toBe("visible");
  expect(await visible("front")).toBe("hidden");
  await page.locator(".fame-card").click();
  await expect.poll(() => visible("front")).toBe("visible");

  const card = JSON.parse((await page.locator("#card-data").textContent())!);
  expect(card.fame).toBe(2);
  // Each PNG, decoded, against the same face drawn here with the card's drawing code.
  for (const [side, frame, width, height] of [["front", "card", 2000, 1262], ["back", "card", 2000, 1262]] as const) {
    const url = card.png[side];
    const res = await page.request.get(url.replace(/^https?:\/\/[^/]+/, ""));
    expect(res.status()).toBe(200);
    expect(res.headers()["content-type"]).toBe("image/png");
    expect(res.headers()["cache-control"]).toContain("immutable");
    const difference = await page.evaluate(
      async ({ side, url, width, height }) => {
        const main = document.querySelector<HTMLScriptElement>('script[src*="/app/main.js"]')!.src;
        const drawing = await import(new URL("fame-card.js", main).href);
        const data = JSON.parse(document.getElementById("card-data")!.textContent!);
        await drawing.loadFonts();
        const drawn = drawing.stillFace(side, data, { avatar: await drawing.loadAvatar(data.avatar_url) }, width, height);
        const png = await createImageBitmap(await (await fetch(url)).blob());
        if (png.width !== width || png.height !== height) return 255;
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(png, 0, 0);
        const a = ctx.getImageData(0, 0, width, height).data;
        const b = drawn.getContext("2d").getImageData(0, 0, width, height).data;
        let sum = 0;
        for (let i = 0; i < a.length; i++) sum += Math.abs(a[i]! - b[i]!);
        return sum / a.length;
      },
      { side, url: new URL(url).pathname + new URL(url).search, width, height },
    );
    expect(difference, `${side}: mean difference per channel`).toBeLessThan(1.5);
    void frame;
  }
  const og = await page.request.get(card.png.og.replace(/^https?:\/\/[^/]+/, ""));
  expect(og.status()).toBe(200);
  const size = await page.evaluate(async (url) => {
    const image = await createImageBitmap(await (await fetch(url)).blob());
    return [image.width, image.height];
  }, new URL(card.png.og).pathname + new URL(card.png.og).search);
  expect(size).toEqual([1200, 630]);
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute("content", card.png.og);
  // Without a version the PNG is asked for again each time, so a new drawing shows.
  const plain = await page.request.get("/@fixture-maintainer?format=png");
  expect(plain.headers()["cache-control"]).toBe("public, no-cache");
});

test("curators mark a gizlet awesome; its page shows it", async ({ page, problems }) => {
  await githubSignIn(page, "fixture-maintainer", "/account");
  await ready(page, "account");
  const me = await (await page.request.get("/api/v1/me")).json();
  const granted = await page.request.put(`/api/v1/admin/users/${me.user.id}/roles/curator`, { headers: { authorization: "Bearer dev-admin" } });
  expect(granted.ok()).toBe(true);
  // The role shows on the page loaded after it; going to the same address with a hash would only scroll.
  // The Apps tab loads its list with the page, and the search loads it again: press the button only
  // once the search has answered, or its list replaces the row it was pressed in.
  const listed = page.waitForResponse((res) => res.url().includes("/api/v1/me/apps?"));
  await page.reload();
  await ready(page, "account");
  await listed;
  await page.click("#tab-apps");
  const searched = page.waitForResponse((res) => res.url().includes("/api/v1/me/apps?") && res.url().includes("q=hello-gizlet"));
  await page.locator("#apps-q").fill("hello-gizlet");
  await page.locator('#apps-find button[type="submit"]').click();
  await searched;
  await expect(page.locator("#apps-list > li:not([data-repo*='hello-gizlet'])")).toHaveCount(0);
  const row = page.locator('.apps-row[data-repo="github.com/fixture-org/hello-gizlet"]');
  await row.locator(".apps-awesome").click();
  await expect(row.locator(".apps-awesome")).toHaveAttribute("aria-pressed", "true");
  await expect(row.locator(".apps-state")).toContainText("Awesome");
  await page.goto("/github.com/fixture-org/hello-gizlet");
  await ready(page, "gizlet");
  await expect(page.locator(".gz-awesome")).toBeVisible();
  await expect(page.locator("#history .history-awesome")).toBeVisible();
});

test("a handle changes from the Fame tab, and the old one leads to the new page", async ({ page, problems }) => {
  await githubSignIn(page, "fixture-maintainer");
  await ready(page, "account");
  await page.locator("#handle-input").fill("mae-plays");
  await page.locator('#handle-form button[type="submit"]').click();
  await expect(page.locator("#message")).toContainText("/@mae-plays");
  await expect(page.locator("#fame-page")).toHaveAttribute("href", "/@mae-plays");
  await page.goto("/@fixture-maintainer");
  await ready(page, "card");
  expect(new URL(page.url()).pathname).toBe("/@mae-plays");
  await expect(page.locator(".card-facts")).not.toContainText("GitHub verified");
  await page.locator("#handle-input").count();
  await page.goto("/account#fame");
  await ready(page, "account");
  await page.locator("#handle-input").fill("fixture-maintainer");
  await page.locator('#handle-form button[type="submit"]').click();
  await expect(page.locator("#message")).toContainText("30 days");
});

test("the contributor ranking shows this season, or all time", async ({ page, problems }) => {
  const scopes: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/v1/social/contributors/github") scopes.push(url.searchParams.get("scope") ?? "season");
  });
  await page.goto("/");
  await ready(page, "home");
  await page.locator("header .github-link").click();
  const dialog = page.locator("#github-dialog");
  await expect(dialog.locator('[data-scope="season"]')).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => scopes).toEqual(["season"]);
  await dialog.locator('[data-scope="total"]').click();
  await expect(dialog.locator('[data-scope="total"]')).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => scopes).toEqual(["season", "total"]);
  await expect(dialog.locator(".contributor-list")).toHaveAttribute("aria-busy", "false");
});
