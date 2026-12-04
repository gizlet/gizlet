import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import { checkPackage, entryStream, readDirectory, WEB_TARGET } from "../../src/check.ts";
import type { Env } from "../../src/env.ts";

/** A zip of `files`, deflated when `deflate`, as the packers write them (Unix mode 0644). */
export function zip(files: Record<string, string | Uint8Array>, deflate = false): Uint8Array {
  const local: number[] = [];
  const central: number[] = [];
  const u16 = (out: number[], v: number) => out.push(v & 0xff, (v >> 8) & 0xff);
  const u32 = (out: number[], v: number) => out.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff);
  let count = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = typeof content === "string" ? new TextEncoder().encode(content) : content;
    const data = deflate ? new Uint8Array(deflateRawSync(raw)) : raw;
    const nameBytes = new TextEncoder().encode(name);
    const offset = local.length;
    u32(local, 0x04034b50); u16(local, 20); u16(local, 0); u16(local, deflate ? 8 : 0); u16(local, 0); u16(local, 0);
    u32(local, 0); u32(local, data.length); u32(local, raw.length); u16(local, nameBytes.length); u16(local, 0);
    local.push(...nameBytes, ...data);
    u32(central, 0x02014b50); u16(central, 0x031e); u16(central, 20); u16(central, 0); u16(central, deflate ? 8 : 0);
    u16(central, 0); u16(central, 0); u32(central, 0); u32(central, data.length); u32(central, raw.length);
    u16(central, nameBytes.length); u16(central, 0); u16(central, 0); u16(central, 0); u16(central, 0);
    u32(central, (0o100644 << 16) >>> 0); u32(central, offset);
    central.push(...nameBytes);
    count++;
  }
  const end: number[] = [];
  u32(end, 0x06054b50); u16(end, 0); u16(end, 0); u16(end, count); u16(end, count);
  u32(end, central.length); u32(end, local.length); u16(end, 0);
  return Uint8Array.from([...local, ...central, ...end]);
}

/** An Env whose BUCKET holds `objects`, with range reads. */
export function bucketEnv(objects: Record<string, Uint8Array>): Env {
  const get = async (key: string, opts?: { range?: { offset: number; length: number } }) => {
    const all = objects[key];
    if (!all) return null;
    const part = opts?.range ? all.slice(opts.range.offset, opts.range.offset + opts.range.length) : all;
    return { arrayBuffer: async () => part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength), body: new Blob([part]).stream() };
  };
  return { BUCKET: { get } } as unknown as Env;
}

const manifest = (entry: string, kind = "app") => JSON.stringify({ schema: 2, kind, id: "dev.test", name: "Test", version: "1.0.0", runtime: 1, target: WEB_TARGET, tier: "full", entry });
const expected = { id: "dev.test", name: "Test", version: "1.0.0", kind: "app" as const, runtime: 1, target: WEB_TARGET, tier: "full", entry: "index.html" };

async function check(files: Record<string, string>, exp = expected, size?: number) {
  const bytes = zip(files, true);
  return checkPackage(bucketEnv({ k: bytes }), "k", "web.gzl", size ?? bytes.length, exp);
}

test("a web package is an HTML page with no executable to check", async () => {
  const ok = await check({ "manifest.json": manifest("index.html"), "index.html": "<!doctype html>", "game.wasm": "\0asm" });
  assert.deepEqual(ok, { errors: [], warnings: [] });
});

test("a web package must start from an HTML page that it contains", async () => {
  const exp = { ...expected, entry: "game.wasm" };
  const notHtml = await check({ "manifest.json": manifest("game.wasm"), "game.wasm": "\0asm" }, exp);
  assert.match(notHtml.errors.join(), /not an HTML page/);
  const missing = await check({ "manifest.json": manifest("index.html") });
  assert.match(missing.errors.join(), /has no entry file "index.html"/);
});

test("a web package may not unpack to more than 512 MiB", async () => {
  const bytes = zip({ "manifest.json": manifest("index.html"), "index.html": "<!doctype html>", "game.data": "small" }, true);
  // Declare game.data as 600 MiB in the central directory, as a compressible asset would be.
  const view = new DataView(bytes.buffer);
  const name = new TextEncoder().encode("game.data");
  for (let p = 0; p + 46 <= bytes.length; p++) {
    if (view.getUint32(p, true) !== 0x02014b50) continue;
    const n = view.getUint16(p + 28, true);
    if (n === name.length && bytes.subarray(p + 46, p + 46 + n).every((b, i) => b === name[i])) view.setUint32(p + 24, 600 * 1024 * 1024, true);
  }
  const big = await checkPackage(bucketEnv({ k: bytes }), "k", "web.gzl", bytes.length, expected);
  assert.match(big.errors.join(), /unpacks to more than 512 MiB/);
});

test("only apps have web packages", async () => {
  const service = await check({ "manifest.json": manifest("index.html", "service"), "index.html": "x" }, { ...expected, kind: "service" });
  assert.match(service.errors.join(), /only apps can/);
});

test("entryStream gives a file's contents, stored or deflated", async () => {
  for (const deflate of [false, true]) {
    const bytes = zip({ "index.html": "<p>hello</p>".repeat(100), "empty.txt": "" }, deflate);
    const env = bucketEnv({ k: bytes });
    const entries = await readDirectory(env, "k", bytes.length);
    const page = entries.find((e) => e.name === "index.html")!;
    assert.equal(await new Response(await entryStream(env, "k", page)).text(), "<p>hello</p>".repeat(100));
    const empty = entries.find((e) => e.name === "empty.txt")!;
    assert.equal(await new Response(await entryStream(env, "k", empty)).text(), "");
  }
});

test("entryStream stops at the size an entry declares", async () => {
  for (const deflate of [false, true]) {
    const bytes = zip({ "bomb.txt": "x".repeat(64 * 1024) }, deflate);
    const env = bucketEnv({ k: bytes });
    const bomb = (await readDirectory(env, "k", bytes.length)).find((e) => e.name === "bomb.txt")!;
    // A publisher's archive that declares one byte for it.
    const lying = { ...bomb, size: 1 };
    await assert.rejects(new Response(await entryStream(env, "k", lying)).arrayBuffer());
  }
});
