// The site as one page that changes in place (public/static/app/router.js): pages opened directly come
// whole from the Worker, rendered by the same views the browser renders the next ones with; links,
// forms and history change pages without loading a document; slow and failed loads keep the page on
// screen; and pages seen before open offline (public/static/app/sw.js).
import { createHash } from "node:crypto";
import { expect, markDocument, ready, sameDocument, test, waitForSamples } from "./helpers";
import type { Page } from "@playwright/test";

const SNAIL = "/github.com/fixture-org/rocket-snail";

test.beforeAll(async ({ baseURL }) => waitForSamples(baseURL!));

for (const width of [1440, 390]) {
  test(`Peetty lands on the tilted cartridge grip at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.addInitScript(() => localStorage.setItem("gizlet-peetty-character", "elsie"));
    let release!: () => void;
    const mountedAtRig = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/app/peetty.js", async (route) => { await mountedAtRig; await route.continue(); });
    await page.goto("/?lang=zh-CN", { waitUntil: "domcontentloaded" });
    const cart = page.locator(".stage .rig-cart");
    await cart.evaluate((node) => node.scrollIntoView({ block: "center" }));
    release();

    // The grip tilts with the cartridge. Peetty's perch is the level foothold the cartridge hangs from, as
    // wide as the grip, with its top centre on the top of the grip's middle.
    const foothold = page.locator(".stage .foothold");
    const grip = cart.locator(".grip");
    const state = () => foothold.evaluate((box: HTMLElement) => {
      const shell = box.querySelector(".rig-cart")!, rim = shell.querySelector<HTMLElement>(".grip")!;
      const { a: cos, b: sin } = new DOMMatrix(getComputedStyle(shell).transform);
      const g = rim.getBoundingClientRect(), f = box.getBoundingClientRect(), half = rim.offsetHeight / 2;
      // The top of the grip's middle: up from its centre by half its height, turned with the cartridge.
      const top = { x: g.left + g.width / 2 + sin * half, y: g.top + g.height / 2 - cos * half };
      const svg = document.querySelector("peetty-companion")?.shadowRoot?.querySelector<SVGSVGElement>(".pet svg");
      let feet: { x: number; y: number } | null = null;
      if (svg) {
        const origin = getComputedStyle(svg).transformOrigin.split(" ").map(parseFloat), figure = svg.getBoundingClientRect();
        feet = { x: figure.left + origin[0]!, y: figure.top + origin[1]! };
      }
      return {
        tilt: Math.abs(Math.asin(sin) * 180 / Math.PI),
        off: Math.hypot(top.x - (f.left + f.width / 2), top.y - f.top),
        level: f.height === box.offsetHeight,
        width: Math.abs(f.width - rim.offsetWidth),
        // Her feet: how far from the foothold's top, and from the grip's tilted top edge under them.
        aboveFoothold: feet ? Math.abs(feet.y - f.top) : Infinity,
        aboveEdge: feet ? Math.abs(feet.y - (top.y + (feet.x - top.x) * sin / cos)) : Infinity,
      };
    });
    const fits = async () => {
      const { tilt, off, level, width } = await state();
      expect(tilt).toBeGreaterThan(4);
      expect(off).toBeLessThan(0.5);
      expect(level).toBe(true);
      expect(width).toBeLessThan(1);
    };
    await fits();
    // Her feet are on the foothold, near its middle, where the grip's edge is within 1.5px of them.
    const onGrip = async () => {
      const { aboveFoothold, aboveEdge } = await state();
      return aboveFoothold < 1 && aboveEdge <= 1.5;
    };
    await expect.poll(onGrip).toBe(true);
    const before = (await grip.boundingBox())!.y;
    await cart.hover({ position: { x: 70, y: 38 } });
    await expect.poll(async () => (await grip.boundingBox())!.y).toBeLessThan(before - 9);
    await fits();
    await expect.poll(onGrip).toBe(true);
  });
}

test("the same Peetty follows navigation and changes character and language in place", async ({ page, problems }) => {
  await page.goto("/explore");
  const pet = page.locator("peetty-companion");
  const settings = page.getByRole("dialog", { name: "Peetty character" });
  await expect(pet.locator("svg").first()).toBeVisible();
  const original = await pet.elementHandle();
  await pet.getByRole("button", { name: /^Peetty\. Double-click/ }).press("Shift+F10");
  await pet.getByRole("button", { name: "Peetty character" }).press("Enter");
  await settings.getByRole("button", { name: "Shiori" }).click();
  await expect(pet.locator('[data-part="book"]')).toHaveCount(1);
  await markDocument(page);
  await page.locator("header nav a[href='/']").click();
  await ready(page, "home");
  await page.goBack();
  await ready(page, "explore");
  await page.locator("header .langs summary").click();
  await page.locator('header a[hreflang="zh-CN"]').click();
  await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
  await expect(pet.getByRole("button", { name: /^Peetty。双击聊天/ })).toBeVisible();
  await expect(pet).toHaveCount(1);
  expect(await pet.evaluate((node, first) => node === first, original)).toBe(true);
  await expect(pet.locator('[data-part="book"]')).toHaveCount(1);
  expect(await sameDocument(page)).toBe(true);
  await page.reload();
  await page.getByRole("button", { name: "Peetty 角色" }).click();
  const translated = page.getByRole("dialog", { name: "Peetty 角色" });
  await expect(translated.getByRole("button", { name: "栞" })).toHaveAttribute("aria-pressed", "true");
  await expect(pet.locator('[data-part="book"]')).toHaveCount(1);
  expect(problems).toEqual([]);
});

test("Peetty shuffles once per reload and respects reduced motion", async ({ page, problems }) => {
  await page.goto("/");
  const open = page.locator("footer #peetty-open");
  const settings = page.getByRole("dialog", { name: "Peetty character" });
  const current = settings.locator("output");
  const random = settings.getByRole("button", { name: "Random on refresh" });
  await open.click();
  await expect(random).toHaveAttribute("aria-pressed", "true");
  const first = await current.innerText();
  const chat = page.frameLocator("peetty-companion iframe.pc-frame");
  await settings.getByRole("button", { name: "Chat & API settings" }).click();
  await chat.getByRole("button", { name: "Close chat" }).click();
  await page.locator("header nav a[href='/blog']").click();
  await ready(page, "blog");
  await open.click();
  await expect(current).toHaveText(first);
  await page.reload();
  await open.click();
  await expect(current).not.toHaveText(first);
  const refreshed = await current.innerText();
  const artwork = page.locator("peetty-companion .pet svg [data-part]");
  const parts = await artwork.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-part")));
  await settings.getByRole("button", { name: "Chat & API settings" }).click();
  await chat.getByRole("button", { name: "Close chat" }).click();
  await open.click();
  await expect(current).toHaveText(refreshed);
  await expect(random).toHaveAttribute("aria-pressed", "true");
  expect(await artwork.evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-part")))).toEqual(parts);
  await settings.getByRole("button", { name: "Koharu" }).click();
  await open.click();
  await expect(current).toHaveText("Koharu");
  await random.click();
  await open.click();
  await expect(current).not.toHaveText("Koharu");
  const second = await current.innerText();
  await page.reload();
  await open.click();
  await expect(random).toHaveAttribute("aria-pressed", "true");
  await expect(current).not.toHaveText(second);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("peetty-companion")).toHaveCount(0);
  await page.reload();
  await ready(page, "blog");
  await expect(open).toBeHidden();
  await expect(page.locator("peetty-companion")).toHaveCount(0);
  expect(problems).toEqual([]);
});

/** Count the notes the site's sound effects start (public/static/app/sfx.js); returns how many so far. */
async function countNotes(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { notes: number };
    w.notes = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (this: OscillatorNode, ...args: Parameters<OscillatorNode["start"]>) {
      w.notes++;
      return start.apply(this, args);
    };
  });
  return () => page.evaluate(() => (window as unknown as { notes: number }).notes);
}

test("controls sound once something is pressed, until the footer turns the sounds off", async ({ page, problems }) => {
  const notes = await countNotes(page);
  await page.route("https://fixture-org.github.io/**", (route) => route.fulfill({ contentType: "text/html", body: "<p>Game</p>" }));
  await page.goto("/explore");
  await ready(page, "explore");
  const toggle = page.locator("footer #sfx-toggle");
  await expect(toggle).toHaveAccessibleName("Sound effects: on");
  // Browsers allow sound only once something on the page was pressed.
  await page.locator("header nav a[href='/blog']").hover();
  expect(await notes()).toBe(0);
  await page.mouse.click(5, 300);
  const cart = page.locator("main a.cart").first();
  await cart.hover();
  await expect.poll(notes).toBeGreaterThan(0);
  const pointed = await notes();
  await cart.click();
  await expect(page.locator("dialog.sheet")).toBeVisible();
  await expect.poll(notes).toBeGreaterThan(pointed);
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog.sheet")).toBeHidden();

  await toggle.click();
  await expect(toggle).toHaveAccessibleName("Sound effects: off");
  const off = await notes();
  await page.locator("header nav a[href='/blog']").click();
  await ready(page, "blog");
  await page.locator("header nav a[href='/explore']").hover();
  expect(await notes()).toBe(off);
  await page.reload();
  await expect(toggle).toHaveAccessibleName("Sound effects: off");
  expect(problems).toEqual([]);
});

/**
 * Two drop-downs at the top of the page, as a page script might add them: every <select> gets the
 * site's drop-down wherever it is (components.js), so these tests need no page that has two.
 */
async function twoDropDowns(page: Page) {
  await page.goto("/blog");
  await ready(page, "blog");
  await page.locator("main").evaluate((main) => main.insertAdjacentHTML("afterbegin", `<form class="wrap">
    ${["first", "second"].map((name) => `<select name="${name}" aria-label="${name}"><option value="a">A</option><option value="b">B</option><option value="c">C</option></select>`).join("")}
  </form>`));
  await expect(page.locator(".pick-button")).toHaveCount(2);
}

test("drop-downs sound as the keyboard opens, moves through, closes and chooses in them", async ({ page, problems }) => {
  const notes = await countNotes(page);
  await twoDropDowns(page);
  await page.mouse.click(5, 400);
  const button = page.locator(".pick-button").first();
  await button.focus();
  for (const key of ["ArrowDown", "ArrowDown", "Escape", "Enter", "Enter"]) {
    const before = await notes();
    await page.keyboard.press(key);
    await expect.poll(notes, { message: `${key} sounds` }).toBeGreaterThan(before);
  }
  await expect(button).toHaveAttribute("aria-expanded", "false");
  expect(problems).toEqual([]);
});

test("a press that also closes an open drop-down sounds as it does alone", async ({ page, problems }) => {
  const notes = await countNotes(page);
  await twoDropDowns(page);
  await page.mouse.click(5, 400);
  const [first, second] = [0, 1].map((i) => page.locator(".pick-button").nth(i));
  /** The notes pressing the second drop-down's button plays, once the pointer is on it. */
  const pressSecond = async () => {
    await second.hover();
    const before = await notes();
    await second.click();
    await expect(second).toHaveAttribute("aria-expanded", "true");
    await page.evaluate(() => new Promise((done) => setTimeout(done, 50)));
    return (await notes()) - before;
  };
  const alone = await pressSecond();
  expect(alone).toBeGreaterThan(0);
  await page.keyboard.press("Escape");
  await first.click();
  await expect(first).toHaveAttribute("aria-expanded", "true");
  expect(await pressSecond()).toBe(alone);
  await expect(first).toHaveAttribute("aria-expanded", "false");
  expect(problems).toEqual([]);
});

test.describe("on a touchscreen", () => {
  test.use({ hasTouch: true });

  test("the first tap wakes the sounds", async ({ page, problems }) => {
    // Browsers grant a tap its user activation when the finger lifts (`pointerup`), not as it comes
    // down; Playwright's taps carry it from the start, so it is taken back until then.
    await page.addInitScript(() => {
      const isActive = Object.getOwnPropertyDescriptor(UserActivation.prototype, "isActive")!.get!;
      let down = false;
      document.addEventListener("pointerdown", (e) => (down = e.pointerType !== "mouse"), true);
      document.addEventListener("pointerup", () => (down = false), true);
      Object.defineProperty(UserActivation.prototype, "isActive", { get() { return !down && isActive.call(this); } });
    });
    const notes = await countNotes(page);
    await page.goto("/explore");
    await ready(page, "explore");
    await page.locator("header nav a[href='/blog']").tap();
    await expect.poll(notes).toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });
});

test("Peetty links to its project and chats with the visitor's chosen model", async ({ page, problems }) => {
  const provider = "https://models.example.test/v1";
  const calls: string[] = [];
  await page.route(`${provider}/**`, async (route) => {
    const request = route.request();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    expect(request.headers().authorization).toBe("Bearer fixture-peetty-key");
    expect(request.headers().cookie).toBeUndefined();
    const path = new URL(request.url()).pathname;
    calls.push(path);
    if (path === "/v1/models") return route.fulfill({ json: { data: [{ id: "fixture-chat" }] }, headers });
    expect(path).toBe("/v1/chat/completions");
    expect(request.postDataJSON().model).toBe("fixture-chat");
    expect(request.postDataJSON().messages.at(-1).content).toContain("Hello from Gizlet");
    const reply = { id: "fixture", object: "chat.completion.chunk", created: 1, model: "fixture-chat", choices: [{ index: 0, delta: { role: "assistant", content: "Hello from Peetty!" }, finish_reason: "stop" }] };
    return route.fulfill({ contentType: "text/event-stream", body: `data: ${JSON.stringify(reply)}\n\ndata: [DONE]\n\n`, headers });
  });
  const response = await page.goto("/explore");
  expect(response?.headers()["content-security-policy"]).toContain("connect-src 'self';");
  const pet = page.locator("peetty-companion");
  const chat = pet.frameLocator("iframe.pc-frame");
  const picker = page.getByRole("dialog", { name: "Peetty character" });
  await page.locator("#peetty-open").click();
  const star = picker.getByRole("link", { name: "Star on GitHub" });
  await expect(star).toHaveAttribute("href", "https://github.com/idy/peetty");
  await expect(star).toHaveAttribute("target", "_blank");
  await picker.getByRole("button", { name: "Chat & API settings" }).click();
  await chat.getByLabel("API URL").fill(provider);
  await chat.getByLabel("API key").fill("fixture-peetty-key");
  expect(calls).toEqual([]);
  await chat.getByRole("button", { name: "Load models" }).click();
  await expect(chat.getByRole("option", { name: "fixture-chat" })).toHaveCount(1);
  await chat.getByRole("checkbox", { name: "Remember authentication on this device" }).uncheck();
  await chat.getByRole("button", { name: "Save and start chatting" }).click();
  await chat.getByPlaceholder("Say something…").fill("Hello from Gizlet");
  await chat.getByRole("button", { name: "Send message" }).click();
  await expect(chat.getByText("Hello from Peetty!", { exact: true }).first()).toBeVisible();
  expect(calls).toEqual(["/v1/models", "/v1/chat/completions"]);
  await chat.getByRole("button", { name: "Close chat" }).click();
  await page.locator("header nav a[href='/blog']").click();
  await ready(page, "blog");
  await pet.getByRole("button", { name: /^Peetty\. Double-click/ }).press("Enter");
  await expect(chat.getByText("Hello from Peetty!", { exact: true }).first()).toBeVisible();
  expect(problems).toEqual([]);
});

test("Learning is an app tag, including on old Explore and API links", async ({ page, request }) => {
  const path = "/github.com/fixture-org/flashcards";
  expect((await request.get(`/api/v1/gizlets${path}`)).ok()).toBe(true);
  await expect.poll(async () => {
    const list = await request.get("/api/v1/gizlets?scope=web&category=learning");
    return (await list.json()).gizlets.map((gizlet: { repo: string }) => gizlet.repo);
  }, { timeout: 30_000 }).toContain("github.com/fixture-org/flashcards");
  for (const filter of ["tag=learning", "tag=education", "category=learning"]) {
    const list = await request.get(`/api/v1/gizlets?scope=web&${filter}`);
    const { gizlets } = await list.json();
    expect(gizlets).toHaveLength(1);
    expect(gizlets[0]).toMatchObject({ repo: path.slice(1), category: "app", tags: ["learning"] });
  }
  await page.goto("/explore?category=app");
  const categories = page.getByRole("navigation", { name: "Categories" });
  await expect(categories.getByRole("link")).toHaveCount(4);
  await page.getByRole("navigation", { name: "Tags" }).getByRole("link", { name: "Learning", exact: true }).click();
  await expect(page).toHaveURL(/kind=app&category=app&genre=learning$/);
  await expect(categories.locator("[aria-current]")).toContainText("Apps & tools");
  const cards = page.locator("main a.cart");
  for (const [query, selected] of [
    ["genre=learning", "All categories"],
    ["genre=education", "All categories"],
    ["category=learning", "Apps & tools"],
  ] as const) {
    await page.goto(`/explore?${query}`);
    await expect(cards).toHaveCount(1);
    await expect(cards).toHaveAttribute("href", path);
    await expect(cards).toContainText("App");
    await expect(categories.locator("[aria-current]")).toContainText(selected);
    await expect(page.getByRole("navigation", { name: "Tags" }).locator("[aria-current]")).toHaveText("Learning");
  }
});

test("Launchers have their own Explore category and old tag links still open it", async ({ page, request, problems }) => {
  const path = "/github.com/fixture-org/permissions-launcher";
  const query = "q=permissions-launcher";
  expect((await request.get(`/api/v1/gizlets${path}`)).ok()).toBe(true);
  await expect.poll(async () => {
    const list = await request.get(`/api/v1/gizlets?scope=web&kind=app&category=app&tag=launcher&${query}`);
    return (await list.json()).gizlets.map((g: { repo: string }) => g.repo);
  }, { timeout: 30_000 }).toEqual([path.slice(1)]);

  const cards = page.locator("main a.cart");
  const nav = page.locator(".explore-categories");
  await page.goto(`/explore?${query}&category=app&lang=en`);
  await ready(page, "explore");
  await expect(cards).toHaveCount(0);
  await expect(nav.getByRole("link")).toHaveCount(5);
  await nav.getByRole("link", { name: /^Launchers/ }).click();
  await expect(nav.locator("[aria-current]")).toContainText("Launchers");
  await expect(cards).toHaveCount(1);
  await expect(cards).toHaveAttribute("href", path);
  await expect(page.locator(".explore-tags, .explore-platforms")).toHaveCount(0);
  await expect(page.locator(".explore-count")).toHaveText("1 gizlet");

  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(`/explore?${query}&category=app&platform=native&genre=launcher&lang=zh-CN`);
  await ready(page, "explore");
  await expect(nav.locator("[aria-current]")).toContainText("启动器");
  await expect(cards).toHaveAttribute("href", path);
  await page.locator(".filter-toggle").click();
  await expect(page.locator(".filter-panel fieldset")).toHaveCount(1);
  await expect(page.locator(".filter-panel [data-apply]")).toContainText("(1)");
  expect(problems).toEqual([]);
});

test("Explore tags refine the current category and preserve the other filters", async ({ page }) => {
  await page.goto("/explore?q=rocket&sort=downloads&picks=1");
  await ready(page, "explore");
  const categories = page.getByRole("navigation", { name: "Categories" });
  const tags = page.getByRole("navigation", { name: "Tags" });
  await tags.getByRole("link", { name: /^Racing/ }).click();
  await expect(page).toHaveURL(/q=rocket&genre=racing&sort=downloads&picks=1$/);
  await expect(categories.locator("[aria-current]")).toContainText("All categories");
  await expect(tags.locator("[aria-current]")).toContainText("Racing");
  await tags.getByRole("link", { name: "All tags", exact: true }).click();
  await expect(page).toHaveURL(/q=rocket&sort=downloads&picks=1$/);
  await expect(tags.getByRole("link").first()).toHaveAttribute("aria-current", "page");
  await categories.getByRole("link", { name: /^Games/ }).click();
  // The Games page's own tags: until it is drawn, the tags on screen are still those of every category.
  await expect(categories.locator("[aria-current]")).toContainText("Games");
  await tags.getByRole("link", { name: "Racing", exact: true }).click();
  const scoped = /q=rocket&kind=app&category=game&genre=racing&sort=downloads&picks=1$/;
  await expect(page).toHaveURL(scoped);
  const search = page.getByRole("searchbox");
  await search.fill("snail");
  await search.press("Enter");
  await expect(page).toHaveURL(/q=snail&kind=app&category=game&genre=racing&sort=downloads&picks=1$/);
  await page.goBack();
  await expect(page).toHaveURL(scoped);
  const sort = page.getByRole("navigation", { name: "Sort by" });
  await sort.locator("summary").click();
  await sort.getByRole("link", { name: "Newest" }).click();
  await expect(page).toHaveURL(/category=game&genre=racing&sort=updated&picks=1$/);
  await page.goBack();
  await expect(page).toHaveURL(scoped);
  await expect(categories.locator("[aria-current]")).toContainText("Games");
  await expect(tags.locator("[aria-current]")).toHaveText("Racing");
  await tags.getByRole("link", { name: "All tags", exact: true }).click();
  await expect(page).toHaveURL(/q=rocket&kind=app&category=game&sort=downloads&picks=1$/);
  await categories.getByRole("link", { name: /^Services/ }).click();
  await expect(page).toHaveURL(/kind=service&sort=downloads&picks=1$/);
  await expect(page.locator(".explore-tags")).toHaveCount(0);
  await categories.getByRole("link", { name: /^All categories\b/ }).click();
  await expect(page).toHaveURL(/q=rocket&sort=downloads&picks=1$/);
  await expect(categories.getByRole("link").first()).toHaveAttribute("aria-current", "page");
});

test("Explore keeps categories and their tag filters together while a long list scrolls", async ({ page }) => {
  // With reduced motion the tags are a flat column (the wheel has its own test).
  await page.emulateMedia({ reducedMotion: "reduce" });
  for (const width of [1200, 768]) {
    await page.setViewportSize({ width, height: 600 });
    await page.goto("/explore");
    await ready(page, "explore");
    const sidebar = page.locator(".explore-side");
    const categories = sidebar.getByRole("navigation", { name: "Categories" });
    const tags = sidebar.getByRole("navigation", { name: "Tags" });
    const racing = tags.getByRole("link", { name: /^Racing\b/ });
    const rows = await tags.getByRole("link").evaluateAll((links) => links.map((link) => {
      const { left, top, bottom } = link.getBoundingClientRect();
      return { left, top, bottom };
    }));
    expect(rows.length).toBeGreaterThan(1);
    for (const [index, row] of rows.slice(1).entries()) {
      expect(row.left).toBe(rows[0]!.left);
      expect(row.top).toBeGreaterThanOrEqual(rows[index]!.bottom);
    }
    const list = page.locator(".explore .carts");
    await list.evaluate((grid) => {
      const card = grid.querySelector("a")!;
      for (let index = 0; index < 30; index++) grid.append(card.cloneNode(true));
    });
    await page.evaluate(() => window.scrollTo(0, 700));
    await expect(categories).toBeInViewport({ ratio: 1 });
    const categoryBox = (await categories.boundingBox())!;
    await racing.scrollIntoViewIfNeeded();
    await expect(racing.getByText("Racing", { exact: true })).toBeInViewport({ ratio: 1 });
    expect((await categories.boundingBox())!.y).toBe(categoryBox.y);
    const tagBox = (await racing.boundingBox())!;
    expect(tagBox.y).toBeGreaterThanOrEqual(categoryBox.y + categoryBox.height);
    const listTop = (await list.boundingBox())!.y;
    await page.evaluate(() => window.scrollBy(0, 300));
    expect((await categories.boundingBox())!.y).toBe(categoryBox.y);
    expect((await racing.boundingBox())!.y).toBe(tagBox.y);
    expect((await list.boundingBox())!.y).toBeLessThan(listTop);
    await racing.click();
    await expect(page).toHaveURL(/genre=racing$/);
    await expect(racing).toHaveAttribute("aria-current", "page");
    await expect(categories.locator("[aria-current]")).toContainText("All categories");
    await expect(page.locator(".explore-count")).toHaveText("1 gizlet");
    await expect(page.locator(".explore-count")).toBeInViewport();
    await expect(list.getByRole("link")).toHaveAttribute("href", SNAIL);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("scrolling tags keeps the reset in place until a tag is chosen", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 768, height: 290 });
  await page.goto("/explore?q=rocket#catalog");
  await ready(page, "explore");
  const tags = page.getByRole("navigation", { name: "Tags" });
  const reset = tags.getByRole("link", { name: "All tags", exact: true });
  const list = tags.locator(".tag-scroll");
  await expect(page.locator(".explore-side").getByRole("heading")).toHaveCount(0);
  await expect(list).toHaveAttribute("data-overflow", "");
  await expect(list).toHaveCSS("scrollbar-width", "none");
  await list.hover();
  const resetTop = (await reset.boundingBox())!.y;
  await page.mouse.wheel(0, 250);
  await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(5);
  expect((await reset.boundingBox())!.y).toBe(resetTop);
  await expect(reset).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveURL(/q=rocket#catalog$/);
  // The edges fade, except while the keyboard's focus is in the list.
  await expect(list).not.toHaveCSS("mask-image", "none");
  await reset.focus();
  await page.keyboard.press("Tab");
  await expect(list).toHaveCSS("mask-image", "none");
  const racing = tags.getByRole("link", { name: "Racing", exact: true });
  await racing.press("Enter");
  await expect(racing).toHaveAttribute("aria-current", "page");
  await page.setViewportSize({ width: 1200, height: 690 });
  await expect(list).not.toHaveAttribute("data-overflow", "");
  await expect(list).toHaveCSS("mask-image", "none");
});

test("Explore's tags turn on a wheel in every category, never shown flat first, clicking as it turns", async ({ page, problems }) => {
  const notes = await countNotes(page);
  // Every frame: whether the tag list showed before it was a wheel.
  await page.addInitScript(() => {
    const w = window as unknown as { flat: number; turns: number[] };
    w.flat = 0;
    w.turns = [];
    const watch = () => {
      const list = document.querySelector(".tag-scroll");
      if (list && !list.hasAttribute("data-wheel") && Number(getComputedStyle(list).opacity) > 0) w.flat++;
      if (list?.hasAttribute("data-wheel")) w.turns.push(list.scrollTop);
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  });
  await page.goto("/explore");
  await ready(page, "explore");
  const categories = page.getByRole("navigation", { name: "Categories" });
  const tags = page.getByRole("navigation", { name: "Tags" });
  const list = tags.locator(".tag-scroll");
  const layer = list.locator(".tag-wheel");
  const racing = tags.getByRole("link", { name: "Racing", exact: true });
  for (const category of [/^Games/, /^All categories\b/]) {
    await expect(list).toHaveAttribute("data-wheel", "");
    await categories.getByRole("link", { name: category }).click();
    await ready(page, "explore");
  }
  await expect(list).toHaveAttribute("data-wheel", "");
  expect(await page.evaluate(() => (window as unknown as { flat: number }).flat)).toBe(0);

  // Sound needs a press first; then the wheel turns under a pointer held still, which ticks nothing itself.
  // From the first tag in the middle, so the turn passes the next tag whatever the tags are.
  await page.mouse.click(5, 300);
  await list.hover();
  await list.evaluate((node) => { node.scrollTop = 0; });
  await page.waitForTimeout(300);
  const layerBox = (await layer.boundingBox())!;
  const racingY = (await racing.boundingBox())!.y;
  const still = await notes();
  await page.mouse.wheel(0, 40);
  await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(30);
  await expect.poll(notes).toBeGreaterThan(still);
  expect((await layer.boundingBox())!.y).toBe(layerBox.y);
  expect((await racing.boundingBox())!.y).toBeLessThan(racingY);

  // A chosen tag turns to the middle of the wheel.
  await racing.click();
  await expect(page).toHaveURL(/genre=racing$/);
  await expect(racing).toHaveAttribute("aria-current", "page");
  const offset = () => page.evaluate(() => {
    const box = document.querySelector(".tag-scroll")!.getBoundingClientRect();
    const link = document.querySelector(".tag-wheel [aria-current]")!.getBoundingClientRect();
    return Math.abs(link.top + link.height / 2 - (box.top + box.height / 2));
  });
  await expect.poll(offset).toBeLessThan(1);
  await expect.poll(() => page.evaluate(() => {
    const recent = (window as unknown as { turns: number[] }).turns.slice(-6);
    return recent.length === 6 && recent.every((top) => top === recent[0]);
  })).toBe(true);

  // Pressing another tag turns the wheel to it through the turns between, rather than jumping there.
  const turned = await list.evaluate((node) => node.scrollTop);
  await page.evaluate(() => { (window as unknown as { turns: number[] }).turns = []; });
  const arcade = tags.getByRole("link", { name: "Arcade & retro", exact: true });
  // At the tag where it is drawn: a locator's click would scroll the list to it first.
  const arcadeBox = (await arcade.boundingBox())!;
  await page.mouse.move(arcadeBox.x + 20, arcadeBox.y + arcadeBox.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(150);
  expect(await list.evaluate((node) => node.scrollTop)).toBe(turned);
  await page.mouse.up();
  await expect(page).toHaveURL(/genre=arcade$/);
  await expect(arcade).toHaveAttribute("aria-current", "page");
  await expect.poll(offset).toBeLessThan(1);
  const settled = await list.evaluate((node) => node.scrollTop);
  expect(Math.abs(settled - turned)).toBeGreaterThan(10);
  const turns = await page.evaluate(() => (window as unknown as { turns: number[] }).turns);
  expect(turns.some((top) => top > Math.min(turned, settled) + 2 && top < Math.max(turned, settled) - 2)).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { flat: number }).flat)).toBe(0);
  expect(problems).toEqual([]);
});

test("a page opened directly arrives whole, without running a script", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL });
  const page = await context.newPage();
  const res = await page.goto(SNAIL);
  expect(res?.headers()["content-security-policy"]).toContain("script-src 'self'");
  await expect(page.locator("main")).toHaveAttribute("data-view", "gizlet");
  await expect(page.locator("main h1")).toHaveText("Rocket Snail");
  await expect(page.locator(".prose h3").first()).toBeVisible();
  await expect(page.locator(".gz-shots img")).toHaveCount(4);
  await context.close();
});

test("the browser renders a page exactly as the server did", async ({ page, problems }) => {
  for (const path of ["/", "/explore", SNAIL, "/blog/gizlet-os", "/install?status=voting", "/install/r36s", "/install/r36max2", "/github.com/fixture-org", "/fame", "/fame/bilibili", "/login"]) {
    await page.goto(path);
    const view = (await page.locator("main").getAttribute("data-view"))!;
    await ready(page, view);
    // The page as the server sent it (page scripts have since changed the live one), and the same
    // page's data rendered with the same view in the browser, as router.js does on a click.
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

test("links, forms and Back and Forward change pages in place", async ({ page }) => {
  await page.goto("/");
  await ready(page, "home");
  await markDocument(page);

  await page.click('header nav a[href="/explore"]');
  await ready(page, "explore");
  await expect(page).toHaveTitle("Explore · Gizlet");
  await expect(page.locator('header nav a[href="/explore"]')).toHaveAttribute("aria-current", "page");

  await page.click('.explore-side a:has-text("Games")');
  await expect(page).toHaveURL(/\/explore\?kind=app&category=game$/);

  await page.fill("#q", "rocket");
  await page.press("#q", "Enter");
  await expect(page).toHaveURL(/\/explore\?q=rocket&kind=app&category=game$/);
  await expect(page.locator("main a.cart")).toHaveCount(1);

  await page.click('header nav a[href="/blog"]');
  await ready(page, "blog");
  await page.click('header nav a[href="/install"]');
  await ready(page, "install");
  await page.click('nav.chips a:has-text("Developing")');
  await expect(page).toHaveURL(/\/install\?status=developing#handhelds$/);

  await page.goBack();
  await expect(page).toHaveURL(/\/install$/);
  await page.goBack();
  await ready(page, "blog");
  await page.goBack();
  await ready(page, "explore");
  await expect(page.locator("#q")).toHaveValue("rocket");
  await page.goForward();
  await ready(page, "blog");

  // The home page's box opens a repository from any way of writing it, through a redirect.
  await page.click('header nav a[href="/"]');
  await page.fill("#open-url", "https://github.com/Fixture-Org/rocket-snail/releases");
  await page.press("#open-url", "Enter");
  await expect(page).toHaveURL(new RegExp(`${SNAIL}$`));
  await expect(page.locator("main h1")).toHaveText("Rocket Snail");

  expect(await sameDocument(page)).toBe(true);
});

test("a page changed in place shows its gizlets' colours without asking for a stylesheet", async ({ page }) => {
  await page.goto("/blog");
  await ready(page, "blog");
  const styles: string[] = [];
  page.on("request", (r) => {
    if (/\/_theme\/|\/_patterns\.css/.test(r.url())) styles.push(r.url());
  });
  await page.goto("/blog");
  await ready(page, "blog");
  styles.length = 0;
  await page.click('header nav a[href="/explore"]');
  await ready(page, "explore");
  await page.fill("#q", "rocket");
  await page.press("#q", "Enter");
  await expect(page.locator("main a.cart")).toHaveCount(1);
  await page.click("main a.cart");
  await page.click("dialog.sheet a.sheet-open");
  await ready(page, "gizlet");
  const band = page.locator("section.gz-band");
  expect(await band.evaluate((el) => getComputedStyle(el).getPropertyValue("--g").trim())).toBe("#7b4dff");
  expect(await band.evaluate((el) => getComputedStyle(el).getPropertyValue("--pattern"))).toContain("pattern.png");
  expect(styles).toEqual([]);
});

test("home rotates each curated cartridge with its own screen, caption and link", async ({ page, problems }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route("**/_data/en/", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const cards = [1, 2, 3, 4].map((n) => ({ ...json.data.star, repo: `github.com/acme/hero-${n}`, name: `Pick ${n}`, names: {} }));
    json.data.star = cards[0];
    json.data.moreStars = cards.slice(1);
    await route.fulfill({ response, json });
  });
  await page.goto("/explore");
  await ready(page, "explore");
  await page.locator("header .brand").click();
  await ready(page, "home");
  const rig = page.locator(".stage .rig");
  await expect(rig.getByRole("button", { name: "Play slideshow" })).toBeVisible();
  for (const button of await rig.locator(".hero-pager button").all()) {
    await expect(button).toHaveCSS("padding", "0px");
    const box = (await button.boundingBox())!;
    expect(Math.round(box.width)).toBe(34);
    expect(Math.round(box.height)).toBe(34);
    const icon = button.locator(".ph-icon");
    if (await icon.count()) {
      const iconBox = (await icon.boundingBox())!;
      expect(Math.abs((iconBox.x + iconBox.width / 2) - (box.x + box.width / 2))).toBeLessThanOrEqual(1);
      expect(Math.abs((iconBox.y + iconBox.height / 2) - (box.y + box.height / 2))).toBeLessThanOrEqual(1);
    }
  }
  for (const n of [1, 2, 3, 4, 1]) {
    await expect(rig.locator(".now b")).toHaveText(`Pick ${n}`);
    await expect(rig.locator(".caption")).toHaveAttribute("href", `/github.com/acme/hero-${n}`);
    await expect(rig.locator(".rig-cart")).toHaveAttribute("href", `/github.com/acme/hero-${n}`);
    await expect(rig.locator("[data-position]")).toHaveText(`${n} / 4`);
    await rig.getByRole("button", { name: "Next pick" }).click();
  }
  await rig.getByRole("button", { name: "Previous pick" }).click();
  await expect(rig.locator(".caption")).toContainText("Pick 1");
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 60_000);
  await rig.getByRole("button", { name: "Play slideshow" }).click();
  await page.clock.fastForward(6200);
  await rig.getByRole("button", { name: "Next pick" }).click();
  await page.clock.fastForward(1100);
  await expect(rig.locator(".caption")).toContainText("Pick 2");
  await rig.getByRole("button", { name: "Previous pick" }).click();
  await page.clock.fastForward(6100);
  await expect(rig.locator(".caption")).toContainText("Pick 1");
  await page.clock.fastForward(1100);
  await expect(rig.locator(".caption")).toContainText("Pick 2");
  await rig.getByRole("button", { name: "Pause slideshow" }).click();
  await page.mouse.move(0, 0);
  await page.locator("#open-url").focus();
  await page.clock.fastForward(7100);
  await expect(rig.locator(".caption")).toContainText("Pick 2");
  await expect(rig.getByRole("button", { name: "Play slideshow" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("the home shelf keeps a single title and Fame line when switching collections", async ({ page, problems }) => {
  const { data: catalog } = await (await page.request.get("/_data/en/explore")).json();
  // The small local catalogue normally fits in one automatic list.
  await page.route("**/_data/en/", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    const g = json.data.sections.flatMap((s: { gizlets: { repo: string }[] }) => s.gizlets)
      .find((item: { repo: string }) => `/${item.repo}` === SNAIL);
    json.data.sections = [
      { id: "picks", title: "Staff picks", gizlets: [{ ...g, cover_url: null }] },
      { id: "new", gizlets: [g] },
      { id: "games", gizlets: [{ ...g, name: "Rocket Snail ".repeat(6), fame: 50 }] },
    ];
    await route.fulfill({ response, json });
  });
  await page.goto("/explore");
  await ready(page, "explore");
  await page.locator("header .brand").click();
  await ready(page, "home");
  const shelf = page.locator("#gizlets");
  const total = shelf.locator(".shelf-total");
  await expect(total).toHaveText(`${catalog.counts.all} total`);
  await expect(shelf.locator(".shelf-picks img")).toHaveAttribute("src", /icon\.webp$/);
  await expect(shelf.locator(".cart-category, .cart-platform, .cart-version, .repo")).toHaveCount(0);
  await shelf.getByRole("tab", { selected: true }).press("ArrowRight");
  const panel = shelf.getByRole("tabpanel", { name: "Games" });
  const cart = panel.locator("a.cart");
  await expect(cart.locator("img")).toHaveAttribute("src", /cover\.webp$/);
  await expect(cart.locator(".fame")).toHaveText("50");
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(total).toHaveText(`${catalog.counts.all} total`);
    const counter = (await total.boundingBox())!;
    const tabs = (await shelf.getByRole("tablist").boundingBox())!;
    expect(counter.x).toBeGreaterThanOrEqual(tabs.x + tabs.width);
    expect(counter.x + counter.width).toBeLessThan(width);
    const name = cart.locator(".name");
    await expect(name).toHaveCSS("text-overflow", "ellipsis");
    await expect(name).toHaveCSS("white-space", "nowrap");
    expect(await name.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await expect(cart.locator(".fame")).toHaveCSS("font-size", width === 320 ? "15px" : "18px");
    const title = (await name.boundingBox())!;
    const fame = (await cart.locator(".fame").boundingBox())!;
    expect(title.x + title.width).toBeLessThan(fame.x);
    expect(Math.abs(title.y + title.height / 2 - fame.y - fame.height / 2)).toBeLessThan(1);
    expect(fame.x + fame.width).toBeLessThan(width);
  }
  await cart.click();
  await expect(page.locator("dialog.sheet[open] #sheet-title")).toHaveText("Rocket Snail");
  await page.goBack();
  await expect(cart).toBeFocused();
  expect(problems).toEqual([]);
});

test("a gizlet opens in a sheet over Explore, and Back closes it", async ({ page }) => {
  let loads = 0;
  await page.context().route("https://fixture-org.github.io/rocket-snail/", route => {
    loads++;
    return route.fulfill({ contentType: "text/html", body: "<button>Start race</button>" });
  });
  await page.goto("/explore?q=rocket");
  await ready(page, "explore");
  await markDocument(page);
  const badge = page.locator("main a.cart .label").getByRole("img", { name: "Play online" });
  await expect(badge).toBeVisible();
  await expect(badge).toHaveText("");
  await page.click("main a.cart");
  await expect(page).toHaveURL(new RegExp(`${SNAIL}$`));
  await expect(page.locator("dialog.sheet[open] #sheet-title")).toHaveText("Rocket Snail");
  await expect(page.locator("dialog.sheet iframe")).toHaveCount(0);
  expect(loads).toBe(0);
  const opened = page.context().waitForEvent("page");
  await page.locator("dialog.sheet a[data-player-window]").click();
  const player = await opened;
  await expect(player.getByRole("button", { name: "Start race" })).toBeVisible();
  expect(await player.evaluate(() => window.opener)).toBeNull();
  expect(await player.evaluate(() => [innerWidth, innerHeight])).toEqual([560, 700]);
  await player.close();
  await expect(page.locator("dialog.sheet[open] #sheet-title")).toHaveText("Rocket Snail");
  await expect(page.locator("main")).toHaveAttribute("data-view", "explore");
  await page.goBack();
  await expect(page.locator("dialog.sheet[open]")).toHaveCount(0);
  await expect(page).toHaveURL(/\/explore\?q=rocket$/);
  // From the sheet to the whole page, which takes the sheet's place in history.
  await page.click("main a.cart");
  await page.click("dialog.sheet a.sheet-open");
  await ready(page, "gizlet");
  await expect(page.locator("dialog.sheet")).toHaveCount(0);
  await page.goBack();
  await ready(page, "explore");
  expect(await sameDocument(page)).toBe(true);
});

test("pointing at a cartridge asks for its sheet's data, so the sheet opens without asking again", async ({ page }) => {
  await page.goto("/explore?q=rocket");
  await ready(page, "explore");
  const asked: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/_data/")) asked.push(new URL(r.url()).pathname + new URL(r.url()).search);
  });
  const answered = page.waitForResponse((r) => r.url().endsWith(`${SNAIL}?view=sheet`));
  await page.hover("main a.cart");
  await answered;
  const sheet = `/_data/en${SNAIL}?view=sheet`;
  expect(asked.filter((a) => a === sheet)).toHaveLength(1);
  await page.click("main a.cart");
  await expect(page.locator("dialog.sheet[open] #sheet-title")).toHaveText("Rocket Snail");
  expect(asked.filter((a) => a === sheet)).toHaveLength(1);
  // Opened again, it asks again, so it shows what was done in it the first time.
  await page.goBack();
  await expect(page.locator("dialog.sheet[open]")).toHaveCount(0);
  await page.click("main a.cart");
  await expect(page.locator("dialog.sheet[open] #sheet-title")).toHaveText("Rocket Snail");
  expect(asked.filter((a) => a === sheet)).toHaveLength(2);
});

test("a link pressed while its page's data is on its way waits for that answer, not another", async ({ page }) => {
  await page.goto(SNAIL);
  await ready(page, "gizlet");
  await markDocument(page);
  const asked: string[] = [];
  await page.route("**/_data/**", async (route) => {
    asked.push(new URL(route.request().url()).pathname);
    await new Promise((r) => setTimeout(r, 1000));
    await route.continue();
  });
  await page.hover("main a.dev-head");
  await expect.poll(() => asked.length).toBe(1);
  await page.click("main a.dev-head");
  await ready(page, "developer");
  expect(asked).toEqual(["/_data/en/github.com/fixture-org"]);
  expect(await sameDocument(page)).toBe(true);
});

test("signing in while the account page's data is on its way asks for it again, as the one signed in", async ({ page, playwright, baseURL }) => {
  // Someone with an account, signed up elsewhere: this page is signed out.
  const api = await playwright.request.newContext({ baseURL });
  const email = `e2e-${Date.now()}@example.com`;
  const signUp = await api.post("/api/v1/auth/sign-up/email", { headers: { origin: baseURL! }, data: { email, password: "an e2e password", name: "E2E", callbackURL: "/account" } });
  expect(signUp.ok()).toBe(true);
  const mail = (await (await api.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json()) as { link: string };
  await api.get(mail.link);
  await api.dispose();

  await page.goto("/login");
  await ready(page, "login");
  // Pointing at the account link asks for its page as the one signed out; the answer is slow.
  let first = true;
  await page.route("**/_data/*/account", async (route) => {
    if (!first) return route.continue();
    first = false;
    const response = await route.fetch();
    await new Promise((r) => setTimeout(r, 2000));
    await route.fulfill({ response });
  });
  const asked = page.waitForRequest((r) => r.url().endsWith("/account") && r.url().includes("/_data/"));
  await page.hover("header a.login");
  await asked;
  await page.fill('#signin input[name="email"]', email);
  await page.fill('#signin input[name="password"]', "an e2e password");
  await page.click('#signin button[type="submit"]');
  await ready(page, "account");
  await expect(page.locator("#acct-email")).toHaveText(email);
  await page.waitForTimeout(2500);
  await expect(page.locator("main")).toHaveAttribute("data-view", "account");
});

const siteLanguages = ["zh-CN", "zh-TW", "en", "ja"];

async function resizeLayout(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.evaluate(() => document.fonts.ready);
}

test("layout: the Flash search and filters fit the list and the guide title fits its column", async ({ page, problems }) => {
  for (const lang of siteLanguages) {
    await page.goto(`/install?lang=${lang}`);
    await ready(page, "install");
    for (const width of [320, 375, 768, 1440]) {
      await resizeLayout(page, width);
      const row = await page.locator(".table-tools").evaluate((tools) => {
        const search = tools.querySelector(".search")!.getBoundingClientRect();
        const filters = tools.querySelector(".chips")!.getBoundingClientRect();
        const list = document.querySelector(".hh-list-card")!.getBoundingClientRect();
        return {
          fits: search.left >= list.left - 1 && search.right <= list.right + 1,
          gap: filters.top >= search.bottom ? filters.top - search.bottom : null,
          bottom: list.top - Math.max(filters.bottom, search.bottom),
        };
      });
      expect(row.fits, `${lang} search at ${width}px`).toBe(true);
      if (row.gap !== null) expect(row.gap).toBe(14);
      expect(row.bottom).toBe(18);
    }
    // Open the RK3326 cartridge and click R36MAX2 directly into its guide (at desktop width 1440px).
    await page.locator('[data-toggle-deck="rk3326"]').click();
    await page.locator('.fan-drawer:not([hidden]) a.m-card[data-card-key="r36max2"]').click();
    await ready(page, "handheld");
    for (const width of [320, 375, 768, 1000, 1001, 1440, 1600]) {
      await resizeLayout(page, width);
      const title = await page.locator(".device-hero h1").evaluate((el) => {
        const text = document.createRange();
        text.selectNodeContents(el);
        return { lines: text.getClientRects().length, fits: text.getBoundingClientRect().right <= el.getBoundingClientRect().right + 1 };
      });
      expect(title, `R36MAX2 in ${lang} at ${width}px`).toEqual({ lines: 1, fits: true });
    }
  }
});

test("layout: the DMCA contact card separates its actions and reserves room for the copied label", async ({ page, problems }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text: string) => {
      if (text !== "dmca@gizlet.io") throw new Error("Wrong contact address");
    } } });
  });
  for (const lang of siteLanguages) {
    await page.goto(`/dmca?lang=${lang}`);
    await ready(page, "dmca");
    const card = page.locator("#copyright-contact");
    await expect(card.locator("li")).toHaveCount(3);
    await expect(card.locator("strong")).toContainText("72");
    const mail = card.locator('a[href="mailto:dmca@gizlet.io"]'), copy = card.locator(".copy-btn");
    await expect(mail).toHaveText("dmca@gizlet.io");
    expect(await mail.locator(".ph-icon").evaluate((icon) => getComputedStyle(icon, "::before").content)).not.toBe("none");
    for (const width of [320, 375, 768, 1440]) {
      await resizeLayout(page, width);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${lang} at ${width}px`).toBe(true);
      const distances = await card.evaluate((el) => {
        const card = el.getBoundingClientRect(), title = el.querySelector("h2")!.getBoundingClientRect();
        const text = el.querySelector("p")!.getBoundingClientRect(), row = el.querySelector(".btns")!.getBoundingClientRect();
        const deadline = el.querySelector(":scope > p:last-of-type")!.getBoundingClientRect();
        const next = document.querySelectorAll("main h2")[1]!.getBoundingClientRect();
        const end = document.querySelector(".prose > p:last-child")!.getBoundingClientRect();
        return [card.top - document.querySelector(".band")!.getBoundingClientRect().bottom, title.top - card.top - 1,
          text.top - title.bottom, row.top - deadline.bottom, card.bottom - row.bottom - 1, next.top - card.bottom,
          document.querySelector("footer")!.getBoundingClientRect().top - end.bottom];
      });
      const pad = width <= 720 ? 22 : 26;
      expect(distances, `${lang} at ${width}px`).toEqual([40, pad, 16, 16, pad, 30, 72]);
    }
    await resizeLayout(page, lang === "ja" ? 375 : 340);
    await mail.focus();
    await page.keyboard.press("Tab");
    await expect(copy).toBeFocused();
    const positions = () => copy.evaluate((el) => [el.offsetLeft, el.offsetTop, el.offsetHeight, document.querySelectorAll("main h2")[1]!.offsetTop]);
    const before = await positions(), label = await copy.innerText();
    expect(before[2]).toBeGreaterThanOrEqual(44);
    await page.keyboard.press("Enter");
    await expect(copy).toHaveText((await copy.getAttribute("data-done"))!);
    expect(await positions()).toEqual(before);
    await expect(copy).toHaveText(label);
    expect(await positions()).toEqual(before);
  }
});

test("layout: narrow pages use one footer gap and the controller checkbox stays beside its label", async ({ page, problems }) => {
  for (const [path, end] of [["/login", ".narrow .btns"], ["/login?deleted=1", "#message"], ["/controllers?lang=en", ".ctl-actions"], ["/controllers?lang=ja", ".ctl-actions"]]) {
    await page.goto(path);
    await ready(page, path.startsWith("/login") ? "login" : "controllers");
    await resizeLayout(page, 320);
    const gap = await page.locator(end).evaluate((el) => document.querySelector("footer")!.getBoundingClientRect().top - el.getBoundingClientRect().bottom);
    expect(gap, path).toBe(72);
    if (path.startsWith("/controllers")) {
      const label = page.locator("label:has(#ctl-swap)");
      const offset = await label.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el.lastChild!);
        return range.getBoundingClientRect().top - el.querySelector("input")!.getBoundingClientRect().top;
      });
      expect(Math.abs(offset)).toBeLessThan(10);
      await label.click();
      await expect(page.locator("#ctl-swap")).toBeChecked();
      await label.click();
    }
  }
});

test("layout: the detail banner keeps its own insets on one and two columns", async ({ page, problems }) => {
  await page.goto(SNAIL);
  await ready(page, "gizlet");
  for (const width of [375, 1440]) {
    await resizeLayout(page, width);
    const hero = page.locator(".gz-hero");
    await expect(hero).toHaveCSS("padding-top", "36px");
    await expect(hero).toHaveCSS("padding-bottom", "72px");
  }
  await page.locator('footer a[href="/dmca"]').click();
  await ready(page, "dmca");
  await expect(page.locator(".acct-card .ph-envelope-simple")).toBeVisible();
});

test("the Flash tab opens a handheld's guide, one step at a time", async ({ page, problems }) => {
  await page.goto("/install?lang=zh-CN");
  await ready(page, "install");
  await expect(page.locator("header nav a")).toHaveText(["首页", "Gizlets", "刷机", "创作", "Blog"]);
  await expect(page.locator(".flow-steps [aria-current=step] b")).toHaveText("选择掌机");
  // Four game-cartridge-styled OS series decks, collapsed until clicked, with no raw image download links.
  await expect(page.locator("#choose .deck-cart")).toHaveCount(4);
  await expect(page.locator('#choose a[href$=".img.gz"]')).toHaveCount(0);
  await expect(page.locator('.fan-drawer:not([hidden])')).toHaveCount(0);
  await page.locator('[data-toggle-deck="rk3326"]').click();
  await expect(page.locator('#fan-panel-rk3326')).toBeVisible();
  await expect(page.locator('#fan-panel-rk3326 .m-card')).toHaveCount(8);
  // First card (R36S / R36S V30) is previewed by default; clicking its guide CTA opens /install/r36s.
  await page.locator('#fan-panel-rk3326 [data-dock-guide]').click();
  await ready(page, "handheld");

  // One step shows, the one the address names; its links and the step bar move between them.
  const shown = page.locator(".flow-step:visible");
  const current = page.locator(".flow-steps a[aria-current=step]");
  await expect(shown).toHaveCount(1);
  await expect(shown).toHaveAttribute("id", "step-1");
  await expect(shown.locator(".fits")).toContainText(["NV3051D", "Panel 0（ST7703）", "克隆主板 R36S V12（8 GB eMMC）、V20"]);
  await expect(shown.locator(".unfit")).toHaveCount(0);
  for (const n of [2, 3, 4]) {
    await shown.locator(".flow-nav a.btn").click();
    await expect(page).toHaveURL(new RegExp(`/install/r36s#step-${n}$`));
    await expect(shown).toHaveAttribute("id", `step-${n}`);
    await expect(current).toHaveAttribute("href", `#step-${n}`);
    await expect(page.locator(".flow-steps a.done")).toHaveCount(n - 1);
  }
  await expect(shown.locator("a[href='/explore']")).toBeVisible();
  // Back returns to the step before.
  await page.goBack();
  await expect(shown).toHaveAttribute("id", "step-3");
  await expect(shown.locator(".image-pick")).toContainText("R36MAX2");
  await page.click(".flow-steps a[href='#step-2']");
  await expect(shown).toHaveAttribute("id", "step-2");
  for (const download of ["/assets/macos/download/arm64", "/assets/macos/download/x86_64", "/assets/windows/latest/x64"]) {
    await expect(shown.locator(`.platforms a[href="${download}"]`)).toBeVisible();
  }

  // The old address of the flashing section opens step 3, with this handheld's own image notes.
  await page.goto("/install/r36max2?lang=zh-CN#flash");
  await ready(page, "handheld");
  await expect(shown).toHaveAttribute("id", "step-3");
  await expect(shown.locator(".image-pick")).toContainText("R36S");
  await expect(current).toHaveAttribute("href", "#step-3");

  // The desktop downloads alone are still at the end of the Flash tab.
  await page.goto("/install#desktop");
  await ready(page, "install");
  await expect(page.locator("#desktop")).toBeInViewport();
  for (const download of ["/assets/macos/download/arm64", "/assets/macos/download/x86_64", "/assets/windows/latest/x64"]) {
    await expect(page.locator(`.platforms a[href="${download}"]`)).toBeVisible();
  }
  expect(problems).toEqual([]);
});

test("the Flash cartridge decks fan out responsively, open guides on click, and jump from search", async ({ page, problems }) => {
  await page.goto("/install?lang=zh-CN");
  await ready(page, "install");

  // Miniature handheld thumbnails keep their assigned body-* shell colors rather than falling back to dark smoke.
  const thumbColors = await page.evaluate(() => ({
    coral: getComputedStyle(document.querySelector(".hh.body-coral")!).getPropertyValue("--body").trim(),
    sky: getComputedStyle(document.querySelector(".hh.body-sky")!).getPropertyValue("--body").trim(),
    sun: getComputedStyle(document.querySelector(".hh.body-sun")!).getPropertyValue("--body").trim(),
    ivory: getComputedStyle(document.querySelector(".hh.body-ivory")!).getPropertyValue("--body").trim(),
  }));
  expect(thumbColors.coral).toBe("#ff7a63");
  expect(thumbColors.sky).not.toBe("#3a3d45");
  expect(thumbColors.sun).not.toBe("#3a3d45");
  expect(thumbColors.ivory).toBe("#e4e1d8");

  // Raw .img.gz links stay off the /install cartridges and dock; users enter the 4-step guide first.
  await expect(page.locator('#choose a[href$=".img.gz"]')).toHaveCount(0);

  // Open the H700 cartridge: two-tier fan shows all 11 models, and desktop hover updates the preview dock
  // and keeps it when moving from the card layer to the dock's guide CTA.
  await page.locator('button.deck-cart[data-deck="h700"]').click();
  const drawer = page.locator('#fan-panel-h700');
  await expect(drawer).toBeVisible();
  await expect(drawer.locator(".m-card")).toHaveCount(11);
  await expect(drawer.locator("[data-dock-dl]")).toHaveCount(0);
  await drawer.locator('.m-card[data-card-key="rg-35xx-pro"]').hover();
  await expect(drawer.locator('[data-dock-name]')).toHaveText("RG35XX Pro");
  await expect(drawer.locator('[data-dock-guide]')).toHaveAttribute("href", "/install/rg-35xx-pro");
  // Moving pointer out of the card layer to the dock CTA preserves RG35XX Pro and navigates there.
  await drawer.locator('[data-dock-guide]').hover();
  await expect(drawer.locator('[data-dock-name]')).toHaveText("RG35XX Pro");
  await drawer.locator('[data-dock-guide]').click();
  await ready(page, "handheld");
  await expect(page).toHaveURL(/\/install\/rg-35xx-pro/);
  await page.goto("/install?lang=zh-CN");
  await ready(page, "install");
  await page.locator('button.deck-cart[data-deck="h700"]').click();
  await expect(drawer).toBeVisible();

  // Responsive widths: desktop fan, tablet rail, and mobile in-place drawer without horizontal overflow.
  for (const width of [1280, 740, 375]) {
    await resizeLayout(page, width);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(1);
  }
  await expect(page.locator('#choose')).toHaveAttribute("data-mode", "mobile");
  await expect(page.locator('[data-mobile-host="h700"] #fan-panel-h700')).toBeVisible();
  const arrowBox = await drawer.locator(".rail-arrow").first().boundingBox();
  expect(arrowBox && Math.round(arrowBox.width)).toBe(28);
  expect(arrowBox && Math.round(arrowBox.height)).toBe(28);
  // On touch/mobile widths, first tap on an unselected model previews it in the dock without leaving /install.
  await drawer.locator('.m-card[data-card-key="rg-35xx-pro"]').click();
  await expect(page).toHaveURL(/\/install/);
  await expect(drawer.locator('[data-dock-name]')).toHaveText("RG35XX Pro");

  // On desktop, clicking a fanned model card navigates straight into its 4-step guide (where manual .img.gz downloads live in step 3).
  await resizeLayout(page, 1280);
  await drawer.locator('.m-card[data-card-key="rg-35xx-pro"]').click();
  await ready(page, "handheld");
  await expect(page).toHaveURL(/\/install\/rg-35xx-pro/);
  await page.goto("/install/rg-35xx-pro?lang=zh-CN#step-3");
  await ready(page, "handheld");
  await page.locator("details.manual summary").click();
  await expect(page.locator('details.manual a[href$="gizlet-os-h700.img.gz"]')).toBeVisible();
  await expect(page.locator('details.manual a[href$="gizlet-os-h700-lpddr3.img.gz"]')).toBeVisible();

  // Searching supported models below surfaces jump chips (fan jump for multi-model, direct link for single-model).
  await page.goto("/install?lang=zh-CN");
  await ready(page, "install");
  await page.fill("#device-q", "35xx pro");
  const fanHit = page.locator('#supported-hit button.hit-chip', { hasText: "RG35XX Pro" });
  await expect(fanHit).toBeVisible();
  await fanHit.click();
  await expect(page.locator('#fan-panel-h700')).toBeVisible();
  await expect(page.locator('#fan-panel-h700 [data-dock-name]')).toHaveText("RG35XX Pro");

  await page.fill("#device-q", "353v");
  const rk3566Hit = page.locator('#supported-hit button.hit-chip', { hasText: "RG353V" }).first();
  await expect(rk3566Hit).toBeVisible();
  await rk3566Hit.click();
  await expect(page.locator('#fan-panel-rk3566')).toBeVisible();
  await expect(page.locator('#fan-panel-rk3566 .m-card')).toHaveCount(5);
  await expect(page.locator('#fan-panel-rk3566 [data-dock-name]')).toHaveText("RG353V");

  await page.fill("#device-q", "Brick Pro");
  const directHit = page.locator('#supported-hit a.hit-chip', { hasText: "TRIMUI Brick Pro" });
  await expect(directHit).toHaveAttribute("href", "/install/trimui-brick-pro");
  await page.locator('a.deck-cart[data-deck="a133"]').click();
  await ready(page, "handheld");
  await expect(page).toHaveURL(/\/install\/trimui-brick-pro/);
  expect(problems).toEqual([]);
});

test("Flash renders its final cartridge layout before install-fan.js loads and keeps a compact no-JS fallback", async ({ page, browser, baseURL, problems }) => {
  const snapshot = async (target: Page) => {
    await target.evaluate(() => document.fonts.ready);
    return target.evaluate(() => ({
      chooseHeight: document.querySelector("#choose")!.getBoundingClientRect().height,
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      visibleDrawers: [...document.querySelectorAll<HTMLElement>(".fan-drawer")].filter((el) => getComputedStyle(el).display !== "none").length,
      carts: [...document.querySelectorAll<HTMLElement>("#choose .deck-cart")].map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }),
    }));
  };
  const expectNoShift = (
    before: Awaited<ReturnType<typeof snapshot>>,
    after: Awaited<ReturnType<typeof snapshot>>,
    label: string,
  ) => {
    expect(Math.abs(after.chooseHeight - before.chooseHeight), `${label} #choose height shift`).toBeLessThanOrEqual(1);
    expect(after.carts).toHaveLength(before.carts.length);
    for (let i = 0; i < before.carts.length; i++) {
      for (const k of ["x", "y", "width", "height"] as const) {
        expect(Math.abs(after.carts[i]![k] - before.carts[i]![k]), `${label} cart[${i}].${k}`).toBeLessThanOrEqual(1);
      }
    }
  };

  // Direct load at desktop, rail, and mobile widths while install-fan.js is still in flight.
  for (const { width, expectedCols, maxCartWidth } of [
    { width: 1280, expectedCols: 4, maxCartWidth: 261 },
    { width: 740, expectedCols: 2, maxCartWidth: 360 },
    { width: 375, expectedCols: 1, maxCartWidth: 350 },
  ]) {
    let releaseFan!: () => void;
    const fanGate = new Promise<void>((resolve) => { releaseFan = resolve; });
    let fanRequested!: () => void;
    const sawFan = new Promise<void>((resolve) => { fanRequested = resolve; });
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/app/behaviors/install-fan.js", async (route) => {
      fanRequested();
      await fanGate;
      await route.continue();
    });
    try {
      await page.goto("/install?lang=zh-CN", { waitUntil: "domcontentloaded" });
      await sawFan;
      await expect(page.locator("#choose")).not.toHaveClass(/fan-enhanced/);
      const before = await snapshot(page);
      expect(before.visibleDrawers, `${width}px drawers before mount`).toBe(0);
      expect(before.overflow, `${width}px overflow before mount`).toBeLessThanOrEqual(1);
      const firstRow = before.carts.filter((c) => Math.abs(c.y - before.carts[0]!.y) <= 1).length;
      expect(firstRow, `${width}px columns before mount`).toBe(expectedCols);
      for (const cart of before.carts) {
        expect(cart.width, `${width}px cart width before mount`).toBeLessThanOrEqual(maxCartWidth);
        expect(cart.height, `${width}px cart height before mount`).toBeLessThan(width < 580 ? 180 : 400);
      }
      releaseFan();
      await ready(page, "install");
      await expect(page.locator("#choose")).toHaveClass(/fan-enhanced/);
      const after = await snapshot(page);
      expectNoShift(before, after, `direct ${width}px`);
    } finally {
      releaseFan();
      await page.unroute("**/app/behaviors/install-fan.js");
    }
  }

  // Parallel behavior fetch + SPA navigation from / to /install while install-fan.js is still in flight.
  const spaContext = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
  let releaseDevices!: () => void;
  let releaseSpaFan!: () => void;
  try {
    const spaPage = await spaContext.newPage();
    const devicesGate = new Promise<void>((resolve) => { releaseDevices = resolve; });
    const fanGate = new Promise<void>((resolve) => { releaseSpaFan = resolve; });
    let sawDevices!: () => void;
    let sawSpaFan!: () => void;
    const devicesRequested = new Promise<void>((resolve) => { sawDevices = resolve; });
    const spaFanRequested = new Promise<void>((resolve) => { sawSpaFan = resolve; });
    await spaPage.route("**/app/behaviors/devices.js", async (route) => {
      sawDevices();
      await devicesGate;
      await route.continue();
    });
    await spaPage.route("**/app/behaviors/install-fan.js", async (route) => {
      sawSpaFan();
      await fanGate;
      await route.continue();
    });
    await spaPage.goto("/?lang=zh-CN");
    await ready(spaPage, "home");
    await spaPage.click('header nav a[href="/install"]');
    await expect(spaPage.locator("main")).toHaveAttribute("data-view", "install");
    // Both behaviors must start fetching before devices.js resolves.
    await Promise.all([devicesRequested, spaFanRequested]);
    await expect(spaPage.locator("#choose")).not.toHaveClass(/fan-enhanced/);
    const before = await snapshot(spaPage);
    expect(before.visibleDrawers).toBe(0);
    expect(before.carts.every((c) => c.width <= 261 && Math.abs(c.y - before.carts[0]!.y) <= 1)).toBe(true);
    releaseDevices();
    releaseSpaFan();
    await ready(spaPage, "install");
    expectNoShift(before, await snapshot(spaPage), "spa 1280px");
  } finally {
    releaseDevices?.();
    releaseSpaFan?.();
    await spaContext.close();
  }

  // If install-fan.js or router.js fails to load in a scripted browser, reveal the static drawer fallback.
  for (const blocked of ["**/app/behaviors/install-fan.js", "**/app/router.js"]) {
    const failedCtx = await browser.newContext({ baseURL, viewport: { width: 1280, height: 900 }, serviceWorkers: "block" });
    try {
      const failedPage = await failedCtx.newPage();
      await failedPage.route(blocked, (route) => route.abort());
      await failedPage.goto("/install?lang=zh-CN");
      await expect(failedPage.locator("#choose")).toHaveClass(/fan-failed/);
      const state = await snapshot(failedPage);
      expect(state.visibleDrawers, `blocked ${blocked} visible drawers`).toBe(3);
      expect(state.overflow, `blocked ${blocked} overflow`).toBeLessThanOrEqual(1);
      for (const cart of state.carts) {
        expect(cart.width, `blocked ${blocked} cart width`).toBeLessThanOrEqual(261);
        expect(cart.height, `blocked ${blocked} cart height`).toBeLessThan(400);
      }
      await expect(failedPage.locator('#fan-panel-rk3326 a.m-card[href="/install/r36s"]').first()).toBeVisible();
    } finally {
      await failedCtx.close();
    }
  }

  // With scripting disabled, all drawers stay readable while desktop cartridges remain cartridge-sized.
  const noJs = await browser.newContext({ baseURL, javaScriptEnabled: false });
  try {
    const noJsPage = await noJs.newPage();
    for (const { width, maxCartWidth } of [{ width: 1280, maxCartWidth: 261 }, { width: 375, maxCartWidth: 350 }]) {
      await noJsPage.setViewportSize({ width, height: 900 });
      await noJsPage.goto("/install?lang=zh-CN");
      const state = await snapshot(noJsPage);
      expect(state.visibleDrawers, `no-js ${width}px visible drawers`).toBe(3);
      expect(state.overflow, `no-js ${width}px overflow`).toBeLessThanOrEqual(1);
      for (const cart of state.carts) {
        expect(cart.width, `no-js ${width}px cart width`).toBeLessThanOrEqual(maxCartWidth);
        expect(cart.height, `no-js ${width}px cart height`).toBeLessThan(width < 580 ? 180 : 400);
      }
      await expect(noJsPage.locator('#fan-panel-rk3326 a.m-card[href="/install/r36s"]').first()).toBeVisible();
    }
  } finally {
    await noJs.close();
  }
  expect(problems).toEqual([]);
});

test("the Create tab puts the sentence first, then four steps, and opens the help a link names", async ({ page, problems }) => {
  await page.goto("/install?lang=zh-CN");
  await ready(page, "install");
  await page.click("header nav a[href='/create']");
  await ready(page, "create");
  await expect(page.locator("header nav a[aria-current=page]")).toHaveText("创作");
  // The sentence to paste, word for word as the one-sentence post has it, with its Copy button.
  await expect(page.locator(".create-prompt pre")).toContainText("https://gizlet.io/blog/skill-for-agents");
  await expect(page.locator(".create-prompt .copy-btn")).toBeVisible();
  await expect(page.locator(".create-steps > li")).toHaveCount(4);
  await expect(page.locator(".create-steps > li").nth(2)).toContainText("允许发布");
  // The help is folded until a link names it.
  const account = page.locator("details#account");
  await expect(account).not.toHaveAttribute("open");
  await page.goto("/create?lang=zh-CN#account");
  await ready(page, "create");
  await expect(account).toHaveAttribute("open", "");
  await expect(account.locator("a[href='/login']")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(problems).toEqual([]);
});

test("the language changes in place", async ({ page }) => {
  await page.goto("/install");
  await ready(page, "install");
  await markDocument(page);
  await page.click("details.langs summary");
  // Pointing at a language does not choose it: its page is not fetched ahead.
  await page.hover('a[hreflang="zh-TW"]');
  await page.waitForTimeout(400);
  expect((await page.context().cookies()).find((c) => c.name === "lang")).toBeUndefined();
  await page.click('a[hreflang="ja"]');
  await expect(page.locator("html")).toHaveAttribute("lang", "ja");
  await expect(page.locator("main h1")).toHaveText("Gizlet OS の書き込み");
  await expect(page.locator('header nav a[href="/explore"]')).toHaveText("Gizlets");
  await page.click('header nav a[href="/explore"]');
  await expect(page).toHaveTitle("探す · Gizlet");
  // Chosen once, the language stays: the cookie the server set.
  expect((await page.context().cookies()).find((c) => c.name === "lang")?.value).toBe("ja");
  await page.click("details.langs summary");
  await page.click('a[hreflang="en"]');
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  expect(await sameDocument(page)).toBe(true);
});

test("what is typed into the sign-in form never goes into an address, even before its script runs", async ({ page }) => {
  await page.goto("/");
  await ready(page, "home");
  // The sign-in page's script is slow to arrive; the form is on screen before it.
  await page.route("**/behaviors/login.js", async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  const asked: string[] = [];
  page.on("request", (r) => asked.push(r.url()));
  await page.click("header a.login");
  // The page is on screen; its script is not yet.
  await expect(page.locator('main[data-view="login"]')).toHaveCount(1);
  await expect(page.locator("main[data-ready]")).toHaveCount(0);
  await page.fill('#signin input[name="email"]', "someone@example.com");
  await page.fill('#signin input[name="password"]', "a secret password");
  await page.press('#signin input[name="password"]', "Enter");
  await page.waitForTimeout(500);
  expect(page.url()).not.toContain("secret");
  expect(asked.filter((u) => u.includes("secret"))).toEqual([]);
  await expect(page.locator("main")).toHaveAttribute("data-view", "login");
});

test("a sign-in form sent before the router starts stays on its page", async ({ page }) => {
  await page.route("**/router.js", async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST" && !r.url().includes("/api/")) posts.push(r.url());
  });
  await page.goto("/login");
  await page.fill('#signin input[name="email"]', "someone@example.com");
  await page.fill('#signin input[name="password"]', "a secret password");
  await page.press('#signin input[name="password"]', "Enter");
  await page.waitForTimeout(500);
  expect(posts).toEqual([]);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('#signin input[name="email"]')).toHaveValue("someone@example.com");
  // Once the router and the page's script are attached, the form works.
  await ready(page, "login");
});

const holdRouter = (page: Page) =>
  page.route("**/router.js", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });

test("a link pressed before the router starts changes the page in place", async ({ page }) => {
  await holdRouter(page);
  await page.goto("/");
  await markDocument(page);
  await page.click('header nav a[href="/explore"]');
  await ready(page, "explore");
  await expect(page).toHaveURL(/\/explore$/);
  expect(await sameDocument(page)).toBe(true);
});

test("a search sent before the router starts changes the page in place", async ({ page }) => {
  await holdRouter(page);
  await page.goto("/explore");
  await markDocument(page);
  await page.fill("#q", "rocket");
  await page.press("#q", "Enter");
  await expect(page).toHaveURL(/\/explore\?q=rocket$/);
  await ready(page, "explore");
  await expect(page.locator("main a.cart")).toHaveCount(1);
  expect(await sameDocument(page)).toBe(true);
});

test("if the router cannot load, links work the ordinary way and the sign-in form is never posted", async ({ page }) => {
  await page.route("**/router.js", (route) => route.abort());
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") posts.push(r.url());
  });
  await page.goto("/login");
  await page.waitForTimeout(500);
  await page.fill('#signin input[name="email"]', "someone@example.com");
  await page.fill('#signin input[name="password"]', "a secret password");
  await page.press('#signin input[name="password"]', "Enter");
  await page.waitForTimeout(500);
  expect(posts).toEqual([]);
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('#signin input[name="email"]')).toHaveValue("someone@example.com");

  await page.click('header nav a[href="/explore"]');
  await expect(page).toHaveURL(/\/explore$/);
  await expect(page.locator('main[data-view="explore"]')).toHaveCount(1);
});

test("a slow page keeps the current one on screen, under a progress bar", async ({ page }) => {
  await page.goto(SNAIL);
  await ready(page, "gizlet");
  await markDocument(page);
  await page.route("**/_data/**", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  // A page nothing has asked for yet (the header's pages are fetched while the first page is idle).
  await page.click("main a.dev-head");
  await expect(page.locator(".nav-progress.on")).toBeVisible();
  await expect(page.locator("main h1")).toHaveText("Rocket Snail");
  await ready(page, "developer");
  await expect(page.locator(".nav-progress.on")).toHaveCount(0);
  expect(await sameDocument(page)).toBe(true);
});

test("Forward before a slow Back arrives keeps the page Forward went to", async ({ page }) => {
  await page.route("**/_data/*/explore", (route) => route.abort());
  await page.goto("/explore");
  await ready(page, "explore");
  await markDocument(page);
  await page.click('header nav a[href="/blog"]');
  await ready(page, "blog");
  await page.evaluate(() => {
    const match = Cache.prototype.match;
    Cache.prototype.match = function (request, options) {
      if (typeof request === "string" && request.endsWith("/explore")) {
        return new Promise((resolve) => Reflect.set(window, "releaseExploreLookup", () => resolve(undefined)));
      }
      return match.call(this, request, options);
    };
  });
  await page.goBack();
  await expect(page).toHaveURL(/\/explore$/);
  await page.waitForFunction(() => typeof Reflect.get(window, "releaseExploreLookup") === "function");
  await page.goForward();
  await expect(page).toHaveURL(/\/blog$/);
  await page.evaluate(() => Reflect.get(window, "releaseExploreLookup")());
  await page.waitForTimeout(300);
  await expect(page.locator("main")).toHaveAttribute("data-view", "blog");
  await expect(page).toHaveURL(/\/blog$/);
  await expect(page.locator(".nav-progress.on")).toHaveCount(0);
  expect(await sameDocument(page)).toBe(true);
});

test("a page that does not load says so, and loads when tried again", async ({ page }) => {
  await page.goto(SNAIL);
  await ready(page, "gizlet");
  await markDocument(page);
  let fail = true;
  await page.route("**/_data/**", (route) => (fail ? route.abort("internetdisconnected") : route.continue()));
  await page.click("main a.dev-head");
  await expect(page.locator(".nav-error")).toBeVisible();
  await expect(page.locator(".nav-error")).toContainText("did not load");
  await expect(page.locator("main")).toHaveAttribute("data-view", "gizlet");
  await expect(page).toHaveURL(new RegExp(`${SNAIL}$`));
  fail = false;
  await page.click(".nav-error button");
  await ready(page, "developer");
  await expect(page.locator(".nav-error")).toBeHidden();
  expect(await sameDocument(page)).toBe(true);
});

test("community links stay free of underlines on hover", async ({ page }) => {
  await page.goto("/?lang=zh-CN");
  await ready(page, "home");
  const header = page.locator("header");
  const discordLink = header.locator('[data-dialog="discord-dialog"]');
  for (const link of [header.getByRole("button", { name: "X", exact: true }), discordLink]) {
    await link.hover();
    await expect(link).toHaveCSS("text-decoration-line", "none");
  }
  await discordLink.click();
  const dialog = page.getByRole("dialog", { name: "加入 Gizlet 的 Discord" });
  await expect(dialog.locator(".contributor-list")).toHaveAttribute("aria-busy", "false");
  const gizletPage = dialog.locator(".official-contributor .contributor-page");
  const invite = dialog.locator(".official-contributor .contributor-social");
  for (const link of [gizletPage, invite]) {
    await link.hover();
    await expect(link).toHaveCSS("text-decoration-line", "none");
  }
  // After the guide and the ranking's season and all-time buttons, the list: Gizlet's page, then its invite.
  await expect(dialog.getByRole("link", { name: "获得声望上榜" })).toBeVisible();
  await dialog.locator('[data-scope="total"]').focus();
  await page.keyboard.press("Tab");
  await expect(gizletPage).toBeFocused();
  await expect(gizletPage).toHaveCSS("outline-style", "solid");
  await page.keyboard.press("Tab");
  await expect(invite).toBeFocused();
  await expect(invite).toHaveCSS("outline-style", "solid");
  await expect(invite).toHaveAccessibleName("在 Discord 上打开 Gizlet");
});

test.describe("offline", () => {
  test.use({ serviceWorkers: "allow" });

  test("pages seen before open offline; others say they are not saved", async ({ page, context, browserName }) => {
    await page.goto("/");
    await ready(page, "home");
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 30_000 });
    // Seen in place, and opened directly.
    await page.click('header nav a[href="/explore"]');
    await ready(page, "explore");
    await page.click('header nav a[href="/blog"]');
    await ready(page, "blog");
    const warmed = page.waitForResponse((r) => r.url().endsWith("/_data/en/install"));
    await page.goto(SNAIL);
    await ready(page, "gizlet");
    await warmed;
    await page.waitForTimeout(500);
    // Only what the service worker keeps: not the browser's own cache, which not every browser uses offline.
    if (browserName === "chromium") await (await context.newCDPSession(page)).send("Network.clearBrowserCache");

    await context.setOffline(true);
    // In place.
    await page.click('header nav a[href="/explore"]');
    await ready(page, "explore");
    await expect(page.locator("main a.cart").first()).toBeVisible();
    // Loaded whole: one opened directly before, and one only seen in place.
    await page.reload();
    await ready(page, "explore");
    await page.goto("/blog");
    await ready(page, "blog");
    await expect(page.locator("main h1")).toHaveText("Blog");
    await page.goto(SNAIL);
    await expect(page.locator("main h1")).toHaveText("Rocket Snail");
    // The pages the header links to were fetched while an earlier page was idle.
    await page.click('header nav a[href="/install"]');
    await ready(page, "install");
    await page.goto(SNAIL);
    await ready(page, "gizlet");
    // Never seen: the page stays, and says so.
    await page.click("main a.dev-head");
    await expect(page.locator(".nav-error")).toBeVisible();
    await expect(page.locator("main")).toHaveAttribute("data-view", "gizlet");

    // Back online, it tries again by itself.
    await context.setOffline(false);
    await ready(page, "developer");
    await expect(page.locator(".nav-error")).toBeHidden();
  });

  test("the first page of a first visit opens offline too", async ({ page, context, browserName }) => {
    await page.goto(SNAIL);
    await ready(page, "gizlet");
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 30_000 });
    // Kept once the service worker has taken over.
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const pages = (await caches.keys()).find((n) => n.startsWith("gizlet-pages-"));
          return pages ? Boolean(await (await caches.open(pages)).match(location.href)) : false;
        }),
      )
      .toBe(true);
    if (browserName === "chromium") await (await context.newCDPSession(page)).send("Network.clearBrowserCache");
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator("main h1")).toHaveText("Rocket Snail");
    // Its scripts and stylesheet came from the service worker: the page is working, not just shown.
    await expect(page.locator(".nav-progress")).toHaveCount(1);
    await page.locator('header [data-dialog="discord-dialog"]').click();
    await expect(page.getByRole("dialog", { name: "Join Gizlet on Discord" })).toBeVisible();
  });

  for (const width of [1280, 375]) {
    test(`social platforms introduce themselves before opening links at ${width}px`, async ({ page, problems }) => {
      await page.setViewportSize({ width, height: 720 });
      await page.route("**/api/v1/social/contributors/*", async (route) => {
        const platform = new URL(route.request().url()).pathname.split("/").pop();
        const byPlatform: Record<string, unknown[]> = {
          bilibili: [{ rank: 1, login: "idyUP", name: "idy", url: "https://space.bilibili.com/123456", page: "/@idy", gizlets: 2, fame: 50 }],
          xiaohongshu: [{ rank: 1, login: "idyRED", name: "idy", url: "https://www.xiaohongshu.com/user/profile/abc123", page: "/@idy", gizlets: 2, fame: 50 }],
          douyin: [],
          weibo: [{ rank: 1, login: "idyWB", name: "idy", url: "https://weibo.com/u/1234567890", page: "/@idy", gizlets: 2, fame: 50 }],
          x: [{ rank: 1, login: "idy0013", name: "idy", url: "https://x.com/idy0013", page: "/@idy", gizlets: 2, fame: 50 }],
          github: [{ rank: 1, login: "gizlet", name: "Gizlet", url: "https://github.com/gizlet", page: "/github.com/gizlet", gizlets: 4, fame: 100 }, { rank: 2, login: "idy", name: "idy", url: "https://github.com/idy", page: "/@idy", gizlets: 2, fame: 50 }],
          youtube: [{ rank: 1, login: "GizletTube", name: "idy", url: "https://www.youtube.com/@GizletTube", page: "/@idy", gizlets: 2, fame: 50 }],
          tiktok: [],
        };
        await route.fulfill({ json: { platform, contributors: byPlatform[platform ?? ""] ?? [] } });
      });
      await page.goto("/");
      await ready(page, "home");
      const header = page.locator("header.wrap");
      await expect(header.locator(".social-link")).toHaveCount(11);
      await expect(page.locator('footer > .wrap a:not([href="/dmca"]), footer > .wrap .dialog-opener')).toHaveCount(0);
      await expect(page.locator('a[href="https://x.com/idy0013"], a[href="https://github.com/idy"]')).toHaveCount(0);
      const platforms = [
        { id: "bilibili", name: "Bilibili", zhName: "B站", introduction: "video community", zhIntro: "视频社区", urls: ["https://space.bilibili.com/123456"], pages: ["/@idy"] },
        { id: "xiaohongshu", name: "Xiaohongshu", zhName: "小红书", introduction: "creator community", zhIntro: "社区", urls: ["https://www.xiaohongshu.com/user/profile/abc123"], pages: ["/@idy"] },
        { id: "douyin", name: "Douyin", zhName: "抖音", introduction: "short-video", zhIntro: "平台", urls: [], pages: [] },
        { id: "weibo", name: "Weibo", zhName: "微博", introduction: "social platform", zhIntro: "平台", urls: ["https://weibo.com/u/1234567890"], pages: ["/@idy"] },
        { id: "x", name: "X", zhName: "X", introduction: "Twitter", zhIntro: "平台", urls: ["https://x.com/idy0013"], pages: ["/@idy"] },
        { id: "github", name: "GitHub", zhName: "GitHub", introduction: "sharing code", zhIntro: "平台", urls: ["https://github.com/gizlet", "https://github.com/idy"], pages: ["/github.com/gizlet", "/@idy"] },
        { id: "youtube", name: "YouTube", zhName: "YouTube", introduction: "video platform", zhIntro: "平台", urls: ["https://www.youtube.com/@GizletTube"], pages: ["/@idy"] },
        { id: "tiktok", name: "TikTok", zhName: "TikTok", introduction: "short videos", zhIntro: "平台", urls: [], pages: [] },
      ];
      for (const network of platforms) {
        if (width <= 720) await header.locator(".site-toggle").click();
        const opener = header.getByRole("button", { name: network.name, exact: true });
        const before = page.url();
        await opener.click();
        const dialog = page.getByRole("dialog", { name: network.name, exact: true });
        await expect(dialog).toBeVisible();
        expect(page.url()).toBe(before);
        await expect(dialog.locator(".modal-body > p").first()).toContainText(network.introduction);
        await expect(dialog.locator(`a.fame-board-link[href="/fame/${network.id}"]`)).toBeVisible();
        // Each entry opens its page on Gizlet in place; its icon, the profile on the network in a new tab.
        const pages = dialog.locator(".social-links .contributor-page");
        await expect(pages).toHaveCount(network.pages.length);
        for (const [index, path] of network.pages.entries()) {
          await expect(pages.nth(index)).toHaveAttribute("href", path);
          await expect(pages.nth(index)).not.toHaveAttribute("target", /./);
        }
        const links = dialog.locator(".social-links .contributor-social");
        await expect(links).toHaveCount(network.urls.length);
        for (const [index, url] of network.urls.entries()) {
          await expect(links.nth(index)).toHaveAttribute("href", url);
          await expect(links.nth(index)).toHaveAttribute("target", "_blank");
          await expect(links.nth(index)).toHaveAttribute("rel", "noopener noreferrer");
          await expect(links.nth(index)).toBeVisible();
        }
        if (!network.urls.length) await expect(dialog.getByText("No contributors to show yet.", { exact: true })).toBeVisible();
        await dialog.getByRole("button", { name: "Close", exact: true }).click();
        await expect(dialog).toBeHidden();
        await expect(width <= 720 ? header.locator(".site-toggle") : opener).toBeFocused();
      }
      await markDocument(page);
      if (width <= 720) await header.locator(".site-toggle").click();
      await header.locator(".langs summary").click();
      await header.locator('.langs a[lang="zh-CN"]').click();
      await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
      await ready(page, "home");
      expect(await sameDocument(page)).toBe(true);
      for (const network of platforms) {
        if (width <= 720) await header.locator(".site-toggle").click();
        await header.getByRole("button", { name: network.zhName, exact: true }).click();
        const dialog = page.getByRole("dialog", { name: network.zhName, exact: true });
        await expect(dialog.locator(".modal-body > p").first()).toContainText(network.zhIntro);
        if (network.urls.length) await expect(dialog.locator(".social-links .contributor-social")).toHaveCount(network.urls.length);
        else await expect(dialog.getByText("暂时还没有符合条件的贡献者。", { exact: true })).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(dialog).toBeHidden();
      }
      await expect(page.locator('footer > .wrap a:not([href="/dmca"]), footer > .wrap .dialog-opener')).toHaveCount(0);
    });
  }

  test("community dialogs scroll on a short screen", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 400 });
    await page.goto("/");
    await ready(page, "home");
    const header = page.locator("header");
    const qqLink = header.getByRole("button", { name: "Join Gizlet QQ Group 2" });
    await header.locator(".site-toggle").click();
    await expect(qqLink).toBeVisible();
    await header.getByRole("link", { name: "Join the Gizlet Discord" }).click();
    const discord = page.getByRole("dialog", { name: "Join Gizlet on Discord" });
    await expect(discord).toHaveCSS("overflow-y", "auto");
    await discord.getByRole("button", { name: "Join our QQ Group 2" }).click();
    const qq = page.getByRole("dialog", { name: "Join Gizlet QQ Group 2" });
    await expect(qq.getByText("1139381995", { exact: true })).toBeVisible();
    expect(await qq.evaluate((dialog) => dialog.scrollWidth <= dialog.clientWidth + 1)).toBe(true);
    await qq.getByRole("button", { name: "Close" }).click();
    await expect(qq).toBeHidden();
    await header.locator(".site-toggle").click();
    await qqLink.click();
    await expect(qq.getByText("1139381995", { exact: true })).toBeVisible();
  });

  test("signing up and in opens the account page in place, which is never kept", async ({ page, context }) => {
    await page.goto("/login");
    await ready(page, "login");
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null, null, { timeout: 30_000 });
    const email = `e2e-${Date.now()}@example.com`;
    await page.click("#toggle");
    await page.fill('#signin input[name="email"]', email);
    await page.fill('#signin input[name="password"]', "an e2e password");
    await page.click('#signin button[type="submit"]');
    await expect(page.locator("#message")).toContainText(email);
    // The emailed link signs in and comes back to the account page.
    const mail = (await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json()) as { link: string };
    await page.goto(mail.link);
    await ready(page, "account");
    await expect(page.locator("#acct-email")).toHaveText(email);

    await page.click('header nav a[href="/"]');
    await ready(page, "home");
    await page.click("header a.login");
    await ready(page, "account");
    await page.click('header nav a[href="/"]');
    await ready(page, "home");
    // Someone's own page is not kept: offline, it is not shown from a copy.
    expect(await page.evaluate(async () => (await caches.keys()).length)).toBeGreaterThan(0);
    const kept = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const name of await caches.keys()) for (const req of await (await caches.open(name)).keys()) urls.push(new URL(req.url).pathname);
      return urls.filter((u) => u === "/account" || /^\/_data\/[^/]+\/account$/.test(u));
    });
    expect(kept).toEqual([]);
    await context.setOffline(true);
    await page.click("header a.login");
    await expect(page.locator(".nav-error")).toBeVisible();
    await expect(page.locator("main")).toHaveAttribute("data-view", "home");
    await context.setOffline(false);
    await ready(page, "account");
  });
});

/** Sync a cloud profile as a handheld would: upload what it lacks, then commit from `base`. */
async function syncCloud(page: Page, id: string, base: number, files: Record<string, string>) {
  const list = Object.entries(files).map(([path, text]) => ({ path, size: Buffer.byteLength(text), sha256: createHash("sha256").update(text).digest("hex"), text }));
  for (const f of list) expect((await page.request.put(`/api/v1/me/cloud/profiles/${id}/blobs/${f.sha256}`, { data: Buffer.from(f.text) })).status()).toBeLessThan(300);
  const res = await page.request.post(`/api/v1/me/cloud/profiles/${id}/revisions`, {
    data: { base_revision: base, device: "Living room", files: list.map(({ text: _, ...f }) => f) },
  });
  expect(res.status()).toBe(201);
}

test("cloud storage: a profile's files, history, restoring, renaming and deleting", async ({ page, baseURL, problems }) => {
  // Signing up through the form is the offline test's; here the emailed link signs the browser in.
  const email = `cloud-${Date.now()}@example.com`;
  const signUp = await page.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin: baseURL! },
    data: { email, password: "an e2e password", name: "Cloud", callbackURL: "/account" },
  });
  expect(signUp.status()).toBe(200);
  const mail = (await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json()) as { link: string };
  await page.goto(mail.link);
  await ready(page, "account");

  await page.click("#tab-cloud");
  await expect(page.locator("#panel-cloud .empty")).toBeVisible();
  await expect(page.locator("#panel-cloud .cloud-usage")).toContainText("0 B of 1 GB used");
  await page.fill('#cloud-new input[name="name"]', "Alex");
  await page.click('#cloud-new button[type="submit"]');
  await ready(page, "cloud");
  await expect(page.locator("#cloud-name")).toHaveText("Alex");
  await expect(page.locator(".cloud-main .empty")).toBeVisible();
  const id = new URL(page.url()).pathname.split("/").at(-1)!;

  await syncCloud(page, id, 0, { "launcher/settings.ini": "theme = sun\n", "apps/io.gizlet.retroarch/saves/Snail.srm": "save one" });
  await syncCloud(page, id, 1, { "launcher/settings.ini": "theme = sun\n", "apps/io.gizlet.retroarch/saves/Snail.srm": "save two", "home/notes.txt": "hi" });

  // The account lists it with what its newest revision holds, and opens it in place.
  await page.click(".cloud-back");
  await ready(page, "account");
  await expect(page.locator(".cloud-card")).toContainText("3 files");
  await expect(page.locator(".cloud-card")).toContainText("from Living room");
  await markDocument(page);
  await page.click(".cloud-card");
  await ready(page, "cloud");
  expect(await sameDocument(page)).toBe(true);
  await expect(page.locator(".cloud-group summary b")).toHaveText(["App · io.gizlet.retroarch", "Home folder", "Launcher settings"]);
  await expect(page.locator(".cloud-revs li")).toHaveCount(2);

  const [download] = await Promise.all([page.waitForEvent("download"), page.click('.cloud-files a:has-text("Snail.srm")')]);
  expect(download.suggestedFilename()).toBe("Snail.srm");
  expect(await (await download.createReadStream()).toArray().then((parts) => Buffer.concat(parts).toString())).toBe("save two");

  // An older revision, then restoring it as the newest.
  await page.click('.cloud-revs a:has-text("Revision 1")');
  await ready(page, "cloud");
  await expect(page).toHaveURL(new RegExp(`/account/cloud/${id}\\?revision=1$`));
  await expect(page.locator(".cloud-group summary b")).toHaveText(["App · io.gizlet.retroarch", "Launcher settings"]);
  page.once("dialog", (d) => d.accept());
  await page.click(".cloud-main .restore");
  await expect(page.locator("#message")).toHaveText("Revision 1 is the newest again.");
  await expect(page).toHaveURL(new RegExp(`/account/cloud/${id}$`));
  await expect(page.locator(".cloud-revs li")).toHaveCount(3);
  await expect(page.locator(".cloud-revs li").first()).toContainText("restored from 1");

  await page.fill('#cloud-rename input[name="name"]', "Alex's saves");
  await page.click('#cloud-rename button[type="submit"]');
  await expect(page.locator("#cloud-name")).toHaveText("Alex's saves");

  // A rename answered after another profile's page opened leaves that page alone.
  const other = (await (await page.request.post("/api/v1/me/cloud/profiles", { data: { name: "Sam" } })).json()) as { id: string };
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route(`**/api/v1/me/cloud/profiles/${id}`, async (route) => {
    if (route.request().method() !== "PATCH") return route.fallback();
    await held;
    await route.fallback();
  });
  await page.fill('#cloud-rename input[name="name"]', "Late name");
  await page.click('#cloud-rename button[type="submit"]');
  await page.click(".cloud-back");
  await ready(page, "account");
  await page.click(`.cloud-card[href="/account/cloud/${other.id}"]`);
  await ready(page, "cloud");
  release();
  await page.waitForResponse((r) => r.url().endsWith(`/profiles/${id}`) && r.request().method() === "PATCH");
  await page.waitForTimeout(300);
  await expect(page.locator("#cloud-name")).toHaveText("Sam");
  await page.unroute(`**/api/v1/me/cloud/profiles/${id}`);
  expect((await page.request.delete(`/api/v1/me/cloud/profiles/${other.id}`)).status()).toBe(204);
  await page.goto(`/account/cloud/${id}`);
  await ready(page, "cloud");
  await expect(page.locator("#cloud-name")).toHaveText("Late name");

  page.once("dialog", (d) => d.accept());
  await page.click("#cloud-delete");
  await ready(page, "account");
  await expect(page.locator("#panel-cloud .empty")).toBeVisible();
  expect((await page.request.get(`/api/v1/me/cloud/profiles/${id}`)).status()).toBe(404);
});
