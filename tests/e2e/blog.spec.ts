// Public blog reading in the browser: sandboxed HTML posts & Markdown live blocks, code copy,
// multilingual translations, section tabs, pinwheel map, callouts/steps/tables/cards, helpful
// button with confetti, and phone layout. Staff editing & Apps curation live in gizlet-dashboard.
import type { Page } from "@playwright/test";
import { expect, ready, test, waitForSamples } from "./helpers";

test.beforeAll(async ({ baseURL }) => {
  await waitForSamples(baseURL!);
});

async function seedPublishedPost(
  page: Page,
  data: {
    slug: string;
    title: string;
    summary?: string;
    category: "news" | "users" | "developers" | "agents";
    format?: "markdown" | "html";
    source_locale?: "en" | "zh-CN" | "zh-TW" | "ja";
    tags?: string[];
    body: string;
    translations?: Record<string, { title: string; summary?: string; body: string }>;
  },
) {
  const made = await page.request.post("/api/v1/dev/blog/posts", { data });
  expect(made.status()).toBe(201);
  const { id, revision } = (await made.json()) as { id: number; revision: number };
  expect((await page.request.post(`/api/v1/dev/blog/posts/${id}/publish`, { data: { revision } })).status()).toBe(200);
  return id;
}

test("an HTML post's scripts run in a sandboxed frame for readers and reach nothing outside it", async ({ page, problems }) => {
  const slug = `html-iso-${Date.now()}`;
  const htmlBody = [
    "<div id='probe'>pending</div>",
    "<script>",
    "(async () => {",
    "  const out = { origin: window.origin, cookieBlocked: false, parentBlocked: false };",
    "  try { void document.cookie; } catch { out.cookieBlocked = true; }",
    "  try { void window.parent.document.title; } catch { out.parentBlocked = true; }",
    "  document.getElementById('probe').textContent = JSON.stringify(out);",
    "})();",
    "</script>",
  ].join("\n");
  const id = await seedPublishedPost(page, {
    slug,
    title: "Sandboxed HTML Post",
    category: "developers",
    format: "html",
    body: htmlBody,
  });

  try {
    await page.goto(`/blog/${slug}?lang=en`);
    await ready(page, "post");
    const iframe = page.locator(`iframe[src="/blog-frame/en/${slug}"]`);
    await expect(iframe).toBeVisible();
    const frame = page.frameLocator(`iframe[src="/blog-frame/en/${slug}"]`);
    await expect(frame.locator("#probe")).toContainText('"origin":"null"', { timeout: 10_000 });
    const parsed = JSON.parse((await frame.locator("#probe").textContent()) ?? "{}") as {
      origin: string;
      cookieBlocked: boolean;
      parentBlocked: boolean;
    };
    expect(parsed.origin).toBe("null");
    expect(parsed.cookieBlocked).toBe(true);
    expect(parsed.parentBlocked).toBe(true);
  } finally {
    await page.request.delete(`/api/v1/dev/blog/posts/${id}`);
  }
  expect(problems).toEqual([]);
});

test("a Markdown post's live blocks run in frames of their own for readers", async ({ page, problems }) => {
  const slug = `live-md-${Date.now()}`;
  const body = [
    "## Two demos",
    "",
    "```html live",
    "<p id='one'>block one</p>",
    "```",
    "",
    "```html live",
    "<p id='two'>block two</p>",
    "```",
  ].join("\n");
  const id = await seedPublishedPost(page, { slug, title: "Live Blocks", category: "developers", body });
  try {
    await page.goto(`/blog/${slug}?lang=en`);
    await ready(page, "post");
    await expect(page.locator(".blog-body h3")).toHaveText("Two demos");
    await expect(page.frameLocator(`iframe[src="/blog-frame/en/${slug}/1"]`).locator("#one")).toHaveText("block one");
    await expect(page.frameLocator(`iframe[src="/blog-frame/en/${slug}/2"]`).locator("#two")).toHaveText("block two");
  } finally {
    await page.request.delete(`/api/v1/dev/blog/posts/${id}`);
  }
  expect(problems).toEqual([]);
});

test("a post's code blocks wrap and copy whole", async ({ page, context, problems }) => {
  const slug = `code-${Date.now()}`;
  const line = "Read https://gizlet.io/blog/example and follow its instructions to build the game I describe next. ".repeat(4).trim();
  const id = await seedPublishedPost(page, {
    slug,
    title: "Copy me",
    category: "developers",
    body: `Before.\n\n\`\`\`text\n${line}\n\`\`\`\n`,
  });

  try {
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
  } finally {
    await page.request.delete(`/api/v1/dev/blog/posts/${id}`);
  }
  expect(problems).toEqual([]);
});

test("one address serves published translations, in its section, narrowed by tags", async ({ page, problems }) => {
  const slug = `translations-${Date.now()}`;
  const portable = `portable-${Date.now()}`;
  const id = await seedPublishedPost(page, {
    slug,
    title: "掌機日誌",
    summary: "繁體摘要",
    category: "users",
    source_locale: "zh-TW",
    tags: [portable, "firmware"],
    body: "繁體內文",
    translations: {
      en: { title: "Handheld journal", summary: "", body: "English body" },
      "zh-CN": { title: "掌机日志", summary: "简体摘要", body: "简体正文" },
    },
  });

  try {
    const path = `/blog/${slug}`;
    await page.goto("/blog/users?lang=en");
    await ready(page, "blog-section");
    const headline = page.locator(`h2 a[href="${path}"]`);
    const language = async (locale: string) => {
      await page.locator(".langs summary").click();
      await page.locator(`.langs a[hreflang="${locale}"]`).click();
      await expect(page.locator("html")).toHaveAttribute("lang", locale);
    };
    await expect(headline).toHaveText("Handheld journal");
    await language("zh-CN");
    await expect(headline).toHaveText("掌机日志");
    await language("ja");
    await expect(headline).toHaveText("掌機日誌");
    await headline.click();
    await ready(page, "post");
    await expect(page.locator(".blog-body")).toHaveText("繁體內文");
    await expect(page.locator(".blog-body")).toHaveAttribute("lang", "zh-TW");
    await language("zh-CN");
    await expect(page.locator(".blog-body")).toHaveText("简体正文");
    expect(new URL(page.url()).pathname).toBe(path);

    await page.goto(`/blog/users?lang=en&tag=${portable}`);
    await ready(page, "blog-section");
    await expect(page.locator(".blog-list li")).toHaveCount(1);
    await expect(headline).toBeVisible();
  } finally {
    await page.request.delete(`/api/v1/dev/blog/posts/${id}`);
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
  expect(await tabs.evaluate((nav) => nav.scrollWidth > nav.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const picks = page.locator(".blog-pick");
  expect(await picks.count()).toBeGreaterThan(1);
  const [first, second] = [(await picks.nth(0).boundingBox())!, (await picks.nth(1).boundingBox())!];
  expect([second.x, second.width]).toEqual([first.x, first.width]);
  expect(second.y).toBeGreaterThan(first.y + first.height - 1);
  await expect(page.locator('head link[type="application/rss+xml"]')).toHaveAttribute("href", "/blog/feed.xml");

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
  expect(news!.y + news!.height).toBeLessThan(pad.y);
  expect(Math.abs(middle(news!) - middle(pad))).toBeLessThan(2);
  expect(agents!.y).toBeGreaterThan(pad.y + pad.height);
  expect(Math.abs(middle(agents!) - middle(pad))).toBeLessThan(2);
  expect(users!.x + users!.width).toBeLessThan(pad.x);
  expect(Math.abs(level(users!) - level(pad))).toBeLessThan(2);
  expect(developers!.x).toBeGreaterThan(pad.x + pad.width);
  expect(Math.abs(level(developers!) - level(pad))).toBeLessThan(2);
  expect((await page.locator(".bmap > .cat-users .bmap-group").first().boundingBox())!.x).toBeLessThan(users!.x);
  expect((await page.locator(".bmap > .cat-agents .bmap-group").first().boundingBox())!.x).toBeGreaterThan(agents!.x + agents!.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const arm = page.locator(".bmap-pad > .cat-users");
  const ink = await arm.evaluate((el) => getComputedStyle(el).backgroundColor);
  await page.locator(".bmap > .cat-users .bmap-leaf a").first().hover();
  await expect(arm).not.toHaveCSS("background-color", ink);
  await page.locator(".bmap > .cat-users .bmap-leaf a").first().click();
  await ready(page, "post");
  expect(problems).toEqual([]);
});

test("a post's callouts, steps, tables and cards fit a phone, and render the same in the browser", async ({ page, problems }) => {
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
  const id = await seedPublishedPost(page, { slug, title: "Blocks", category: "users", body });

  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(`/blog/${slug}?lang=en`);
    await ready(page, "post");
    await expect(page.locator(".callout-warning .callout-title")).toHaveText("Warning");
    const icons = await page.locator(".callout-title .ph-icon").evaluateAll((els) => els.map((el) => getComputedStyle(el, "::before").content));
    expect(icons).toHaveLength(2);
    expect(icons).not.toContain("none");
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
    await expect(page.locator('pre[data-label="gizlet.toml"]')).toBeVisible();
    await expect(page.locator(".code-block .code-copy")).toBeVisible();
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

    await page.locator(".post-card a").click();
    await ready(page, "post");
    await expect(page).toHaveURL(/\/blog\/handhelds/);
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
  } finally {
    await page.request.delete(`/api/v1/dev/blog/posts/${id}`);
  }
  expect(problems).toEqual([]);
});

test("every published post fits a phone, in every language: nothing scrolls the page sideways", async ({ page, problems }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const index = await (await page.request.get("/llms.txt")).text();
  const slugs = [...new Set([...index.matchAll(/\/blog\/([a-z0-9-]+)\.md\b/g)].map((m) => m[1]!))];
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

test("readers mark a blog post helpful with confetti, sign-in handoff, and reduced motion", async ({ browser, baseURL, page, problems }) => {
  const slug = `helpful-e2e-${Date.now()}`;
  const title = `Helpful post ${Date.now()}`;
  const id = await seedPublishedPost(page, { slug, title, category: "news", body: `${title} body` });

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
    await expect(reader.locator("canvas.confetti-burst")).toHaveCount(0, { timeout: 5000 });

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
    await page.request.delete(`/api/v1/dev/blog/posts/${id}`);
  }
  expect(problems).toEqual([]);
});
