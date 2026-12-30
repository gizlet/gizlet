import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import type { Pool } from "pg";
import { checkPackage, manifestMismatches } from "../../src/check.ts";
import { exploreFacets, exploreTotal, featured, getGizlet, listGizlets, summary } from "../../src/db.ts";
import {
  assertIndexingAllowed,
  clearTakedown,
  ownerKeyForGithub,
  recordTakedown,
  RemovedReleaseError,
  RepeatInfringerError,
  strikeStatus,
} from "../../src/dmca.ts";
import { isListed } from "../../src/fame.ts";
import { LOCALES, MESSAGES } from "../../src/i18n.ts";
import { resolvePackageRuntimes, validateSpecDependencies } from "../../src/runtimes.ts";
import { GAME_PLATFORMS, parseGizletToml, platformAlias, sameSpec } from "../../src/schema.ts";
import { modelFor } from "../../public/static/app/galerie/models.js";
import { render as renderAccount } from "../../public/static/app/views/account.js";
import { render as renderExplore } from "../../public/static/app/views/explore.js";
import { render as renderGizlet, sheet as renderGizletSheet } from "../../public/static/app/views/gizlet.js";
import { render as renderManage } from "../../public/static/app/views/gizlet-manage.js";
import { createTestPg, testEnv } from "./pg-test.ts";
import { bucketEnv, zip } from "./zip-fixture.ts";

const TARGET = "aarch64-unknown-linux-gnu";
const SQUASHFS = new Uint8Array([0x68, 0x73, 0x71, 0x73, ...new Array(92).fill(0)]);

function elf(): Uint8Array {
  const head = new Uint8Array(64);
  head.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1], 0);
  head[16] = 2;
  head[18] = 183;
  return head;
}

function baseManifest(extra: Record<string, unknown> = {}) {
  return {
    schema: 3,
    kind: "app",
    id: "dev.test.schema3",
    name: "Schema 3 Test",
    version: "1.0.0",
    runtime: 1,
    target: TARGET,
    tier: "lite",
    ...extra,
  };
}

test("schema 3: runtime kind parsing and restrictions", () => {
  const ok = parseGizletToml(`
    id = "dev.test.frt"
    name = "Godot FRT"
    version = "3.5.2"
    kind = "runtime"

    [[packages]]
    target = "${TARGET}"
    tier = "lite"
    rootfs = "frt.squashfs"
    mount_names = ["frt_3.5.2.squashfs", "frt_3.5.squashfs"]
    runtimes = ["github.com/fixture-org/mesa", "github.com/fixture-org/mesa"]
  `);
  assert.equal(ok.kind, "runtime");
  assert.equal(ok.packages[0]!.entry, undefined);
  assert.equal(ok.packages[0]!.rootfs, "frt.squashfs");
  assert.deepEqual(ok.packages[0]!.mount_names, ["frt_3.5.2.squashfs", "frt_3.5.squashfs"]);
  assert.deepEqual(ok.packages[0]!.runtimes, ["github.com/fixture-org/mesa"]);

  const withEntry = parseGizletToml(`
    id = "dev.test.rt-entry"
    name = "Runtime With Entry"
    version = "1.0.0"
    kind = "runtime"

    [[packages]]
    target = "${TARGET}"
    tier = "lite"
    rootfs = "runtime.sqfs"
    entry = "bin/frt"
  `);
  assert.equal(withEntry.packages[0]!.entry, "bin/frt");

  const minRt = (extraTop = "", extraPkg = "") => `
    id = "dev.test.rt"
    name = "RT"
    version = "1.0.0"
    kind = "runtime"
    ${extraTop}
    [[packages]]
    target = "${TARGET}"
    tier = "lite"
    rootfs = "rt.sqfs"
    ${extraPkg}
  `;

  for (const field of [
    'category = "game"',
    'subcategories = ["utility"]',
    'tags = ["retro"]',
    'background = ["audio"]',
    "web_play = true",
    "web_play = false",
    'platform = "psp"',
  ]) {
    assert.throws(() => parseGizletToml(minRt(field)), Error, field);
  }
  assert.throws(() => parseGizletToml(minRt("", 'settings = "bin/s"')), /settings is for services/);
  assert.throws(() => parseGizletToml(minRt("", 'capabilities = ["CAP_NET_ADMIN"]')), /capabilities is for services/);
  assert.throws(() => parseGizletToml(minRt("", 'runner = "github.com/a/b"')), /runner is only for apps/);
  assert.throws(() => parseGizletToml(minRt("", 'args = ["-x"]')), /args is only for apps/);
  assert.throws(() => parseGizletToml(minRt("", 'payload = "game.sqfs"')), /payload is only for apps/);
  assert.throws(
    () =>
      parseGizletToml(`
      id = "dev.test.rt"
      name = "No Rootfs"
      version = "1.0.0"
      kind = "runtime"
      [[packages]]
      target = "${TARGET}"
      tier = "lite"
      entry = "bin/rt"
    `),
    /rootfs is required for runtimes/,
  );
  assert.throws(() => parseGizletToml(minRt("", 'mount_names = ["sub/bad.sqfs"]')), /single-segment filename/);
  assert.throws(() => parseGizletToml(minRt("", 'mount_names = ["bad..sqfs"]')), /single-segment filename/);
  assert.throws(
    () => parseGizletToml(minRt("", `mount_names = [${Array.from({ length: 17 }, (_, i) => `"f${i}.sqfs"`).join(", ")}]`)),
    /at most 16/,
  );
});

test("schema 3: app platform, runner, runtimes, args, payload rules and backward compatibility", () => {
  assert.deepEqual(GAME_PLATFORMS, [
    "native",
    "port",
    "portmaster",
    "nes",
    "snes",
    "gb",
    "gba",
    "pce",
    "wswan",
    "psp",
    "dc",
    "naomi",
    "atomiswave",
    "fbneo",
    "neogeo",
    "mame",
    "md",
    "sms",
    "gg",
    "sega32x",
    "segacd",
    "saturn",
    "psx",
    "n64",
    "nds",
    "atari2600",
    "lynx",
    "ngp",
    "msx",
    "vb",
    "gw",
    "pico8",
    "dos",
    "j2me",
    "openbor",
    "easyrpg",
  ]);
  for (const p of GAME_PLATFORMS) {
    const parsed = parseGizletToml(`
      id = "dev.test.game"
      name = "Game"
      version = "1.0.0"
      category = "game"
      platform = "${p}"
      [[packages]]
      target = "${TARGET}"
      tier = "lite"
      entry = "game.sh"
      runner = "github.com/gizlet/portmaster"
      runtimes = ["gizlet.io/idy/base-libs"]
      args = ["--fullscreen", "--fps=60"]
      payload = "payload.squashfs"
    `);
    assert.equal(parsed.platform, p);
    assert.equal(parsed.packages[0]!.runner, "github.com/gizlet/portmaster");
    assert.deepEqual(parsed.packages[0]!.args, ["--fullscreen", "--fps=60"]);
    assert.equal(parsed.packages[0]!.payload, "payload.squashfs");
  }

  // Both category = "app" (explicit and default) and legacy category = "learning" accept all platforms.
  for (const p of GAME_PLATFORMS) {
    const parsedApp = parseGizletToml(`
      id = "dev.test.app"
      name = "App"
      version = "1.0.0"
      category = "app"
      platform = "${p}"
      [[packages]]
      target = "${TARGET}"
      tier = "lite"
      entry = "bin/app"
    `);
    assert.equal(parsedApp.category, "app");
    assert.equal(parsedApp.platform, p);
  }
  const omittedCatApp = parseGizletToml(`
    id = "dev.test.omitted"
    name = "Omitted Category App"
    version = "1.0.0"
    platform = "nes"
    [[packages]]
    target = "${TARGET}"
    tier = "lite"
    entry = "tracker.nes"
  `);
  assert.equal(omittedCatApp.category, "app");
  assert.equal(omittedCatApp.platform, "nes");

  // Services and runtimes still reject platform (including port).
  for (const platform of ["nes", "port"] as const) {
    assert.throws(() => parseGizletToml(`
      id = "dev.test.svc"
      name = "Svc"
      version = "1.0.0"
      kind = "service"
      platform = "${platform}"
      [[packages]]
      target = "${TARGET}"
      tier = "lite"
      entry = "bin/svc"
      settings = "bin/svc-settings"
    `), /platform is only for apps \(kind = "app"\)/);
  }

  assert.throws(() => parseGizletToml(`
    id = "dev.test.bad"
    name = "Bad"
    version = "1.0.0"
    [[packages]]
    target = "${TARGET}"
    tier = "lite"
    entry = "bin/app"
    args = ["--x"]
  `), /args requires runner/);

  assert.throws(() => parseGizletToml(`
    id = "dev.test.bad2"
    name = "Bad2"
    version = "1.0.0"
    [[packages]]
    target = "${TARGET}"
    tier = "lite"
    entry = "bin/app"
    payload = "p.sqfs"
  `), /payload requires runner/);

  assert.throws(() => parseGizletToml(`
    id = "dev.test.bad3"
    name = "Bad3"
    version = "1.0.0"
    [[packages]]
    target = "${TARGET}"
    tier = "lite"
    entry = "bin/app"
    mount_names = ["a.sqfs"]
  `), /mount_names is only for runtimes/);

  assert.throws(() => parseGizletToml(`
    id = "dev.test.bad4"
    name = "Bad4"
    version = "1.0.0"
    [[packages]]
    target = "${TARGET}"
    tier = "lite"
    entry = "bin/app"
    runner = "https://github.com/gizlet/frt"
  `), /lowercase source key/);

  assert.throws(() => parseGizletToml(`
    id = "dev.test.bad5"
    name = "Bad5"
    version = "1.0.0"
    [[packages]]
    target = "${TARGET}"
    tier = "lite"
    entry = "bin/app"
    runner = "github.com/gizlet/frt"
    args = [${Array.from({ length: 33 }, (_, i) => `"--arg${i}"`).join(", ")}]
  `), /at most 32/);

  assert.throws(() => parseGizletToml(`
    id = "dev.test.bad6"
    name = "Bad6"
    version = "1.0.0"
    [[packages]]
    target = "${TARGET}"
    tier = "lite"
    entry = "bin/app"
    runtimes = [${Array.from({ length: 17 }, (_, i) => `"github.com/gizlet/rt${i}"`).join(", ")}]
  `), /at most 16/);

  const v1 = parseGizletToml(`
    id = "dev.test.v1"
    name = "Legacy"
    version = "1.0.0"
    [[packages]]
    target = "${TARGET}"
    tier = "lite"
    entry = "bin/app"
  `);
  assert.ok(sameSpec(JSON.stringify(v1), v1));
  assert.ok(!("platform" in v1));
  assert.ok(!("runner" in v1.packages[0]!));
});

test("checkPackage & manifestMismatches: runtime rootfs/optional entry and runner non-ELF/payload", async () => {
  // 1. Runtime with rootfs only (no entry)
  const rtManifest = baseManifest({
    kind: "runtime",
    id: "dev.test.rt",
    name: "RT",
    rootfs: "rt.sqfs",
    mount_names: ["rt_1.0.sqfs"],
  });
  const rtExpected = {
    id: "dev.test.rt",
    name: "RT",
    version: "1.0.0",
    kind: "runtime" as const,
    runtime: 1,
    target: TARGET,
    tier: "lite",
    entry: null,
    rootfs: "rt.sqfs",
    mount_names: ["rt_1.0.sqfs"],
  };
  assert.deepEqual(manifestMismatches(rtManifest, rtExpected), []);
  const rtZipNoEntry = zip({ "manifest.json": JSON.stringify(rtManifest), "rt.sqfs": SQUASHFS });
  const rtRes1 = await checkPackage(bucketEnv({ "rt1.gzl": rtZipNoEntry }), "rt1.gzl", "rt1.gzl", rtZipNoEntry.length, rtExpected);
  assert.deepEqual(rtRes1, { errors: [], warnings: [] });

  // 2. Runtime with entry inside rootfs (absent from outer zip)
  const rtEntryManifest = { ...rtManifest, entry: "usr/bin/frt" };
  const rtEntryExpected = { ...rtExpected, entry: "usr/bin/frt" };
  const rtZipInnerEntry = zip({ "manifest.json": JSON.stringify(rtEntryManifest), "rt.sqfs": SQUASHFS });
  const rtRes2 = await checkPackage(bucketEnv({ "rt2.gzl": rtZipInnerEntry }), "rt2.gzl", "rt2.gzl", rtZipInnerEntry.length, rtEntryExpected);
  assert.deepEqual(rtRes2, { errors: [], warnings: [] });

  // 3. Runtime with outer entry that is NOT ELF fails executable check
  const rtBadEntryZip = zip(
    { "manifest.json": JSON.stringify(rtEntryManifest), "rt.sqfs": SQUASHFS, "usr/bin/frt": "#!/bin/sh\n" },
    false,
    { "usr/bin/frt": 0o100755 },
  );
  const rtRes3 = await checkPackage(bucketEnv({ "rt3.gzl": rtBadEntryZip }), "rt3.gzl", "rt3.gzl", rtBadEntryZip.length, rtEntryExpected);
  assert.equal(rtRes3.errors.length, 1);

  // 4. Runtime with outer entry that IS valid ELF passes cleanly
  const rtGoodEntryZip = zip(
    { "manifest.json": JSON.stringify(rtEntryManifest), "rt.sqfs": SQUASHFS, "usr/bin/frt": elf() },
    false,
    { "usr/bin/frt": 0o100755 },
  );
  const rtRes4 = await checkPackage(bucketEnv({ "rt4.gzl": rtGoodEntryZip }), "rt4.gzl", "rt4.gzl", rtGoodEntryZip.length, rtEntryExpected);
  assert.deepEqual(rtRes4, { errors: [], warnings: [] });

  // 5. App with runner and non-ELF shell/ROM entry passes without warning
  const gameExpected = {
    id: "dev.test.schema3",
    name: "Schema 3 Test",
    version: "1.0.0",
    kind: "app" as const,
    platform: "portmaster" as const,
    runtime: 1,
    target: TARGET,
    tier: "lite",
    entry: "Sample Game.sh",
    runner: "github.com/gizlet/portmaster",
    args: ["--go"],
  };
  const gameManifest = baseManifest({
    platform: "portmaster",
    entry: "Sample Game.sh",
    runner: "github.com/gizlet/portmaster",
    args: ["--go"],
  });
  const gameZip = zip({ "manifest.json": JSON.stringify(gameManifest), "Sample Game.sh": "#!/bin/sh\necho ok\n" });
  const gameRes = await checkPackage(bucketEnv({ "g1.gzl": gameZip }), "g1.gzl", "g1.gzl", gameZip.length, gameExpected);
  assert.deepEqual(gameRes, { errors: [], warnings: [] });

  // 6. App with runner + payload SquashFS allows entry to live inside payload
  const payloadExpected = { ...gameExpected, entry: "rom/game.nes", payload: "game.squashfs", platform: "nes" as const };
  const payloadManifest = baseManifest({
    platform: "nes",
    entry: "rom/game.nes",
    runner: "github.com/gizlet/portmaster",
    args: ["--go"],
    payload: "game.squashfs",
  });
  const payloadZip = zip({ "manifest.json": JSON.stringify(payloadManifest), "game.squashfs": SQUASHFS });
  const payloadRes = await checkPackage(bucketEnv({ "g2.gzl": payloadZip }), "g2.gzl", "g2.gzl", payloadZip.length, payloadExpected);
  assert.deepEqual(payloadRes, { errors: [], warnings: [] });

  // 7. Mismatch checks on platform / args / runner / mount_names
  const portExpected = { ...gameExpected, platform: "port" as const, entry: "bin/port-game", runner: undefined, args: undefined };
  const portManifest = baseManifest({ platform: "port", entry: "bin/port-game" });
  assert.deepEqual(manifestMismatches(portManifest, portExpected), []);
  assert.deepEqual(manifestMismatches({ ...portManifest, platform: "portmaster" }, portExpected), [
    'manifest.json has platform "portmaster", gizlet.toml says "port"',
  ]);
  assert.deepEqual(manifestMismatches({ ...gameManifest, platform: "psp" }, gameExpected), [
    'manifest.json has platform "psp", gizlet.toml says "portmaster"',
  ]);
  assert.deepEqual(manifestMismatches({ ...gameManifest, args: ["--other"] }, gameExpected), [
    'manifest.json has args ["--other"], gizlet.toml says ["--go"]',
  ]);
});

async function seedGizlet(
  pool: Pool,
  {
    repo,
    kind = "app",
    category = "app",
    platform = null as string | null,
    visibility = "published",
    publish = 1,
    tag = "v1.0.0",
    version = "1.0.0",
    entry = "bin/app" as string | null,
    runner = undefined as string | undefined,
    runtimes = undefined as string[] | undefined,
    mount_names = undefined as string[] | undefined,
  }: {
    repo: string;
    kind?: "app" | "service" | "runtime";
    category?: "app" | "game";
    platform?: string | null;
    visibility?: "published" | "listed" | "unpublished" | "blocked";
    publish?: number | boolean;
    tag?: string;
    version?: string;
    entry?: string | null;
    runner?: string;
    runtimes?: string[];
    mount_names?: string[];
  },
) {
  const [owner, name] = repo.split("/").slice(1) as [string, string];
  const id = `dev.test.${name.replace(/[^a-z0-9]/g, "")}`;
  const spec = {
    id,
    name,
    names: {},
    version,
    description: "Test",
    descriptions: {},
    kind,
    category: kind === "app" ? category : "app",
    tags: [],
    color: null,
    license: null,
    links: {},
    runtime: 1,
    icon: null,
    cover: null,
    pattern: null,
    screenshots: [],
    about: {},
    controls: [],
    ...(platform ? { platform } : {}),
    packages: [
      {
        target: TARGET,
        tier: "lite",
        ...(entry ? { entry } : {}),
        ...(kind === "runtime" ? { rootfs: "rt.sqfs" } : {}),
        ...(runner ? { runner } : {}),
        ...(runtimes?.length ? { runtimes } : {}),
        ...(mount_names?.length ? { mount_names } : {}),
        file: `${id}-${version}-${TARGET}-lite.gzl`,
      },
    ],
  };
  const now = new Date(1700000000000);
  const stableTag = version.includes("-") ? null : tag;
  await pool.query(
    `INSERT INTO gizlets (repo, owner, name_repo, repository_id, app_id, name, kind, category, platform, targets, tiers, latest_tag, version, stable_tag, visibility, publish, created_at, updated_at, checked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, ARRAY['aarch64-unknown-linux-gnu']::text[], ARRAY['lite']::text[], $10, $11, $12, $13, $14, $15, $15, $15)
     ON CONFLICT (repo) DO UPDATE SET kind = excluded.kind, latest_tag = excluded.latest_tag, version = excluded.version, stable_tag = COALESCE(excluded.stable_tag, gizlets.stable_tag), visibility = excluded.visibility, publish = excluded.publish, platform = excluded.platform`,
    [repo, owner, name, 1001, id, name, kind, kind === "app" ? category : "app", platform, tag, version, stableTag, visibility, Boolean(publish), now],
  );
  await pool.query(
    `INSERT INTO releases (repo, tag, version, status, warnings, spec_json, mirrored, published_at, updated_at, repository_id)
     VALUES ($1, $2, $3, 'ready', '[]'::jsonb, $4::jsonb, true, $5, $5, 1001)`,
    [repo, tag, version, JSON.stringify(spec), now],
  );
  await pool.query(
    `INSERT INTO packages (repo, tag, file, target, tier, entry, size, sha256, object, revision)
     VALUES ($1, $2, $3, $4, 'lite', $5, 1234, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'obj', 1)`,
    [repo, tag, `${id}-${version}-${TARGET}-lite.gzl`, TARGET, entry ?? ""],
  );
}

test("the home total counts the full Explore catalogue once per visible gizlet", async () => {
  const db = await createTestPg();
  try {
    const env = testEnv(db.pool) as never;
    assert.equal(await exploreTotal(env), 0);
    for (let i = 0; i < 25; i++) await seedGizlet(db.pool, { repo: `github.com/org/game${i}`, visibility: "listed", category: "game" });
    await seedGizlet(db.pool, { repo: "gizlet.io/org/app" });
    await seedGizlet(db.pool, { repo: "github.com/org/service", kind: "service" });
    await seedGizlet(db.pool, { repo: "github.com/org/runtime", visibility: "listed", kind: "runtime" });
    await seedGizlet(db.pool, { repo: "github.com/org/hidden", visibility: "listed", publish: 0 });
    await seedGizlet(db.pool, { repo: "github.com/org/unpublished", visibility: "unpublished" });
    await seedGizlet(db.pool, { repo: "github.com/org/blocked", visibility: "blocked" });
    const total = await exploreTotal(env);
    assert.equal(total, 27);
    const facetTotal = (await exploreFacets(env, {})).filter((f) => f.tag === "").reduce((sum, f) => sum + f.total_count, 0);
    assert.equal(total, facetTotal);
  } finally {
    await db.close();
  }
});

test("catalog filters before ranking by cumulative Fame, update time and repo across pages", async () => {
  const db = await createTestPg();
  try {
    const env = testEnv(db.pool) as never;
    const add = async (name: string, flame: number, updated: number, platform = "native") => {
      const repo = `github.com/org/${name}`;
      await seedGizlet(db.pool, { repo, category: "game", platform, visibility: "listed" });
      await db.pool.query("UPDATE gizlets SET flame = $1, updated_at = $2 WHERE repo = $3", [flame, new Date(updated), repo]);
    };
    await add("other", 200, 7, "nes");
    await add("zero", 0, 6);
    await add("best", 100, 1);
    await add("beta", 20, 3);
    await add("alpha", 20, 3);
    await add("older", 20, 2);
    // Align precomputed rank_score to a common reference time so identical (flame, created_at, updated_at) tie cleanly.
    await db.pool.query("UPDATE gizlets SET rank_score = gizlet_rank_score(flame, created_at, updated_at, now())");
    const page = async (offset: number, sort?: "fame" | "updated") =>
      (await listGizlets(env, { platform: "native", channel: "stable", sort, offset, limit: 2 })).map((row) => row.name_repo);
    for (const sort of [undefined, "fame"] as const) {
      assert.deepEqual(await page(0, sort), ["best", "alpha"]);
      assert.deepEqual(await page(2, sort), ["beta", "older"]);
      assert.deepEqual(await page(4, sort), ["zero"]);
    }
    assert.deepEqual(await page(0, "updated"), ["zero", "alpha"]);
  } finally {
    await db.close();
  }
});

test("dependency validation, topological closure, channel fallback, and discovery hiding", async () => {
  const db = await createTestPg();
  try {
    const env = testEnv(db.pool) as never;

    // Leaf shared runtime + intermediate runner + top-level app (diamond DAG)
    await seedGizlet(db.pool, { repo: "github.com/org/mesa", kind: "runtime", visibility: "listed", mount_names: ["mesa.sqfs"], entry: null });
    await seedGizlet(db.pool, {
      repo: "github.com/org/godot",
      kind: "runtime",
      visibility: "listed",
      entry: "usr/bin/godot",
      runtimes: ["github.com/org/mesa"],
      mount_names: ["frt_3.5.sqfs"],
    });
    await seedGizlet(db.pool, {
      repo: "github.com/org/no-entry-rt",
      kind: "runtime",
      visibility: "published",
      entry: null,
    });
    await seedGizlet(db.pool, {
      repo: "github.com/org/dev-rt",
      kind: "runtime",
      visibility: "published",
      tag: "v1.0.0-dev.1",
      version: "1.0.0-dev.1",
      entry: "bin/devrt",
    });

    // Discovery hiding: even with visibility = 'listed' and publish = true, runtimes never appear!
    const listed = await listGizlets(env, { scope: "device", limit: 50, offset: 0 });
    assert.equal(listed.length, 0);
    const web = await listGizlets(env, { scope: "web", limit: 50, offset: 0 });
    assert.equal(web.length, 0);
    const facets = await exploreFacets(env, {});
    assert.equal(facets.length, 0);
    const feat = await featured(env);
    assert.equal(feat.hero.length, 0);
    assert.equal(feat.sections.length, 0);
    assert.equal(isListed({ visibility: "listed", publish: 1, kind: "runtime" }), false);

    // Transitive closure for app depending on godot (runner) + mesa (runtimes) -> deduped [mesa, godot]
    const specValid = parseGizletToml(`
      id = "dev.org.mygame"
      name = "My Game"
      version = "1.0.0"
      category = "game"
      platform = "portmaster"
      [[packages]]
      target = "${TARGET}"
      tier = "lite"
      entry = "game.pck"
      runner = "github.com/org/godot"
      runtimes = ["github.com/org/mesa"]
    `);
    await validateSpecDependencies(env, "github.com/org/mygame", specValid);
    const closure = await resolvePackageRuntimes(env, "github.com/org/mygame", specValid.packages[0]!, TARGET, "lite", "stable");
    assert.ok("runtimes" in closure);
    assert.deepEqual(
      closure.runtimes.map((r) => r.repo),
      ["github.com/org/mesa", "github.com/org/godot"],
    );
    assert.deepEqual(closure.runtimes[0]!.mount_names, ["mesa.sqfs"]);
    assert.deepEqual(closure.runtimes[1]!.mount_names, ["frt_3.5.sqfs"]);

    // Runner without entry is rejected
    const noEntryRunner = parseGizletToml(`
      id = "dev.org.bad1"
      name = "Bad1"
      version = "1.0.0"
      [[packages]]
      target = "${TARGET}"
      tier = "lite"
      entry = "game.sh"
      runner = "github.com/org/no-entry-rt"
    `);
    await assert.rejects(() => validateSpecDependencies(env, "github.com/org/bad1", noEntryRunner), /must declare an entry/);

    // Stable release depending on dev-only runtime fails; dev release succeeds with fallback.
    // Once dev-rt's explicit stable_tag pointer is set to v1.0.0-dev.1, marking an app stable passes.
    const stableWithDevRt = parseGizletToml(`
      id = "dev.org.devdep"
      name = "DevDep"
      version = "1.0.0"
      [[packages]]
      target = "${TARGET}"
      tier = "lite"
      entry = "game.sh"
      runner = "github.com/org/dev-rt"
    `);
    await assert.rejects(() => validateSpecDependencies(env, "github.com/org/devdep", stableWithDevRt), /no ready stable runtime/);
    const devWithDevRt = { ...stableWithDevRt, version: "1.0.0-dev.1" };
    await validateSpecDependencies(env, "github.com/org/devdep", devWithDevRt);
    await assert.rejects(() => validateSpecDependencies(env, "github.com/org/devdep", devWithDevRt, "stable"), /no ready stable runtime/);
    await db.pool.query("UPDATE gizlets SET stable_tag = 'v1.0.0-dev.1' WHERE repo = 'github.com/org/dev-rt'");
    await validateSpecDependencies(env, "github.com/org/devdep", devWithDevRt, "stable");
    await db.pool.query("UPDATE gizlets SET stable_tag = NULL WHERE repo = 'github.com/org/dev-rt'");
    // dev channel also falls back to stable godot/mesa when no newer dev release exists
    const devFallback = await resolvePackageRuntimes(env, "github.com/org/mygame", specValid.packages[0]!, TARGET, "lite", "dev");
    assert.ok("runtimes" in devFallback);
    assert.equal(devFallback.runtimes.length, 2);

    // Unpublished runtime remains resolvable for direct ID installs; only blocked fails.
    await db.pool.query("UPDATE gizlets SET visibility = 'unpublished' WHERE repo = 'github.com/org/mesa'");
    const unpubRt = await resolvePackageRuntimes(env, "github.com/org/mygame", specValid.packages[0]!, TARGET, "lite", "stable");
    assert.ok("runtimes" in unpubRt);
    assert.deepEqual(unpubRt.runtimes.map((r) => r.repo), ["github.com/org/mesa", "github.com/org/godot"]);
    await db.pool.query("UPDATE gizlets SET visibility = 'blocked' WHERE repo = 'github.com/org/mesa'");
    const blockedRt = await resolvePackageRuntimes(env, "github.com/org/mygame", specValid.packages[0]!, TARGET, "lite", "stable");
    assert.ok("problem" in blockedRt && blockedRt.problem.code === "dependency_unavailable");
    await db.pool.query("UPDATE gizlets SET visibility = 'listed' WHERE repo = 'github.com/org/mesa'");

    // Cycle detection (self and multi-hop)
    const selfCycle = parseGizletToml(`
      id = "dev.org.godot"
      name = "godot"
      version = "1.0.0"
      kind = "runtime"
      [[packages]]
      target = "${TARGET}"
      tier = "lite"
      rootfs = "rt.sqfs"
      runtimes = ["github.com/org/godot"]
    `);
    await assert.rejects(() => validateSpecDependencies(env, "github.com/org/godot", selfCycle), /cycle/);

    const twoHopCycle = parseGizletToml(`
      id = "dev.org.mesa"
      name = "mesa"
      version = "1.0.0"
      kind = "runtime"
      [[packages]]
      target = "${TARGET}"
      tier = "lite"
      rootfs = "rt.sqfs"
      runtimes = ["github.com/org/godot"]
    `);
    await assert.rejects(() => validateSpecDependencies(env, "github.com/org/mesa", twoHopCycle), /cycle/);

    // Selected release kind check (not stale gizlets.kind):
    // 1) gizlets row says 'app', but the selected release's spec_json has kind 'runtime' -> allowed
    await seedGizlet(db.pool, { repo: "github.com/org/mixed-ok", kind: "runtime", visibility: "published", entry: "bin/rt" });
    await db.pool.query("UPDATE gizlets SET kind = 'app' WHERE repo = 'github.com/org/mixed-ok'");
    const mixedOkSpec = parseGizletToml(`
      id = "dev.org.mixedok"
      name = "MixedOk"
      version = "1.0.0"
      [[packages]]
      target = "${TARGET}"
      tier = "lite"
      entry = "game.sh"
      runner = "github.com/org/mixed-ok"
    `);
    await validateSpecDependencies(env, "github.com/org/mixedok", mixedOkSpec);
    const mixedOkRes = await resolvePackageRuntimes(env, "github.com/org/mixedok", mixedOkSpec.packages[0]!, TARGET, "lite", "stable");
    assert.ok("runtimes" in mixedOkRes);
    assert.equal(mixedOkRes.runtimes[0]!.repo, "github.com/org/mixed-ok");

    // 2) gizlets row says 'runtime', but the selected release's spec_json has kind 'app' -> rejected
    await seedGizlet(db.pool, { repo: "github.com/org/mixed-bad", kind: "app", visibility: "published", entry: "bin/app" });
    await db.pool.query("UPDATE gizlets SET kind = 'runtime' WHERE repo = 'github.com/org/mixed-bad'");
    const mixedBadSpec = parseGizletToml(`
      id = "dev.org.mixedbad"
      name = "MixedBad"
      version = "1.0.0"
      [[packages]]
      target = "${TARGET}"
      tier = "lite"
      entry = "game.sh"
      runner = "github.com/org/mixed-bad"
    `);
    await assert.rejects(() => validateSpecDependencies(env, "github.com/org/mixedbad", mixedBadSpec), /expected "runtime"/);
    const mixedBadRes = await resolvePackageRuntimes(env, "github.com/org/mixedbad", mixedBadSpec.packages[0]!, TARGET, "lite", "stable");
    assert.ok("problem" in mixedBadRes && mixedBadRes.problem.status === 422);
  } finally {
    await db.close();
  }
});

test("DMCA takedown metadata and repeat-infringer strike counting", async () => {
  const db = await createTestPg();
  try {
    const env = testEnv(db.pool) as never;
    await seedGizlet(db.pool, { repo: "github.com/badactor/rom1", category: "game", platform: "nes" });
    await seedGizlet(db.pool, { repo: "github.com/badactor/rom2", category: "game", platform: "snes" });
    await seedGizlet(db.pool, { repo: "github.com/badactor/rom3", category: "game", platform: "gba" });

    const s1 = await recordTakedown(env, { repo: "github.com/badactor/rom1", owner: "badactor" }, {
      kind: "dmca",
      visibility: "unpublished",
      claimant: "Rights Holder",
      reference: "DMCA-1",
      reason: "DMCA notice",
      actor: "admin",
    });
    assert.equal(s1.strikeCount, 1);
    assert.equal(s1.repeatInfringer, false);

    await recordTakedown(env, { repo: "github.com/badactor/rom2", owner: "badactor" }, {
      kind: "dmca",
      visibility: "unpublished",
      claimant: "Rights Holder",
      reference: "DMCA-2",
      reason: "DMCA notice",
      actor: "admin",
    });
    const s3 = await recordTakedown(env, { repo: "github.com/badactor/rom3", owner: "badactor" }, {
      kind: "dmca",
      visibility: "blocked",
      claimant: "Rights Holder",
      reference: "DMCA-3",
      reason: "Repeat infringement",
      actor: "admin",
    });
    assert.equal(s3.strikeCount, 3);
    assert.equal(s3.repeatInfringer, true);
    const status = await strikeStatus(env, ownerKeyForGithub("badactor"));
    assert.equal(status.blocked, true);
    assert.equal(status.strikeCount, 3);

    // Reversal via counter-notice reduces active strike count below threshold
    const left = await clearTakedown(env, { repo: "github.com/badactor/rom3", owner: "badactor" }, "counter-notice accepted");
    assert.equal(left, 2);
    const afterRestore = await strikeStatus(env, ownerKeyForGithub("badactor"));
    assert.equal(afterRestore.blocked, false);
    assert.equal(afterRestore.strikeCount, 2);
  } finally {
    await db.close();
  }
});

test("atomic concurrent DMCA takedowns and shared assertIndexingAllowed enforcement", async () => {
  const db = await createTestPg();
  try {
    const env = testEnv(db.pool) as never;
    for (const n of [1, 2, 3, 4]) {
      await seedGizlet(db.pool, { repo: `github.com/concurrent/rom${n}`, category: "game", platform: "nes" });
    }

    // Concurrent DMCA takedowns must atomically compute strikes without losing increments.
    await Promise.all(
      [1, 2, 3].map((n) =>
        recordTakedown(env, { repo: `github.com/concurrent/rom${n}`, owner: "concurrent" }, {
          kind: "dmca",
          visibility: "unpublished",
          claimant: "Rights Holder",
          reference: `DMCA-C${n}`,
          reason: "DMCA notice",
          actor: "admin",
        }),
      ),
    );
    await db.pool.query("UPDATE gizlets SET visibility = 'unpublished' WHERE repo IN ('github.com/concurrent/rom1', 'github.com/concurrent/rom2')");
    await db.pool.query("UPDATE gizlets SET visibility = 'blocked' WHERE repo = 'github.com/concurrent/rom3'");

    const blockedStatus = await strikeStatus(env, ownerKeyForGithub("concurrent"));
    assert.equal(blockedStatus.strikeCount, 3);
    assert.equal(blockedStatus.blocked, true);

    // Other repos by the suspended owner are blocked (including unindexed repos via passive lookup),
    // while blocked repos throw RemovedReleaseError directly.
    await assert.rejects(
      () => assertIndexingAllowed(env, { repo: "github.com/concurrent/rom4", owner: "concurrent" }),
      RepeatInfringerError,
    );
    await assert.rejects(
      () => assertIndexingAllowed(env, { repo: "github.com/concurrent/never-indexed", owner: "concurrent" }),
      RepeatInfringerError,
    );
    await assert.rejects(
      () => assertIndexingAllowed(env, { repo: "github.com/concurrent/rom3", owner: "concurrent" }),
      RemovedReleaseError,
    );

    // Clearing one takedown drops strikes to 2 and unblocks rom4 / unindexed repos immediately.
    // Unpublished repos (rom1) remain private files (allowed to index while visibility stays locked unpublished),
    // whereas blocked repos (rom3) still reject with RemovedReleaseError.
    const remaining = await clearTakedown(env, { repo: "github.com/concurrent/rom2", owner: "concurrent" }, "valid counter-notice");
    assert.equal(remaining, 2);
    await assertIndexingAllowed(env, { repo: "github.com/concurrent/rom4", owner: "concurrent" });
    await assertIndexingAllowed(env, { repo: "github.com/concurrent/never-indexed", owner: "concurrent" });
    await assertIndexingAllowed(env, { repo: "github.com/concurrent/rom1", owner: "concurrent" });
    await assert.rejects(
      () => assertIndexingAllowed(env, { repo: "github.com/concurrent/rom3", owner: "concurrent" }),
      RemovedReleaseError,
    );
  } finally {
    await db.close();
  }
});

test("platform NULL defaults to native on all kind = app, exploreFacets/exploreData track platforms, and Web views render Schema 3 UI across all 4 locales", async () => {
  const db = await createTestPg();
  try {
    const env = testEnv(db.pool) as never;

    await seedGizlet(db.pool, { repo: "github.com/org/mesa", kind: "runtime", visibility: "listed", mount_names: ["mesa_1.0.sqfs"], entry: null });
    await seedGizlet(db.pool, {
      repo: "github.com/org/godot",
      kind: "runtime",
      visibility: "listed",
      entry: "usr/bin/godot",
      runtimes: ["github.com/org/mesa"],
      mount_names: ["frt_3.5.sqfs"],
    });
    // Legacy game and app with platform = NULL should both default to "native".
    await seedGizlet(db.pool, { repo: "github.com/org/legacy-game", category: "game", platform: null, visibility: "listed" });
    await seedGizlet(db.pool, { repo: "github.com/org/native-game", category: "game", platform: "native", visibility: "listed" });
    await seedGizlet(db.pool, { repo: "github.com/org/plain-app", category: "app", platform: null, visibility: "listed" });
    await seedGizlet(db.pool, {
      repo: "github.com/org/nes-app",
      category: "app",
      platform: "nes",
      visibility: "listed",
      entry: "tracker.nes",
      runner: "github.com/org/godot",
    });
    await seedGizlet(db.pool, { repo: "github.com/org/bg-service", kind: "service", platform: null, visibility: "listed" });
    await seedGizlet(db.pool, {
      repo: "github.com/org/port-game",
      category: "game",
      platform: "port",
      visibility: "listed",
    });
    await seedGizlet(db.pool, {
      repo: "github.com/org/pm-game",
      category: "game",
      platform: "portmaster",
      visibility: "listed",
      entry: "run.sh",
      runner: "github.com/org/godot",
      runtimes: ["github.com/org/mesa"],
    });
    await seedGizlet(db.pool, {
      repo: "github.com/org/nes-game",
      category: "game",
      platform: "nes",
      visibility: "listed",
      entry: "game.nes",
      runner: "github.com/org/godot",
    });

    // 1. summary() defaults platform to "native" for all kind = "app" (games and apps), keeps null for services/runtimes.
    const legacyRow = (await getGizlet(env, "github.com/org/legacy-game"))!;
    const plainAppRow = (await getGizlet(env, "github.com/org/plain-app"))!;
    const nesAppRow = (await getGizlet(env, "github.com/org/nes-app"))!;
    const svcRow = (await getGizlet(env, "github.com/org/bg-service"))!;
    const godotRow = (await getGizlet(env, "github.com/org/godot"))!;
    assert.equal(summary(env, legacyRow).platform, "native");
    assert.equal(summary(env, plainAppRow).platform, "native");
    assert.equal(summary(env, nesAppRow).platform, "nes");
    assert.equal(summary(env, (await getGizlet(env, "github.com/org/port-game"))!).platform, "port");
    assert.equal(summary(env, svcRow).platform, null);
    assert.equal(summary(env, godotRow).platform, null);

    // 2. listGizlets(platform) spans kind = "app" when category is omitted, and narrows when category is given.
    const nativeAllApps = await listGizlets(env, { scope: "web", platform: "native", limit: 20, offset: 0 });
    assert.deepEqual(
      nativeAllApps.map((r) => r.repo).sort(),
      ["github.com/org/legacy-game", "github.com/org/native-game", "github.com/org/plain-app"],
    );
    const nativeGamesOnly = await listGizlets(env, { scope: "web", category: "game", platform: "native", limit: 20, offset: 0 });
    assert.deepEqual(
      nativeGamesOnly.map((r) => r.repo).sort(),
      ["github.com/org/legacy-game", "github.com/org/native-game"],
    );
    const nativeAppsOnly = await listGizlets(env, { scope: "web", category: "app", platform: "native", limit: 20, offset: 0 });
    assert.deepEqual(
      nativeAppsOnly.map((r) => r.repo),
      ["github.com/org/plain-app"],
    );
    const portGamesOnly = await listGizlets(env, { scope: "web", platform: "port", limit: 20, offset: 0 });
    assert.deepEqual(
      portGamesOnly.map((r) => r.repo),
      ["github.com/org/port-game"],
    );
    const pmGamesOnly = await listGizlets(env, { scope: "web", platform: "portmaster", limit: 20, offset: 0 });
    assert.deepEqual(
      pmGamesOnly.map((r) => r.repo),
      ["github.com/org/pm-game"],
    );
    const nesAll = await listGizlets(env, { scope: "web", platform: "nes", limit: 20, offset: 0 });
    assert.deepEqual(
      nesAll.map((r) => r.repo).sort(),
      ["github.com/org/nes-app", "github.com/org/nes-game"],
    );
    const nesAppsOnly = await listGizlets(env, { scope: "web", category: "app", platform: "nes", limit: 20, offset: 0 });
    assert.deepEqual(
      nesAppsOnly.map((r) => r.repo),
      ["github.com/org/nes-app"],
    );
    const nesGamesOnly = await listGizlets(env, { scope: "web", category: "game", platform: "nes", limit: 20, offset: 0 });
    assert.deepEqual(
      nesGamesOnly.map((r) => r.repo),
      ["github.com/org/nes-game"],
    );

    // 3. exploreFacets() normalizes NULL platform to "native" on all kind = "app", keeps "" on service, omits runtimes.
    const facets = (await exploreFacets(env, {})).filter((f) => f.tag === "");
    const countOf = (pred: (f: (typeof facets)[number]) => boolean) => facets.filter(pred).reduce((s, f) => s + f.total_count, 0);
    assert.equal(countOf((f) => f.kind === "runtime"), 0);
    assert.equal(countOf((f) => f.category === "game" && f.platform === "native"), 2);
    assert.equal(countOf((f) => f.category === "game" && f.platform === "port"), 1);
    assert.equal(countOf((f) => f.category === "game" && f.platform === "portmaster"), 1);
    assert.equal(countOf((f) => f.category === "game" && f.platform === "nes"), 1);
    assert.equal(countOf((f) => f.category === "app" && f.platform === "native"), 1);
    assert.equal(countOf((f) => f.category === "app" && f.platform === "nes"), 1);
    assert.equal(countOf((f) => f.kind === "service" && f.platform === ""), 1);

    // 4. Views render platform filter bar, runtime dependency badges, mount_names, and manage type pills across all 4 locales.
    const portCard = summary(env, (await getGizlet(env, "github.com/org/port-game"))!);
    const pmCard = summary(env, (await getGizlet(env, "github.com/org/pm-game"))!);
    const nesAppCard = summary(env, nesAppRow);
    const plainAppCard = summary(env, plainAppRow);
    const portLabels: Record<(typeof LOCALES)[number], string> = { en: "Port", "zh-CN": "移植", "zh-TW": "移植", ja: "移植" };
    for (const lang of LOCALES) {
      const t = MESSAGES[lang];
      const portLabel = portLabels[lang];
      assert.deepEqual(Object.keys(t.community.explore.platformNames), [...GAME_PLATFORMS], lang);
      assert.deepEqual(Object.keys(t.js.publish.platformNames), [...GAME_PLATFORMS], lang);
      assert.equal(t.community.explore.platformNames.port, portLabel, lang);
      assert.equal(t.js.publish.platformNames.port, portLabel, lang);
      const exploreHtml = String(
        renderExplore(
          {
            f: { q: undefined, kind: "app", category: "game", platform: undefined, genre: undefined, sort: "likes", picks: false },
            offset: 0,
            pageSize: 24,
            more: false,
            counts: { shown: 5, all: 8, games: 5, apps: 2, services: 1 },
            platforms: GAME_PLATFORMS.map((id) => ({ id, n: id === "native" ? 2 : id === "port" || id === "portmaster" || id === "nes" ? 1 : 0 })),
            genres: { game: [], app: [], service: [] },
            gizlets: [portCard, pmCard],
          },
          { t, lang },
        ),
      );
      const barMatch = exploreHtml.match(/<nav class="explore-platforms[\s\S]*?<\/nav>/);
      assert.ok(barMatch, lang);
      const barHtml = barMatch[0];
      const nativePos = barHtml.search(/platform=native(?:&amp;|")/);
      const portPos = barHtml.search(/platform=port(?:&amp;|")/);
      const pmPos = barHtml.search(/platform=portmaster(?:&amp;|")/);
      assert.ok(nativePos >= 0 && portPos > nativePos && pmPos === -1, lang);
      assert.ok(barHtml.includes(`<span>${portLabel}</span>`), lang);
      assert.ok(exploreHtml.includes(`<span class="cart-platform">${portLabel}</span>`), lang);
      assert.ok(exploreHtml.includes(`<span class="cart-platform">PortMaster</span>`), lang);
      assert.match(exploreHtml, /platform=psp/, lang);
      assert.match(exploreHtml, /platform=dc/, lang);
      assert.match(exploreHtml, /platform=naomi/, lang);
      assert.match(exploreHtml, /platform=atomiswave/, lang);
      for (const added of [
        "fbneo", "neogeo", "mame",
        "md", "sms", "gg", "sega32x", "segacd", "saturn",
        "psx", "n64", "nds",
        "atari2600", "lynx", "ngp", "msx", "vb", "gw", "pico8",
        "dos", "j2me", "openbor", "easyrpg",
      ]) {
        assert.match(exploreHtml, new RegExp(`platform=${added}(?:&amp;|")`), `${lang}: ${added}`);
      }

      const exploreAppsHtml = String(
        renderExplore(
          {
            f: { q: undefined, kind: "app", category: "app", platform: undefined, genre: undefined, sort: "likes", picks: false },
            offset: 0,
            pageSize: 24,
            more: false,
            counts: { shown: 2, all: 7, games: 4, apps: 2, services: 1 },
            platforms: GAME_PLATFORMS.map((id) => ({ id, n: id === "native" || id === "nes" ? 1 : 0 })),
            genres: { game: [], app: [], service: [] },
            gizlets: [nesAppCard, plainAppCard],
          },
          { t, lang },
        ),
      );
      assert.match(exploreAppsHtml, /explore-platforms/, lang);
      assert.match(exploreAppsHtml, /category=app&amp;platform=native/, lang);
      assert.match(exploreAppsHtml, /category=app&amp;platform=port(?:&amp;|")/, lang);
      assert.match(exploreAppsHtml, /category=app&amp;platform=nes/, lang);
      assert.match(exploreAppsHtml, /cart-platform">NES</, lang);

      const gameHtml = String(
        renderGizlet(
          {
            ...pmCard,
            developer: { login: "org", kind: "org", name: "Org", bio: null, location: null, followers: null, github_url: "https://github.com/org", page_url: "https://gizlet.io/github.com/org", avatar_url: null, links: [] },
            links: [],
            github_url: "https://github.com/org/pm-game",
            why: null,
            controls: [],
            packages: [{ target: TARGET, tier: "lite", url: null, size: 1234, runner: "github.com/org/godot", runtimes: ["github.com/org/mesa"] }],
            runtime_deps: [
              { repo: "github.com/org/godot", name: "Godot FRT", names: {}, version: "1.0.0", tag: "v1.0.0", size: 2048, mount_names: ["frt_3.5.sqfs"], role: "runner", transitive: false },
              { repo: "github.com/org/mesa", name: "Mesa", names: {}, version: "1.0.0", tag: "v1.0.0", size: 4096, mount_names: ["mesa_1.0.sqfs"], role: "runtime", transitive: false },
              { repo: "github.com/org/removed-rt", name: "removed-rt", names: {}, version: null, tag: null, size: null, mount_names: [], role: "runtime", transitive: false, unavailable: true },
            ],
            mount_names: [],
            runner: "github.com/org/godot",
            args: ["--fullscreen"],
            payload: "game.squashfs",
            rootfs: null,
            dev: null,
            dev_only: false,
            screenshots: [],
            about: null,
            thread: { comments: [], more: false },
            more: [],
            short: null,
            host: "gizlet.io",
            history: [],
            flame: 0,
          },
          { t, lang },
        ),
      );
      assert.match(gameHtml, /category=game&platform=portmaster/, lang);
      assert.match(gameHtml, /href="\/github\.com\/org\/godot"/, lang);
      assert.match(gameHtml, /href="\/github\.com\/org\/mesa"/, lang);
      assert.match(gameHtml, /is-unavailable" data-runtime="github\.com\/org\/removed-rt"/, lang);
      assert.ok(!gameHtml.includes('href="/github.com/org/removed-rt"'), lang);
      assert.match(gameHtml, /--fullscreen/, lang);
      assert.match(gameHtml, /game\.squashfs/, lang);

      const nesAppHtml = String(
        renderGizlet(
          {
            ...nesAppCard,
            developer: { login: "org", kind: "org", name: "Org", bio: null, location: null, followers: null, github_url: "https://github.com/org", page_url: "https://gizlet.io/github.com/org", avatar_url: null, links: [] },
            links: [],
            github_url: "https://github.com/org/nes-app",
            why: null,
            controls: [],
            packages: [{ target: TARGET, tier: "lite", url: null, size: 1234, runner: "github.com/org/godot" }],
            runtime_deps: [],
            mount_names: [],
            runner: "github.com/org/godot",
            args: [],
            payload: null,
            rootfs: null,
            dev: null,
            dev_only: false,
            screenshots: [],
            about: null,
            thread: { comments: [], more: false },
            more: [],
            short: null,
            host: "gizlet.io",
            history: [],
            flame: 0,
          },
          { t, lang },
        ),
      );
      assert.match(nesAppHtml, /category=app&platform=nes/, lang);

      const manageHtml = String(
        renderManage(
          {
            state: {
              kind: "github",
              gizlet_kind: "runtime",
              category: null,
              platform: null,
              repo: "github.com/org/godot",
              name: "Godot FRT",
              icon_url: null,
              gizlet_id: null,
              short_url: null,
              visibility: "published",
              visibility_reason: null,
              taken_down: false,
              can_manage: true,
              github: { repo: "github.com/org/godot" },
            },
            host: "gizlet.io",
            link_min_length: 6,
            github_login: "org",
            github_state: "ok",
            githubEnabled: true,
          },
          { t, lang },
        ),
      );
      assert.match(manageHtml, /id="gm-type"/, lang);
      assert.ok(manageHtml.includes(t.js.publish.kindLabels.runtime), lang);

      const manageAppHtml = String(
        renderManage(
          {
            state: {
              kind: "github",
              gizlet_kind: "app",
              category: "app",
              platform: "nes",
              repo: "github.com/org/nes-app",
              name: "NES Tracker",
              icon_url: null,
              gizlet_id: null,
              short_url: null,
              visibility: "published",
              visibility_reason: null,
              taken_down: false,
              can_manage: true,
              github: { repo: "github.com/org/nes-app" },
            },
            host: "gizlet.io",
            link_min_length: 6,
            github_login: "org",
            github_state: "ok",
            githubEnabled: true,
          },
          { t, lang },
        ),
      );
      assert.ok(manageAppHtml.includes(`${t.js.publish.kindLabels.app} · NES`), lang);

      const managePortHtml = String(
        renderManage(
          {
            state: {
              kind: "github",
              gizlet_kind: "app",
              category: "game",
              platform: "port",
              repo: "github.com/org/port-game",
              name: "Port Game",
              icon_url: null,
              gizlet_id: null,
              short_url: null,
              visibility: "published",
              visibility_reason: null,
              taken_down: false,
              can_manage: true,
              github: { repo: "github.com/org/port-game" },
            },
            host: "gizlet.io",
            link_min_length: 6,
            github_login: "org",
            github_state: "ok",
            githubEnabled: true,
          },
          { t, lang },
        ),
      );
      assert.ok(managePortHtml.includes(`${t.js.publish.kindLabels.game} · ${portLabel}`), lang);

      const acctHtml = String(
        renderAccount(
          {
            user: { name: "Org", email: "org@example.test", emailVerified: true, image: null, x_login: null, discord_username: null, createdAt: "2026-01-01T00:00:00.000Z" },
            contribution: { gizlets: 3, fame: 0 },
            openrouter: null,
            fame: { handle: "org", card: { fame: 0, season: 1, tier: { key: "graphite" }, next: { key: "bronze", minimum: 100 } }, next_change_at: null, history: { events: [] } },
            methods: [],
            wants: [],
            devices: [],
            cloud: { used_bytes: 0, quota_bytes: 1024, keep_revisions: 5, max_profiles: 4, profiles: [] },
            mine: {
              github_login: "org",
              github: "ok",
              link_min_length: 6,
              gizlets: [
                { ...pmCard, checks: "ready", release: null, link: null, taken_down: false, hosted: false, bound_github: null },
                { ...nesAppCard, checks: "ready", release: null, link: null, taken_down: false, hosted: false, bound_github: null },
                { ...plainAppCard, checks: "ready", release: null, link: null, taken_down: false, hosted: false, bound_github: null },
              ],
            },
            host: "gizlet.io",
            githubEnabled: true,
            xEnabled: false,
            discordEnabled: false,
            staff: { roles: [], me: "u1" },
          },
          { t, lang },
        ),
      );
      assert.match(acctHtml, /PortMaster/, lang);
      assert.match(acctHtml, /<span>NES<\/span>/, lang);
      assert.ok(acctHtml.includes(`<span>${t.home.category.app}</span>`), lang);
    }
  } finally {
    await db.close();
  }
});

test("platformAlias maps common handheld and directory aliases to canonical platform IDs", () => {
  const cases: Array<[string, string]> = [
    ["fc", "nes"],
    ["famicom", "nes"],
    ["红白机", "nes"],
    ["紅白機", "nes"],
    ["sfc", "snes"],
    ["超任", "snes"],
    ["gbc", "gb"],
    ["gameboy", "gb"],
    ["gameboycolor", "gb"],
    ["gameboyadvance", "gba"],
    ["pcengine", "pce"],
    ["pc-engine", "pce"],
    ["wonderswan", "wswan"],
    ["wsc", "wswan"],
    ["wonderswancolor", "wswan"],
    ["dreamcast", "dc"],
    ["playstationportable", "psp"],
    ["cps1", "fbneo"],
    ["cps2", "fbneo"],
    ["cps3", "fbneo"],
    ["arcade", "fbneo"],
    ["varcade", "fbneo"],
    ["fba", "fbneo"],
    ["fbalpha", "fbneo"],
    ["neo-geo", "neogeo"],
    ["megadrive", "md"],
    ["mega-drive", "md"],
    ["genesis", "md"],
    ["sega-genesis", "md"],
    ["mastersystem", "sms"],
    ["master-system", "sms"],
    ["gamegear", "gg"],
    ["game-gear", "gg"],
    ["32x", "sega32x"],
    ["sega-32x", "sega32x"],
    ["megacd", "segacd"],
    ["mega-cd", "segacd"],
    ["sega-cd", "segacd"],
    ["segasaturn", "saturn"],
    ["sega-saturn", "saturn"],
    ["ps1", "psx"],
    ["ps", "psx"],
    ["psone", "psx"],
    ["playstation", "psx"],
    ["nintendo64", "n64"],
    ["nintendo-64", "n64"],
    ["ds", "nds"],
    ["nintendods", "nds"],
    ["nintendo-ds", "nds"],
    ["atari-2600", "atari2600"],
    ["2600", "atari2600"],
    ["atarilynx", "lynx"],
    ["atari-lynx", "lynx"],
    ["ngpc", "ngp"],
    ["neogeopocket", "ngp"],
    ["neogeo-pocket", "ngp"],
    ["msx1", "msx"],
    ["msx2", "msx"],
    ["msx2+", "msx"],
    ["virtualboy", "vb"],
    ["virtual-boy", "vb"],
    ["gameandwatch", "gw"],
    ["game-and-watch", "gw"],
    ["pico-8", "pico8"],
    ["dosbox", "dos"],
    ["msdos", "dos"],
    ["ms-dos", "dos"],
    ["java", "j2me"],
  ];
  for (const [alias, canonical] of cases) {
    assert.equal(platformAlias(alias), canonical, alias);
    assert.ok((GAME_PLATFORMS as readonly string[]).includes(canonical), canonical);
  }
  assert.equal(platformAlias("unknown-plat"), "unknown-plat");
  assert.equal(platformAlias(undefined), undefined);
});

test("gallery modelFor registers every platform with a valid spotlight color and existing mesh file", () => {
  const signal = new AbortController().signal;
  for (const platform of GAME_PLATFORMS) {
    const model = modelFor(platform, signal);
    assert.match(model.color, /^\d+,\d+,\d+$/, platform);
    const meshUrl = new URL(`../../public/static/museum/platforms/${model.meshId}.mesh`, import.meta.url);
    assert.ok(existsSync(meshUrl), `${platform} -> ${model.meshId}.mesh`);
  }
});

test("runtime detail page and sheet omit install box and cartridge rig, promote runtimePageNote, and show gizlet.toml snippet", () => {
  const baseRuntime = {
    repo: "github.com/gizlet/runtime-fbneo",
    name: "FBNeo Arcade Runtime",
    names: {},
    kind: "runtime",
    category: null,
    platform: null,
    color: "#D94E2A",
    version: "0.1.1",
    tag: "v0.1.1",
    icon_url: null,
    cover_url: null,
    pattern_url: null,
    play_url: null,
    requires_local_assets: false,
    fame: 0,
    description: "Shared arcade runtime.",
    descriptions: {},
    github_url: "https://github.com/gizlet/runtime-fbneo",
    private: false,
    visibility: "listed",
    publish: true,
    likes: 0,
    comments: 0,
    marks: [],
    rating: { avg: 0, count: 0 },
    dev_only: false,
    screenshots: [],
    developer: { login: "gizlet", kind: "org", name: "Gizlet", bio: null, location: null, followers: null, github_url: "https://github.com/gizlet", page_url: "https://gizlet.io/github.com/gizlet", avatar_url: null, links: [] },
    links: [],
    owner: "gizlet",
    license: "GPL-3.0-or-later",
    updated_at: "2026-12-30T00:00:00Z",
    downloads: 12,
    tags: [],
    background: [],
    permissions: [],
    optional_assets: [],
    why: null,
    controls: [],
    packages: [{ target: TARGET, tier: "lite", url: "/assets/runtime-fbneo.gzl", size: 2048 }],
    runtime_deps: [],
    mount_names: ["fbneo.sqfs"],
    has_entry: true,
    runner: null,
    args: [],
    payload: null,
    rootfs: "runtime.sqfs",
    dev: null,
    about: null,
    thread: { comments: [], more: false },
    more: [],
    short: null,
    host: "gizlet.io",
    history: [],
    flame: 0,
  };

  for (const lang of LOCALES) {
    const t = MESSAGES[lang];
    const pageHtml = String(renderGizlet(baseRuntime, { t, lang }));
    assert.doesNotMatch(pageHtml, /class="cmd gz-get"/, lang);
    assert.doesNotMatch(pageHtml, /class="rig gz-rig"/, lang);
    assert.match(pageHtml, /class="wrap gz-hero is-runtime"/, lang);
    assert.equal(pageHtml.match(/class="gz-status\b/g)?.length, 1, lang);
    assert.ok(pageHtml.includes(t.share.runtimePageNote), lang);
    assert.match(pageHtml, /class="gz-card gz-rt-use"/, lang);
    assert.ok(pageHtml.includes(`runner = &quot;${baseRuntime.repo}&quot;`), lang);
    assert.ok(pageHtml.includes(t.share.runtimeUse), lang);

    const libRuntimeHtml = String(renderGizlet({ ...baseRuntime, repo: "github.com/gizlet/runtime-westonpack", has_entry: false }, { t, lang }));
    assert.ok(libRuntimeHtml.includes(`runtimes = [&quot;github.com/gizlet/runtime-westonpack&quot;]`), lang);

    const sheetHtml = String(renderGizletSheet(baseRuntime, { t, lang }));
    assert.doesNotMatch(sheetHtml, /class="cmd gz-get"/, lang);
    assert.doesNotMatch(sheetHtml, /sheet-cart/, lang);
    assert.match(sheetHtml, /class="gz-status gz-runtime-note"/, lang);
    assert.ok(sheetHtml.includes(t.share.runtimePageNote), lang);
  }
});
