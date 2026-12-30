import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { expect, ready, test, waitForSamples } from "./helpers";

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function storeZip(entries: { name: string; data: Uint8Array; mode?: number }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, "utf8");
    const data = Buffer.from(e.data);
    const crc = crc32(data);
    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x800, 6);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    name.copy(local, 30);
    locals.push(local, data);

    const central = Buffer.alloc(46 + name.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x31e, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x800, 8);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(((e.mode ?? 0o100644) << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    name.copy(central, 46);
    centrals.push(central);
    offset += local.length + data.length;
  }
  const dir = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(dir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, eocd]);
}

function validPng256(): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const t = Buffer.from(type, "ascii");
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, c]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(256, 0);
  ihdr.writeUInt32BE(256, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const raw = Buffer.alloc((1 + 256 * 3) * 256);
  const idat = deflateSync(raw);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

const SQUASHFS = Buffer.from([0x68, 0x73, 0x71, 0x73, ...new Array(92).fill(0)]);
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

test.beforeAll(async ({ baseURL }) => waitForSamples(baseURL!));

test("Explore Games and Apps platform filter bars work across all 4 locales and default NULL platform to Native", async ({ page, problems }) => {
  const locales = [
    ["en", "All platforms", "Native", "Port"],
    ["zh-CN", "全部平台", "原生", "移植"],
    ["zh-TW", "全部平台", "原生", "移植"],
    ["ja", "すべてのプラットフォーム", "ネイティブ", "移植"],
  ] as const;

  for (const category of ["game", "app"] as const) {
    for (const [lang, allLabel, nativeLabel, portLabel] of locales) {
      await page.goto(`/explore?kind=app&category=${category}&lang=${lang}`);
      await ready(page, "explore");
      const bar = page.locator(".explore-platforms");
      await expect(bar).toBeVisible();
      await expect(bar.getByRole("link", { name: new RegExp(`^${allLabel}`) })).toHaveAttribute("aria-current", "page");
      await expect(bar.getByRole("link")).toHaveCount(36); // All + 35 platforms (PortMaster hidden)
      for (const label of [
        nativeLabel, portLabel, "NES", "SNES", "GB", "GBA", "PCE", "WSwan", "PSP", "DC", "NAOMI", "Atomiswave",
        "FBNeo", "Neo Geo", "MAME", "MD", "SMS", "GG", "32X", "Sega CD", "Saturn", "PSX", "N64", "NDS",
        "Atari 2600", "Lynx", "NGP", "MSX", "VB", "G&W", "PICO-8", "DOS", "J2ME", "OpenBOR", "EasyRPG",
      ]) {
        await expect(bar).toContainText(label);
      }
      await expect(bar).not.toContainText("PortMaster");
    }
  }

  // Filtering Games by Native matches legacy game (rocket-snail) whose DB platform is NULL.
  await page.goto("/explore?kind=app&category=game&lang=en");
  await ready(page, "explore");
  const bar = page.locator(".explore-platforms");
  await bar.getByRole("link", { name: /^Native/ }).click();
  await expect(page).toHaveURL(/kind=app&category=game&platform=native$/);
  await expect(page.locator("main a.cart[href='/github.com/fixture-org/rocket-snail']")).toBeVisible();

  // Switching to Apps drops platform from URL and keeps the platform filter bar for Apps.
  await page.getByRole("navigation", { name: "Categories" }).getByRole("link", { name: /^Apps/ }).click();
  await expect(page).toHaveURL(/kind=app&category=app$/);
  await expect(bar).toBeVisible();
  await expect(bar.getByRole("link")).toHaveCount(36);
  await bar.getByRole("link", { name: /^Native/ }).click();
  await expect(page).toHaveURL(/kind=app&category=app&platform=native$/);

  // Switching to Services hides the platform filter bar.
  await page.getByRole("navigation", { name: "Categories" }).getByRole("link", { name: /^Services/ }).click();
  await expect(page).toHaveURL(/kind=service$/);
  await expect(page.locator(".explore-platforms")).toHaveCount(0);

  // Mobile width has zero horizontal overflow with the platform filter bar open on both Games and Apps.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const category of ["game", "app"] as const) {
    await page.goto(`/explore?kind=app&category=${category}&lang=en`);
    await ready(page, "explore");
    await expect(page.locator(".explore-platforms")).toBeHidden();
    await page.locator(".filter-toggle").click();
    const panel = page.getByRole("dialog", { name: "Filters" });
    await expect(panel.getByRole("button", { name: "Port", exact: true })).toBeVisible();
    await expect(panel.getByRole("button", { name: "PortMaster" })).toHaveCount(0);
    await expect(panel.getByRole("group", { name: "Platforms" }).getByRole("button")).toHaveCount(36);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
    await panel.locator("[data-close]").click();
    await expect(panel).toBeHidden();
    // The dialog closes before its history.back() finishes. Starting the next navigation
    // during that traversal can abort it even though the previous panel is hidden.
    await expect.poll(() => page.evaluate(() => Boolean(history.state?.filters))).toBe(false);
  }
  expect(problems).toEqual([]);
});

test("Schema 3 runtime and PortMaster game render typed manage panels, detail runtime badges, mount_names, and platform filtering", async ({ page, baseURL, problems }) => {
  const suffix = Math.random().toString(36).slice(2, 8);
  const email = `s3-${suffix}@example.test`;
  const handle = `s3${suffix}`;
  const rtSlug = `rt-${suffix}`;
  const gameSlug = `pm-${suffix}`;
  const rtId = `io.gizlet.rt${suffix}`;
  const gameId = `io.gizlet.pm${suffix}`;
  const rtRepo = `gizlet.io/${handle}/${rtSlug}`;
  const gameRepo = `gizlet.io/${handle}/${gameSlug}`;
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.159" });

  const signup = await page.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin: baseURL! },
    data: { email, password: "schema3 ui test 1", name: "Schema3 Tester", callbackURL: "/account#gizlets" },
  });
  expect(signup.ok()).toBe(true);
  const mail = await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json();
  await page.goto(mail.link);
  await ready(page, "account");
  const setHandle = await page.request.put("/api/v1/me/handle", { headers: { origin: baseURL! }, data: { handle } });
  expect(setHandle.ok()).toBe(true);

  const tmp = mkdtempSync(join(tmpdir(), "gizlet-s3-e2e-"));
  try {
    // Prepare hosted runtime project (Schema 3, kind = "runtime", rootfs + mount_names + entry inside rootfs).
    const rtDir = join(tmp, "rt");
    mkdirSync(rtDir, { recursive: true });
    const rtToml = join(rtDir, "gizlet.toml");
    const rtGzl = join(rtDir, "rt.gzl");
    writeFileSync(
      rtToml,
      [
        `id = "${rtId}"`,
        `name = "Test FRT Runtime"`,
        `version = "1.0.0"`,
        `kind = "runtime"`,
        `description = "Shared test SquashFS runtime."`,
        `hosted = "${rtRepo}"`,
        "",
        "[[packages]]",
        `target = "aarch64-unknown-linux-gnu"`,
        `tier = "lite"`,
        `entry = "usr/bin/frt"`,
        `rootfs = "frt.squashfs"`,
        `mount_names = ["frt_1.0.squashfs", "frt_latest.squashfs"]`,
      ].join("\n"),
    );
    const rtManifest = Buffer.from(
      JSON.stringify({
        schema: 3,
        kind: "runtime",
        id: rtId,
        name: "Test FRT Runtime",
        version: "1.0.0",
        runtime: 1,
        target: "aarch64-unknown-linux-gnu",
        tier: "lite",
        entry: "usr/bin/frt",
        rootfs: "frt.squashfs",
        mount_names: ["frt_1.0.squashfs", "frt_latest.squashfs"],
      }),
    );
    const rtChecksums = Buffer.from(`${sha(rtManifest)}  manifest.json\n${sha(SQUASHFS)}  frt.squashfs\n`);
    writeFileSync(
      rtGzl,
      storeZip([
        { name: "manifest.json", data: rtManifest },
        { name: "frt.squashfs", data: SQUASHFS },
        { name: "CHECKSUMS", data: rtChecksums },
      ]),
    );

    // Prepare hosted PortMaster game project depending on the hosted runtime.
    const gameDir = join(tmp, "game");
    mkdirSync(join(gameDir, "store"), { recursive: true });
    const gameToml = join(gameDir, "gizlet.toml");
    const gameIcon = join(gameDir, "store", "icon.png");
    const gameGzl = join(gameDir, "game.gzl");
    writeFileSync(
      gameToml,
      [
        `id = "${gameId}"`,
        `name = "PortMaster Demo"`,
        `version = "0.5.0"`,
        `category = "game"`,
        `platform = "portmaster"`,
        `description = "PortMaster runner demo game."`,
        `icon = "store/icon.png"`,
        `hosted = "${gameRepo}"`,
        "",
        "[[packages]]",
        `target = "aarch64-unknown-linux-gnu"`,
        `tier = "lite"`,
        `entry = "launch.sh"`,
        `runner = "${rtRepo}"`,
        `args = ["--fullscreen", "--fps=60"]`,
        `payload = "game.squashfs"`,
      ].join("\n"),
    );
    const gameIconData = validPng256();
    writeFileSync(gameIcon, gameIconData);
    const gameManifest = Buffer.from(
      JSON.stringify({
        schema: 3,
        kind: "app",
        id: gameId,
        name: "PortMaster Demo",
        version: "0.5.0",
        platform: "portmaster",
        runtime: 1,
        target: "aarch64-unknown-linux-gnu",
        tier: "lite",
        entry: "launch.sh",
        icon: "icon.png",
        runner: rtRepo,
        args: ["--fullscreen", "--fps=60"],
        payload: "game.squashfs",
      }),
    );
    const gameChecksums = Buffer.from(`${sha(gameManifest)}  manifest.json\n${sha(SQUASHFS)}  game.squashfs\n${sha(gameIconData)}  icon.png\n`);
    writeFileSync(
      gameGzl,
      storeZip([
        { name: "manifest.json", data: gameManifest },
        { name: "game.squashfs", data: SQUASHFS },
        { name: "icon.png", data: gameIconData },
        { name: "CHECKSUMS", data: gameChecksums },
      ]),
    );

    // 1. Create & upload runtime via the management page, then promote to stable.
    const createRt = await page.request.post("/api/v1/hosted", {
      headers: { origin: baseURL! },
      data: { slug: rtSlug, id: rtId, name: "Test FRT Runtime" },
    });
    expect(createRt.ok()).toBe(true);

    await page.goto(`/account/gizlets/${rtRepo}`);
    await ready(page, "gizlet-manage");
    const [rtChooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: /Choose files/ }).click(),
    ]);
    await rtChooser.setFiles([rtToml, rtGzl]);
    await expect(page.locator(".gm-draft-s3")).toContainText("frt_1.0.squashfs");
    await page.getByRole("button", { name: /Upload as build #1/ }).click();
    await expect(page.locator(".pub-build .pub-role.latest")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Set as stable" }).click();
    await page.locator("#pub-dialog button.pub-stable").click();
    await expect(page.locator(".pub-build .pub-role.stable")).toBeVisible({ timeout: 10_000 });

    // Runtime management card shows Runtime pill, rootfs, and mount_names.
    await expect(page.locator("#gm-type")).toHaveText("Runtime");
    const rtTypeCard = page.locator(".gm-type-card");
    await expect(rtTypeCard).toHaveAttribute("data-gizlet-kind", "runtime");
    await expect(rtTypeCard).toContainText("frt.squashfs");
    await expect(rtTypeCard).toContainText("frt_1.0.squashfs");
    await expect(rtTypeCard).toContainText("frt_latest.squashfs");

    // 2. Create & upload PortMaster game via the management page, then promote to stable.
    const createGame = await page.request.post("/api/v1/hosted", {
      headers: { origin: baseURL! },
      data: { slug: gameSlug, id: gameId, name: "PortMaster Demo" },
    });
    expect(createGame.ok()).toBe(true);

    await page.goto(`/account/gizlets/${gameRepo}`);
    await ready(page, "gizlet-manage");
    const [gameChooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: /Choose files/ }).click(),
    ]);
    await gameChooser.setFiles([gameToml, gameGzl, gameIcon]);
    await expect(page.locator(".gm-draft-s3")).toContainText("PortMaster");
    await expect(page.locator(".gm-draft-s3")).toContainText(rtRepo);
    await page.getByRole("button", { name: /Upload as build #1/ }).click();
    await expect(page.locator(".pub-build .pub-role.latest")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Set as stable" }).click();
    await page.locator("#pub-dialog button.pub-stable").click();
    await expect(page.locator(".pub-build .pub-role.stable")).toBeVisible({ timeout: 10_000 });

    // Game management card shows Game · PortMaster pill, runner link, args, payload.
    await expect(page.locator("#gm-type")).toHaveText("Game · PortMaster");
    const gameTypeCard = page.locator(".gm-type-card");
    await expect(gameTypeCard).toContainText("PortMaster");
    await expect(gameTypeCard).toContainText(rtRepo);
    await expect(gameTypeCard).toContainText("--fullscreen --fps=60");
    await expect(gameTypeCard).toContainText("game.squashfs");

    // 3. /account#gizlets shows type/platform pills on both cartridges.
    await page.goto("/account#gizlets");
    await ready(page, "account");
    await expect(page.locator(`.acct-cart[data-repo="${rtRepo}"] .meta`)).toContainText("Runtime");
    await expect(page.locator(`.acct-cart[data-repo="${gameRepo}"] .meta`)).toContainText("PortMaster");

    // 4. Explore Games -> PortMaster shows the game and hides the runtime!
    await page.goto("/explore?kind=app&category=game&platform=portmaster&lang=en");
    await ready(page, "explore");
    await expect(page.locator(`main a.cart[href="/${handle}/${gameSlug}"]`)).toBeVisible();
    await expect(page.locator(`main a.cart[href="/${handle}/${rtSlug}"]`)).toHaveCount(0);

    // 5. Game detail page shows PortMaster platform link & clickable runtime dependency badge (with version & size).
    await page.goto(`/${handle}/${gameSlug}`);
    await ready(page, "gizlet");
    await expect(page.locator(".gz-facts a.gz-platform")).toHaveText("PortMaster");
    await expect(page.locator(".gz-facts a.gz-platform")).toHaveAttribute("href", "/explore?kind=app&category=game&platform=portmaster");
    const rtBadge = page.locator(`.gz-rt-badge[data-runtime="${rtRepo}"]`);
    await expect(rtBadge).toBeVisible();
    await expect(rtBadge).toContainText("Test FRT Runtime");
    await expect(rtBadge).toContainText("v1.0.0-dev.1");
    await expect(rtBadge).toContainText("KB");

    // Clicking the runtime badge opens the runtime detail page showing mount_names, Hero runtime notice, and gizlet.toml snippet without misleading install box or cartridge rig.
    await rtBadge.click();
    await expect(page).toHaveURL(new RegExp(`/${handle}/${rtSlug}$`));
    await ready(page, "gizlet");
    await expect(page.locator(".gz-mounts")).toContainText("frt_1.0.squashfs");
    await expect(page.locator(".gz-mounts")).toContainText("frt_latest.squashfs");
    await expect(page.locator(".gz-status")).toHaveCount(1);
    await expect(page.locator(".gz-hero .gz-status")).toContainText("Shared runtime package");
    await expect(page.locator(".gz-get")).toHaveCount(0);
    await expect(page.locator(".gz-rig")).toHaveCount(0);
    await expect(page.locator(".gz-hero.is-runtime")).toBeVisible();
    await expect(page.locator(".gz-rt-use")).toContainText(`runner = "${rtRepo}"`);
    const rtSheetRes = await page.request.get(`/${handle}/${rtSlug}?view=sheet`);
    expect(rtSheetRes.ok()).toBe(true);
    const rtSheetHtml = await rtSheetRes.text();
    expect(rtSheetHtml).toContain("Shared runtime package");
    expect(rtSheetHtml).not.toContain("gz-get");
    expect(rtSheetHtml).not.toContain("sheet-cart");

    // 6. Create & upload a non-game NES app (category = "app", platform = "nes") and verify unified platform UI.
    const appSlug = `nesapp-${suffix}`;
    const appId = `io.gizlet.nesapp${suffix}`;
    const appRepo = `gizlet.io/${handle}/${appSlug}`;
    const appDir = join(tmp, "nesapp");
    mkdirSync(join(appDir, "store"), { recursive: true });
    const appToml = join(appDir, "gizlet.toml");
    const appIcon = join(appDir, "store", "icon.png");
    const appGzl = join(appDir, "app.gzl");
    writeFileSync(
      appToml,
      [
        `id = "${appId}"`,
        `name = "Chiptune Tracker"`,
        `version = "1.0.0"`,
        `kind = "app"`,
        `category = "app"`,
        `platform = "nes"`,
        `subcategories = ["media"]`,
        `description = "NES tracker app."`,
        `icon = "store/icon.png"`,
        `hosted = "${appRepo}"`,
        "",
        "[[packages]]",
        `target = "aarch64-unknown-linux-gnu"`,
        `tier = "lite"`,
        `entry = "tracker.nes"`,
        `runner = "${rtRepo}"`,
        `payload = "tracker.squashfs"`,
      ].join("\n"),
    );
    const appIconData = validPng256();
    writeFileSync(appIcon, appIconData);
    const appManifest = Buffer.from(
      JSON.stringify({
        schema: 3,
        kind: "app",
        id: appId,
        name: "Chiptune Tracker",
        version: "1.0.0",
        category: "app",
        platform: "nes",
        runtime: 1,
        target: "aarch64-unknown-linux-gnu",
        tier: "lite",
        entry: "tracker.nes",
        icon: "icon.png",
        runner: rtRepo,
        payload: "tracker.squashfs",
      }),
    );
    const appChecksums = Buffer.from(`${sha(appManifest)}  manifest.json\n${sha(SQUASHFS)}  tracker.squashfs\n${sha(appIconData)}  icon.png\n`);
    writeFileSync(
      appGzl,
      storeZip([
        { name: "manifest.json", data: appManifest },
        { name: "tracker.squashfs", data: SQUASHFS },
        { name: "icon.png", data: appIconData },
        { name: "CHECKSUMS", data: appChecksums },
      ]),
    );

    const createApp = await page.request.post("/api/v1/hosted", {
      headers: { origin: baseURL! },
      data: { slug: appSlug, id: appId, name: "Chiptune Tracker" },
    });
    expect(createApp.ok()).toBe(true);

    await page.goto(`/account/gizlets/${appRepo}`);
    await ready(page, "gizlet-manage");
    const [appChooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: /Choose files/ }).click(),
    ]);
    await appChooser.setFiles([appToml, appGzl, appIcon]);
    await expect(page.locator(".gm-draft-s3")).toContainText("App · NES");
    await page.getByRole("button", { name: /Upload as build #1/ }).click();
    await expect(page.locator(".pub-build .pub-role.latest")).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: "Set as stable" }).click();
    await page.locator("#pub-dialog button.pub-stable").click();
    await expect(page.locator(".pub-build .pub-role.stable")).toBeVisible({ timeout: 10_000 });

    await expect(page.locator("#gm-type")).toHaveText("App · NES");
    await expect(page.locator(".gm-type-card")).toContainText("NES");

    await page.goto("/account#gizlets");
    await ready(page, "account");
    await expect(page.locator(`.acct-cart[data-repo="${appRepo}"] .meta`)).toContainText("NES");

    await page.goto("/explore?kind=app&category=app&platform=nes&lang=en");
    await ready(page, "explore");
    const appCart = page.locator(`main a.cart[href="/${handle}/${appSlug}"]`);
    await expect(appCart).toBeVisible();
    await expect(appCart.locator(".cart-platform")).toHaveText("NES");
    await expect(page.locator(`main a.cart[href="/${handle}/${gameSlug}"]`)).toHaveCount(0);

    await page.goto("/explore?platform=nes&lang=en");
    await ready(page, "explore");
    await expect(page.locator(`main a.cart[href="/${handle}/${appSlug}"]`)).toBeVisible();

    await page.goto(`/${handle}/${appSlug}`);
    await ready(page, "gizlet");
    await expect(page.locator(".gz-facts a.gz-platform")).toHaveText("NES");
    await expect(page.locator(".gz-facts a.gz-platform")).toHaveAttribute("href", "/explore?kind=app&category=app&platform=nes");

    expect(problems).toEqual([]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
