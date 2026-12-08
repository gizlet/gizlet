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

function aarch64Elf(): Buffer {
  const b = Buffer.alloc(64);
  b[0] = 0x7f; b[1] = 0x45; b[2] = 0x4c; b[3] = 0x46; // \x7fELF
  b[4] = 2; // 64-bit
  b[5] = 1; // little-endian
  b[6] = 1; // version
  b.writeUInt16LE(2, 16); // ET_EXEC
  b.writeUInt16LE(183, 18); // EM_AARCH64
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

function makeProject(dir: string, id: string, slug: string, handle: string) {
  const root = join(dir, slug);
  mkdirSync(join(root, "store"), { recursive: true });
  mkdirSync(join(root, "dist"), { recursive: true });
  const toml = [
    `id = "${id}"`,
    `name = "Browser Snail"`,
    `version = "0.1.0"`,
    `description = "Uploaded from the web publish console."`,
    `icon = "store/icon.png"`,
    `hosted = "gizlet.io/${handle.toLowerCase()}/${slug}"`,
    "",
    "[[packages]]",
    `target = "aarch64-unknown-linux-gnu"`,
    `tier = "lite"`,
    `entry = "bin/game"`,
  ].join("\n");
  writeFileSync(join(root, "gizlet.toml"), toml);
  writeFileSync(join(root, "store", "icon.png"), validPng256());

  const manifest = Buffer.from(JSON.stringify({
    schema: 1,
    id,
    name: "Browser Snail",
    version: "0.1.0",
    target: "aarch64-unknown-linux-gnu",
    tier: "lite",
    entry: "bin/game",
  }, null, 2));
  const bin = aarch64Elf();
  const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  const checksums = Buffer.from(`${sha(manifest)}  manifest.json\n${sha(bin)}  bin/game\n`);
  const gzl = storeZip([
    { name: "manifest.json", data: manifest },
    { name: "bin/game", data: bin, mode: 0o100755 },
    { name: "CHECKSUMS", data: checksums },
  ]);
  writeFileSync(join(root, "dist", `${slug}-os.gzl`), gzl);
  return root;
}

test("publish console creates a hosted gizlet, uploads a project folder, promotes stable, and adapts to phone width", async ({ page, baseURL, problems }) => {
  const suffix = Math.random().toString(36).slice(2, 8);
  const email = `pub-${suffix}@example.test`;
  const handle = `pub${suffix}`;
  const slug = `snail-${suffix}`;
  const id = `io.gizlet.pub${suffix}`;
  await page.context().setExtraHTTPHeaders({ "cf-connecting-ip": "192.0.2.158" });

  const signup = await page.request.post("/api/v1/auth/sign-up/email", {
    headers: { origin: baseURL! },
    data: { email, password: "publish console test 1", name: "Publish Tester", callbackURL: "/publish" },
  });
  expect(signup.ok()).toBe(true);
  const mail = await (await page.request.get(`/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json();
  await page.goto(mail.link);
  await ready(page, "publish");

  const setHandle = await page.request.put("/api/v1/me/handle", { headers: { origin: baseURL! }, data: { handle } });
  expect(setHandle.ok()).toBe(true);

  const tmp = mkdtempSync(join(tmpdir(), "gizlet-pub-e2e-"));
  try {
    const projectDir = makeProject(tmp, id, slug, handle);

    // Account → Gizlets offers the publish console even without GitHub linked.
    await page.goto("/account#gizlets");
    await ready(page, "account");
    await expect(page.locator("#panel-gizlets a[href='/publish']")).toBeVisible();

    await page.goto("/publish");
    await ready(page, "publish");
    await expect(page.locator("#pub-state")).toContainText("No hosted gizlets yet");

    // Create the hosted gizlet by picking the project folder.
    await page.getByRole("button", { name: "New gizlet" }).click();
    await expect(page.locator("#pub-dialog")).toBeVisible();
    const [createChooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.locator("#pub-dialog").getByRole("button", { name: "Choose folder" }).click(),
    ]);
    await createChooser.setFiles(projectDir);
    await expect(page.locator("#pub-dialog")).toContainText(id);
    await page.locator("#pub-dialog").getByRole("button", { name: "Create" }).click();

    await expect(page.locator("#pub-key")).toHaveText(`gizlet.io/${handle}/${slug}`);

    // Choose the project folder to upload build #1.
    const [uploadChooser] = await Promise.all([
      page.waitForEvent("filechooser"),
      page.getByRole("button", { name: "Choose folder" }).click(),
    ]);
    await uploadChooser.setFiles(projectDir);
    await expect(page.locator(".pub-pkg")).toContainText("aarch64-unknown-linux-gnu · lite");
    await page.getByRole("button", { name: /Upload as build #1/ }).click();

    // Build #1 finishes checking and becomes Latest dev.
    await expect(page.locator(".pub-build .pub-role.latest")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".pub-build .pub-tag")).toContainText("v0.1.0-dev.1");

    // Promote build #1 to stable 0.1.0.
    await page.getByRole("button", { name: /Publish stable 0\.1\.0/ }).click();
    await expect(page.locator("#pub-dialog")).toBeVisible();
    await page.locator("#pub-dialog button.pub-stable").click();
    await expect(page.locator(".pub-build .pub-role.stable")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".pub-version")).toContainText("0.1.1");

    // Verify the hosted gizlet's public page shows the minimum OS / Launcher notice.
    await page.goto(`/${handle}/${slug}`);
    await ready(page, "gizlet");
    await expect(page.locator(".gz-get")).toContainText("Gizlet OS 0.5.3");

    // Back to /publish on a phone-sized viewport: upload card tells user to upload from a computer.
    await page.goto("/publish");
    await ready(page, "publish");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator(".pub-narrow")).toBeVisible();
    await expect(page.locator(".pub-drop")).toBeHidden();
    expect(problems).toEqual([]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
