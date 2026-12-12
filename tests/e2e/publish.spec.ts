import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { expect, ready, test } from "./helpers";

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

function aarch64Elf(salt = 0): Buffer {
  const b = Buffer.alloc(64);
  b[0] = 0x7f; b[1] = 0x45; b[2] = 0x4c; b[3] = 0x46; // \x7fELF
  b[4] = 2; // 64-bit
  b[5] = 1; // little-endian
  b[6] = 1; // version
  b.writeUInt16LE(2, 16); // ET_EXEC
  b.writeUInt16LE(183, 18); // EM_AARCH64
  b[63] = salt & 0xff;
  return b;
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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const raw = Buffer.alloc((1 + 256 * 3) * 256);
  const idat = deflateSync(raw);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", idat), chunk("IEND", Buffer.alloc(0))]);
}

function writeProjectFiles(dir: string, id: string, slug: string, handle: string, version: string, salt = 0) {
  const root = join(dir, `${slug}-${version}`);
  mkdirSync(join(root, "store"), { recursive: true });
  mkdirSync(join(root, "dist"), { recursive: true });
  const toml = [
    `id = "${id}"`,
    `name = "Browser Snail"`,
    `version = "${version}"`,
    `description = "Uploaded from the web publish console."`,
    `icon = "store/icon.png"`,
    `hosted = "gizlet.io/${handle.toLowerCase()}/${slug}"`,
    "",
    "[[packages]]",
    `target = "aarch64-unknown-linux-gnu"`,
    `tier = "lite"`,
    `entry = "bin/game"`,
  ].join("\n");
  const tomlPath = join(root, "gizlet.toml");
  const iconPath = join(root, "store", "icon.png");
  const gzlPath = join(root, "dist", `${slug}-os.gzl`);
  writeFileSync(tomlPath, toml);
  writeFileSync(iconPath, validPng256());

  const manifest = Buffer.from(JSON.stringify({
    schema: 1,
    id,
    name: "Browser Snail",
    version,
    target: "aarch64-unknown-linux-gnu",
    tier: "lite",
    entry: "bin/game",
  }, null, 2));
  const bin = aarch64Elf(salt);
  const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  const checksums = Buffer.from(`${sha(manifest)}  manifest.json\n${sha(bin)}  bin/game\n`);
  const gzl = storeZip([
    { name: "manifest.json", data: manifest },
    { name: "bin/game", data: bin, mode: 0o100755 },
    { name: "CHECKSUMS", data: checksums },
  ]);
  writeFileSync(gzlPath, gzl);
  return { root, tomlPath, iconPath, gzlPath };
}

test("unified gizlets tab creates a gizlet, uploads files without webkitdirectory, reuses store art, survives HTML 413/502/504/network drops, switches & rolls back stable pointer, and adapts to phone width", async ({ page, baseURL, problems }) => {
  const suffix = Math.random().toString(36).slice(2, 8);
  const email = `pub-${suffix}@example.test`;
  const handle = `pub${suffix}`;
  const slug = `snail-${suffix}`;
  const gizletId = `snail-${suffix}`;
  const nextGizletId = `turbo-${suffix}`;
  const id = `io.gizlet.pub${suffix}`;
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.158" });

  const signup = await page.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin: baseURL! },
    data: { email, password: "publish console test 1", name: "Publish Tester", callbackURL: "/account#gizlets" },
  });
  expect(signup.ok()).toBe(true);
  const mail = await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json();
  await page.goto(mail.link);
  await ready(page, "account");

  const setHandle = await page.request.put("/api/v1/me/handle", { headers: { origin: baseURL! }, data: { handle } });
  expect(setHandle.ok()).toBe(true);

  const tmp = mkdtempSync(join(tmpdir(), "gizlet-pub-e2e-"));
  try {
    const v1 = writeProjectFiles(tmp, id, slug, handle, "0.1.0", 1);
    const v2 = writeProjectFiles(tmp, id, slug, handle, "0.2.0", 2);

    // Old /publish URL redirects to unified /account#gizlets.
    await page.goto("/publish");
    await ready(page, "account");
    expect(new URL(page.url()).pathname).toBe("/account");
    expect(new URL(page.url()).hash).toBe("#gizlets");
    await expect(page.locator("#gizlet-new-btn")).toBeVisible();

    // Create the hosted gizlet importing gizlet.toml directly (no webkitdirectory).
    await page.locator("#gizlet-new-btn").click();
    const createDialog = page.locator("#gizlet-create-dialog");
    await expect(createDialog).toBeVisible();
    const [createChooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      createDialog.getByRole("button", { name: /Import gizlet\.toml/ }).click(),
    ]);
    await createChooser.setFiles(v1.tomlPath);
    await expect(createDialog).toContainText(id);
    await expect(createDialog.locator("#gm-create-id-state")).toContainText("is free", { timeout: 10_000 });
    await createDialog.getByRole("button", { name: "Create" }).click();

    // Navigates straight to the unified management page.
    await ready(page, "gizlet-manage");
    await expect(page.locator("#pub-key")).toHaveText(`gizlet.io/${handle}/${slug}`);
    await expect(page.locator("#gm-id-pill")).toContainText(gizletId);

    // Build #1: select gizlet.toml + .gzl + icon.png via multi-file picker (no folder scan).
    const [uploadChooser1] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: /Choose files/ }).click(),
    ]);
    await uploadChooser1.setFiles([v1.tomlPath, v1.gzlPath, v1.iconPath]);
    await expect(page.locator(".pub-pkg").first()).toContainText("aarch64-unknown-linux-gnu · lite");
    await page.getByRole("button", { name: /Upload as build #1 \(v0\.1\.0-dev\.1\)/ }).click();

    // Build #1 finishes checking and becomes Latest dev.
    await expect(page.locator(".pub-build .pub-role.latest")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".pub-build .pub-tag")).toContainText("v0.1.0-dev.1");

    // Set build #1 as stable (synchronous 200 OK — instant pointer switch!).
    await page.getByRole("button", { name: "Set as stable" }).click();
    await expect(page.locator("#pub-dialog")).toBeVisible();
    await page.locator("#pub-dialog button.pub-stable").click();
    await expect(page.locator(".pub-build .pub-role.stable")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator(".pub-version")).toContainText("v0.1.0-dev.1");

    // Build #2: select ONLY gizlet.toml (0.2.0) + .gzl — store/icon.png auto-reuses previous release!
    const [uploadChooser2] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: /Choose files/ }).click(),
    ]);
    await uploadChooser2.setFiles([v2.tomlPath, v2.gzlPath]);
    await expect(page.locator(".pub-art")).toContainText("Reused from previous release");

    // Fault injection 1: non-JSON HTML 413 on blob upload must NOT deadlock the UI!
    let mode: "html413" | "flaky" | "pass" = "html413";
    let flakyHits = 0;
    const blobRoute = `**/api/v1/gizlets/gizlet.io/${handle}/${slug}/builds/*/blobs/*/*`;
    await page.route(blobRoute, async (route) => {
      if (mode === "html413") {
        await route.fulfill({ status: 413, contentType: "text/html", body: "<html><body><h1>413 Request Entity Too Large</h1></body></html>" });
        return;
      }
      if (mode === "flaky") {
        flakyHits++;
        if (flakyHits === 1) {
          await route.fulfill({ status: 502, contentType: "text/html", body: "<html><body>502 Bad Gateway</body></html>" });
          return;
        }
        if (flakyHits === 2) {
          await route.fulfill({ status: 504, contentType: "text/html", body: "<html><body>504 Gateway Time-out</body></html>" });
          return;
        }
        if (flakyHits === 3) {
          await route.abort("failed");
          return;
        }
      }
      await route.continue();
    });

    await page.getByRole("button", { name: /Upload as build #2 \(v0\.2\.0-dev\.2\)/ }).click();
    await expect(page.locator("#message")).toContainText("413", { timeout: 10_000 });
    // UI unlocked cleanly, draft preserved, ready to retry as build #3!
    const retryBtn = page.getByRole("button", { name: /Upload as build #3 \(v0\.2\.0-dev\.3\)/ });
    await expect(retryBtn).toBeEnabled({ timeout: 10_000 });

    // Fault injection 2: transient HTML 502, HTML 504, and network drop -> auto-retries and succeeds!
    mode = "flaky";
    await retryBtn.click();
    await expect(page.locator(".pub-build", { hasText: "v0.2.0-dev.3" }).locator(".pub-role.latest")).toBeVisible({ timeout: 30_000 });
    expect(flakyHits).toBe(4);
    await page.unroute(blobRoute);

    // Move stable pointer to v0.2.0-dev.3, then verify v0.1.0-dev.1 becomes previous_stable and roll back!
    const b3Row = page.locator(".pub-build", { hasText: "v0.2.0-dev.3" });
    await b3Row.getByRole("button", { name: "Set as stable" }).click();
    await page.locator("#pub-dialog button.pub-stable").click();
    await expect(b3Row.locator(".pub-role.stable")).toBeVisible({ timeout: 10_000 });

    const b1Row = page.locator(".pub-build", { hasText: "v0.1.0-dev.1" });
    await expect(b1Row.locator(".pub-role.previous_stable")).toBeVisible();
    await b1Row.getByRole("button", { name: "Roll back to stable" }).click();
    await page.locator("#pub-dialog button.pub-stable").click();
    await expect(b1Row.locator(".pub-role.stable")).toBeVisible({ timeout: 10_000 });
    await expect(page.locator(".pub-version")).toContainText("v0.1.0-dev.1");

    // Edit the Gizlet ID inside the Settings tab.
    await page.locator('[data-tab="settings"]').click();
    const idInput = page.locator("#gm-link-input");
    await expect(idInput).toHaveValue(gizletId);
    await idInput.fill(nextGizletId);
    await expect(page.locator("#gm-link-form .link-state")).toContainText("is free", { timeout: 10_000 });
    await page.locator('#gm-link-form button[type="submit"]').click();
    await expect(page.locator("#gm-id-pill")).toContainText(nextGizletId);

    // Both the new Gizlet ID and the hosted gizlet's public page open its store page.
    await page.goto(`/${nextGizletId}`);
    await ready(page, "gizlet");
    await expect(page.locator(".gz-get")).toContainText("Gizlet OS 0.5.3");

    // On a phone-sized viewport, the management page has zero horizontal overflow and shows .pub-narrow.
    await page.goto(`/account/gizlets/gizlet.io/${handle}/${slug}`);
    await ready(page, "gizlet-manage");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator(".pub-narrow")).toBeVisible();
    await expect(page.locator(".pub-drop")).toBeHidden();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(overflow).toBe(false);
    // Filter out expected injected 413/502/504/network console errors from fault injection.
    const unexpected = problems.filter((p) => !/(413|502|504|ERR_FAILED|Failed to load resource)/.test(p));
    expect(unexpected).toEqual([]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
