// Unit tests for public/static/app/zip-patch.js: zero-copy client-side ZIP patching
// of manifest.json ("version") and CHECKSUMS, verified against the Worker's checkPackage().
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";
import { checkPackage, entryStream, readDirectory, WEB_TARGET } from "../../src/check.ts";
import { bucketEnv } from "./zip-fixture.ts";
import { crc32, patchZipVersion, readAssetMeta, readManifest } from "../../public/static/app/zip-patch.js";

const enc = new TextEncoder();
const sha256Hex = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

interface EntrySpec {
  name: string;
  data: Uint8Array;
  method?: 0 | 8;
  mode?: number;
  dataDescriptor?: boolean;
  dosTime?: number;
  dosDate?: number;
}

function makeZip(entries: EntrySpec[]): Uint8Array {
  const locals: Uint8Array[] = [];
  const cds: Uint8Array[] = [];
  let offset = 0;

  for (const e of entries) {
    const method = e.method ?? 0;
    const raw = e.data;
    const comp = method === 8 ? new Uint8Array(deflateRawSync(raw)) : raw;
    const crc = crc32(raw);
    const nameB = enc.encode(e.name);
    const flags = e.dataDescriptor ? 0x08 : 0;
    const dosTime = e.dosTime ?? 0x1234;
    const dosDate = e.dosDate ?? 0x5678;
    const mode = e.mode ?? 0o100644;

    const lfh = new Uint8Array(30 + nameB.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, flags, true);
    lv.setUint16(8, method, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, e.dataDescriptor ? 0 : crc, true);
    lv.setUint32(18, e.dataDescriptor ? 0 : comp.length, true);
    lv.setUint32(22, e.dataDescriptor ? 0 : raw.length, true);
    lv.setUint16(26, nameB.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameB, 30);

    locals.push(lfh, comp);
    let ddLen = 0;
    if (e.dataDescriptor) {
      const dd = new Uint8Array(16);
      const dv = new DataView(dd.buffer);
      dv.setUint32(0, 0x08074b50, true);
      dv.setUint32(4, crc, true);
      dv.setUint32(8, comp.length, true);
      dv.setUint32(12, raw.length, true);
      locals.push(dd);
      ddLen = 16;
    }

    const cd = new Uint8Array(46 + nameB.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, (3 << 8) | 20, true); // Unix creator
    cv.setUint16(6, 20, true);
    cv.setUint16(8, flags, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, comp.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameB.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, (mode << 16) >>> 0, true);
    cv.setUint32(42, offset, true);
    cd.set(nameB, 46);
    cds.push(cd);

    offset += lfh.length + comp.length + ddLen;
  }

  const cdOffset = offset;
  const cdSize = cds.reduce((n, b) => n + b.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, cdOffset, true);
  ev.setUint16(20, 0, true);

  const total = cdOffset + cdSize + 22;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of [...locals, ...cds, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

function makeGizletZip(
  version: string,
  extraFiles: EntrySpec[] = [],
): Uint8Array {
  const html = enc.encode("<!doctype html><html><body>hi</body></html>");
  const manifest = enc.encode(
    `${JSON.stringify(
      { schema: 2, kind: "app", id: "io.gizlet.sample", name: "Sample", version, runtime: 1, target: WEB_TARGET, tier: "full", entry: "index.html" },
      null,
      2,
    )}\n`,
  );
  const all: EntrySpec[] = [
    { name: "index.html", data: html, method: 8, mode: 0o100755, dataDescriptor: true },
    ...extraFiles,
    { name: "manifest.json", data: manifest, method: 8, mode: 0o100644 },
  ];
  const checksums = enc.encode(
    `${all
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((f) => `${sha256Hex(f.data)}  ${f.name}`)
      .join("\n")}\n`,
  );
  return makeZip([...all, { name: "CHECKSUMS", data: checksums, method: 0, mode: 0o100644 }]);
}

test("patchZipVersion updates manifest.json + CHECKSUMS, preserves Unix 0o755 + data descriptors + deflated entries, and passes checkPackage", async () => {
  const raw = makeGizletZip("0.2.0", [
    { name: "bin/helper", data: enc.encode("#!/bin/sh\necho ok\n"), method: 0, mode: 0o100755, dosTime: 0x2222, dosDate: 0x4444 },
    { name: "assets/data.bin", data: new Uint8Array(4096).fill(0x5a), method: 8, mode: 0o100644, dataDescriptor: true },
  ]);
  const blob = new Blob([raw]);

  const m0 = await readManifest(blob);
  assert.equal(m0.version, "0.2.0");
  assert.equal(m0.id, "io.gizlet.sample");

  const { blob: patchedBlob, patched } = await patchZipVersion(blob, "0.2.0-dev.7");
  assert.equal(patched, true);

  const m1 = await readManifest(patchedBlob);
  assert.equal(m1.version, "0.2.0-dev.7");

  const outBytes = new Uint8Array(await patchedBlob.arrayBuffer());
  const env = bucketEnv({ k: outBytes });
  const entries = await readDirectory(env, "k", outBytes.length);

  const helper = entries.find((e) => e.name === "bin/helper")!;
  assert.equal(helper.mode! & 0o777, 0o755);
  assert.equal(await new Response(await entryStream(env, "k", helper)).text(), "#!/bin/sh\necho ok\n");

  const idx = entries.find((e) => e.name === "index.html")!;
  assert.equal(idx.mode! & 0o777, 0o755);

  const dataEntry = entries.find((e) => e.name === "assets/data.bin")!;
  assert.deepEqual(new Uint8Array(await new Response(await entryStream(env, "k", dataEntry)).arrayBuffer()), new Uint8Array(4096).fill(0x5a));

  // Verify CHECKSUMS has the updated sha256 for manifest.json
  const manifestEntry = entries.find((e) => e.name === "manifest.json")!;
  const manifestBytes = new Uint8Array(await new Response(await entryStream(env, "k", manifestEntry)).arrayBuffer());
  const csEntry = entries.find((e) => e.name === "CHECKSUMS")!;
  const csText = await new Response(await entryStream(env, "k", csEntry)).text();
  assert.ok(csText.includes(`${sha256Hex(manifestBytes)}  manifest.json`), csText);

  const check = await checkPackage(env, "k", "sample.gzl", outBytes.length, {
    id: "io.gizlet.sample",
    name: "Sample",
    kind: "app",
    version: "0.2.0-dev.7",
    runtime: 1,
    target: WEB_TARGET,
    tier: "full",
    entry: "index.html",
  });
  assert.deepEqual(check, { errors: [], warnings: [] });
});

test("patchZipVersion is a no-op when manifest.json already has the target version", async () => {
  const raw = makeGizletZip("0.3.0-dev.4");
  const blob = new Blob([raw]);
  const res = await patchZipVersion(blob, "0.3.0-dev.4");
  assert.equal(res.patched, false);
  assert.equal(res.blob, blob);
});

test("patchZipVersion handles a 2,000-file package with coalesced zero-copy slices and passes checkPackage", async () => {
  const extras: EntrySpec[] = Array.from({ length: 2000 }, (_, i) => ({
    name: `assets/tile_${String(i).padStart(4, "0")}.txt`,
    data: enc.encode(`tile-${i}`),
    method: i % 2 === 0 ? 0 : 8,
    mode: i % 10 === 0 ? 0o100755 : 0o100644,
  }));
  const raw = makeGizletZip("1.0.0", extras);
  const blob = new Blob([raw]);

  let sliceCalls = 0;
  const origSlice = blob.slice.bind(blob);
  blob.slice = (...args: Parameters<Blob["slice"]>) => {
    sliceCalls++;
    return origSlice(...args);
  };

  const t0 = performance.now();
  const { blob: patchedBlob, patched } = await patchZipVersion(blob, "1.0.0-dev.42");
  const elapsed = performance.now() - t0;
  assert.equal(patched, true);
  assert.ok(sliceCalls < 20, `expected <20 slice calls for 2,000-file archive, got ${sliceCalls}`);
  assert.ok(elapsed < 5000, `expected fast patching, took ${elapsed.toFixed(1)}ms`);

  const outBytes = new Uint8Array(await patchedBlob.arrayBuffer());
  const env = bucketEnv({ k: outBytes });
  const check = await checkPackage(env, "k", "sample-2000.gzl", outBytes.length, {
    id: "io.gizlet.sample",
    name: "Sample",
    kind: "app",
    version: "1.0.0-dev.42",
    runtime: 1,
    target: WEB_TARGET,
    tier: "full",
    entry: "index.html",
  });
  assert.deepEqual(check, { errors: [], warnings: [] });
});

test("patchZipVersion rejects non-ZIP and missing-CHECKSUMS archives", async () => {
  await assert.rejects(() => patchZipVersion(new Blob([enc.encode("not a zip")]), "0.1.0-dev.1"), /not a ZIP archive/);

  const noChecksums = makeZip([{ name: "manifest.json", data: enc.encode('{"version":"0.1.0"}') }]);
  await assert.rejects(() => patchZipVersion(new Blob([noChecksums]), "0.1.0-dev.1"), /CHECKSUMS/);
});

test("readAssetMeta reads asset.json from .gzla and patchZipVersion stamps schema 4 + resolvedAssets in one zero-copy pass", async () => {
  const assetMeta = { schema: 1, id: "io.gizlet.sample", name: "audio", mount: "assets/audio" };
  const assetMetaBytes = enc.encode(`${JSON.stringify(assetMeta, null, 2)}\n`);
  const audioData = enc.encode("RIFFWAVE");
  const assetChecksums = enc.encode(
    `${sha256Hex(assetMetaBytes)}  asset.json\n${sha256Hex(audioData)}  bgm.wav\n`,
  );
  const gzla = makeZip([
    { name: "asset.json", data: assetMetaBytes, method: 8 },
    { name: "bgm.wav", data: audioData, method: 0 },
    { name: "CHECKSUMS", data: assetChecksums, method: 0 },
  ]);
  const parsed = await readAssetMeta(new Blob([gzla]));
  assert.deepEqual(parsed, assetMeta);

  const badGzla = makeZip([{ name: "asset.json", data: enc.encode('{"schema":2,"id":"x","name":"a","mount":"b"}') }]);
  await assert.rejects(() => readAssetMeta(new Blob([badGzla])), /invalid asset\.json/);

  const resolvedAssets = [{ name: "audio", mount: "assets/audio", sha256: sha256Hex(gzla), size: gzla.length }];
  const raw = makeGizletZip("0.2.0");
  const { blob: patchedBlob, manifest, patched } = await patchZipVersion(new Blob([raw]), "0.2.0-dev.9", resolvedAssets);
  assert.equal(patched, true);
  assert.equal(manifest.schema, 4);
  assert.equal(manifest.kind, "app");
  assert.equal(manifest.version, "0.2.0-dev.9");
  assert.deepEqual(manifest.assets, resolvedAssets);

  // Calling again with identical targetVersion and resolvedAssets is a zero-copy no-op.
  const second = await patchZipVersion(patchedBlob, "0.2.0-dev.9", resolvedAssets);
  assert.equal(second.patched, false);
  assert.equal(second.blob, patchedBlob);

  // Updating resolvedAssets digest even with the same version triggers a patch.
  const nextAssets = [{ name: "audio", mount: "assets/audio", sha256: "f".repeat(64), size: 999 }];
  const third = await patchZipVersion(patchedBlob, "0.2.0-dev.9", nextAssets);
  assert.equal(third.patched, true);
  assert.deepEqual(third.manifest.assets, nextAssets);
});

test("patchZipVersion stamps Schema 5 mixed hosted+local slots, preserves non-hosted slots on partial updates and version-only patches", async () => {
  const detect = [{ dirs: ["gtasa", "gtasa_zh"], files: ["libGTASA.so", "CINFO.BIN"] }];
  const fullResolved = [
    {
      name: "gamedata",
      title: "GTA: San Andreas Data",
      titles: { "zh-CN": "圣安地列斯游戏数据" },
      kind: "dir",
      mount: "",
      download: false,
      required: true,
      detect,
    },
    {
      name: "zh-patch",
      title: "Simplified Chinese UI Pack",
      titles: { "zh-CN": "简体中文界面扩展包" },
      kind: "dir",
      mount: "patches/zh",
      download: true,
      required: false,
      size: 4096,
      sha256: "a".repeat(64),
      file: "io.gizlet.sample-assets-zh-patch.gzla",
      reused: false,
    },
  ];
  const raw = makeGizletZip("0.1.0");
  const { blob: s5Blob, manifest: m1, patched } = await patchZipVersion(new Blob([raw]), "0.1.0-dev.1", fullResolved);
  assert.equal(patched, true);
  assert.equal(m1.schema, 5);
  assert.equal(m1.version, "0.1.0-dev.1");
  assert.deepEqual(m1.assets, [
    {
      name: "gamedata",
      title: "GTA: San Andreas Data",
      titles: { "zh-CN": "圣安地列斯游戏数据" },
      kind: "dir",
      mount: "",
      download: false,
      required: true,
      detect,
    },
    {
      name: "zh-patch",
      title: "Simplified Chinese UI Pack",
      titles: { "zh-CN": "简体中文界面扩展包" },
      kind: "dir",
      mount: "patches/zh",
      download: true,
      required: false,
      size: 4096,
      sha256: "a".repeat(64),
    },
  ]);

  // Identical call is a zero-copy no-op.
  const noop = await patchZipVersion(s5Blob, "0.1.0-dev.1", fullResolved);
  assert.equal(noop.patched, false);
  assert.equal(noop.blob, s5Blob);

  // Version-only patch (resolvedAssets = null) preserves Schema 5 + non-hosted slot untouched.
  const verOnly = await patchZipVersion(s5Blob, "0.1.0-dev.2");
  assert.equal(verOnly.patched, true);
  assert.equal(verOnly.manifest.schema, 5);
  assert.equal(verOnly.manifest.version, "0.1.0-dev.2");
  assert.deepEqual(verOnly.manifest.assets, m1.assets);

  // Authoritative replacement (default): removing a download=false slot while reusing a prior Schema 5 .gzl
  // drops the deleted local slot and downgrades cleanly to schema 4 when only Schema 4 hosted slots remain.
  const removedLocal = await patchZipVersion(verOnly.blob, "0.1.0-dev.3", [
    { name: "zh-patch", mount: "patches/zh", size: 8192, sha256: "b".repeat(64) },
  ]);
  assert.equal(removedLocal.patched, true);
  assert.equal(removedLocal.manifest.schema, 4);
  assert.deepEqual(removedLocal.manifest.assets, [
    { name: "zh-patch", mount: "patches/zh", size: 8192, sha256: "b".repeat(64) },
  ]);

  // Explicit opt-in mergeHostedOnly: updates only the hosted slot digest while preserving download=false slot & Schema 5 fields.
  const partial = await patchZipVersion(
    verOnly.blob,
    "0.1.0-dev.4",
    [{ name: "zh-patch", mount: "patches/zh", size: 8192, sha256: "b".repeat(64) }],
    { mergeHostedOnly: true },
  );
  assert.equal(partial.patched, true);
  assert.equal(partial.manifest.schema, 5);
  assert.deepEqual(partial.manifest.assets[0], m1.assets[0]);
  assert.equal(partial.manifest.assets[1].size, 8192);
  assert.equal(partial.manifest.assets[1].sha256, "b".repeat(64));
  assert.equal(partial.manifest.assets[1].title, "Simplified Chinese UI Pack");
  assert.equal(partial.manifest.assets[1].required, false);

  // mergeHostedOnly rejects non-hosted or unknown slot names.
  await assert.rejects(
    () => patchZipVersion(verOnly.blob, "0.1.0-dev.5", [{ name: "missing", mount: "x", size: 1, sha256: "c".repeat(64) }], { mergeHostedOnly: true }),
    /does not match an existing hosted slot/,
  );
  await assert.rejects(
    () => patchZipVersion(verOnly.blob, "0.1.0-dev.5", [{ name: "gamedata", mount: "", download: false }], { mergeHostedOnly: true }),
    /cannot include non-hosted asset/,
  );
});

test("patchZipVersion preserves generic = true on Schema 5 descriptors and passes checkPackage", async () => {
  const genericManifest = {
    schema: 5,
    kind: "app",
    runtime: 1,
    id: "io.gizlet.platform.nes",
    name: "NES ROM Runner",
    version: "0.1.0",
    platform: "nes",
    target: "aarch64-unknown-linux-gnu",
    tier: "lite",
    runner: "github.com/gizlet/runtime-rag",
    args: ["--core", "nestopia"],
    entry: "rom/game.nes",
  };
  const manifestBytes = enc.encode(`${JSON.stringify(genericManifest, null, 2)}\n`);
  const checksumsBytes = enc.encode(`${sha256Hex(manifestBytes)}  manifest.json\n`);
  const raw = makeZip([
    { name: "manifest.json", data: manifestBytes, method: 8 },
    { name: "CHECKSUMS", data: checksumsBytes, method: 0 },
  ]);

  const detect = [{ extensions: [".nes", ".unf"], dirs: ["nes", "fc"], exclude: ["bios.nes"] }];
  const resolvedAssets = [
    {
      name: "rom",
      mount: "rom/game.nes",
      kind: "file" as const,
      download: false,
      required: true,
      generic: true,
      detect,
    },
  ];
  const { blob: patchedBlob, manifest, patched } = await patchZipVersion(new Blob([raw]), "0.1.0-dev.1", resolvedAssets);
  assert.equal(patched, true);
  assert.equal(manifest.schema, 5);
  assert.equal(manifest.assets.length, 1);
  assert.equal(manifest.assets[0].generic, true);
  assert.deepEqual(manifest.assets[0].detect, detect);

  const outBytes = new Uint8Array(await patchedBlob.arrayBuffer());
  const env = bucketEnv({ k: outBytes });
  const check = await checkPackage(env, "k", "nes-runner.gzl", outBytes.length, {
    id: "io.gizlet.platform.nes",
    name: "NES ROM Runner",
    kind: "app",
    version: "0.1.0-dev.1",
    runtime: 1,
    platform: "nes",
    target: "aarch64-unknown-linux-gnu",
    tier: "lite",
    runner: "github.com/gizlet/runtime-rag",
    args: ["--core", "nestopia"],
    entry: "rom/game.nes",
    assets: [
      {
        name: "rom",
        mount: "rom/game.nes",
        kind: "file",
        download: false,
        required: true,
        generic: true,
        detect,
      },
    ],
  });
  assert.deepEqual(check, { errors: [], warnings: [] });
});
