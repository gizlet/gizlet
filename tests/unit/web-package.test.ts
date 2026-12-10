import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPackage, entryStream, readDirectory, WEB_TARGET } from "../../src/check.ts";
import { bucketEnv, zip } from "./zip-fixture.ts";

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
