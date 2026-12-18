import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { checkAssetPack, checkPackage, WEB_TARGET } from "../../src/check.ts";
import { featured, getGizlet, getReleaseAssets, gizletDetail, listAssetRules, listGizlets, packageJson } from "../../src/db.ts";
import type { Env } from "../../src/env.ts";
import { LOCALES, MESSAGES } from "../../src/i18n.ts";
import { TAINTED_LINEAGE_CTE } from "../../src/r2.ts";
import { assetFile, assetUsesSchema5, isLocalMountableAsset, mountsOverlap, packageAssetsSchema, packageSplitLevel, parseGizletToml, parseSplitBody, parseSplitQuery } from "../../src/schema.ts";
import { render as renderGizlet } from "../../public/static/app/views/gizlet.js";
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

function makeGzla(meta: Record<string, unknown>, files: Record<string, string | Uint8Array>) {
  const metaBytes = enc.encode(`${JSON.stringify(meta, null, 2)}\n`);
  const entries: Record<string, Uint8Array> = { "asset.json": metaBytes };
  for (const [k, v] of Object.entries(files)) {
    entries[k] = typeof v === "string" ? enc.encode(v) : v;
  }
  const lines = Object.keys(entries)
    .sort()
    .map((k) => `${sha256(entries[k]!)}  ${k}`);
  const bytes = zip({ ...entries, CHECKSUMS: `${lines.join("\n")}\n` });
  return { bytes, sha256: sha256(bytes), size: bytes.length };
}

function makeGzl(
  manifest: Record<string, unknown>,
  files: Record<string, string | Uint8Array>,
  modes: Record<string, number> = {},
) {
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

test("schema 5: parseGizletToml accepts all 4 Section 07 canonical examples and auto-selects minimal schema 4 vs 5", () => {
  // 1) pm-gta-sa: download=false root overlay + download=true optional DLC (non-local-mountable -> no overlap error!)
  const gtasa = parseGizletToml(`
    id = "io.gizlet.pm-gta-sa"
    name = "Grand Theft Auto: San Andreas"
    version = "0.1.0"
    kind = "app"
    category = "game"
    platform = "portmaster"

    [[assets]]
    name = "gamedata"
    title = "GTA: San Andreas Data"
    titles = { zh-CN = "圣安地列斯游戏数据" }
    mount = ""
    kind = "dir"
    download = false
    required = true

    [[assets.detect]]
    dirs = ["gtasa", "gtasa_zh", "GTA San Andreas"]
    files = ["libGTASA.so", "CINFO.BIN", "assets/Fonts/GTALICENSE-REGULAR.TTF"]

    [[assets]]
    name = "zh-patch"
    title = "Simplified Chinese UI Pack"
    titles = { zh-CN = "简体中文界面扩展包" }
    mount = "patches/zh"
    download = true
    required = false

    [[packages]]
    target = "${OS_TARGET}"
    tier = "lite"
    runner = "github.com/gizlet/runtime-pm"
    entry = "port.sh"
    assets = ["gamedata", "zh-patch"]
  `);
  assert.equal(gtasa.assets?.length, 2);
  assert.equal(gtasa.assets![0]!.download, false);
  assert.equal(gtasa.assets![0]!.file, "");
  assert.equal(gtasa.assets![0]!.mount, "");
  assert.equal(isLocalMountableAsset(gtasa.assets![0]!), true);
  assert.equal(gtasa.assets![1]!.required, false);
  assert.equal(gtasa.assets![1]!.file, assetFile("io.gizlet.pm-gta-sa", "zh-patch"));
  assert.equal(isLocalMountableAsset(gtasa.assets![1]!), false);
  assert.equal(packageSplitLevel(gtasa, gtasa.packages[0]!), 2);
  assert.equal(packageAssetsSchema(gtasa, gtasa.packages[0]!), 5);

  // 2) GBA Castlevania: kind="file" + offset/equals (string and string[])
  const gba = parseGizletToml(`
    id = "io.gizlet.s.castlevania-aria-of-sorrow"
    name = "Castlevania: Aria of Sorrow"
    version = "0.1.0"
    platform = "gba"
    hosted = "gizlet.io/gizlet/castlevania-aria-of-sorrow"

    [[assets]]
    name = "rom"
    title = "GBA ROM"
    titles = { zh-CN = "GBA 游戏 ROM" }
    mount = "rom/castlevania-aria-of-sorrow.gba"
    kind = "file"
    download = false
    required = true

    [[assets.detect]]
    extensions = [".gba"]
    checks = [
      { offset = 160, equals = "CASTLEVANIA2" },
      { offset = 172, equals = ["A2CE", "A2CJ", "A2CP"] },
    ]

    [[packages]]
    target = "${OS_TARGET}"
    tier = "lite"
    runner = "github.com/gizlet/runtime-rag"
    entry = "rom/castlevania-aria-of-sorrow.gba"
    args = ["--core", "mgba"]
    assets = ["rom"]
  `);
  assert.equal(gba.assets![0]!.kind, "file");
  assert.equal(packageSplitLevel(gba, gba.packages[0]!), 2);

  // 3) NES Super Mario Bros: kind="file" + sha256
  const nes = parseGizletToml(`
    id = "io.gizlet.s.super-mario-bros"
    name = "Super Mario Bros."
    version = "0.1.0"
    platform = "nes"
    hosted = "gizlet.io/gizlet/super-mario-bros"

    [[assets]]
    name = "rom"
    mount = "rom/super-mario-bros.nes"
    kind = "file"
    download = false
    required = true

    [[assets.detect]]
    extensions = [".nes"]
    sha256 = ["${"f".repeat(64)}"]

    [[packages]]
    target = "${OS_TARGET}"
    tier = "lite"
    runner = "github.com/gizlet/runtime-rag"
    entry = "rom/super-mario-bros.nes"
    args = ["--core", "nestopia"]
    assets = ["rom"]
  `);
  assert.equal(nes.assets![0]!.detect![0]!.sha256![0], "f".repeat(64));

  // 4) PSP MHP: kind="file" + contains + head_bytes
  const psp = parseGizletToml(`
    id = "io.gizlet.s.monster-hunter-portable"
    name = "Monster Hunter Portable"
    version = "0.1.0"
    platform = "psp"
    hosted = "gizlet.io/gizlet/monster-hunter-portable"

    [[assets]]
    name = "rom"
    mount = "rom/game.iso"
    kind = "file"
    download = false
    required = true

    [[assets.detect]]
    extensions = [".iso", ".cso", ".chd"]
    checks = [
      { contains = "ULJM-05066", head_bytes = 65536 },
    ]

    [[packages]]
    target = "${OS_TARGET}"
    tier = "lite"
    runner = "github.com/gizlet/runtime-ppsspp"
    entry = "rom/game.iso"
    assets = ["rom"]
  `);
  assert.equal(psp.assets![0]!.detect![0]!.checks![0]!.head_bytes, 65536);

  // Minimal schema auto-selection across packages in the same gizlet.toml:
  // package 0 references only pure Schema 4 slot -> split=1/schema=4;
  // package 1 adds a Schema 5 slot -> split=2/schema=5;
  // package 2 references no assets -> split=0/schema=null.
  const mixed = parseGizletToml(`
    id = "io.gizlet.mixed-schema"
    name = "Mixed"
    version = "1.0.0"

    [[assets]]
    name = "base"
    mount = "assets/base"
    kind = "dir"
    download = true
    required = true

    [[assets]]
    name = "hd"
    mount = "assets/hd"
    required = false

    [[packages]]
    target = "${OS_TARGET}"
    tier = "lite"
    entry = "bin/game"
    assets = ["base"]

    [[packages]]
    target = "${OS_TARGET}"
    tier = "full"
    entry = "bin/game"
    assets = ["base", "hd"]

    [[packages]]
    target = "${WEB_TARGET}"
    tier = "full"
    entry = "index.html"
  `);
  assert.equal(assetUsesSchema5(mixed.assets![0]!), false);
  assert.equal(assetUsesSchema5(mixed.assets![1]!), true);
  assert.equal(packageSplitLevel(mixed, mixed.packages[0]!), 1);
  assert.equal(packageAssetsSchema(mixed, mixed.packages[0]!), 4);
  assert.equal(packageSplitLevel(mixed, mixed.packages[1]!), 2);
  assert.equal(packageAssetsSchema(mixed, mixed.packages[1]!), 5);
  assert.equal(packageSplitLevel(mixed, mixed.packages[2]!), 0);
  assert.equal(packageAssetsSchema(mixed, mixed.packages[2]!), null);
  assert.deepEqual(mixed.assets![0], { name: "base", mount: "assets/base", file: assetFile("io.gizlet.mixed-schema", "base") });
});

test("schema 5: parseGizletToml enforces mount overlap, detect limits, O(1) check primitives, and strict schemas", () => {
  assert.equal(mountsOverlap("", "sub"), true);
  assert.equal(mountsOverlap("assets", "assets/hd"), true);
  assert.equal(mountsOverlap("Assets", "assets/hd"), true);
  assert.equal(mountsOverlap("assets", "assets2"), false);
  assert.equal(mountsOverlap("rom/a.gba", "rom/b.gba"), false);

  const wrap = (assetsToml: string, pkgAssets = '["a"]') => `
    id = "io.gizlet.val"
    name = "Val"
    version = "1.0.0"
    ${assetsToml}
    [[packages]]
    target = "${OS_TARGET}"
    tier = "lite"
    entry = "bin/game"
    assets = ${pkgAssets}
  `;

  // kind="file" requires non-empty mount AND download=false (hosted .gzla packs are directory archives)
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = ""`)), /non-empty/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\nmount = "rom/game.gba"`)), /download = false/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = true\nmount = "rom/game.gba"`)), /download = false/);

  // Two locally mountable slots cannot have identical or ancestor/descendant mounts
  assert.throws(
    () =>
      parseGizletToml(
        wrap(
          `[[assets]]\nname = "a"\nmount = ""\ndownload = false\n[[assets]]\nname = "b"\nmount = "sub"\ndownload = false`,
          '["a", "b"]',
        ),
      ),
    /overlapping mount/,
  );
  assert.throws(
    () =>
      parseGizletToml(
        wrap(
          `[[assets]]\nname = "a"\nmount = "Assets"\ndownload = true\n[[assets.detect]]\nfiles = ["x.bin"]\n[[assets]]\nname = "b"\nmount = "assets/hd"\ndownload = true\n[[assets.detect]]\nfiles = ["y.bin"]`,
          '["a", "b"]',
        ),
      ),
    /overlapping mount/,
  );

  // Disjoint locally mountable slots succeed
  assert.doesNotThrow(() =>
    parseGizletToml(
      wrap(
        `[[assets]]\nname = "a"\nmount = "rom/a.gba"\nkind = "file"\ndownload = false\n[[assets]]\nname = "b"\nmount = "rom/b.gba"\nkind = "file"\ndownload = false`,
        '["a", "b"]',
      ),
    ),
  );

  // title > 80 chars and invalid locale tag in titles
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\ntitle = "${"x".repeat(81)}"`)), /80/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\ntitles = { "bad_locale!" = "X" }`)), /language tag/);

  // Max 4 detect rules
  const fiveRules = Array.from({ length: 5 }, (_, i) => `[[assets.detect]]\nfiles = ["f${i}.bin"]`).join("\n");
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\n${fiveRules}`)), /4/);

  // dir mode requires files, forbids extensions/sha256/unknown, rejects bad dirs/root/steam_app_id
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\n[[assets.detect]]\ndirs = ["foo"]`)), /files/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\n[[assets.detect]]\nfiles = ["a.bin"]\nextensions = [".bin"]`)), /kind = "file"/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\n[[assets.detect]]\nfiles = ["a.bin"]\nsha256 = ["${"a".repeat(64)}"]`)), /kind = "file"/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\n[[assets.detect]]\nfiles = ["a.bin"]\ndirs = ["a/b"]`)), /single-segment/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\n[[assets.detect]]\nfiles = ["a.bin"]\nroot = "../escape"`)), /canonical relative/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\n[[assets.detect]]\nfiles = ["a.bin"]\nsteam_app_id = 0`)), /positive integer/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\n[[assets.detect]]\nfiles = ["a.bin"]\nregex = ".*"`)), /not a gizlet\.toml field/);

  // file mode requires extensions, forbids dir-only fields, checks lowercase dot-prefixed extensions & sha256
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = "rom/a.gba"\n[[assets.detect]]\nsha256 = ["${"a".repeat(64)}"]`)), /extensions/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = "rom/a.gba"\n[[assets.detect]]\nextensions = [".GBA"]`)), /lowercase dot-prefixed/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = "rom/a.gba"\n[[assets.detect]]\nextensions = ["gba"]`)), /lowercase dot-prefixed/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = "rom/a.gba"\n[[assets.detect]]\nextensions = [".gba"]\nfiles = ["a.gba"]`)), /kind = "dir"/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = "rom/a.gba"\n[[assets.detect]]\nextensions = [".gba"]\nsha256 = ["${"A".repeat(64)}"]`)), /64 lowercase hex/);

  // checks validation: dir requires file in files; file forbids check.file; bounds on all 5 primitives
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\n[[assets.detect]]\nfiles = ["a.bin"]\nchecks = [{ file = "other.bin", min_bytes = 1 }]`)), /files list/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = "rom/a.gba"\n[[assets.detect]]\nextensions = [".gba"]\nchecks = [{ file = "a.gba", min_bytes = 1 }]`)), /kind = "dir"/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = "rom/a.gba"\n[[assets.detect]]\nextensions = [".gba"]\nchecks = [{ min_bytes = 200, max_bytes = 100 }]`)), /must not exceed/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = "rom/a.gba"\n[[assets.detect]]\nextensions = [".gba"]\nchecks = [{ offset = 1048577, equals = "AB" }]`)), /1048576/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = "rom/a.gba"\n[[assets.detect]]\nextensions = [".gba"]\nchecks = [{ offset = 0 }]`)), /together/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = "rom/a.gba"\n[[assets.detect]]\nextensions = [".gba"]\nchecks = [{ offset = 0, equals = "${"a".repeat(65)}" }]`)), /64 UTF-8 bytes/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = "rom/a.gba"\n[[assets.detect]]\nextensions = [".gba"]\nchecks = [{ head_bytes = 4096 }]`)), /requires contains/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = "rom/a.gba"\n[[assets.detect]]\nextensions = [".gba"]\nchecks = [{ contains = "ID", head_bytes = 65537 }]`)), /65536/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = "rom/a.gba"\n[[assets.detect]]\nextensions = [".gba"]\nchecks = [{}]`)), /at least one condition/);
  assert.throws(() => parseGizletToml(wrap(`[[assets]]\nname = "a"\nkind = "file"\ndownload = false\nmount = "rom/a.gba"\n[[assets.detect]]\nextensions = [".gba"]\nchecks = [{ min_bytes = 1, unknown = true }]`)), /not a gizlet\.toml field/);

  // All 5 primitives together in dir mode + trailing spaces preserved in equals/contains!
  const rich = parseGizletToml(
    wrap(`
      [[assets]]
      name = "a"
      mount = "data"
      download = false
      [[assets.detect]]
      steam_app_id = 12345
      dirs = ["My Game"]
      files = ["Balatro.exe"]
      exclude = ["demo.flag"]
      root = "Content"
      checks = [
        { file = "Balatro.exe", min_bytes = 100, max_bytes = 99999999, offset = 0, equals = "MZ  ", contains = "LOVE ", head_bytes = 8192, zip_entries = ["main.lua"], head_sha256 = ["${"0".repeat(64)}"] },
      ]
    `),
  );
  const chk = rich.assets![0]!.detect![0]!.checks![0]!;
  assert.equal(chk.equals, "MZ  ");
  assert.equal(chk.contains, "LOVE ");
  assert.deepEqual(chk.zip_entries, ["main.lua"]);
  assert.deepEqual(chk.head_sha256, ["0".repeat(64)]);
});

test("schema 5: checkPackage validates mixed hosted+local slots, runner local entry, mount collisions, and manifest mismatches", async () => {
  const zhPatch = makeGzla(
    { schema: 1, id: "io.gizlet.pm-gta-sa", name: "zh-patch", mount: "patches/zh" },
    { "ui.txt": "简体中文" },
  );
  const detect = [{ dirs: ["gtasa", "gtasa_zh"], files: ["libGTASA.so", "CINFO.BIN"] }];

  // 1) pm-gta-sa: mount="" download=false + hosted optional DLC zh-patch passes cleanly!
  const gtasaGzl = makeGzl(
    {
      schema: 5,
      kind: "app",
      platform: "portmaster",
      id: "io.gizlet.pm-gta-sa",
      name: "GTA SA",
      version: "0.1.0",
      runtime: 1,
      target: OS_TARGET,
      tier: "lite",
      runner: "github.com/gizlet/runtime-pm",
      entry: "port.sh",
      assets: [
        { name: "gamedata", title: "Game Data", titles: { "zh-CN": "游戏数据" }, kind: "dir", mount: "", download: false, required: true, detect },
        { name: "zh-patch", title: "ZH Pack", kind: "dir", mount: "patches/zh", download: true, required: false, size: zhPatch.size, sha256: zhPatch.sha256 },
      ],
    },
    { "port.sh": "#!/bin/sh\necho hi\n", "gtasa": "loader" },
  );

  // 2) GBA ROM empty shell: entry equals download=false kind="file" mount (absent from .gzl!)
  const gbaDetect = [{ extensions: [".gba"], checks: [{ offset: 160, equals: "CASTLEVANIA2" }] }];
  const gbaGzl = makeGzl(
    {
      schema: 5,
      kind: "app",
      platform: "gba",
      id: "io.gizlet.s.aos",
      name: "Castlevania AoS",
      version: "0.1.0",
      runtime: 1,
      target: OS_TARGET,
      tier: "lite",
      runner: "github.com/gizlet/runtime-rag",
      entry: "rom/aos.gba",
      args: ["--core", "mgba"],
      assets: [
        { name: "rom", kind: "file", mount: "rom/aos.gba", download: false, required: true, detect: gbaDetect },
      ],
    },
    { "rom/": "" }, // parent dir in .gzl is allowed
  );

  // 3) Bad: download=false slot includes size/sha256 in manifest
  const badSizeGzl = makeGzl(
    {
      schema: 5,
      kind: "app",
      platform: "gba",
      id: "io.gizlet.s.aos",
      name: "Castlevania AoS",
      version: "0.1.0",
      runtime: 1,
      target: OS_TARGET,
      tier: "lite",
      runner: "github.com/gizlet/runtime-rag",
      entry: "rom/aos.gba",
      assets: [
        { name: "rom", kind: "file", mount: "rom/aos.gba", download: false, required: true, size: 100, sha256: "a".repeat(64) },
      ],
    },
    {},
  );

  // 4) Bad: download=false non-empty mount collides with a file in .gzl
  const badCollideGzl = makeGzl(
    {
      schema: 5,
      kind: "app",
      platform: "gba",
      id: "io.gizlet.s.aos",
      name: "Castlevania AoS",
      version: "0.1.0",
      runtime: 1,
      target: OS_TARGET,
      tier: "lite",
      runner: "github.com/gizlet/runtime-rag",
      entry: "rom/aos.gba",
      assets: [{ name: "rom", kind: "file", mount: "rom/aos.gba", download: false, required: true }],
    },
    { "rom/aos.gba": "must-not-be-bundled" },
  );

  // 5) Bad: native app WITHOUT runner missing entry in .gzl even with download=false mount=""
  const badNativeGzl = makeGzl(
    {
      schema: 5,
      kind: "app",
      id: "io.gizlet.native-no-exe",
      name: "Native",
      version: "0.1.0",
      runtime: 1,
      target: OS_TARGET,
      tier: "lite",
      entry: "bin/game",
      assets: [{ name: "gamedata", kind: "dir", mount: "", download: false, required: true }],
    },
    {},
  );

  // 6) Runner + download=false kind="dir" non-empty mount covers entry inside mount/
  const runnerDirGzl = makeGzl(
    {
      schema: 5,
      kind: "app",
      platform: "portmaster",
      id: "io.gizlet.dir-runner",
      name: "Dir Runner",
      version: "0.1.0",
      runtime: 1,
      target: OS_TARGET,
      tier: "lite",
      runner: "github.com/gizlet/runtime-pm",
      entry: "gamedata/run.sh",
      assets: [{ name: "gamedata", kind: "dir", mount: "gamedata", download: false, required: true }],
    },
    {},
  );

  // 7) Bad: Schema 5 features declared, but manifest claims schema: 4
  const wrongSchemaGzl = makeGzl(
    {
      schema: 4,
      kind: "app",
      id: "io.gizlet.s.aos",
      name: "Castlevania AoS",
      version: "0.1.0",
      runtime: 1,
      target: OS_TARGET,
      tier: "lite",
      entry: "bin/game",
      assets: [{ name: "zh-patch", mount: "patches/zh", size: zhPatch.size, sha256: zhPatch.sha256 }],
    },
    { "bin/game": elf(1) },
    { "bin/game": 0o100755 },
  );

  const env = bucketEnv({
    "zh.gzla": zhPatch.bytes,
    "gtasa.gzl": gtasaGzl.bytes,
    "gba.gzl": gbaGzl.bytes,
    "bad-size.gzl": badSizeGzl.bytes,
    "bad-collide.gzl": badCollideGzl.bytes,
    "bad-native.gzl": badNativeGzl.bytes,
    "dir-runner.gzl": runnerDirGzl.bytes,
    "wrong-schema.gzl": wrongSchemaGzl.bytes,
  });

  const checkedZh = await checkAssetPack(env, "zh.gzla", "io.gizlet.pm-gta-sa-assets-zh-patch.gzla", zhPatch.size, {
    id: "io.gizlet.pm-gta-sa",
    name: "zh-patch",
    mount: "patches/zh",
    kind: "dir",
    sha256: zhPatch.sha256,
  });
  assert.deepEqual(checkedZh.errors, []);

  // checkAssetPack rejects hosted kind="file" slots (hosted .gzla packs are directory archives)
  const badHostedFilePack = await checkAssetPack(env, "zh.gzla", "io.gizlet.pm-gta-sa-assets-zh-patch.gzla", zhPatch.size, {
    id: "io.gizlet.pm-gta-sa",
    name: "zh-patch",
    mount: "patches/zh",
    kind: "file",
    sha256: zhPatch.sha256,
  });
  assert.ok(badHostedFilePack.errors.some((e) => /kind = "file"/.test(e)), JSON.stringify(badHostedFilePack.errors));
  assert.equal(badHostedFilePack.pack, null);

  // checkPackage also rejects kind="file" + download=true in manifest/expected validation
  const badHostedFilePkg = await checkPackage(env, "gtasa.gzl", "gtasa.gzl", gtasaGzl.size, {
    id: "io.gizlet.pm-gta-sa",
    name: "GTA SA",
    version: "0.1.0",
    kind: "app",
    platform: "portmaster",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    runner: "github.com/gizlet/runtime-pm",
    entry: "port.sh",
    assets: [
      { name: "gamedata", title: "Game Data", titles: { "zh-CN": "游戏数据" }, kind: "dir", mount: "", download: false, required: true, detect },
      { name: "zh-patch", title: "ZH Pack", kind: "file", mount: "patches/zh", download: true, required: false, size: zhPatch.size, sha256: zhPatch.sha256 },
    ],
  });
  assert.ok(badHostedFilePkg.errors.some((e) => /kind = "file" with download = true/.test(e)), JSON.stringify(badHostedFilePkg.errors));

  const gtasaRes = await checkPackage(env, "gtasa.gzl", "gtasa.gzl", gtasaGzl.size, {
    id: "io.gizlet.pm-gta-sa",
    name: "GTA SA",
    version: "0.1.0",
    kind: "app",
    platform: "portmaster",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    runner: "github.com/gizlet/runtime-pm",
    entry: "port.sh",
    assets: [
      { name: "gamedata", title: "Game Data", titles: { "zh-CN": "游戏数据" }, kind: "dir", mount: "", download: false, required: true, detect },
      { name: "zh-patch", title: "ZH Pack", kind: "dir", mount: "patches/zh", download: true, required: false, size: zhPatch.size, sha256: zhPatch.sha256 },
    ],
    checkedAssets: [checkedZh.pack!],
  });
  assert.deepEqual(gtasaRes.errors, []);

  const gbaRes = await checkPackage(env, "gba.gzl", "gba.gzl", gbaGzl.size, {
    id: "io.gizlet.s.aos",
    name: "Castlevania AoS",
    version: "0.1.0",
    kind: "app",
    platform: "gba",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    runner: "github.com/gizlet/runtime-rag",
    entry: "rom/aos.gba",
    args: ["--core", "mgba"],
    assets: [{ name: "rom", kind: "file", mount: "rom/aos.gba", download: false, required: true, detect: gbaDetect }],
  });
  assert.deepEqual(gbaRes.errors, []);

  const badSizeRes = await checkPackage(env, "bad-size.gzl", "bad-size.gzl", badSizeGzl.size, {
    id: "io.gizlet.s.aos",
    name: "Castlevania AoS",
    version: "0.1.0",
    kind: "app",
    platform: "gba",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    runner: "github.com/gizlet/runtime-rag",
    entry: "rom/aos.gba",
    assets: [{ name: "rom", kind: "file", mount: "rom/aos.gba", download: false, required: true }],
  });
  assert.ok(badSizeRes.errors.some((e) => /download = false.*size or sha256/.test(e)), JSON.stringify(badSizeRes.errors));

  const badCollideRes = await checkPackage(env, "bad-collide.gzl", "bad-collide.gzl", badCollideGzl.size, {
    id: "io.gizlet.s.aos",
    name: "Castlevania AoS",
    version: "0.1.0",
    kind: "app",
    platform: "gba",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    runner: "github.com/gizlet/runtime-rag",
    entry: "rom/aos.gba",
    assets: [{ name: "rom", kind: "file", mount: "rom/aos.gba", download: false, required: true }],
  });
  assert.ok(badCollideRes.errors.some((e) => /collides/.test(e)), JSON.stringify(badCollideRes.errors));

  const badNativeRes = await checkPackage(env, "bad-native.gzl", "bad-native.gzl", badNativeGzl.size, {
    id: "io.gizlet.native-no-exe",
    name: "Native",
    version: "0.1.0",
    kind: "app",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    entry: "bin/game",
    assets: [{ name: "gamedata", kind: "dir", mount: "", download: false, required: true }],
  });
  assert.ok(badNativeRes.errors.some((e) => /has no entry file/.test(e)), JSON.stringify(badNativeRes.errors));

  const dirRunnerRes = await checkPackage(env, "dir-runner.gzl", "dir-runner.gzl", runnerDirGzl.size, {
    id: "io.gizlet.dir-runner",
    name: "Dir Runner",
    version: "0.1.0",
    kind: "app",
    platform: "portmaster",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    runner: "github.com/gizlet/runtime-pm",
    entry: "gamedata/run.sh",
    assets: [{ name: "gamedata", kind: "dir", mount: "gamedata", download: false, required: true }],
  });
  assert.deepEqual(dirRunnerRes.errors, []);

  const wrongSchemaRes = await checkPackage(env, "wrong-schema.gzl", "wrong-schema.gzl", wrongSchemaGzl.size, {
    id: "io.gizlet.s.aos",
    name: "Castlevania AoS",
    version: "0.1.0",
    kind: "app",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    entry: "bin/game",
    assets: [{ name: "zh-patch", mount: "patches/zh", required: false, size: zhPatch.size, sha256: zhPatch.sha256 }],
    checkedAssets: [checkedZh.pack!],
  });
  assert.ok(wrongSchemaRes.errors.some((e) => /must use schema 5/.test(e)), JSON.stringify(wrongSchemaRes.errors));

  // Optional slots (required = false), whether local OR hosted, must NOT satisfy the mandatory entry check.
  const optLocalGzl = makeGzl(
    {
      schema: 5,
      kind: "app",
      id: "io.gizlet.opt-local-entry",
      name: "Opt Local",
      version: "0.1.0",
      platform: "gba",
      runtime: 1,
      target: OS_TARGET,
      tier: "lite",
      runner: "github.com/gizlet/runtime-rag",
      entry: "rom/aos.gba",
      assets: [{ name: "rom", kind: "file", mount: "rom/aos.gba", download: false, required: false }],
    },
    {},
  );
  const optLocalDirGzl = makeGzl(
    {
      schema: 5,
      kind: "app",
      id: "io.gizlet.opt-local-dir",
      name: "Opt Local Dir",
      version: "0.1.0",
      platform: "portmaster",
      runtime: 1,
      target: OS_TARGET,
      tier: "lite",
      runner: "github.com/gizlet/runtime-pm",
      entry: "gamedata/run.sh",
      assets: [{ name: "gamedata", kind: "dir", mount: "gamedata", download: false, required: false }],
    },
    {},
  );
  const optHostedPack = makeGzla(
    { schema: 1, id: "io.gizlet.opt-hosted-entry", name: "dlc", mount: "dlc" },
    { "run.sh": "#!/bin/sh\necho hi\n" },
  );
  const optHostedGzl = makeGzl(
    {
      schema: 5,
      kind: "app",
      id: "io.gizlet.opt-hosted-entry",
      name: "Opt Hosted",
      version: "0.1.0",
      platform: "portmaster",
      runtime: 1,
      target: OS_TARGET,
      tier: "lite",
      runner: "github.com/gizlet/runtime-pm",
      entry: "dlc/run.sh",
      assets: [{ name: "dlc", kind: "dir", mount: "dlc", download: true, required: false, size: optHostedPack.size, sha256: optHostedPack.sha256 }],
    },
    {},
  );
  const reqHostedGzl = makeGzl(
    {
      schema: 5,
      kind: "app",
      id: "io.gizlet.opt-hosted-entry",
      name: "Req Hosted",
      version: "0.1.0",
      platform: "portmaster",
      runtime: 1,
      target: OS_TARGET,
      tier: "lite",
      runner: "github.com/gizlet/runtime-pm",
      entry: "dlc/run.sh",
      assets: [{ name: "dlc", title: "Required Pack", kind: "dir", mount: "dlc", download: true, required: true, size: optHostedPack.size, sha256: optHostedPack.sha256 }],
    },
    {},
  );
  const optEnv = bucketEnv({
    "opt-local.gzl": optLocalGzl.bytes,
    "opt-local-dir.gzl": optLocalDirGzl.bytes,
    "opt-hosted.gzla": optHostedPack.bytes,
    "opt-hosted.gzl": optHostedGzl.bytes,
    "req-hosted.gzl": reqHostedGzl.bytes,
  });
  const checkedOptHosted = await checkAssetPack(optEnv, "opt-hosted.gzla", "io.gizlet.opt-hosted-entry-assets-dlc.gzla", optHostedPack.size, {
    id: "io.gizlet.opt-hosted-entry",
    name: "dlc",
    mount: "dlc",
    kind: "dir",
    sha256: optHostedPack.sha256,
  });
  assert.deepEqual(checkedOptHosted.errors, []);

  const optLocalRes = await checkPackage(optEnv, "opt-local.gzl", "opt-local.gzl", optLocalGzl.size, {
    id: "io.gizlet.opt-local-entry",
    name: "Opt Local",
    version: "0.1.0",
    kind: "app",
    platform: "gba",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    runner: "github.com/gizlet/runtime-rag",
    entry: "rom/aos.gba",
    assets: [{ name: "rom", kind: "file", mount: "rom/aos.gba", download: false, required: false }],
  });
  assert.ok(optLocalRes.errors.some((e) => /has no entry file/.test(e)), JSON.stringify(optLocalRes.errors));

  const optLocalDirRes = await checkPackage(optEnv, "opt-local-dir.gzl", "opt-local-dir.gzl", optLocalDirGzl.size, {
    id: "io.gizlet.opt-local-dir",
    name: "Opt Local Dir",
    version: "0.1.0",
    kind: "app",
    platform: "portmaster",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    runner: "github.com/gizlet/runtime-pm",
    entry: "gamedata/run.sh",
    assets: [{ name: "gamedata", kind: "dir", mount: "gamedata", download: false, required: false }],
  });
  assert.ok(optLocalDirRes.errors.some((e) => /has no entry file/.test(e)), JSON.stringify(optLocalDirRes.errors));

  const optHostedRes = await checkPackage(optEnv, "opt-hosted.gzl", "opt-hosted.gzl", optHostedGzl.size, {
    id: "io.gizlet.opt-hosted-entry",
    name: "Opt Hosted",
    version: "0.1.0",
    kind: "app",
    platform: "portmaster",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    runner: "github.com/gizlet/runtime-pm",
    entry: "dlc/run.sh",
    assets: [{ name: "dlc", kind: "dir", mount: "dlc", download: true, required: false, size: optHostedPack.size, sha256: optHostedPack.sha256 }],
    checkedAssets: [checkedOptHosted.pack!],
  });
  assert.ok(optHostedRes.errors.some((e) => /has no entry file/.test(e)), JSON.stringify(optHostedRes.errors));

  // By contrast, a required hosted slot (required = true) DOES satisfy the runner entry check.
  const reqHostedRes = await checkPackage(optEnv, "req-hosted.gzl", "req-hosted.gzl", reqHostedGzl.size, {
    id: "io.gizlet.opt-hosted-entry",
    name: "Req Hosted",
    version: "0.1.0",
    kind: "app",
    platform: "portmaster",
    runtime: 1,
    target: OS_TARGET,
    tier: "lite",
    runner: "github.com/gizlet/runtime-pm",
    entry: "dlc/run.sh",
    assets: [{ name: "dlc", title: "Required Pack", kind: "dir", mount: "dlc", download: true, required: true, size: optHostedPack.size, sha256: optHostedPack.sha256 }],
    checkedAssets: [checkedOptHosted.pack!],
  });
  assert.deepEqual(reqHostedRes.errors, []);
});

test("schema 5: db maxSplit=0/1/2 gating, packageJson assets[], listAssetRules(), and TAINTED_LINEAGE_CTE NULL safety", async () => {
  assert.equal(parseSplitQuery(undefined), 0);
  assert.equal(parseSplitQuery("0"), 0);
  assert.equal(parseSplitQuery("1"), 1);
  assert.equal(parseSplitQuery("2"), 2);
  assert.equal(parseSplitQuery("99"), 0);
  assert.equal(parseSplitBody(undefined), 0);
  assert.equal(parseSplitBody(false), 0);
  assert.equal(parseSplitBody(0), 0);
  assert.equal(parseSplitBody(true), 1);
  assert.equal(parseSplitBody(1), 1);
  assert.equal(parseSplitBody(2), 2);

  const db = await createTestPg();
  try {
    const s3Repo = "github.com/o/single";
    const s4Repo = "github.com/o/split4";
    const s5Repo = "github.com/o/slots5";
    const devOnlyRepo = "gizlet.io/o/devonly5";
    const unlistedRepo = "github.com/o/unlisted5";
    const optedOutRepo = "github.com/o/optout5";
    const shaA = "a".repeat(64);
    const shaB = "b".repeat(64);
    const shaC = "c".repeat(64);

    await db.pglite.exec(`
      -- Schema 3 single package (split = 0)
      INSERT INTO gizlets (repo, repository_id, owner, name_repo, app_id, name, kind, category, version, visibility, latest_tag, stable_tag, created_at, updated_at, checked_at)
      VALUES ('${s3Repo}', 1001, 'o', 'single', 'io.gizlet.single', 'Single', 'app', 'game', '1.0.0', 'listed', 'v1.0.0', 'v1.0.0', to_timestamp(0.1), to_timestamp(0.1), to_timestamp(0.1));
      INSERT INTO releases (repo, tag, revision, version, status, source, mirrored, spec_json, repository_id, published_at, updated_at)
      VALUES ('${s3Repo}', 'v1.0.0', 1, '1.0.0', 'ready', 'github', true, '{}'::jsonb, 1001, to_timestamp(0.1), to_timestamp(0.1));
      INSERT INTO packages (repo, tag, revision, target, tier, file, entry, size, sha256, object, assets_json, split)
      VALUES ('${s3Repo}', 'v1.0.0', 1, '${OS_TARGET}', 'lite', 'single.gzl', 'bin/game', 1024, '${shaA}', 'k1', '[]'::jsonb, 0);

      -- Schema 4 split package (split = 1)
      INSERT INTO gizlets (repo, repository_id, owner, name_repo, app_id, name, kind, category, version, visibility, latest_tag, stable_tag, created_at, updated_at, checked_at)
      VALUES ('${s4Repo}', 1002, 'o', 'split4', 'io.gizlet.split4', 'Split4', 'app', 'game', '1.0.0', 'listed', 'v1.0.0', 'v1.0.0', to_timestamp(0.1), to_timestamp(0.1), to_timestamp(0.1));
      INSERT INTO releases (repo, tag, revision, version, status, source, mirrored, spec_json, repository_id, published_at, updated_at)
      VALUES ('${s4Repo}', 'v1.0.0', 1, '1.0.0', 'ready', 'github', true, '{}'::jsonb, 1002, to_timestamp(0.1), to_timestamp(0.1));
      INSERT INTO packages (repo, tag, revision, target, tier, file, entry, size, sha256, object, assets_json, split)
      VALUES ('${s4Repo}', 'v1.0.0', 1, '${OS_TARGET}', 'lite', 'split4.gzl', 'bin/game', 1024, '${shaB}', 'k2', '["audio"]'::jsonb, 1);
      INSERT INTO release_assets (repo, tag, revision, name, mount, file, size, sha256, object)
      VALUES ('${s4Repo}', 'v1.0.0', 1, 'audio', 'assets/audio', 'io.gizlet.split4-assets-audio.gzla', 2048, '${shaA}', 'a2');

      -- Schema 5 listed app (split = 2) with stable_tag v1.0.0 AND newer ready dev v1.1.0-dev.1 (stable must win!)
      INSERT INTO gizlets (repo, repository_id, owner, name_repo, app_id, name, names, kind, category, version, visibility, latest_tag, stable_tag, created_at, updated_at, checked_at)
      VALUES ('${s5Repo}', 1003, 'o', 'slots5', 'io.gizlet.slots5', 'GTA SA', '{"zh-CN":"圣安地列斯"}'::jsonb, 'app', 'game', '1.0.0', 'listed', 'v1.0.0', 'v1.0.0', to_timestamp(0.1), to_timestamp(5.0), to_timestamp(0.1));
      INSERT INTO releases (repo, tag, revision, version, status, source, mirrored, spec_json, repository_id, published_at, updated_at)
      VALUES
        ('${s5Repo}', 'v1.0.0', 1, '1.0.0', 'ready', 'github', true, '{}'::jsonb, 1003, to_timestamp(0.1), to_timestamp(5.0)),
        ('${s5Repo}', 'v1.1.0-dev.1', 1, '1.1.0-dev.1', 'ready', 'github', true, '{}'::jsonb, 1003, to_timestamp(0.2), to_timestamp(9.0));
      INSERT INTO packages (repo, tag, revision, target, tier, file, entry, size, sha256, object, assets_json, split)
      VALUES ('${s5Repo}', 'v1.0.0', 1, '${OS_TARGET}', 'lite', 'slots5.gzl', 'port.sh', 1024, '${shaC}', 'k3', '["gamedata","zh-patch"]'::jsonb, 2);
      INSERT INTO release_assets (repo, tag, revision, name, mount, file, size, sha256, object, kind, download, required, title, titles_json, detect_json)
      VALUES
        ('${s5Repo}', 'v1.0.0', 1, 'gamedata', '', '', NULL, NULL, NULL, 'dir', false, true, 'Game Data', '{"zh-CN":"游戏数据"}'::jsonb, '[{"dirs":["gtasa"],"files":["libGTASA.so"]}]'::jsonb),
        ('${s5Repo}', 'v1.0.0', 1, 'zh-patch', 'patches/zh', 'io.gizlet.slots5-assets-zh-patch.gzla', 4096, '${shaB}', 'a3', 'dir', true, false, 'ZH UI Pack', '{"zh-CN":"中文包"}'::jsonb, NULL),
        ('${s5Repo}', 'v1.1.0-dev.1', 1, 'gamedata', '', '', NULL, NULL, NULL, 'dir', false, true, 'Game Data', NULL, '[{"dirs":["dev-only"],"files":["dev.so"]}]'::jsonb);

      -- Listed dev-only Schema 5 app (no stable_tag) -> falls back to latest_tag ready release
      INSERT INTO gizlets (repo, repository_id, owner, name_repo, app_id, name, names, kind, category, version, visibility, latest_tag, stable_tag, created_at, updated_at, checked_at)
      VALUES ('${devOnlyRepo}', 1006, 'o', 'devonly5', 'io.gizlet.devonly5', 'AoS', '{"zh-CN":"晓月圆舞曲"}'::jsonb, 'app', 'game', '0.1.0-dev.1', 'listed', 'v0.1.0-dev.1', NULL, to_timestamp(0.1), to_timestamp(7.0), to_timestamp(0.1));
      INSERT INTO releases (repo, tag, revision, version, status, source, mirrored, spec_json, repository_id, published_at, updated_at)
      VALUES ('${devOnlyRepo}', 'v0.1.0-dev.1', 1, '0.1.0-dev.1', 'ready', 'uploaded', true, '{}'::jsonb, 1006, to_timestamp(0.1), to_timestamp(7.0));
      INSERT INTO release_assets (repo, tag, revision, name, mount, file, kind, download, required, detect_json)
      VALUES ('${devOnlyRepo}', 'v0.1.0-dev.1', 1, 'rom', 'rom/aos.gba', '', 'file', false, true, '[{"extensions":[".gba"]}]'::jsonb);

      -- Published (not listed) Schema 5 app -> excluded from listAssetRules
      INSERT INTO gizlets (repo, repository_id, owner, name_repo, app_id, name, kind, category, version, visibility, latest_tag, stable_tag, created_at, updated_at, checked_at)
      VALUES ('${unlistedRepo}', 1004, 'o', 'unlisted5', 'io.gizlet.unlisted5', 'Unlisted', 'app', 'game', '1.0.0', 'published', 'v1.0.0', 'v1.0.0', to_timestamp(0.1), to_timestamp(0.1), to_timestamp(0.1));
      INSERT INTO releases (repo, tag, revision, version, status, source, mirrored, spec_json, repository_id, published_at, updated_at)
      VALUES ('${unlistedRepo}', 'v1.0.0', 1, '1.0.0', 'ready', 'github', true, '{}'::jsonb, 1004, to_timestamp(0.1), to_timestamp(0.1));
      INSERT INTO release_assets (repo, tag, revision, name, mount, file, kind, download, required, detect_json)
      VALUES ('${unlistedRepo}', 'v1.0.0', 1, 'rom', 'rom/a.gba', '', 'file', false, true, '[{"extensions":[".gba"]}]'::jsonb);

      -- Listed but publish = false -> excluded from listAssetRules
      INSERT INTO gizlets (repo, repository_id, owner, name_repo, app_id, name, kind, category, version, visibility, publish, latest_tag, stable_tag, created_at, updated_at, checked_at)
      VALUES ('${optedOutRepo}', 1005, 'o', 'optout5', 'io.gizlet.optout5', 'OptOut', 'app', 'game', '1.0.0', 'listed', false, 'v1.0.0', 'v1.0.0', to_timestamp(0.1), to_timestamp(0.1), to_timestamp(0.1));
      INSERT INTO releases (repo, tag, revision, version, status, source, mirrored, spec_json, repository_id, published_at, updated_at)
      VALUES ('${optedOutRepo}', 'v1.0.0', 1, '1.0.0', 'ready', 'github', true, '{}'::jsonb, 1005, to_timestamp(0.1), to_timestamp(0.1));
      INSERT INTO release_assets (repo, tag, revision, name, mount, file, kind, download, required, detect_json)
      VALUES ('${optedOutRepo}', 'v1.0.0', 1, 'rom', 'rom/b.gba', '', 'file', false, true, '[{"extensions":[".gba"]}]'::jsonb);
    `);

    const env = testEnv(db.pool) as unknown as Env;

    // Device filtering across maxSplit = 0, 1, 2 and undefined (web)
    const l0 = await listGizlets(env, { target: OS_TARGET, tier: "lite", maxSplit: 0, limit: 20, offset: 0 });
    assert.deepEqual(l0.map((g) => g.repo), [s3Repo]);
    const l1 = await listGizlets(env, { target: OS_TARGET, tier: "lite", maxSplit: 1, limit: 20, offset: 0 });
    assert.deepEqual(l1.map((g) => g.repo).sort(), [s3Repo, s4Repo].sort());
    const l2 = await listGizlets(env, { target: OS_TARGET, tier: "lite", maxSplit: 2, limit: 20, offset: 0 });
    assert.deepEqual(l2.map((g) => g.repo).sort(), [s3Repo, s4Repo, s5Repo].sort());
    const f1 = await featured(env, { target: OS_TARGET, tier: "lite", maxSplit: 1 });
    assert.equal(f1.hero.some((g) => g.repo === s5Repo), false);
    const f2 = await featured(env, { target: OS_TARGET, tier: "lite", maxSplit: 2 });
    assert.equal(f2.hero.some((g) => g.repo === s5Repo), true);

    // packageJson & gizletDetail: download=false omits file/size/sha256/url, download=true includes them
    const relAssets = await getReleaseAssets(env, s5Repo, "v1.0.0", 1);
    const pkgRow = (await db.pool.query("SELECT * FROM packages WHERE repo = $1", [s5Repo])).rows[0] as never;
    const pj = packageJson(env, pkgRow, undefined, relAssets);
    assert.deepEqual(pj.assets, [
      {
        name: "gamedata",
        title: "Game Data",
        titles: { "zh-CN": "游戏数据" },
        kind: "dir",
        mount: "",
        download: false,
        required: true,
        detect: [{ dirs: ["gtasa"], files: ["libGTASA.so"] }],
      },
      {
        name: "zh-patch",
        title: "ZH UI Pack",
        titles: { "zh-CN": "中文包" },
        kind: "dir",
        mount: "patches/zh",
        download: true,
        required: false,
        file: "io.gizlet.slots5-assets-zh-patch.gzla",
        size: 4096,
        sha256: shaB,
        url: `https://gizlet.io/assets/${s5Repo}/v1.0.0/io.gizlet.slots5-assets-zh-patch.gzla?sha256=${shaB}`,
      },
    ]);
    assert.equal("file" in pj.assets![0]!, false);
    assert.equal("size" in pj.assets![0]!, false);
    assert.equal("sha256" in pj.assets![0]!, false);
    assert.equal("url" in pj.assets![0]!, false);
    assert.equal("detect" in pj.assets![1]!, false);

    const gRow = (await getGizlet(env, s5Repo))!;
    const detail = await gizletDetail(env, gRow);
    assert.equal(detail.packages[0]?.assets?.length, 2);

    // listAssetRules returns listed+publish=true apps only, prefers stable_tag, falls back to latest_tag when dev-only
    const rules = await listAssetRules(env);
    assert.equal(rules.maxUpdatedAt, 7000);
    assert.deepEqual(rules.entries, [
      {
        repo: s5Repo,
        id: "io.gizlet.slots5",
        name: "GTA SA",
        names: { "zh-CN": "圣安地列斯" },
        asset: "gamedata",
        kind: "dir",
        mount: "",
        required: true,
        download: false,
        detect: [{ dirs: ["gtasa"], files: ["libGTASA.so"] }],
      },
      {
        repo: devOnlyRepo,
        id: "io.gizlet.devonly5",
        name: "AoS",
        names: { "zh-CN": "晓月圆舞曲" },
        asset: "rom",
        kind: "file",
        mount: "rom/aos.gba",
        required: true,
        download: false,
        detect: [{ extensions: [".gba"] }],
      },
    ]);

    // TAINTED_LINEAGE_CTE skips NULL sha256 rows cleanly (only includes pkg shaC and hosted DLC shaB)
    const tainted = (
      await db.pool.query<{ sha256: string }>(`${TAINTED_LINEAGE_CTE} SELECT sha256 FROM tainted ORDER BY sha256`, [s5Repo, "v1.0.0", 1])
    ).rows;
    assert.deepEqual(
      tainted.map((r) => r.sha256),
      [shaB, shaC],
    );
  } finally {
    await db.close();
  }
});

test("schema 5: Store gizlet view renders local-data badge, hides /play/ button, and lists optional DLC in all 4 locales", () => {
  const baseData = {
    repo: "github.com/gizlet/pm-gta-sa",
    owner: "gizlet",
    name: "GTA: San Andreas",
    names: { "zh-CN": "侠盗猎车手：圣安地列斯" },
    description: "PortMaster shell",
    descriptions: {},
    kind: "app",
    category: "game",
    platform: "portmaster",
    color: "#2fa37a",
    version: "0.1.0",
    tag: "v0.1.0",
    icon_url: null,
    cover_url: null,
    pattern_url: null,
    play_url: null,
    requires_local_assets: true,
    optional_assets: [
      {
        name: "zh-patch",
        title: "Simplified Chinese UI Pack",
        titles: { "zh-CN": "简体中文界面扩展包", "zh-TW": "簡體中文介面擴充包", ja: "簡体字中国語UIパック" },
        kind: "dir",
        download: true,
        size: 12 * 1024 * 1024,
      },
    ],
    fame: 0,
    github_url: "https://github.com/gizlet/pm-gta-sa",
    private: false,
    visibility: "listed",
    publish: true,
    likes: 0,
    comments: 0,
    marks: [],
    rating: { average: null, count: 0 },
    dev_only: false,
    screenshots: [],
    developer: { login: "gizlet", name: "Gizlet", href: "/github.com/gizlet", links: [] },
    links: [],
    license: "MIT",
    updated_at: "2026-12-17T00:00:00Z",
    downloads: 10,
    tags: [],
    background: [],
    permissions: [],
    why: null,
    controls: [],
    packages: [{ target: OS_TARGET, tier: "lite", url: "https://gizlet.io/assets/x.gzl", size: 14 * 1024 * 1024 }],
    runtime_deps: [],
    mount_names: [],
    runner: "github.com/gizlet/runtime-pm",
    args: [],
    payload: null,
    rootfs: null,
    dev: null,
    about: null,
    thread: { comments: [], next_cursor: null },
    more: [],
    short: null,
    host: "gizlet.io",
    history: [],
  };

  for (const lang of LOCALES) {
    const html = String(renderGizlet(baseData, { t: MESSAGES[lang], lang }));
    assert.match(html, /gz-local-assets/, lang);
    assert.ok(html.includes(MESSAGES[lang].share.localAssetsRequired), lang);
    assert.doesNotMatch(html, /gz-play/, lang);
    assert.match(html, /gz-dlc-card/, lang);
    assert.match(html, /12\.0 MB/, lang);
  }
  const zhHtml = String(renderGizlet(baseData, { t: MESSAGES["zh-CN"], lang: "zh-CN" }));
  assert.match(zhHtml, /需本地游戏资源/);
  assert.match(zhHtml, /简体中文界面扩展包/);
});
