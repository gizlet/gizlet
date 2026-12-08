import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import { crc32, rewriteVersion, ZipRewriteError, type ZipSource } from "../../src/zip-rewrite.ts";

const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const enc = (s: string) => new TextEncoder().encode(s);

interface FileSpec {
  data: Uint8Array;
  deflate?: boolean;
  /** Write sizes and CRC in a data descriptor after the data (flag bit 3), as streaming packers do. */
  descriptor?: boolean;
}

/** A zip with correct CRCs, Unix modes and optional data descriptors, plus `prefix` bytes before it. */
function zip(files: Record<string, FileSpec>, prefix = new Uint8Array(0)): Uint8Array {
  const out: number[] = [...prefix];
  const central: number[] = [];
  const u16 = (o: number[], v: number) => o.push(v & 0xff, (v >> 8) & 0xff);
  const u32 = (o: number[], v: number) => o.push(v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff);
  for (const [name, f] of Object.entries(files)) {
    const data = f.deflate ? new Uint8Array(deflateRawSync(f.data)) : f.data;
    const crc = crc32(f.data);
    const flags = f.descriptor ? 8 : 0;
    const n = enc(name);
    const offset = out.length;
    u32(out, 0x04034b50); u16(out, 20); u16(out, flags); u16(out, f.deflate ? 8 : 0); u16(out, 0x6000); u16(out, 0x5a21);
    u32(out, f.descriptor ? 0 : crc); u32(out, f.descriptor ? 0 : data.length); u32(out, f.descriptor ? 0 : f.data.length);
    u16(out, n.length); u16(out, 0);
    out.push(...n, ...data);
    if (f.descriptor) { u32(out, 0x08074b50); u32(out, crc); u32(out, data.length); u32(out, f.data.length); }
    u32(central, 0x02014b50); u16(central, 0x031e); u16(central, 20); u16(central, flags); u16(central, f.deflate ? 8 : 0);
    u16(central, 0x6000); u16(central, 0x5a21); u32(central, crc); u32(central, data.length); u32(central, f.data.length);
    u16(central, n.length); u16(central, 0); u16(central, 0); u16(central, 0); u16(central, 0);
    u32(central, (0o100755 << 16) >>> 0); u32(central, offset);
    central.push(...n);
  }
  const dirOffset = out.length;
  out.push(...central);
  const count = Object.keys(files).length;
  u32(out, 0x06054b50); u16(out, 0); u16(out, 0); u16(out, count); u16(out, count); u32(out, central.length); u32(out, dirOffset); u16(out, 0);
  return new Uint8Array(out);
}

function source(bytes: Uint8Array): ZipSource {
  return {
    size: bytes.length,
    read: async (offset, length) => bytes.slice(offset, offset + length),
    stream: async (offset, length) => {
      // Two chunks, so a span crosses reads as it does from R2.
      const half = Math.floor(length / 2);
      const parts = [bytes.slice(offset, offset + half), bytes.slice(offset + half, offset + length)];
      return new ReadableStream({ pull(c) { const p = parts.shift(); if (p) c.enqueue(p); else c.close(); } });
    },
  };
}

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  const reader = stream.getReader();
  for (;;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); }
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}

/** Every entry of a zip, read through its central directory and checked against its local header and CRC. */
function unzip(b: Uint8Array): Map<string, { data: Uint8Array; mode: number; time: number }> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const at = b.length - 22;
  assert.equal(v.getUint32(at, true), 0x06054b50);
  const count = v.getUint16(at + 10, true);
  let p = v.getUint32(at + 16, true);
  assert.equal(p + v.getUint32(at + 12, true), at);
  const out = new Map<string, { data: Uint8Array; mode: number; time: number }>();
  for (let i = 0; i < count; i++) {
    assert.equal(v.getUint32(p, true), 0x02014b50);
    const method = v.getUint16(p + 10, true);
    const crc = v.getUint32(p + 16, true);
    const compressed = v.getUint32(p + 20, true);
    const nameLength = v.getUint16(p + 28, true);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nameLength));
    const offset = v.getUint32(p + 42, true);
    assert.equal(v.getUint32(offset, true), 0x04034b50, `${name}'s local header`);
    assert.equal(new TextDecoder().decode(b.subarray(offset + 30, offset + 30 + v.getUint16(offset + 26, true))), name);
    const start = offset + 30 + v.getUint16(offset + 26, true) + v.getUint16(offset + 28, true);
    const raw = b.slice(start, start + compressed);
    const data = method === 8 ? new Uint8Array(inflateRawSync(raw)) : raw;
    assert.equal(crc32(data), crc, `${name}'s CRC`);
    out.set(name, { data, mode: v.getUint32(p + 38, true) >>> 16, time: v.getUint16(p + 12, true) });
    p += 46 + nameLength + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return out;
}

function packageWith(manifestVersion: string, opts: { deflate?: boolean; descriptor?: boolean } = {}) {
  const binary = new Uint8Array(70_000).map((_, i) => (i * 31) % 251);
  const icon = enc("not really a png");
  const manifest = enc(JSON.stringify({ schema: 1, id: "io.gizlet.rocket-snail", name: "Rocket Snail", version: manifestVersion, target: "aarch64-unknown-linux-gnu", tier: "lite", entry: "bin/rocket-snail", icon: "icon.png" }));
  const checksums = enc([`${sha(binary)}  bin/rocket-snail`, `${sha(icon)}  icon.png`, `${sha(manifest)}  manifest.json`, ""].join("\n"));
  return {
    binary,
    icon,
    bytes: zip({
      "bin/rocket-snail": { data: binary, deflate: opts.deflate, descriptor: opts.descriptor },
      "manifest.json": { data: manifest, deflate: opts.deflate },
      "icon.png": { data: icon },
      CHECKSUMS: { data: checksums, deflate: opts.deflate, descriptor: opts.descriptor },
    }),
  };
}

for (const opts of [{}, { deflate: true }, { deflate: true, descriptor: true }]) {
  test(`rewriteVersion changes only the version (${JSON.stringify(opts)})`, async () => {
    const pkg = packageWith("0.1.0", opts);
    const out = await rewriteVersion(source(pkg.bytes), "0.2.0-dev.9");
    const bytes = await collect(out.body());
    assert.equal(bytes.length, out.size);
    const entries = unzip(bytes);
    assert.deepEqual([...entries.keys()].sort(), ["CHECKSUMS", "bin/rocket-snail", "icon.png", "manifest.json"]);
    const manifest = JSON.parse(new TextDecoder().decode(entries.get("manifest.json")!.data));
    assert.equal(manifest.version, "0.2.0-dev.9");
    assert.equal(manifest.id, "io.gizlet.rocket-snail");
    assert.deepEqual(Object.keys(manifest), ["schema", "id", "name", "version", "target", "tier", "entry", "icon"]);
    // CHECKSUMS still checks out for every file, the new manifest included.
    const lines = new TextDecoder().decode(entries.get("CHECKSUMS")!.data).trim().split("\n");
    for (const line of lines) {
      const [sum, path] = line.split("  ");
      assert.equal(sha(entries.get(path!)!.data), sum, path);
    }
    assert.deepEqual(entries.get("bin/rocket-snail")!.data, pkg.binary);
    assert.equal(entries.get("bin/rocket-snail")!.mode, 0o100755);
    assert.equal(entries.get("manifest.json")!.time, 0x6000);
    // The executable's local header, data and descriptor (the first entry, up to the next local header) are the original bytes.
    let next = 4;
    while (!(pkg.bytes[next] === 0x50 && pkg.bytes[next + 1] === 0x4b && pkg.bytes[next + 2] === 3 && pkg.bytes[next + 3] === 4)) next++;
    assert.deepEqual(bytes.slice(0, next), pkg.bytes.slice(0, next));
  });
}

test("rewriting twice gives the same bytes as rewriting once", async () => {
  const pkg = packageWith("0.1.0", { deflate: true });
  const dev = await collect((await rewriteVersion(source(pkg.bytes), "0.2.0-dev.9")).body());
  const stable = await collect((await rewriteVersion(source(dev), "0.2.0")).body());
  const direct = await collect((await rewriteVersion(source(pkg.bytes), "0.2.0")).body());
  assert.deepEqual(unzip(stable).get("manifest.json")!.data, unzip(direct).get("manifest.json")!.data);
  assert.deepEqual(unzip(stable).get("bin/rocket-snail")!.data, pkg.binary);
});

test("bytes before the first entry are kept, with every offset still right", async () => {
  const pkg = packageWith("0.1.0");
  const prefix = enc("#!/bin/sh\nexit 0\n");
  const withPrefix = zip({ "manifest.json": { data: enc('{"version":"1"}') }, CHECKSUMS: { data: enc(`${sha(enc('{"version":"1"}'))}  manifest.json\n`) } }, prefix);
  const out = await collect((await rewriteVersion(source(withPrefix), "2.0.0")).body());
  assert.deepEqual(out.slice(0, prefix.length), prefix);
  assert.equal(JSON.parse(new TextDecoder().decode(unzip(out).get("manifest.json")!.data)).version, "2.0.0");
  assert.ok(pkg);
});

test("packages that cannot be rewritten are refused", async () => {
  const noChecksums = zip({ "manifest.json": { data: enc("{}") } });
  await assert.rejects(rewriteVersion(source(noChecksums), "1.0.0"), (e) => e instanceof ZipRewriteError && /CHECKSUMS/.test(e.message));
  const notObject = zip({ "manifest.json": { data: enc("[1]") }, CHECKSUMS: { data: enc(`${sha(enc("[1]"))}  manifest.json\n`) } });
  await assert.rejects(rewriteVersion(source(notObject), "1.0.0"), /JSON object/);
  const noLine = zip({ "manifest.json": { data: enc("{}") }, CHECKSUMS: { data: enc("") } });
  await assert.rejects(rewriteVersion(source(noLine), "1.0.0"), /exactly one line/);
  await assert.rejects(rewriteVersion(source(enc("hello, not a zip at all")), "1.0.0"), /not a ZIP/);
});

test("oversized central directory and entry count are refused before reading the directory", async () => {
  const eocd = (count: number, dirSize: number, dirOffset: number) => {
    const buf = new Uint8Array(22);
    const v = new DataView(buf.buffer);
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, count, true);
    v.setUint16(10, count, true);
    v.setUint32(12, dirSize, true);
    v.setUint32(16, dirOffset, true);
    return buf;
  };
  const tailOnly = (size: number, tail: Uint8Array) => {
    const tailLength = Math.min(size, 22 + 0xffff);
    const tailBuf = new Uint8Array(tailLength);
    tailBuf.set(tail, tailLength - tail.length);
    let dirRead = false;
    return {
      size,
      read: async (offset: number, length: number) => {
        if (offset === size - tailLength && length === tailLength) return tailBuf;
        dirRead = true;
        throw new Error(`unexpected read at ${offset}+${length}`);
      },
      stream: async () => new ReadableStream<Uint8Array>(),
      wasDirRead: () => dirRead,
    };
  };
  const hugeDir = tailOnly(20 * 1024 * 1024, eocd(2, 9 * 1024 * 1024, 0));
  await assert.rejects(rewriteVersion(hugeDir, "1.0.0"), (e) => e instanceof ZipRewriteError && /central directory/.test(e.message));
  assert.equal(hugeDir.wasDirRead(), false);

  const tooMany = tailOnly(4 * 1024 * 1024, eocd(20_001, 1024, 0));
  await assert.rejects(rewriteVersion(tooMany, "1.0.0"), (e) => e instanceof ZipRewriteError && /20000/.test(e.message));
  assert.equal(tooMany.wasDirRead(), false);
});
