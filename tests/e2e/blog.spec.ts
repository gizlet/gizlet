// The account page's staff tabs: an admin writes on the Blog editor tab (behaviors/blog-admin.js),
// and readers see what was published at /blog, in place, rendered the same by the server and the
// browser; the Apps tab sets gizlets' visibility (behaviors/apps-admin.js).
import type { Locator, Page } from "@playwright/test";
import { expect, ready, test, waitForSamples } from "./helpers";

// One blog admin for every test here, signed in with its cookies: sign-ups are rate limited.
let session: Awaited<ReturnType<Page["context"]>["cookies"]> = [];

test.beforeAll(async ({ playwright, baseURL }) => {
  await waitForSamples(baseURL!);
  const api = await playwright.request.newContext({ baseURL });
  const email = `blog-${Date.now()}@example.com`;
  const signUp = await api.post("/api/v1/auth/sign-up/email", { headers: { origin: baseURL! }, data: { email, password: "an e2e password", name: "Blog Admin", callbackURL: "/account" } });
  expect(signUp.ok()).toBe(true);
  const mail = (await (await api.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json()) as { link: string };
  await api.get(mail.link);
  const me = (await (await api.get("/api/v1/me")).json()) as { user: { id: string } };
  // The first admin is made with the admin token (scripts/role.sh); dev.sh's is dev-admin.
  const granted = await api.put(`/api/v1/admin/users/${me.user.id}/roles/admin`, { headers: { authorization: "Bearer dev-admin" } });
  expect(granted.ok()).toBe(true);
  session = (await api.storageState()).cookies;
  await api.dispose();
});

/** The account page's Blog editor tab, loaded afresh. */
async function blogTab(page: Page) {
  await page.context().addCookies(session);
  // Going to the same address with a hash would only scroll.
  if (new URL(page.url()).pathname === "/account") await page.reload();
  else await page.goto("/account#blog");
  await ready(page, "account");
  await expect(page.locator("#tab-blog")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#tab-users")).toBeVisible();
  // Loaded, one tab after another: the posts, the apps, then the team, the admin among them.
  await expect(page.locator("#staff-members li").first()).toBeAttached();
}

/** A draft made through the API, as another editor might have. */
async function draft(page: Page, slug: string, title: string) {
  const res = await page.request.post("/api/v1/me/blog/posts", { data: { slug, title, body: `${title} body` } });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: number }).id;
}

test("an editor writes, previews and publishes a post, which readers find in place", async ({ page, problems }) => {
  await blogTab(page);
  const slug = `e2e-${Date.now()}`;

  await page.click("#blog-new");
  await page.fill('#blog-editor input[name="title"]', "Written in the browser");
  await page.fill('#blog-editor input[name="slug"]', slug);
  await page.fill('#blog-editor textarea[name="summary"]', "A post from the e2e tests.");
  await page.fill("#blog-body", "## Hello\n\nSome **bold** text.");
  await page.click("#blog-show");
  await expect(page.locator("#blog-preview strong")).toHaveText("bold");
  await page.click("#blog-publish");
  await expect(page.locator("#blog-state")).toHaveText("Published");
  await expect(page.locator("#blog-view")).toHaveAttribute("href", new RegExp(`/blog/${slug}$`));
  await expect(page.locator("#blog-posts li", { hasText: "Written in the browser" })).toBeVisible();

  await page.click('header nav a[href="/blog"]');
  await ready(page, "blog");
  await expect(page).toHaveTitle("Blog · Gizlet");
  await page.click(`a[href="/blog/${slug}"]`);
  await ready(page, "post");
  await expect(page.locator("main h1")).toHaveText("Written in the browser");
  await expect(page.locator(".blog-body h3")).toHaveText("Hello");

  // The server's page and the browser's render of its data are the same.
  for (const path of ["/blog", `/blog/${slug}`]) {
    await page.goto(path);
    await ready(page, path === "/blog" ? "blog" : "post");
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
  expect(problems).toEqual([]);
});

test("while a save is out, nothing can be typed or opened that its answer would overwrite", async ({ page }) => {
  await blogTab(page);
  const stamp = Date.now();
  const a = await draft(page, `race-a-${stamp}`, `Race A ${stamp}`);
  const b = await draft(page, `race-b-${stamp}`, `Race B ${stamp}`);
  await blogTab(page);

  await page.locator(`#blog-posts li[data-id="${a}"] button`).click();
  const title = page.locator('#blog-editor input[name="title"]');
  await expect(title).toHaveValue(`Race A ${stamp}`);
  await title.fill(`Race A ${stamp} edited`);

  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(`**/api/v1/me/blog/posts/${a}`, async (route) => {
    if (route.request().method() === "PUT") await held;
    await route.continue();
  });
  await page.click('#blog-editor button[type="submit"]');
  await expect(page.locator("#blog-editor")).toHaveJSProperty("inert", true);
  await expect(page.locator("#blog-posts")).toHaveJSProperty("inert", true);
  await expect(page.locator("#blog-new")).toBeDisabled();

  // Typing and opening post B go nowhere while the editor is inert.
  await title.click({ force: true });
  await page.keyboard.type(" TYPED");
  await page.locator(`#blog-posts li[data-id="${b}"] button`).click({ force: true });
  release();

  await expect(page.locator("#blog-editor")).toHaveJSProperty("inert", false);
  await expect(page.locator("#message")).toHaveText("Draft saved.");
  await expect(title).toHaveValue(`Race A ${stamp} edited`);
  // One at a time: the local Postgres (PGlite) mixes up concurrent connections.
  const saved = async (id: number) => {
    const res = await page.request.get(`/api/v1/me/blog/posts/${id}`);
    expect(res.status()).toBe(200);
    return ((await res.json()) as { title: string }).title;
  };
  expect(await saved(a)).toBe(`Race A ${stamp} edited`);
  expect(await saved(b)).toBe(`Race B ${stamp}`);
});

test("leaving the page in place with unsaved edits asks first, by a link or by Back", async ({ page }) => {
  await page.context().addCookies(session);
  await page.goto("/blog");
  await ready(page, "blog");
  // A link within the page: the browser's own history entry, which Back comes to.
  await page.evaluate(() => (location.hash = "top"));
  // In place to the account page, so Back is the router's (router.js), not the browser's.
  await page.click("header a.login");
  await ready(page, "account");
  await page.click("#tab-blog");
  await expect(page.locator("#staff-members li").first()).toBeAttached();
  await page.click("#blog-new");
  await page.fill('#blog-editor input[name="title"]', "Not saved yet");

  page.once("dialog", (d) => d.dismiss());
  await page.click('header nav a[href="/explore"]');
  await expect(page.locator("main")).toHaveAttribute("data-view", "account");
  await expect(page.locator('#blog-editor input[name="title"]')).toHaveValue("Not saved yet");

  // So is loading the page again in place, as page scripts do after changing the account.
  page.once("dialog", (d) => d.dismiss());
  await page.evaluate(async () => {
    const root = new URL("./", (document.querySelector('script[type="module"]') as HTMLScriptElement).src).href;
    (await import(`${root}nav.js`)).router.reload();
  });
  await expect(page.locator('#blog-editor input[name="title"]')).toHaveValue("Not saved yet");

  // Back is refused too: the page and its address stay.
  page.once("dialog", (d) => d.dismiss());
  await page.evaluate(() => history.back());
  await expect(page).toHaveURL(/\/account#blog$/);
  await expect(page.locator("main")).toHaveAttribute("data-view", "account");
  await expect(page.locator('#blog-editor input[name="title"]')).toHaveValue("Not saved yet");

  page.once("dialog", (d) => d.accept());
  await page.evaluate(() => history.back());
  await ready(page, "blog");
  await expect(page).toHaveURL(/\/blog#top$/);
});

test("a curator finds a gizlet on the Apps tab and sets where it shows", async ({ page, problems }) => {
  await blogTab(page);
  await page.click("#tab-apps");
  const repo = "github.com/fixture-org/voting-demo";
  await page.fill("#apps-q", "voting-demo");
  await page.press("#apps-q", "Enter");
  const row = page.locator(`#apps-list > li[data-repo="${repo}"]`);
  await expect(page.locator("#apps-list > li")).toHaveCount(1);
  await expect(row.locator(".pill")).toHaveText("Published");

  // The visibility is the site's own drop-down (picker.js), over the hidden <select> that holds it.
  await expect(row.locator("select")).toBeHidden();
  await pick(row, "Listed");
  await expect(row.locator("select")).toHaveValue("listed");
  await row.locator('input[name="reason"]').fill("Picked in e2e");
  await row.locator('button[type="submit"]').click();
  await expect(row.locator(".pill")).toHaveText("Listed");
  await expect(row.locator(".apps-reason")).toHaveText("Picked in e2e");
  expect(((await (await page.request.get(`/api/v1/gizlets/${repo}`)).json()) as { visibility: string }).visibility).toBe("listed");

  // Taking it down asks first.
  page.once("dialog", (d) => d.dismiss());
  await pick(row, "Taken down");
  await row.locator('button[type="submit"]').click();
  await expect(row.locator(".pill")).toHaveText("Listed");

  // The filter shows only listed ones. Automatic hands it back to the checks, which publish it until
  // it is listed again: as dev.sh left it.
  const filtered = page.waitForResponse((res) => res.url().includes("/api/v1/me/apps?") && res.url().includes("visibility=listed"));
  await pick(page.locator("#apps-find"), "Listed");
  await filtered;
  await expect(row.locator(".pill")).toHaveText("Listed");
  // By keyboard: open it, go to the first choice, take it.
  await row.locator(".pick-button").focus();
  await page.keyboard.press("ArrowDown");
  await expect(row.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Home");
  await page.keyboard.press("Enter");
  await expect(row.getByRole("listbox")).toBeHidden();
  await expect(row.locator(".pick-button")).toBeFocused();
  await expect(row.locator("select")).toHaveValue("auto");
  await row.locator('button[type="submit"]').click();
  await expect(row.locator(".apps-state")).toContainText("Set by the checks");
  await expect(row.locator(".pill")).toHaveText("Published");
  expect(problems).toEqual([]);
});

/** Choose `label` in the drop-down within `scope`. */
async function pick(scope: Locator, label: string) {
  await scope.locator(".pick-button").click();
  await scope.getByRole("option", { name: label, exact: true }).click();
  await expect(scope.getByRole("listbox")).toBeHidden();
}
