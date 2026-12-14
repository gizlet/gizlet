// The account page's staff tabs: an admin writes on the Blog editor tab (behaviors/blog-admin.js),
// and readers see what was published at /blog, in its section, in place, rendered the same by the
// server and the browser; the Apps tab sets gizlets' visibility (behaviors/apps-admin.js).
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
  const res = await page.request.post("/api/v1/me/blog/posts", { data: { slug, title, category: "news", body: `${title} body` } });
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
  // A new post has no section until one is chosen, and is not saved without one.
  await expect(page.locator('#blog-editor input[name="category"]:checked')).toHaveCount(0);
  await page.click("#blog-publish");
  await expect(page.locator("#blog-problem")).toHaveText("Choose a section for the post.");
  await expect(page.locator("#blog-categories")).toHaveAttribute("aria-invalid", "true");
  await page.getByRole("radio", { name: "News & releases" }).check();
  await page.click("#blog-publish");
  await expect(page.locator("#blog-state")).toHaveText("Published");
  await expect(page.locator("#blog-problem")).toBeHidden();
  await expect(page.locator("#blog-view")).toHaveAttribute("href", new RegExp(`/blog/${slug}$`));
  await expect(page.locator("#blog-posts li", { hasText: "Written in the browser" })).toBeVisible();
  expect(
    await page.locator("#blog-delete").evaluate((el) => {
      const s = getComputedStyle(el);
      return { color: s.color, backgroundColor: s.backgroundColor };
    }),
  ).toEqual({ color: "rgb(195, 50, 31)", backgroundColor: "rgba(0, 0, 0, 0)" });

  await expect(page.locator("#blog-posts li", { hasText: "Written in the browser" }).locator("small")).toContainText("News & releases");

  await page.click('header nav a[href="/blog"]');
  await ready(page, "blog");
  await expect(page).toHaveTitle("Blog · Gizlet");
  // Not pinned: the newest of the posts after the pinned ones.
  await expect(page.locator(".blog-latest .blog-latest-title").first()).toHaveText("Written in the browser");
  await page.click(`.blog-latest a[href="/blog/${slug}"]`);
  await ready(page, "post");
  await expect(page.locator("main h1")).toHaveText("Written in the browser");
  await expect(page.locator(".blog-body h3")).toHaveText("Hello");
  await expect(page.locator(".blog-md")).toHaveAttribute("href", `/blog/${slug}.md`);
  // Opened in place, the page's own alternate links in the head are its own, not the overview's.
  const feedLink = page.locator('head link[rel="alternate"][type="application/rss+xml"]');
  const markdownLink = page.locator('head link[rel="alternate"][type="text/markdown"]');
  await expect(feedLink).toHaveAttribute("href", "/blog/feed.xml?category=news");
  await expect(markdownLink).toHaveAttribute("href", `/blog/${slug}.md`);
  // Back to its section, in place: its feed, and no post's Markdown.
  await page.click(".blog-back");
  await ready(page, "blog-section");
  await expect(page).toHaveURL(/\/blog\/news$/);
  await expect(feedLink).toHaveAttribute("href", "/blog/feed.xml?category=news");
  await expect(markdownLink).toHaveCount(0);
  await page.locator(".blog-tabs").getByRole("link", { name: "Overview" }).click();
  await ready(page, "blog");
  await expect(feedLink).toHaveAttribute("href", "/blog/feed.xml");
  await page.locator(".blog-tabs").getByRole("link", { name: "News & releases" }).click();
  await ready(page, "blog-section");
  await expect(page.locator(".blog-list.timeline li").first().locator("h2 a")).toHaveText("Written in the browser");

  // The server's page and the browser's render of its data are the same.
  const views: Record<string, string> = { "/blog": "blog", "/blog/map": "blog-map", "/blog/news": "blog-section", [`/blog/${slug}`]: "post" };
  for (const [path, view] of Object.entries(views)) {
    await page.goto(path);
    await ready(page, view);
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
  await page.getByRole("radio", { name: "For users" }).check();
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
  await page.goto("/blog/users");
  await ready(page, "blog-section");
  await page.click(`a[href="/blog/${slug}"]`);
  await ready(page, "post");
  expect(await toc.evaluate((nav) => nav.outerHTML.replace(/ aria-current="true"/g, ""))).toBe(sent.replace(/ aria-current="true"/g, ""));
  expect(problems).toEqual([]);
});

test("an HTML post's scripts run in a sandboxed frame, in the preview and for readers, and reach nothing outside it", async ({ page, problems }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await blogTab(page);
  const slug = `e2e-html-${Date.now()}`;
  // The script writes a line, then tries the site's cookies and storage and the page around it.
  const body = `<h2>Interactive</h2><div id="out"></div><script>
    const say = (t) => { const p = document.createElement("p"); p.textContent = t; document.getElementById("out").append(p); };
    say("written by the post");
    try { say("cookie:" + JSON.stringify(document.cookie)); } catch (e) { say("cookie:" + e.name); }
    try { localStorage.getItem("x"); say("storage:read"); } catch (e) { say("storage:" + e.name); }
    try { parent.document.title; say("parent:read"); } catch (e) { say("parent:" + e.name); }
  <\/script><button id="grow" type="button" onclick="for (let i = 0; i < 40; i++) say('more ' + i)">Grow</button>`;

  await page.click("#blog-new");
  await page.fill('#blog-editor input[name="title"]', "Runs in a frame");
  await page.fill('#blog-editor input[name="slug"]', slug);
  await page.getByRole("radio", { name: "For developers" }).check();
  await page.locator("#blog-format label", { hasText: "HTML" }).click();
  await expect(page.locator(".blog-syntax")).toBeHidden();
  await page.fill("#blog-body", body);
  await page.click("#blog-show");
  const preview = page.frameLocator("#blog-preview iframe.blog-frame");
  await expect(preview.locator("#out p").first()).toHaveText("written by the post");
  // Back to Write, the preview's frame and whatever its scripts started are gone.
  await page.click("#blog-write");
  await expect(page.locator("#blog-preview iframe")).toHaveCount(0);
  await page.click("#blog-show");
  await expect(preview.locator("#out p").first()).toHaveText("written by the post");
  await page.click("#blog-publish");
  await expect(page.locator("#blog-state")).toHaveText("Published");

  await page.goto(`/blog/${slug}`);
  await ready(page, "post");
  const frame = page.locator(".blog-body iframe.blog-frame");
  await expect(frame).toHaveAttribute("src", `/blog-frame/en/${slug}`);
  expect(await frame.getAttribute("sandbox")).not.toContain("allow-same-origin");
  await expect(page.locator(".blog-toc")).toHaveCount(0);
  const inside = page.frameLocator(".blog-body iframe.blog-frame");
  await expect(inside.locator("h2")).toHaveText("Interactive");
  await expect(inside.locator("#out p").nth(0)).toHaveText("written by the post");
  // No origin of its own: no cookies to read, no storage, no reaching the page around it.
  await expect(inside.locator("#out p").nth(1)).toHaveText(/^cookie:(""|SecurityError)$/);
  await expect(inside.locator("#out p").nth(2)).toHaveText("storage:SecurityError");
  await expect(inside.locator("#out p").nth(3)).toHaveText("parent:SecurityError");
  // The frame takes its content's height, and follows it as the post's script adds more.
  const before = (await frame.boundingBox())!.height;
  await inside.locator("#grow").click();
  await expect.poll(async () => (await frame.boundingBox())!.height).toBeGreaterThan(before + 400);
  // The page holds none of the post's markup, and renders the same in the browser.
  expect(await page.locator("main #out").count()).toBe(0);
  const [server, client] = await page.evaluate(async () => {
    const sent = new DOMParser().parseFromString(await (await fetch(location.href)).text(), "text/html");
    const root = new URL("./", (document.querySelector('script[type="module"]') as HTMLScriptElement).src).href;
    const lang = document.documentElement.lang;
    const data = await (await fetch(`/_data/${lang}${location.pathname}`)).json();
    const [view, layout, t] = await Promise.all([import(`${root}views/${data.view}.js`), import(`${root}layout.js`), import(`${root}i18n/${lang}.js`)]);
    const ctx = { lang, t: t.default, path: location.pathname, search: "", origin: location.origin, version: "" };
    const out = document.createElement("main");
    out.innerHTML = layout.mainContent(view, view.render(data.data, ctx)).toString();
    return [sent.querySelector("main")!.innerHTML, out.innerHTML];
  });
  expect(client).toBe(server);

  // On a phone the page does not scroll sideways.
  await page.setViewportSize({ width: 375, height: 800 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(problems).toEqual([]);
});

test("a Markdown post's live blocks run in frames of their own, in the preview and for readers", async ({ page, problems }) => {
  await blogTab(page);
  const slug = `e2e-live-${Date.now()}`;
  await page.click("#blog-new");
  await page.fill('#blog-editor input[name="title"]', "Live blocks");
  await page.fill('#blog-editor input[name="slug"]', slug);
  await page.getByRole("radio", { name: "For developers" }).check();
  await page.fill("#blog-body", "## Two demos\n\n```html live\n<p id=\"n\"></p><script>document.getElementById('n').textContent = 'one ' + (1 + 1)<\/script>\n```\n\nBetween them.\n\n```html live\n<p id=\"n\"></p><script>document.getElementById('n').textContent = 'two ' + (2 + 2)<\/script>\n```");
  await page.click("#blog-show");
  await expect(page.frameLocator("#blog-preview iframe[data-live='1']").locator("#n")).toHaveText("one 2");
  await expect(page.frameLocator("#blog-preview iframe[data-live='2']").locator("#n")).toHaveText("two 4");
  await page.click("#blog-publish");
  await expect(page.locator("#blog-state")).toHaveText("Published");
  // Closed, the editor keeps no preview frame running.
  await page.click("#blog-close");
  await expect(page.locator("#blog-editor")).toBeHidden();
  await expect(page.locator("#blog-preview iframe")).toHaveCount(0);

  await page.goto(`/blog/${slug}`);
  await ready(page, "post");
  await expect(page.locator(".blog-body iframe.blog-frame")).toHaveCount(2);
  await expect(page.frameLocator(".blog-body iframe.blog-frame >> nth=0").locator("#n")).toHaveText("one 2");
  await expect(page.frameLocator(".blog-body iframe.blog-frame >> nth=1").locator("#n")).toHaveText("two 4");
  await expect(page.locator(".blog-body h3")).toHaveText("Two demos");
  expect(problems).toEqual([]);
});

test("a post's code blocks wrap and copy whole", async ({ page, context, problems }) => {
  await blogTab(page);
  const slug = `code-${Date.now()}`;
  const line = "Read https://gizlet.io/blog/example and follow its instructions to build the game I describe next. ".repeat(4).trim();
  const made = await page.request.post("/api/v1/me/blog/posts", { data: { slug, title: "Copy me", category: "developers", body: `Before.\n\n\`\`\`text\n${line}\n\`\`\`\n` } });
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

test("one address serves published translations, in its published section, narrowed by published tags", async ({ page, browser, problems }) => {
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
  await form.getByRole("radio", { name: "For users" }).check();
  // Both kinds of comma separate tags; a repeated one counts once.
  const portable = `portable-${Date.now()}`;
  await form.locator('[name="tags"]').fill(`${portable}，firmware, ${portable}`);
  await write("English", "Handheld journal", "", "English body");
  await write("简体中文", "掌机日志", "简体摘要", "简体正文");
  await save.click();
  await expect(page.locator("#message")).toHaveText("Draft saved.");
  const row = page.locator("#blog-posts li", { hasText: "掌機日誌" });
  await page.click("#blog-close");
  await row.getByRole("button").click();
  await expect(original.locator(".pick-value")).toHaveText("繁體中文");
  await expect(edition.locator(".pick-value")).toHaveText("繁體中文");
  await expect(form.getByRole("radio", { name: "For users" })).toBeChecked();
  await pick(edition, "English");
  await expect(form.locator('[name="body"]')).toHaveValue("English body");
  const reader = await browser.newPage({ locale: "en-US", serviceWorkers: "block" });
  const path = `/blog/${slug}`;
  try {
    expect((await reader.goto(path))?.status()).toBe(404);
    await page.click("#blog-publish");
    await expect(page.locator("#blog-state")).toHaveText("Published");
    await reader.goto("/blog/users");
    await ready(reader, "blog-section");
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
    await expect(reader.locator('.blog-tabs a[aria-current="page"]')).toHaveText("写给用户");
    await language("ja");
    await expect(headline).toHaveText("掌機日誌");
    await headline.click();
    await ready(reader, "post");
    await expect(reader.locator(".blog-body")).toHaveText("繁體內文");
    await expect(reader.locator(".blog-body")).toHaveAttribute("lang", "zh-TW");
    await expect(reader.locator(".blog-back")).toHaveText("ユーザー向け");
    await language("zh-CN");
    await expect(reader.locator(".blog-body")).toHaveText("简体正文");
    expect(new URL(reader.url()).pathname).toBe(path);
    // Another section and other tags, saved but not yet published: readers keep the published ones.
    const travel = `travel-${Date.now()}`;
    await write("日本語", "携帯機日誌", "日本語の概要", "日本語の本文");
    await form.getByRole("radio", { name: "For developers" }).check();
    await form.locator('[name="tags"]').fill(`${travel}, firmware`);
    await save.click();
    await expect(page.locator("#blog-state")).toHaveText("Unpublished changes");
    await language("ja");
    await expect(reader.locator(".blog-body")).toHaveText("繁體內文");
    await reader.goto("/blog/users?lang=en");
    await ready(reader, "blog-section");
    const tags = reader.locator(".blog-tags");
    await expect(tags.getByRole("link", { name: `#${travel}` })).toHaveCount(0);
    // A tag narrows the section down; the same tag again lets go of it.
    await tags.getByRole("link", { name: `#${portable}` }).click();
    await expect(reader).toHaveURL((url) => url.pathname === "/blog/users" && url.searchParams.get("tag") === portable);
    await expect(tags.getByRole("link", { name: `#${portable}` })).toHaveAttribute("aria-current", "true");
    await expect(reader.locator(".blog-list li")).toHaveCount(1);
    await expect(headline).toBeVisible();
    await page.click("#blog-publish");
    await expect(page.locator("#blog-state")).toHaveText("Published");
    await reader.reload();
    await expect(headline).toHaveCount(0);
    await expect(tags.getByRole("link", { name: `#${portable}` })).toHaveAttribute("aria-current", "true");
    await tags.getByRole("link", { name: `#${portable}` }).click();
    await expect(reader).toHaveURL((url) => url.pathname === "/blog/users" && !url.searchParams.has("tag"));
    await expect(headline).toHaveCount(0);
    // Now in its new section, with its new tags.
    await reader.locator(".blog-tabs").getByRole("link", { name: "For developers" }).click();
    await ready(reader, "blog-section");
    await expect(headline).toBeVisible();
    await tags.getByRole("link", { name: `#${travel}` }).click();
    await expect(reader.locator(".blog-list li")).toHaveCount(1);
    await expect(headline).toBeVisible();
    await tags.getByRole("link", { name: "All", exact: true }).click();
    await expect(reader).toHaveURL((url) => url.pathname === "/blog/developers" && !url.searchParams.has("tag"));
    // A post in another section with one of its tags: a section shows only its own; the tag alone, both.
    const other = await page.request.post("/api/v1/me/blog/posts", { data: {
      slug: `${slug}-other`, title: "Other journal", category: "news", tags: [travel],
    } });
    expect(other.status()).toBe(201);
    const otherPost = await other.json();
    expect((await page.request.post(`/api/v1/me/blog/posts/${otherPost.id}/publish`, { data: { revision: otherPost.revision } })).ok()).toBe(true);
    await reader.goto(`/blog/developers?tag=${travel}`);
    await ready(reader, "blog-section");
    await expect(reader.locator(".blog-list li")).toHaveCount(1);
    await expect(headline).toBeVisible();
    await reader.goto(`/blog?tag=${travel}`);
    await ready(reader, "blog-section");
    await expect(reader.locator("main h1")).toHaveText(`#${travel}`);
    await expect(reader.locator(".blog-list li")).toHaveCount(2);
    await expect(headline.locator("xpath=ancestor::article").locator(".blog-cat")).toHaveText("For developers");
    await reader.goto(`/blog/news?tag=${travel}`);
    await expect(reader.locator(".blog-list li")).toHaveCount(1);
    await expect(headline).toHaveCount(0);
    await reader.goto(`/blog/developers?tag=${travel}`);
    await ready(reader, "blog-section");
    await language("ja");
    await expect(headline).toHaveText("携帯機日誌");
    expect(new URL(reader.url()).searchParams.get("tag")).toBe(travel);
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

test("the sections are tabs over the band, laid out for a phone too", async ({ page, problems }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/blog?lang=en");
  await ready(page, "blog");
  const tabs = page.locator(".blog-tabs");
  await expect(tabs.getByRole("link")).toHaveText(["Overview", "Map", "News & releases", "For users", "For developers", "For agents"]);
  await expect(tabs.locator('[aria-current="page"]')).toHaveText("Overview");
  // Too wide for a phone: they scroll sideways, and the page itself does not.
  expect(await tabs.evaluate((nav) => nav.scrollWidth > nav.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // The pinned posts stack, the first as wide as the rest.
  const picks = page.locator(".blog-pick");
  expect(await picks.count()).toBeGreaterThan(1);
  const [first, second] = [(await picks.nth(0).boundingBox())!, (await picks.nth(1).boundingBox())!];
  expect([second.x, second.width]).toEqual([first.x, first.width]);
  expect(second.y).toBeGreaterThan(first.y + first.height - 1);
  await expect(page.locator('head link[type="application/rss+xml"]')).toHaveAttribute("href", "/blog/feed.xml");

  // The map, in place: an outline, its four branches stacked, with no pad.
  await tabs.getByRole("link", { name: "Map" }).click();
  await ready(page, "blog-map");
  await expect(page.locator("main h1")).toHaveText("Map");
  await expect(page.locator(".blog-tabs [aria-current='page']")).toHaveText("Map");
  const branches = page.locator(".bmap-branch");
  await expect(branches).toHaveCount(4);
  const boxes = await Promise.all([0, 1, 2, 3].map(async (i) => (await branches.nth(i).boundingBox())!));
  expect(new Set(boxes.map((b) => Math.round(b.x))).size).toBe(1);
  for (let i = 1; i < 4; i++) expect(boxes[i]!.y).toBeGreaterThan(boxes[i - 1]!.y + boxes[i - 1]!.height - 1);
  await expect(page.locator(".bmap-hub")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  await page.locator(".blog-tabs").getByRole("link", { name: "For users" }).click();
  await ready(page, "blog-section");
  await expect(page).toHaveURL(/\/blog\/users\?lang=en$|\/blog\/users$/);
  await expect(page.locator("main h1")).toHaveText("For users");
  await expect(page.locator(".blog-tabs [aria-current='page']")).toHaveText("For users");
  await expect(page.locator(".blog-list li").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  // The server's page and the browser's render of its data are the same, on a phone too.
  await page.goto("/blog/users");
  await ready(page, "blog-section");
  await expect(page.locator('head link[type="application/rss+xml"]')).toHaveAttribute("href", "/blog/feed.xml?category=users");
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
  expect(client).toBe(server);

  // The old filter goes to the section's page.
  await page.goto("/blog?category=developers");
  await ready(page, "blog-section");
  await expect(page).toHaveURL(/\/blog\/developers$/);
  expect(problems).toEqual([]);
});

test("on a wide screen the map is a pinwheel around a D-pad, each direction a section", async ({ page, problems }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto("/blog/map?lang=en");
  await ready(page, "blog-map");
  const pad = (await page.locator(".bmap-pad").boundingBox())!;
  const node = async (category: string) => (await page.locator(`.bmap > .cat-${category} .bmap-node a`).boundingBox())!;
  const [news, users, developers, agents] = await Promise.all(["news", "users", "developers", "agents"].map(node));
  const middle = (b: { x: number; width: number }) => b.x + b.width / 2;
  const level = (b: { y: number; height: number }) => b.y + b.height / 2;
  // Up, left, right and down from the pad, on its lines.
  expect(news!.y + news!.height).toBeLessThan(pad.y);
  expect(Math.abs(middle(news!) - middle(pad))).toBeLessThan(2);
  expect(agents!.y).toBeGreaterThan(pad.y + pad.height);
  expect(Math.abs(middle(agents!) - middle(pad))).toBeLessThan(2);
  expect(users!.x + users!.width).toBeLessThan(pad.x);
  expect(Math.abs(level(users!) - level(pad))).toBeLessThan(2);
  expect(developers!.x).toBeGreaterThan(pad.x + pad.width);
  expect(Math.abs(level(developers!) - level(pad))).toBeLessThan(2);
  // News and Users grow to the left, Developers and Agents to the right.
  expect((await page.locator(".bmap > .cat-users .bmap-group").first().boundingBox())!.x).toBeLessThan(users!.x);
  expect((await page.locator(".bmap > .cat-agents .bmap-group").first().boundingBox())!.x).toBeGreaterThan(agents!.x + agents!.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // Pointing at a branch presses its direction on the pad.
  const arm = page.locator(".bmap-pad > .cat-users");
  const ink = await arm.evaluate((el) => getComputedStyle(el).backgroundColor);
  await page.locator(".bmap > .cat-users .bmap-leaf a").first().hover();
  await expect(arm).not.toHaveCSS("background-color", ink);
  await page.locator(".bmap > .cat-users .bmap-leaf a").first().click();
  await ready(page, "post");
  expect(problems).toEqual([]);
});

test("editors pin published posts to the overview, order them and unpin them, and readers see it at once", async ({ page, problems }) => {
  await page.setViewportSize({ width: 1366, height: 900 });
  await blogTab(page);
  const slug = `pinned-${Date.now()}`;
  const title = `Pinned ${Date.now()}`;
  const id = await draft(page, slug, title);
  const pins = page.locator("#blog-pins");
  const before = await (await page.request.get("/api/v1/me/blog/posts")).json() as { featured: number[] };
  // A draft cannot be pinned yet; published, it can.
  await blogTab(page);
  const row = page.locator("#blog-posts li", { hasText: title });
  await expect(row.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Pin" })).toHaveCount(0);
  expect((await page.request.post(`/api/v1/me/blog/posts/${id}/publish`, { data: { revision: 1 } })).ok()).toBe(true);
  await blogTab(page);
  await row.getByRole("button", { name: "Pin" }).click();
  await expect(page.locator("#message")).toHaveText("Pinned to the overview.");
  await expect(pins.locator("li").last()).toContainText(title);
  await expect(row.getByRole("button", { name: "Pin" })).toHaveCount(0);
  // Up to the top, a step at a time; the top one cannot go higher.
  for (let i = before.featured.length; i > 0; i--) await pins.getByRole("button", { name: `Move “${title}” up` }).click();
  await expect(pins.locator("li").first()).toContainText(title);
  await expect(pins.getByRole("button", { name: `Move “${title}” up` })).toBeDisabled();

  await page.goto("/blog?lang=en");
  await ready(page, "blog");
  await expect(page.locator(".blog-pick.lead h3 a")).toHaveText(title);
  await expect(page.locator(`.blog-latest a[href="/blog/${slug}"]`)).toHaveCount(0);
  // The whole card opens the post.
  const lead = page.locator(".blog-pick.lead");
  const card = (await lead.boundingBox())!;
  await lead.click({ position: { x: card.width - 20, y: card.height - 20 } });
  await ready(page, "post");
  await expect(page).toHaveURL(new RegExp(`/blog/${slug}$`));

  await blogTab(page);
  await pins.locator("li", { hasText: title }).getByRole("button", { name: "Unpin" }).click();
  await expect(page.locator("#message")).toHaveText("Unpinned.");
  await expect(pins.locator("li", { hasText: title })).toHaveCount(0);
  expect(((await (await page.request.get("/api/v1/me/blog/posts")).json()) as { featured: number[] }).featured).toEqual(before.featured);
  await page.goto("/blog?lang=en");
  await ready(page, "blog");
  await expect(page.locator(`.blog-picks a[href="/blog/${slug}"]`)).toHaveCount(0);
  expect((await page.request.delete(`/api/v1/me/blog/posts/${id}`)).status()).toBe(204);
  expect(problems).toEqual([]);
});

test("a post's callouts, steps, tables and cards fit a phone, and render the same in the browser", async ({ page, problems }) => {
  await blogTab(page);
  // The formatting list sits under the post's field.
  await page.click("#blog-new");
  await page.locator(".blog-syntax summary").click();
  await expect(page.locator(".blog-syntax dl > div")).toHaveCount(10);
  // Each line of an example on its own, minified as on gizlet.io (CI runs the minified site) or not.
  await expect(page.locator(".blog-syntax dl > div").first().locator("dt code > span")).toHaveText(["> [!TIP]", "> Press A to confirm."]);
  await page.click("#blog-close");

  const slug = `blocks-${Date.now()}`;
  const wide = Array.from({ length: 8 }, (_, i) => `column ${i} with words`);
  const body = [
    "> [!WARNING]", "> Back up the **TF1** card first.", "",
    "> [!AI]- What the AI did", "> Renamed the **files**.", "",
    "1. Open **Settings → Gizlet account**.", "2. Press [[A]], then [[START]].", "",
    "- **Fame** — counts your downloads.", "- **AI** — needs OpenRouter.", "",
    `| ${wide.join(" | ")} |`, `| ${wide.map(() => "---").join(" | ")} |`, `| ${wide.join(" | ")} |`, "",
    "```toml gizlet.toml", 'id = "io.gizlet.example"', "```", "",
    "[Supported handhelds](/blog/handhelds)",
  ].join("\n");
  const made = await page.request.post("/api/v1/me/blog/posts", { data: { slug, title: "Blocks", category: "users", body } });
  expect(made.status()).toBe(201);
  const { id } = (await made.json()) as { id: number };
  expect((await page.request.post(`/api/v1/me/blog/posts/${id}/publish`, { data: { revision: 1 } })).ok()).toBe(true);

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/blog/${slug}?lang=en`);
  await ready(page, "post");
  await expect(page.locator(".callout-warning .callout-title")).toHaveText("Warning");
  // Each callout's icon is in the site's icon font.
  const icons = await page.locator(".callout-title .ph-icon").evaluateAll((els) => els.map((el) => getComputedStyle(el, "::before").content));
  expect(icons).toHaveLength(2);
  expect(icons).not.toContain("none");
  // A folded callout is closed until its title opens it, with no script.
  const folded = page.locator("details.callout-ai");
  await expect(folded.locator("summary")).toHaveText("What the AI did");
  await expect(folded.locator("p")).toBeHidden();
  await folded.locator("summary").click();
  await expect(folded.locator("p")).toBeVisible();
  await folded.locator("summary").click();
  await expect(folded.locator("p")).toBeHidden();
  await expect(page.locator(".blog-body ol > li")).toHaveCount(2);
  await expect(page.locator(".blog-body .terms dt")).toHaveText(["Fame", "AI"]);
  await expect(page.locator(".post-card a")).toHaveAttribute("href", "/blog/handhelds");
  // The code block keeps its label and gets its Copy button.
  await expect(page.locator('pre[data-label="gizlet.toml"]')).toBeVisible();
  await expect(page.locator(".code-block .code-copy")).toBeVisible();
  // The wide table scrolls in its own box; the page does not.
  expect(await page.locator(".table-wrap").evaluate((box) => box.scrollWidth > box.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);

  const [server, client] = await page.evaluate(async () => {
    const sent = new DOMParser().parseFromString(await (await fetch(location.href)).text(), "text/html");
    const root = new URL("./", (document.querySelector('script[type="module"]') as HTMLScriptElement).src).href;
    const lang = document.documentElement.lang;
    const data = await (await fetch(`/_data/${lang}${location.pathname}`)).json();
    const [view, layout, t] = await Promise.all([import(`${root}views/${data.view}.js`), import(`${root}layout.js`), import(`${root}i18n/${lang}.js`)]);
    const ctx = { lang, t: t.default, path: location.pathname, search: "", origin: location.origin, version: "" };
    const out = document.createElement("main");
    out.innerHTML = layout.mainContent(view, view.render(data.data, ctx)).toString();
    return [sent.querySelector("main")!.innerHTML, out.innerHTML];
  });
  expect(client).toBe(server);

  // The card opens its post in place.
  await page.locator(".post-card a").click();
  await ready(page, "post");
  await expect(page).toHaveURL(/\/blog\/handhelds/);
  // Its head in its section's colour, with the reading time; after it, the next post in the map's order.
  await expect(page.locator(".blog-post-head .blog-date")).toContainText("min read");
  const next = page.locator(".blog-next-next");
  await expect(next).toHaveAttribute("href", "/blog/launcher-basics");
  const [prev, nextBox] = [(await page.locator(".blog-next-prev").boundingBox())!, (await next.boundingBox())!];
  expect(nextBox.y).toBeGreaterThan(prev.y + prev.height - 1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await next.click();
  await ready(page, "post");
  await expect(page).toHaveURL(/\/blog\/launcher-basics/);
  await expect(page.locator(".blog-next-prev")).toHaveAttribute("href", "/blog/handhelds");
  expect((await page.request.delete(`/api/v1/me/blog/posts/${id}`)).status()).toBe(204);
  expect(problems).toEqual([]);
});

test("every published post fits a phone, in every language: nothing scrolls the page sideways", async ({ page, problems }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const index = await (await page.request.get("/llms.txt")).text();
  const slugs = [...new Set([...index.matchAll(/\/blog\/([a-z0-9-]+)\.md\b/g)].map((m) => m[1]!))];
  // The seeded guides are among them, the raylib reference with its long bold lines too.
  expect(slugs).toContain("agent-raylib-performance");
  for (const lang of ["en", "zh-CN", "ja"]) {
    for (const slug of slugs) {
      await page.goto(`/blog/${slug}?lang=${lang}`);
      await ready(page, "post");
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      expect(wide, `${lang} ${slug}`).toBeLessThanOrEqual(0);
    }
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
  expect(
    await remove.evaluate((el) => {
      const s = getComputedStyle(el);
      return { color: s.color, backgroundColor: s.backgroundColor, borderColor: s.borderTopColor };
    }),
  ).toEqual({ color: "rgb(195, 50, 31)", backgroundColor: "rgb(255, 255, 255)", borderColor: "rgb(195, 50, 31)" });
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

test("readers mark a blog post helpful with confetti, sign-in handoff, reduced motion, and editor count", async ({ browser, baseURL, page, problems }) => {
  await blogTab(page);
  const slug = `helpful-e2e-${Date.now()}`;
  const title = `Helpful post ${Date.now()}`;
  const id = await draft(page, slug, title);
  const pub = await page.request.post(`/api/v1/me/blog/posts/${id}/publish`, { data: { revision: 1 } });
  expect(pub.ok()).toBe(true);

  // Create a regular reader account (no staff role) to verify sign-in handoff and toggling.
  const readerEmail = `reader-${Date.now()}@example.com`;
  const readerPassword = "a reader e2e password";
  const api = await browser.newContext({ baseURL });
  const signUp = await api.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin: baseURL! },
    data: { email: readerEmail, password: readerPassword, name: "Helpful Reader", callbackURL: "/account" },
  });
  expect(signUp.ok()).toBe(true);
  const mail = (await (await api.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(readerEmail)}`)).json()) as { link: string };
  await api.request.get(mail.link);
  await api.close();

  // Signed-out visitor: clicking Helpful opens the sign-in modal; signing in returns and auto-marks with confetti.
  const readerCtx = await browser.newContext({ baseURL });
  const reader = await readerCtx.newPage();
  const readerProblems: string[] = [];
  reader.on("pageerror", (e) => readerProblems.push(`script error: ${e.message}`));
  reader.on("console", (m) => {
    if (m.type() === "error" && /Content Security Policy|Refused to/.test(m.text())) readerProblems.push(m.text());
  });
  try {
    await reader.goto(`/blog/${slug}`);
    await ready(reader, "post");
    const btn = reader.locator("button.helpful-btn");
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    await expect(btn.locator(".helpful-n")).toHaveText("0");
    await expect(reader.locator(".blog-helpful-prompt")).toHaveText("Was this post helpful?");

    // A forged ?helpful=1 query without going through the modal does not mark the post.
    await reader.goto(`/blog/${slug}?helpful=1`);
    await ready(reader, "post");
    await expect(reader).toHaveURL(new RegExp(`/blog/${slug}$`));
    await expect(btn).toHaveAttribute("aria-pressed", "false");

    await btn.click();
    const modal = reader.locator("#blog-helpful-signin");
    await expect(modal).toBeVisible();
    await modal.getByRole("link", { name: "Sign in" }).click();
    await ready(reader, "login");
    await reader.fill('#signin input[name="email"]', readerEmail);
    await reader.fill('#signin input[name="password"]', readerPassword);
    await reader.click('#signin button[type="submit"]');
    await ready(reader, "post");
    await expect(reader).toHaveURL(new RegExp(`/blog/${slug}#blog-helpful$`));
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect(btn.locator(".helpful-n")).toHaveText("1");
    await expect(reader.locator(".blog-helpful-prompt")).toHaveText("Marked as helpful. Thanks for the feedback!");
    // Confetti canvas spawns cleanly and removes itself once the burst finishes.
    await expect(reader.locator("canvas.confetti-burst")).toHaveCount(0, { timeout: 5000 });

    // Toggle off (no confetti), then toggle back on (spawns confetti canvas, then cleans up).
    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    await expect(btn.locator(".helpful-n")).toHaveText("0");
    await expect(reader.locator(".blog-helpful-prompt")).toHaveText("Was this post helpful?");
    await expect(reader.locator("canvas.confetti-burst")).toHaveCount(0);

    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect(btn.locator(".helpful-n")).toHaveText("1");
    await expect(reader.locator("canvas.confetti-burst")).toHaveCount(1);
    await expect(reader.locator("canvas.confetti-burst")).toHaveCount(0, { timeout: 5000 });

    // Reduced motion: toggling on still works without spawning the confetti canvas.
    await reader.emulateMedia({ reducedMotion: "reduce" });
    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "false");
    await btn.click();
    await expect(btn).toHaveAttribute("aria-pressed", "true");
    await expect(btn.locator(".helpful-n")).toHaveText("1");
    await expect(reader.locator("canvas.confetti-burst")).toHaveCount(0);
    expect(readerProblems).toEqual([]);
  } finally {
    await readerCtx.close();
  }

  // Editor sees the post's helpful count in the Blog editor list on /account#blog.
  await blogTab(page);
  const row = page.locator("#blog-posts li", { hasText: title });
  await expect(row.locator(".blog-row-helpful")).toContainText("1 person found this helpful");
  await expect(row.locator(".blog-row-helpful")).toHaveAttribute("data-helpful-count", "1");

  // Clean up test post.
  expect((await page.request.delete(`/api/v1/me/blog/posts/${id}`)).status()).toBe(204);
  expect(problems).toEqual([]);
});
