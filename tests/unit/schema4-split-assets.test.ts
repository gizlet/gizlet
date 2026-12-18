import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { checkAssetPack, checkPackage, WEB_TARGET } from "../../src/check.ts";
import { featured, getGizlet, getReleaseAssets, gizletDetail, listGizlets, packageJson } from "../../src/db.ts";
import type { Env } from "../../src/env.ts";
import { githubAssetKey, githubAssetTempPrefix, pruneRevisions, TAINTED_LINEAGE_CTE } from "../../src/r2.ts";
import { assetFile, parseGizletToml } from "../../src/schema.ts";
import { createTestPg, testEnv } from "./pg-test.ts";
import { bucketEnv, zip } from "./zip-fixture.ts";

const enc = new TextEncoder();
const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

const OS_TARGET = "aarch64-unknown-linux-gnu";

function elf(salt = 0): Uint8Array {
  const b = new Uint8Array(64);
  b.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1], 0);
  b[16] = 2;
  b[18] = 183;
  b[63] = salt;
  return b;
}

function makeGzla(
  meta: Record<string, unknown>,
  files: Record<string, string | Uint8Array>,
  opts: { omitFromChecksums?: string[]; extraChecksumLine?: string; extraEntries?: Record<string, string | Uint8Array> } = {},
): { bytes: Uint8Array; sha256: string; size: number } {
  const metaBytes = enc.encode(`${JSON.stringify(meta, null, 2)}\n`);
  const entries: Record<string, Uint8Array> = { "asset.json": metaBytes };
  for (const [k, v] of Object.entries(files)) {
    entries[k] = typeof v === "string" ? enc.encode(v) : v;
  }
  const omitted = new Set(opts.omitFromChecksums ?? []);
  const lines = Object.keys(entries)
    .filter((k) => !omitted.has(k))
    .sort()
    .map((k) => `${sha256(entries[k]!)}  ${k}`);
  if (opts.extraChecksumLine) lines.push(opts.extraChecksumLine);
  const all: Record<string, string | Uint8Array> = {
    ...entries,
    ...(opts.extraEntries ?? {}),
    CHECKSUMS: `${lines.join("\n")}\n`,
  };
  const bytes = zip(all);
  return { bytes, sha256: sha256(bytes), size: bytes.length };
}

function makeGzl(
  manifest: Record<string, unknown>,
  files: Record<string, string | Uint8Array>,
  modes: Record<string, number> = {},
): { bytes: Uint8Array; sha256: string; size: number } {
  const manifestBytes = enc.encode(`${JSON.stringify(manifest, null, 2)}\n`);
  const entries: Record<string, Uint8Array> = { "manifest.json": manifestBytes };
  for (const [k, v] of Object.entries(files)) {
    entries[k] = typeof v === "string" ? enc.encode(v) : v;
  }
  const lines = Object.keys(entries)
    .sort()
    .map((k) => `${sha256(entries[k]!)}  ${k}`);
  const bytes = zip({ ...entries, CHECKSUMS: `${lines.join("\n")}\n` }, false, modes);
  return { bytes, sha256: sha256(bytes), size: bytes.length };
}

test("schema 4: parseGizletToml validates [[assets]], packages[].assets, disjointness, runtime ban, and orphan ban", () => {
  const spec = parseGizletToml(`
    id = "io.gizlet.split-demo"
    name = "Split Demo"
    version = "0.2.0"

    [[assets]]
    name = "audio"
    mount = "assets/audio"

    [[assets]]
    name = "levels"
    mount = "assets/audio/hd"

    [[assets]]
    name = "root_pack"

    [[packages]]
    target = "${OS_TARGET}"
    tier = "lite"
    entry = "bin/game"
    assets = ["audio", "levels", "root_pack"]

    [[packages]]
    target = "${WEB_TARGET}"
    tier = "full"
    entry = "index.html"
    assets = ["audio"]
  `);
  assert.deepEqual(
    spec.assets?.map((a) => ({ name: a.name, mount: a.mount, file: a.file })),
    [
      { name: "audio", mount: "assets/audio", file: assetFile("io.gizlet.split-demo", "audio") },
      { name: "levels", mount: "assets/audio/hd", file: assetFile("io.gizlet.split-demo", "levels") },
      { name: "root_pack", mount: "", file: assetFile("io.gizlet.split-demo", "root_pack") },
    ],
  );
  assert.deepEqual(spec.packages[0]!.assets, ["audio", "levels", "root_pack"]);
  assert.deepEqual(spec.packages[1]!.assets, ["audio"]);

  // Unknown field in [[assets]] rejected
  assert.throws(
    () =>
      parseGizletToml(`
        id = "io.gizlet.bad-field"
        name = "Bad"
        version = "1.0.0"
        [[assets]]
        name = "audio"
        mount = "assets"
        files = ["assets/**"]
        [[packages]]
        target = "${OS_TARGET}"
        tier = "lite"
        entry = "bin/game"
        assets = ["audio"]
      `),
    /not a gizlet\.toml field/,
  );

  // Runtime cannot declare [[assets]]
  assert.throws(
    () =>
      parseGizletToml(`
        id = "io.gizlet.rt-bad"
        name = "RT"
        version = "1.0.0"
        kind = "runtime"
        [[assets]]
        name = "shared"
        mount = "shared"
        [[packages]]
        target = "${OS_TARGET}"
        tier = "lite"
        rootfs = "rt.sqfs"
        assets = ["shared"]
      `),
    /runtime/,
  );

  // Orphan [[assets]] not referenced by any package
  assert.throws(
    () =>
      parseGizletToml(`
        id = "io.gizlet.orphan"
        name = "Orphan"
        version = "1.0.0"
        [[assets]]
        name = "unused"
        mount = "assets/unused"
        [[packages]]
        target = "${OS_TARGET}"
        tier = "lite"
        entry = "bin/game"
      `),
    /unused|referenced/i,
  );

  // Invalid mount paths rejected (leading slash, parent traversal, .gizlet)
  assert.throws(
    () =>
      parseGizletToml(`
        id = "io.gizlet.bad-mount"
        name = "Bad Mount"
        version = "1.0.0"
        [[assets]]
        name = "audio"
        mount = "../outside"
        [[packages]]
        target = "${OS_TARGET}"
        tier = "lite"
        entry = "bin/game"
        assets = ["audio"]
      `),
    /mount/,
  );

  // .gizlet mount forbidden
  assert.throws(
    () =>
      parseGizletToml(`
        id = "io.gizlet.reserved"
        name = "Reserved"
        version = "1.0.0"
        [[assets]]
        name = "meta"
        mount = ".gizlet/assets"
        [[packages]]
        target = "${OS_TARGET}"
        tier = "lite"
        entry = "bin/game"
        assets = ["meta"]
      `),
    /\.gizlet/,
  );

  // Max 8 assets enforced
  const nine = Array.from({ length: 9 }, (_, i) => `[[assets]]\nname = "a${i}"\nmount = "m${i}"`).join("\n");
  const nineRefs = Array.from({ length: 9 }, (_, i) => `"a${i}"`).join(", ");
  assert.throws(
    () =>
      parseGizletToml(`
        id = "io.gizlet.too-many"
        name = "Too Many"
        version = "1.0.0"
        ${nine}
        [[packages]]
        target = "${OS_TARGET}"
        tier = "lite"
        entry = "bin/game"
        assets = [${nineRefs}]
      `),
    /8/,
  );
});

test("schema 4: checkAssetPack and checkPackage validate asset.json, CHECKSUMS, path disjointness, ancestor collisions, and runner entry in .gzla", async () => {
  const audio = makeGzla(
    { schema: 1, id: "io.gizlet.split", name: "audio", mount: "assets/audio" },
    { "bgm.ogg": "OggS-audio-bytes", "sfx/click.wav": "RIFF" },
  );
  const badVer = makeGzla({ schema: 1, id: "io.gizlet.split", name: "audio", mount: "assets/audio", version: "1.0.0" }, { "a.bin": "x" });
  const hasManifest = makeGzla(
    { schema: 1, id: "io.gizlet.split", name: "audio", mount: "assets/audio" },
    { "a.bin": "x", "manifest.json": "{}" },
  );
  const hasGizletDir = makeGzla(
    { schema: 1, id: "io.gizlet.split", name: "audio", mount: "assets/audio" },
    { ".gizlet/secret": "nope" },
  );
  const missingCs = makeGzla(
    { schema: 1, id: "io.gizlet.split", name: "audio", mount: "assets/audio" },
    { "a.bin": "x" },
    { omitFromChecksums: ["a.bin"] },
  );

  const gzlOk = makeGzl(
    {
      schema: 4,
      kind: "app",
      id: "io.gizlet.split",
      name: "Split",
      version: "1.0.0",
      runtime: 1,
      target: OS_TARGET,
      tier: "lite",
      entry: "bin/game",
      assets: [{ name: "audio", mount: "assets/audio", sha256: audio.sha256, size: audio.size }],
    },
    { "bin/game": elf(1) },
    { "bin/game": 0o100755 },
  );

  const gzlCollide = makeGzl(
    {
      schema: 4,
      kind: "app",
      id: "io.gizlet.split",
      name: "Split",
      version: "1.0.0",
      runtime: 1,
      target: OS_TARGET,
      tier: "lite",
      entry: "bin/game",
      assets: [{ name: "audio", mount: "assets/audio", sha256: audio.sha256, size: audio.size }],
    },
    { "bin/game": elf(2), "assets/audio/bgm.ogg": "dup" },
    { "bin/game": 0o100755 },
  );

  const gzlAncestor = makeGzl(
    {
      schema: 4,
      kind: "app",
      id: "io.gizlet.split",
      name: "Split",
      version: "1.0.0",
      runtime: 1,
      target: OS_TARGET,
      tier: "lite",
      entry: "bin/game",
      assets: [{ name: "audio", mount: "assets/audio", sha256: audio.sha256, size: audio.size }],
    },
    { "bin/game": elf(3), "assets/audio": "i am a regular file" },
    { "bin/game": 0o100755 },
  );

  const romPack = makeGzla(
    { schema: 1, id: "io.gizlet.rom", name: "rom", mount: "roms" },
    { "game.gba": new Uint8Array([1, 2, 3, 4]) },
  );
  const romGzl = makeGzl(
    {
      schema: 4,
      kind: "app",
      id: "io.gizlet.rom",
      name: "ROM Game",
      version: "1.0.0",
      runtime: 1,
      platform: "gba",
      target: OS_TARGET,
      tier: "lite",
      entry: "roms/game.gba",
      runner: "github.com/gizlet/mgba",
      runtimes: ["github.com/gizlet/mgba"],
      assets: [{ name: "rom", mount: "roms", sha256: romPack.sha256, size: romPack.size }],
    },
    {},
  );

  const env = bucketEnv({
    "asset/audio.gzla": audio.bytes,
    "asset/bad-ver.gzla": badVer.bytes,
    "asset/manifest.gzla": hasManifest.bytes,
    "asset/gizlet.gzla": hasGizletDir.bytes,
    "asset/missing-cs.gzla": missingCs.bytes,
    "pkg/ok.gzl": gzlOk.bytes,
    "pkg/collide.gzl": gzlCollide.bytes,
    "pkg/anc.gzl": gzlAncestor.bytes,
    "asset/rom.gzla": romPack.bytes,
    "pkg/rom.gzl": romGzl.bytes,
  });

  const checked = await checkAssetPack(env, "asset/audio.gzla", "io.gizlet.split-asset-audio.gzla", audio.size, {
    id: "io.gizlet.split",
    name: "audio",
    mount: "assets/audio",
    sha256: audio.sha256,
  });
  assert.deepEqual(checked.errors, []);
  assert.ok(checked.pack);
  assert.equal(checked.pack.entries, 4);

  for (const [key, pattern, obj] of [
    ["asset/bad-ver.gzla", /version/, badVer],
    ["asset/manifest.gzla", /manifest\.json/, hasManifest],
    ["asset/gizlet.gzla", /\.gizlet/, hasGizletDir],
    ["asset/missing-cs.gzla", /CHECKSUMS|missing/i, missingCs],
  ] as const) {
    const res = await checkAssetPack(env, key, "bad.gzla", obj.size, {
      id: "io.gizlet.split",
      name: "audio",
      mount: "assets/audio",
      sha256: obj.sha256,
    });
    assert.ok(res.errors.some((e) => pattern.test(e)), `${key}: ${JSON.stringify(res.errors)}`);
  }

  const okCheck = await checkPackage(env, "pkg/ok.gzl", "ok.gzl", gzlOk.size, {
    id: "io.gizlet.split",
    name: "Split",
    kind: "app",
    version: "1.0.0",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    entry: "bin/game",
    assets: [{ name: "audio", mount: "assets/audio", sha256: audio.sha256, size: audio.size }],
    checkedAssets: [checked.pack],
  });
  assert.deepEqual(okCheck.errors, []);

  const collideCheck = await checkPackage(env, "pkg/collide.gzl", "collide.gzl", gzlCollide.size, {
    id: "io.gizlet.split",
    name: "Split",
    kind: "app",
    version: "1.0.0",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    entry: "bin/game",
    assets: [{ name: "audio", mount: "assets/audio", sha256: audio.sha256, size: audio.size }],
    checkedAssets: [checked.pack],
  });
  assert.ok(collideCheck.errors.some((e) => /collid|overlap|conflict/i.test(e)), JSON.stringify(collideCheck.errors));

  const ancCheck = await checkPackage(env, "pkg/anc.gzl", "anc.gzl", gzlAncestor.size, {
    id: "io.gizlet.split",
    name: "Split",
    kind: "app",
    version: "1.0.0",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    entry: "bin/game",
    assets: [{ name: "audio", mount: "assets/audio", sha256: audio.sha256, size: audio.size }],
    checkedAssets: [checked.pack],
  });
  assert.ok(ancCheck.errors.some((e) => /collid|ancestor|file|directory/i.test(e)), JSON.stringify(ancCheck.errors));

  const romChecked = await checkAssetPack(env, "asset/rom.gzla", "io.gizlet.rom-asset-rom.gzla", romPack.size, {
    id: "io.gizlet.rom",
    name: "rom",
    mount: "roms",
    sha256: romPack.sha256,
  });
  assert.deepEqual(romChecked.errors, []);
  assert.ok(romChecked.pack);

  const romCheck = await checkPackage(env, "pkg/rom.gzl", "rom.gzl", romGzl.size, {
    id: "io.gizlet.rom",
    name: "ROM Game",
    kind: "app",
    platform: "gba",
    version: "1.0.0",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    entry: "roms/game.gba",
    runner: "github.com/gizlet/mgba",
    runtimes: ["github.com/gizlet/mgba"],
    assets: [{ name: "rom", mount: "roms", sha256: romPack.sha256, size: romPack.size }],
    checkedAssets: [romChecked.pack],
  });
  assert.deepEqual(romCheck.errors, []);
});

test("schema 4: db device split=1 gating, packageJson assets[], and r2 lineage/prune helpers", async () => {
  const db = await createTestPg();
  try {
    const repo = "github.com/owner/split-app";
    const tag = "v1.0.0";
    const assetSha = "a".repeat(64);
    const pkgSha = "b".repeat(64);
    const assetFilename = assetFile("io.gizlet.split-app", "audio");

    await db.pglite.exec(`
      INSERT INTO gizlets (repo, repository_id, owner, name_repo, app_id, name, kind, category, version, visibility, latest_tag, stable_tag, created_at, updated_at, checked_at)
      VALUES ('${repo}', 8001, 'owner', 'split-app', 'io.gizlet.split-app', 'Split App', 'app', 'game', '1.0.0', 'listed', '${tag}', '${tag}', to_timestamp(100), to_timestamp(100), to_timestamp(100));
      INSERT INTO releases (repo, tag, revision, version, status, source, mirrored, spec_json, published_at, updated_at)
      VALUES ('${repo}', '${tag}', 1, '1.0.0', 'ready', 'github', true, '{}'::jsonb, to_timestamp(100), to_timestamp(100));
      INSERT INTO packages (repo, tag, revision, target, tier, file, entry, size, sha256, object, assets_json, split)
      VALUES ('${repo}', '${tag}', 1, '${OS_TARGET}', 'lite', 'app.gzl', 'bin/game', 2048, '${pkgSha}', '${repo}/${tag}/1/app.gzl', '["audio"]'::jsonb, 1);
      INSERT INTO release_assets (repo, tag, revision, name, mount, file, size, sha256, object)
      VALUES ('${repo}', '${tag}', 1, 'audio', 'assets/audio', '${assetFilename}', 65536, '${assetSha}', '${githubAssetKey(repo, assetSha)}');
    `);

    const env = testEnv(db.pool) as unknown as Env;

    // Without split (maxSplit=0): hidden from device discovery & featured
    const hidden = await listGizlets(env, { target: OS_TARGET, tier: "lite", maxSplit: 0, limit: 20, offset: 0 });
    assert.equal(hidden.some((i) => i.repo === repo), false);
    const featHidden = await featured(env, { target: OS_TARGET, tier: "lite", maxSplit: 0 });
    assert.equal(featHidden.hero.some((i) => i.repo === repo), false);

    // With split=1 (maxSplit=1): visible in device discovery & featured
    const shown = await listGizlets(env, { target: OS_TARGET, tier: "lite", maxSplit: 1, limit: 20, offset: 0 });
    assert.equal(shown.some((i) => i.repo === repo), true);
    const featShown = await featured(env, { target: OS_TARGET, tier: "lite", maxSplit: 1 });
    assert.equal(featShown.hero.some((i) => i.repo === repo), true);

    // packageJson attaches immutable ?sha256= URL for each mounted .gzla
    const relAssets = await getReleaseAssets(env, repo, tag);
    assert.equal(relAssets.length, 1);
    const row = await getGizlet(env, repo);
    assert.ok(row);
    const pkgRow = (await db.pool.query("SELECT * FROM packages WHERE repo = $1", [repo])).rows[0] as never;
    const detail = await gizletDetail(env, row);
    assert.equal(detail.packages[0]?.assets?.length, 1);
    const pj = packageJson(env, pkgRow, undefined, relAssets);
    assert.deepEqual(pj.assets, [
      {
        name: "audio",
        kind: "dir",
        mount: "assets/audio",
        download: true,
        required: true,
        file: assetFilename,
        size: 65536,
        sha256: assetSha,
        url: `https://gizlet.io/assets/${repo}/${tag}/${assetFilename}?sha256=${assetSha}`,
      },
    ]);

    // TAINTED_LINEAGE_CTE includes both package sha256 and release_assets sha256 for a reported revision
    const tainted = (
      await db.pool.query<{ sha256: string }>(`${TAINTED_LINEAGE_CTE} SELECT sha256 FROM tainted ORDER BY sha256`, [repo, tag, 1])
    ).rows;
    assert.deepEqual(
      tainted.map((r) => r.sha256),
      [assetSha, pkgSha],
    );

    // pruneRevisions cleans old revision temp asset prefixes without touching current revision
    const deletedKeys: string[] = [];
    const oldAssetPrefix = githubAssetTempPrefix(repo, tag, 1);
    const curAssetPrefix = githubAssetTempPrefix(repo, tag, 2);
    const r2Env = {
      BUCKET: {
        async list({ prefix, delimiter }: { prefix: string; delimiter?: string }) {
          if (delimiter === "/") {
            if (prefix === `${repo}/${tag}/packages/`) return { objects: [], delimitedPrefixes: [], truncated: false };
            if (prefix === `${repo}/${tag}/assets/`) {
              return { objects: [], delimitedPrefixes: [oldAssetPrefix, curAssetPrefix], truncated: false };
            }
          }
          if (prefix === oldAssetPrefix) return { objects: [{ key: `${oldAssetPrefix}old.gzla` }], delimitedPrefixes: [], truncated: false };
          return { objects: [], delimitedPrefixes: [], truncated: false };
        },
        async delete(keys: string[]) {
          deletedKeys.push(...keys);
        },
      },
    } as unknown as Env;
    await pruneRevisions(r2Env, repo, tag, 2);
    assert.deepEqual(deletedKeys, [`${oldAssetPrefix}old.gzla`]);
  } finally {
    await db.close();
  }
});
