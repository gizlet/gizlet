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

test("an editor adds an image, and readers see it with the post's contents beside it", async ({ page, problems }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await blogTab(page);
  const slug = `e2e-toc-${Date.now()}`;

  await page.click("#blog-new");
  await page.fill('#blog-editor input[name="title"]', "A long guide");
  await page.fill('#blog-editor input[name="slug"]', slug);
  const filler = Array.from({ length: 12 }, (_, i) => `Paragraph ${i} of a long section.`).join("\n\n");
  await page.fill("#blog-body", `## First steps\n\n${filler}\n\n## 无线网络\n\n${filler}\n\n### Details\n\n${filler}\n\n## Next\n\nShort.\n\n## Last words\n\nShort.`);
  // The image goes in where the cursor is, on its own line.
  await page.locator("#blog-body").evaluate((area: HTMLTextAreaElement) => area.setSelectionRange(15, 15));
  await page.setInputFiles("#blog-image-file", "tests/fixtures/repos/rocket-snail/store/icon.png");
  await expect(page.locator("#blog-body")).toHaveValue(/^## First steps\n\n!\[icon\]\(\/assets\/blog\/images\/[a-f0-9]{32}\.webp\)\n\nParagraph 0/);
  await page.click("#blog-publish");
  await expect(page.locator("#blog-state")).toHaveText("Published");

  await page.goto(`/blog/${slug}`);
  await ready(page, "post");
  const figure = page.locator(".blog-body figure img");
  await expect(figure).toHaveAttribute("alt", "icon");
  await figure.scrollIntoViewIfNeeded();
  await expect.poll(() => figure.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);

  const toc = page.locator("nav.blog-toc");
  await expect(toc.locator("a")).toHaveText(["First steps", "无线网络", "Details", "Next", "Last words"]);
  await page.evaluate(() => scrollTo(0, 0));
  await expect(toc.locator('a[aria-current="true"]')).toHaveText("First steps");
  await toc.locator('a[href="#无线网络"]').click();
  await expect(page).toHaveURL(new RegExp(`/blog/${slug}#`));
  await expect(toc.locator('a[aria-current="true"]')).toHaveText("无线网络");
  await expect.poll(() => page.locator("#无线网络").evaluate((h) => Math.round(h.getBoundingClientRect().top))).toBeLessThan(60);
  // Beside the post, and still there further down, where the end of the page is the last section read.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect(toc).toBeInViewport();
  await expect(toc.locator('a[aria-current="true"]')).toHaveText("Last words");
  // A short section near the end never reaches the top: going to it marks it all the same.
  await toc.locator('a[href="#next"]').click();
  await expect(page).toHaveURL(/#next$/);
  await expect(toc.locator('a[aria-current="true"]')).toHaveText("Next");
  // A hash that is not a heading, nor even a valid escape, leaves the end of the page to the last.
  await page.goto(`/blog/${slug}#100%`);
  await ready(page, "post");
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await expect(toc.locator('a[aria-current="true"]')).toHaveText("Last words");

  // Opened in place, the browser renders the list as the server does.
  const sent = await toc.evaluate((nav) => nav.outerHTML);
  await page.goto("/blog");
  await ready(page, "blog");
  await page.click(`a[href="/blog/${slug}"]`);
  await ready(page, "post");
  expect(await toc.evaluate((nav) => nav.outerHTML.replace(/ aria-current="true"/g, ""))).toBe(sent.replace(/ aria-current="true"/g, ""));
  expect(problems).toEqual([]);
});

test("a post's code blocks wrap and copy whole", async ({ page, context, problems }) => {
  await blogTab(page);
  const slug = `code-${Date.now()}`;
  const line = "Read https://gizlet.io/blog/example and follow its instructions to build the game I describe next. ".repeat(4).trim();
  const made = await page.request.post("/api/v1/me/blog/posts", { data: { slug, title: "Copy me", body: `Before.\n\n\`\`\`text\n${line}\n\`\`\`\n` } });
  expect(made.status()).toBe(201);
  const { id } = (await made.json()) as { id: number };
  expect((await page.request.post(`/api/v1/me/blog/posts/${id}/publish`, { data: { revision: 1 } })).status()).toBe(200);

  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto(`/blog/${slug}`);
  await ready(page, "post");
  const block = page.locator(".blog-body .code-block");
  const button = block.getByRole("button", { name: "Copy" });
  await expect(button).toBeVisible();
  expect(await block.locator("pre").evaluate((pre) => pre.scrollWidth <= pre.clientWidth)).toBe(true);
  await button.click();
  await expect(block.getByRole("button", { name: "Copied" })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(line);
  expect(problems).toEqual([]);
});

test("one address serves published translations and filters only published categories and tags", async ({ page, browser, problems }) => {
  await blogTab(page);
  const slug = `translations-${Date.now()}`;
  const form = page.locator("#blog-editor");
  const edition = form.locator(".blog-language").filter({ has: page.getByRole("button", { name: "Language to edit" }) });
  const original = form.locator(".blog-language").filter({ has: page.getByRole("button", { name: "Original language" }) });
  const save = form.getByRole("button", { name: "Save draft" });
  const write = async (locale: string, title: string, summary: string, body: string) => {
    await pick(edition, locale);
    await form.locator('[name="title"]').fill(title);
    await form.locator('[name="summary"]').fill(summary);
    await form.locator('[name="body"]').fill(body);
  };
  await page.click("#blog-new");
  await pick(original, "繁體中文");
  await expect(edition.locator(".pick-value")).toHaveText("繁體中文");
  await write("繁體中文", "掌機日誌", "繁體摘要", "繁體內文");
  await form.locator('[name="slug"]').fill(slug);
  await form.locator('[name="category"]').fill("Hardware");
  await form.locator('[name="tags"]').fill("portable，firmware, portable");
  await write("English", "Handheld journal", "", "English body");
  await write("简体中文", "掌机日志", "简体摘要", "简体正文");
  await save.click();
  await expect(page.locator("#message")).toHaveText("Draft saved.");
  const row = page.locator("#blog-posts li", { hasText: "掌機日誌" });
  await page.click("#blog-close");
  await row.getByRole("button").click();
  await expect(original.locator(".pick-value")).toHaveText("繁體中文");
  await expect(edition.locator(".pick-value")).toHaveText("繁體中文");
  await pick(edition, "English");
  await expect(form.locator('[name="body"]')).toHaveValue("English body");
  const reader = await browser.newPage({ locale: "en-US", serviceWorkers: "block" });
  const path = `/blog/${slug}`;
  try {
    expect((await reader.goto(path))?.status()).toBe(404);
    await page.click("#blog-publish");
    await expect(page.locator("#blog-state")).toHaveText("Published");
    await reader.goto("/blog");
    await ready(reader, "blog");
    const headline = reader.locator(`h2 a[href="${path}"]`);
    const language = async (locale: string) => {
      await reader.locator(".langs summary").click();
      await reader.locator(`.langs a[hreflang="${locale}"]`).click();
      await expect(reader.locator("html")).toHaveAttribute("lang", locale);
    };
    await expect(headline).toHaveText("Handheld journal");
    await expect(headline.locator("xpath=ancestor::article").locator(".blog-summary")).toHaveCount(0);
    await language("zh-CN");
    await expect(headline).toHaveText("掌机日志");
    await language("ja");
    await expect(headline).toHaveText("掌機日誌");
    await headline.click();
    await ready(reader, "post");
    await expect(reader.locator(".blog-body")).toHaveText("繁體內文");
    await expect(reader.locator(".blog-body")).toHaveAttribute("lang", "zh-TW");
    await language("zh-CN");
    await expect(reader.locator(".blog-body")).toHaveText("简体正文");
    expect(new URL(reader.url()).pathname).toBe(path);
    await write("日本語", "携帯機日誌", "日本語の概要", "日本語の本文");
    await form.locator('[name="category"]').fill("Field notes");
    await form.locator('[name="tags"]').fill("travel, firmware");
    await save.click();
    await expect(page.locator("#blog-state")).toHaveText("Unpublished changes");
    await language("ja");
    await expect(reader.locator(".blog-body")).toHaveText("繁體內文");
    await reader.goto("/blog?lang=en");
    const filters = reader.locator(".blog-filters");
    await expect(filters.locator("option", { hasText: "Field notes" })).toHaveCount(0);
    await expect(filters.locator("option", { hasText: "travel" })).toHaveCount(0);
    const apply = async (category: string, tag: string) => {
      // The filters are the site's own drop-downs too, with no call of their own (picker.js `watch`).
      for (const [name, value] of [["category", category], ["tag", tag]]) {
        const scope = filters.locator(".pick").filter({ has: reader.locator(`select[name="${name}"]`) });
        await scope.locator(".pick-button").click();
        await scope.locator(`[role="option"][data-value="${value}"]`).click();
        await expect(scope.getByRole("listbox")).toBeHidden();
      }
      await filters.locator('button[type="submit"]').click();
      await expect(reader).toHaveURL((url) => url.searchParams.get("category") === category && url.searchParams.get("tag") === tag);
    };
    await apply("Hardware", "portable");
    await expect(headline).toBeVisible();
    await page.click("#blog-publish");
    await expect(page.locator("#blog-state")).toHaveText("Published");
    await reader.reload();
    await expect(headline).toHaveCount(0);
    await reader.getByRole("link", { name: "Clear filters" }).click();
    await expect(filters.locator('[name="category"]')).toHaveValue("");
    await apply("Field notes", "");
    await expect(headline).toBeVisible();
    await apply("", "travel");
    await expect(headline).toBeVisible();
    const other = await page.request.post("/api/v1/me/blog/posts", { data: {
      slug: `${slug}-other`, title: "Other journal", category: "Software", tags: ["firmware"],
    } });
    expect(other.status()).toBe(201);
    const otherPost = await other.json();
    expect((await page.request.post(`/api/v1/me/blog/posts/${otherPost.id}/publish`, { data: { revision: otherPost.revision } })).ok()).toBe(true);
    await apply("Field notes", "firmware");
    await expect(headline).toBeVisible();
    await expect(reader.locator(".blog-list li")).toHaveCount(1);
    await apply("Software", "travel");
    await expect(reader.locator(".blog-list li")).toHaveCount(0);
    await apply("Field notes", "firmware");
    await language("ja");
    await expect(headline).toHaveText("携帯機日誌");
    expect(new URL(reader.url()).searchParams.get("tag")).toBe("firmware");
    await headline.click();
    await expect(reader.locator(".blog-body")).toHaveText("日本語の本文");
    await language("zh-TW");
    await expect(reader.locator(".blog-body")).toHaveText("繁體內文");
    expect(new URL(reader.url()).pathname).toBe(path);
    await write("日本語", "", "", "");
    await save.click();
    await expect(page.locator("#blog-state")).toHaveText("Unpublished changes");
    await language("ja");
    await expect(reader.locator(".blog-body")).toHaveText("日本語の本文");
    await page.click("#blog-publish");
    await expect(page.locator("#blog-state")).toHaveText("Published");
    await reader.reload();
    await expect(reader.locator(".blog-body")).toHaveText("繁體內文");
  } finally {
    await reader.close();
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

test("staff set visibility on the Apps tab without entering a reason", async ({ page, problems }) => {
  const repo = "github.com/fixture-org/voting-demo";
  const iconUrl = `**/assets/${repo}/*/~web/icon.webp`;
  await page.route(iconUrl, (route) => route.fulfill({ status: 404 }));
  await blogTab(page);
  await page.click("#tab-apps");
  await page.fill("#apps-q", "voting-demo");
  await page.press("#apps-q", "Enter");
  const row = page.locator(`#apps-list > li[data-repo="${repo}"]`);
  await expect(page.locator("#apps-list > li")).toHaveCount(1);
  await expect(row.locator(".pill")).toHaveText("Published");
  const art = row.locator(".apps-art");
  await expect(art.locator(".ph-file")).toBeVisible();
  await expect(art.locator("img")).toHaveCount(0);
  await page.unroute(iconUrl);

  // The visibility is the site's own drop-down (picker.js), over the hidden <select> that holds it.
  await expect(row.locator("select")).toBeHidden();
  await pick(row, "Listed");
  await expect(row.locator("select")).toHaveValue("listed");
  await expect(row.locator('input[name="reason"]')).toHaveCount(0);
  await row.locator('button[type="submit"]').click();
  await expect(row.locator(".pill")).toHaveText("Listed");
  await expect(row.locator(".apps-reason")).toHaveCount(0);
  await expect.poll(() => art.locator("img").evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  expect(((await (await page.request.get(`/api/v1/gizlets/${repo}`)).json()) as { visibility: string }).visibility).toBe("listed");

  // Taking it down asks first.
  page.once("dialog", (d) => d.dismiss());
  await pick(row, "Taken down");
  await row.locator('button[type="submit"]').click();
  await expect(row.locator(".pill")).toHaveText("Listed");

  const filtered = page.waitForResponse((res) => res.url().includes("/api/v1/me/apps?") && res.url().includes("visibility=listed"));
  await pick(page.locator("#apps-find"), "Listed");
  await filtered;
  await expect(row.locator(".pill")).toHaveText("Listed");

  await pick(row, "Taken down");
  page.once("dialog", (dialog) => dialog.accept());
  const takenDown = page.waitForResponse((res) => res.url().endsWith(`/api/v1/me/apps/${repo}/visibility`) && res.request().method() === "POST");
  await row.locator('button[type="submit"]').click();
  expect(await (await takenDown).json()).toMatchObject({ gizlet: { visibility: "unpublished", icon_url: null } });
  await expect(row.locator(".pill")).toHaveText("Taken down");
  await expect(art.locator(".ph-file")).toBeVisible();
  await expect(art.locator("img")).toHaveCount(0);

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

test("an admin blocks, unblocks and permanently deletes a single gizlet", async ({ page }) => {
  const repo = "github.com/fixture-org/curated";
  expect((await page.request.get(`/api/v1/gizlets/${repo}`)).status()).toBe(200);
  await blogTab(page);
  await page.click("#tab-apps");
  await page.fill("#apps-q", repo);
  await page.press("#apps-q", "Enter");
  const row = page.locator(`#apps-list > li[data-repo="${repo}"]`);
  await expect(page.locator("#apps-list > li")).toHaveCount(1);
  const apply = row.getByRole("button", { name: "Apply" });
  await pick(row, "Blocked");
  page.once("dialog", (dialog) => dialog.dismiss());
  await apply.click();
  await expect(row.locator(".pill")).toHaveText("Published");
  page.once("dialog", (dialog) => dialog.accept());
  await apply.click();
  await expect(row.locator(".pill")).toHaveText("Blocked");
  expect((await page.request.get(`/api/v1/gizlets/${repo}`)).status()).toBe(403);
  await pick(row, "Published");
  await apply.click();
  await expect(row.locator(".pill")).toHaveText("Published");
  expect((await page.request.get(`/api/v1/gizlets/${repo}`)).status()).toBe(200);
  const remove = row.getByRole("button", { name: "Delete" });
  page.once("dialog", (dialog) => dialog.dismiss());
  await remove.click();
  await expect(row).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await remove.click();
  await expect(row).toHaveCount(0);
  await expect(page.locator("#apps-none")).toBeVisible();
  expect((await page.request.get(`/api/v1/gizlets/${repo}`)).status()).toBe(404);
  expect((await page.request.get("/api/v1/gizlets/github.com/fixture-org/rocket-snail")).status()).toBe(200);
});

/** Choose `label` in the drop-down within `scope`. */
async function pick(scope: Locator, label: string) {
  await scope.locator(".pick-button").click();
  await scope.getByRole("option", { name: label, exact: true }).click();
  await expect(scope.getByRole("listbox")).toBeHidden();
}
