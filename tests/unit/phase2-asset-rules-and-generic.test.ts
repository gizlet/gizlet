import assert from "node:assert/strict";
import { test } from "node:test";
import { manifestMismatches, type Expected } from "../../src/check.ts";
import { ASSET_RULES_EPOCH, listAssetRuleDiff, listAssetRuleSummary } from "../../src/db.ts";
import type { Env } from "../../src/env";
import type { PgExecutor } from "../../src/pg.ts";
import { assetUsesSchema5, IndexError, parseGizletToml, specRequiresLocalAssets } from "../../src/schema.ts";
import { createTestPg, testEnv } from "./pg-test.ts";

function baseGenericToml(extraAsset = "", extraDetect = "", extraPkg = "", extraTop = "") {
  return `
id = "io.gizlet.platform.nes"
name = "NES ROM Runner"
version = "0.1.0"
kind = "app"
category = "game"
platform = "nes"
${extraTop}

[[assets]]
name = "rom"
mount = "rom/game.nes"
kind = "file"
download = false
required = true
generic = true
${extraAsset}

[[assets.detect]]
extensions = [".nes", ".unf"]
dirs = ["nes", "fc"]
exclude = ["bios/disksys.rom", "neogeo.zip"]
${extraDetect}

[[packages]]
target = "aarch64-unknown-linux-gnu"
tier = "lite"
runner = "github.com/gizlet/runtime-rag"
args = ["--core", "nestopia"]
entry = "rom/game.nes"
assets = ["rom"]
${extraPkg}
`;
}

test("schema: generic = true descriptor parses cleanly, upgrades to Schema 5, and sets requires_local_assets", () => {
  const spec = parseGizletToml(baseGenericToml());
  assert.equal(spec.platform, "nes");
  assert.equal(spec.assets?.length, 1);
  const slot = spec.assets![0]!;
  assert.equal(slot.generic, true);
  assert.equal(slot.kind, "file");
  assert.equal(slot.download, false);
  assert.deepEqual(slot.detect, [
    {
      extensions: [".nes", ".unf"],
      dirs: ["nes", "fc"],
      exclude: ["bios/disksys.rom", "neogeo.zip"],
    },
  ]);
  assert.equal(assetUsesSchema5(slot), true);
  assert.equal(specRequiresLocalAssets(spec), true);
});

test("schema: generic = true enforces strict validation constraints", () => {
  // Missing or native platform rejected
  assert.throws(
    () => parseGizletToml(baseGenericToml().replace('platform = "nes"', 'platform = "native"')),
    IndexError,
  );
  assert.throws(
    () => parseGizletToml(baseGenericToml().replace('platform = "nes"', "")),
    IndexError,
  );

  // kind = "dir" rejected
  assert.throws(
    () => parseGizletToml(baseGenericToml().replace('kind = "file"', 'kind = "dir"')),
    IndexError,
  );

  // required = false rejected
  assert.throws(
    () => parseGizletToml(baseGenericToml().replace("required = true", "required = false")),
    IndexError,
  );

  // sha256 forbidden on generic = true
  assert.throws(
    () => parseGizletToml(baseGenericToml("", `sha256 = ["${"a".repeat(64)}"]`)),
    IndexError,
  );

  // dirs/exclude still forbidden on non-generic file slots
  assert.throws(
    () => parseGizletToml(baseGenericToml().replace("generic = true", "generic = false")),
    IndexError,
  );

  // Missing detect rules rejected
  assert.throws(
    () =>
      parseGizletToml(
        baseGenericToml().replace(/\[\[assets\.detect\]\][\s\S]*?(?=\[\[packages\]\])/, ""),
      ),
    IndexError,
  );

  // Max 1 generic slot per gizlet
  assert.throws(
    () =>
      parseGizletToml(
        baseGenericToml(
          "",
          `
[[assets]]
name = "rom2"
mount = "rom2/game.nes"
kind = "file"
download = false
required = true
generic = true
[[assets.detect]]
extensions = [".fds"]
`,
        ),
      ),
    IndexError,
  );

  // Package referencing generic slot must declare runner, match mount, and omit rootfs/payload
  assert.throws(
    () => parseGizletToml(baseGenericToml().replace('runner = "github.com/gizlet/runtime-rag"', "")),
    IndexError,
  );
  assert.throws(
    () => parseGizletToml(baseGenericToml().replace('entry = "rom/game.nes"', 'entry = "rom/other.nes"')),
    IndexError,
  );
  assert.throws(
    () => parseGizletToml(baseGenericToml("", "", 'payload = "game.sqfs"')),
    IndexError,
  );
  assert.throws(
    () => parseGizletToml(baseGenericToml("", "", 'rootfs = "root.sqfs"')),
    IndexError,
  );
});

test("check: manifestMismatches validates generic flag and dirs/exclude in Schema 5 manifests", () => {
  const expected: Expected = {
    id: "io.gizlet.platform.nes",
    name: "NES ROM Runner",
    version: "0.1.0",
    kind: "app",
    platform: "nes",
    runtime: 1,
    target: "aarch64-unknown-linux-gnu",
    tier: "lite",
    entry: "rom/game.nes",
    runner: "github.com/gizlet/runtime-rag",
    args: ["--core", "nestopia"],
    assets: [
      {
        name: "rom",
        mount: "rom/game.nes",
        kind: "file",
        download: false,
        required: true,
        generic: true,
        detect: [{ extensions: [".nes"], dirs: ["nes"], exclude: ["neogeo.zip"] }],
      },
    ],
  };

  const goodManifest = {
    schema: 5,
    id: "io.gizlet.platform.nes",
    name: "NES ROM Runner",
    version: "0.1.0",
    kind: "app",
    platform: "nes",
    runtime: 1,
    target: "aarch64-unknown-linux-gnu",
    tier: "lite",
    entry: "rom/game.nes",
    runner: "github.com/gizlet/runtime-rag",
    args: ["--core", "nestopia"],
    assets: [
      {
        name: "rom",
        mount: "rom/game.nes",
        kind: "file",
        download: false,
        required: true,
        generic: true,
        detect: [{ extensions: [".nes"], dirs: ["nes"], exclude: ["neogeo.zip"] }],
      },
    ],
  };

  assert.deepEqual(manifestMismatches(goodManifest, expected), []);

  const missingGeneric = {
    ...goodManifest,
    assets: [{ ...goodManifest.assets[0], generic: false }],
  };
  assert.ok(manifestMismatches(missingGeneric, expected).some((m) => m.includes("does not match gizlet.toml slot")));
});

async function seedRuleGizlet(
  pool: Pick<import("pg").Pool, "query">,
  opts: {
    repo: string;
    appId: string;
    name: string;
    platform: string;
    downloads?: number;
    flame?: number;
    runner?: string;
    runtimes?: string[];
    args?: string[];
    entry: string;
    mount: string;
    generic?: boolean;
    detect: unknown[];
    extraBios?: boolean;
  },
) {
  const [owner, nameRepo] = opts.repo.split("/").slice(-2);
  const pkgAssets = opts.extraBios ? ["rom", "bios"] : ["rom"];
  const spec = {
    id: opts.appId,
    name: opts.name,
    version: "0.1.0",
    kind: "app",
    category: "game",
    platform: opts.platform,
    packages: [
      {
        target: "aarch64-unknown-linux-gnu",
        tier: "lite",
        entry: opts.entry,
        ...(opts.runner ? { runner: opts.runner } : {}),
        ...(opts.runtimes?.length ? { runtimes: opts.runtimes } : {}),
        ...(opts.args?.length ? { args: opts.args } : {}),
        assets: pkgAssets,
      },
    ],
  };

  await pool.query(
    `INSERT INTO gizlets (
       repo, owner, name_repo, app_id, name, kind, category, platform,
       downloads, flame, latest_tag, stable_tag, version, visibility, publish, private,
       created_at, updated_at, checked_at
     ) VALUES (
       $1, $2, $3, $4, $5, 'app', 'game', $6,
       $7, $8, 'v0.1.0', 'v0.1.0', '0.1.0', 'listed', true, false,
       now(), now(), now()
     )`,
    [opts.repo, owner, nameRepo, opts.appId, opts.name, opts.platform, opts.downloads ?? 0, opts.flame ?? 0],
  );

  await pool.query(
    `INSERT INTO releases (repo, tag, version, status, revision, spec_json, published_at, updated_at)
     VALUES ($1, 'v0.1.0', '0.1.0', 'ready', 1, $2::jsonb, now(), now())`,
    [opts.repo, JSON.stringify(spec)],
  );

  await pool.query(
    `INSERT INTO release_assets (
       repo, tag, revision, name, file, mount, kind, download, required, generic, detect_json
     ) VALUES ($1, 'v0.1.0', 1, 'rom', '', $2, 'file', false, true, $3, $4::jsonb)`,
    [opts.repo, opts.mount, Boolean(opts.generic), JSON.stringify(opts.detect)],
  );

  if (opts.extraBios) {
    await pool.query(
      `INSERT INTO release_assets (
         repo, tag, revision, name, file, mount, kind, download, required, generic, detect_json
       ) VALUES ($1, 'v0.1.0', 1, 'bios', '', 'bios/disksys.rom', 'file', false, false, false, '[{"extensions":[".rom"]}]'::jsonb)`,
      [opts.repo],
    );
  }
}

test("asset-rules summary & generic=1 gating: backwards compat, single-query CTEs, live downloads/fame without rev churn, and deletion tombstones", async () => {
  const db = await createTestPg();
  try {
    const env = testEnv(db.pool) as unknown as Env;

    // Empty summary works cleanly.
    const empty = await listAssetRuleSummary(env);
    assert.deepEqual(empty, { schema: 1, epoch: ASSET_RULES_EPOCH, latest_rev: 0, platforms: [] });

    // Seed 1 exact NES game, 1 generic NES descriptor (with an extra non-generic BIOS slot that must not leak),
    // and 1 exact GBA game.
    await seedRuleGizlet(db.pool, {
      repo: "gizlet.io/idy/nes-contra",
      appId: "io.gizlet.nes.contra",
      name: "Contra",
      platform: "nes",
      runner: "github.com/gizlet/runtime-rag",
      args: ["--core", "nestopia"],
      entry: "rom/game.nes",
      mount: "rom/game.nes",
      generic: false,
      detect: [{ extensions: [".nes"], sha256: ["b".repeat(64)] }],
    });

    await seedRuleGizlet(db.pool, {
      repo: "gizlet.io/idy/platform-nes",
      appId: "io.gizlet.platform.nes",
      name: "NES ROM Runner",
      platform: "nes",
      downloads: 120,
      flame: 45,
      runner: "github.com/gizlet/runtime-rag",
      args: ["--core", "nestopia"],
      entry: "rom/game.nes",
      mount: "rom/game.nes",
      generic: true,
      detect: [{ extensions: [".nes"], dirs: ["nes", "fc"], exclude: ["bios.nes"] }],
      extraBios: true,
    });

    await seedRuleGizlet(db.pool, {
      repo: "gizlet.io/idy/gba-metroid",
      appId: "io.gizlet.gba.metroid",
      name: "Metroid Fusion",
      platform: "gba",
      runner: "github.com/gizlet/runtime-rag",
      args: ["--core", "mgba"],
      entry: "rom/game.gba",
      mount: "rom/game.gba",
      generic: false,
      detect: [{ extensions: [".gba"], sha256: ["c".repeat(64)] }],
    });

    // Verify listAssetRuleSummary executes in ONE SQL query and reports accurate per-platform counts.
    let qCount = 0;
    const countingExec: PgExecutor = {
      query: ((...args: Parameters<PgExecutor["query"]>) => {
        qCount += 1;
        return db.pool.query(...args);
      }) as PgExecutor["query"],
    };
    const sum = await listAssetRuleSummary(env, countingExec);
    assert.equal(qCount, 1);
    assert.equal(sum.schema, 1);
    assert.equal(sum.epoch, ASSET_RULES_EPOCH);
    assert.equal(sum.platforms.length, 2);
    const gbaSum = sum.platforms.find((p) => p.platform === "gba")!;
    const nesSum = sum.platforms.find((p) => p.platform === "nes")!;
    assert.equal(gbaSum.rule_count, 1);
    assert.equal(gbaSum.generic_count, 0);
    assert.equal(nesSum.rule_count, 1);
    assert.equal(nesSum.generic_count, 1);
    assert.equal(sum.latest_rev, Math.max(gbaSum.latest_rev, nesSum.latest_rev));

    // Legacy client (includeGeneric omitted/false) MUST NOT see the generic descriptor or its BIOS slot.
    const legacyAll = await listAssetRuleDiff(env, { since: 0, limit: 500 });
    assert.deepEqual(
      legacyAll.upserts.map((u) => u.repo).sort(),
      ["gizlet.io/idy/gba-metroid", "gizlet.io/idy/nes-contra"],
    );
    assert.equal(legacyAll.upserts.every((u) => u.generic === undefined), true);

    const legacyNes = await listAssetRuleDiff(env, { since: 0, limit: 500, platform: "nes" });
    assert.deepEqual(legacyNes.upserts.map((u) => u.repo), ["gizlet.io/idy/nes-contra"]);

    // New client (?platform=nes&generic=1) sees BOTH exact + generic rules, with live downloads/fame.
    qCount = 0;
    const nesFull = await listAssetRuleDiff(env, { since: 0, limit: 500, platform: "nes", includeGeneric: true }, countingExec);
    assert.equal(qCount, 1);
    assert.equal(nesFull.upserts.length, 2);
    const genericRule = nesFull.upserts.find((u) => u.repo === "gizlet.io/idy/platform-nes")!;
    assert.equal(genericRule.generic, true);
    assert.equal(genericRule.can_direct_launch, true);
    assert.equal(genericRule.downloads, 120);
    assert.equal(genericRule.fame, 45);
    assert.deepEqual(genericRule.detect, [{ extensions: [".nes"], dirs: ["nes", "fc"], exclude: ["bios.nes"] }]);

    // Updating downloads/flame on the generic descriptor reflects live on next read WITHOUT bumping rev!
    const revBefore = nesFull.rev;
    await db.pool.query("UPDATE gizlets SET downloads = 999, flame = 250 WHERE repo = $1", ["gizlet.io/idy/platform-nes"]);
    const nesNoBump = await listAssetRuleDiff(env, { since: revBefore, limit: 500, platform: "nes", includeGeneric: true });
    assert.equal(nesNoBump.rev, revBefore);
    assert.equal(nesNoBump.upserts.length, 0);
    const nesFresh = await listAssetRuleDiff(env, { since: 0, limit: 500, platform: "nes", includeGeneric: true });
    const genericFresh = nesFresh.upserts.find((u) => u.repo === "gizlet.io/idy/platform-nes")!;
    assert.equal(genericFresh.downloads, 999);
    assert.equal(genericFresh.fame, 250);

    // Blocking the generic descriptor emits a tombstone ONLY to ?generic=1 clients (invisible to legacy).
    await db.pool.query("UPDATE gizlets SET visibility = 'blocked' WHERE repo = $1", ["gizlet.io/idy/platform-nes"]);
    const legacyAfterDel = await listAssetRuleDiff(env, { since: legacyNes.rev, limit: 500, platform: "nes" });
    assert.equal(legacyAfterDel.deletes.length, 0);
    assert.equal(legacyAfterDel.upserts.length, 0);

    const newAfterDel = await listAssetRuleDiff(env, { since: revBefore, limit: 500, platform: "nes", includeGeneric: true });
    assert.ok(newAfterDel.rev > revBefore);
    assert.deepEqual(newAfterDel.deletes, [{ repo: "gizlet.io/idy/platform-nes", asset: "rom" }]);

    // Summary reflects generic_count = 0 and updated latest_rev after tombstone.
    const sumAfterDel = await listAssetRuleSummary(env);
    const nesSumAfter = sumAfterDel.platforms.find((p) => p.platform === "nes")!;
    assert.equal(nesSumAfter.rule_count, 1);
    assert.equal(nesSumAfter.generic_count, 0);
    assert.equal(nesSumAfter.latest_rev, newAfterDel.rev);

    // Idempotency: re-running sync_asset_rule_revisions on existing exact repo causes zero rev bumps.
    const counterBefore = (await db.pool.query<{ rev: number }>("SELECT rev FROM asset_rule_rev_counter WHERE id = 1")).rows[0]!.rev;
    await db.pool.query("SELECT sync_asset_rule_revisions('gizlet.io/idy/nes-contra')");
    const counterAfter = (await db.pool.query<{ rev: number }>("SELECT rev FROM asset_rule_rev_counter WHERE id = 1")).rows[0]!.rev;
    assert.equal(counterAfter, counterBefore);

    // Converting an existing exact rule to generic = true emits a legacy tombstone for exact-only
    // clients (even if subsequently blocked) while ?generic=1 clients receive the generic upsert.
    const legacyBeforeConvert = await listAssetRuleDiff(env, { since: 0, limit: 500, platform: "nes" });
    assert.deepEqual(legacyBeforeConvert.upserts.map((u) => u.repo), ["gizlet.io/idy/nes-contra"]);
    const newBeforeConvert = await listAssetRuleDiff(env, { since: 0, limit: 500, platform: "nes", includeGeneric: true });

    await db.pool.query(
      "UPDATE release_assets SET generic = true, detect_json = '[{\"extensions\":[\".nes\"]}]'::jsonb WHERE repo = $1 AND name = 'rom'",
      ["gizlet.io/idy/nes-contra"],
    );

    const legacyAfterConvert = await listAssetRuleDiff(env, { since: legacyBeforeConvert.rev, limit: 500, platform: "nes" });
    assert.deepEqual(legacyAfterConvert.deletes, [{ repo: "gizlet.io/idy/nes-contra", asset: "rom" }]);
    assert.equal(legacyAfterConvert.upserts.length, 0);
    assert.ok(legacyAfterConvert.rev > legacyBeforeConvert.rev);

    const legacyGlobalConvert = await listAssetRuleDiff(env, { since: legacyBeforeConvert.rev, limit: 500 });
    assert.deepEqual(legacyGlobalConvert.deletes, [{ repo: "gizlet.io/idy/nes-contra", asset: "rom" }]);

    const newAfterConvert = await listAssetRuleDiff(env, { since: newBeforeConvert.rev, limit: 500, platform: "nes", includeGeneric: true });
    assert.equal(newAfterConvert.deletes.length, 0);
    assert.equal(newAfterConvert.upserts.length, 1);
    assert.equal(newAfterConvert.upserts[0]!.repo, "gizlet.io/idy/nes-contra");
    assert.equal(newAfterConvert.upserts[0]!.generic, true);

    // Even if the converted generic rule is later blocked, a legacy client still catching up from
    // before the conversion still receives its deletion tombstone.
    await db.pool.query("UPDATE gizlets SET visibility = 'blocked' WHERE repo = $1", ["gizlet.io/idy/nes-contra"]);
    const legacyCatchUpAfterBlock = await listAssetRuleDiff(env, { since: legacyBeforeConvert.rev, limit: 500, platform: "nes" });
    assert.deepEqual(legacyCatchUpAfterBlock.deletes, [{ repo: "gizlet.io/idy/nes-contra", asset: "rom" }]);
    // And a legacy client already caught up past the conversion receives no duplicate delete.
    const legacyNoDup = await listAssetRuleDiff(env, { since: legacyAfterConvert.rev, limit: 500, platform: "nes" });
    assert.equal(legacyNoDup.deletes.length, 0);

    // Same-tag republication (exact -> pending/deleted -> ready as generic = true) MUST also
    // preserve a legacy tombstone so exact-only clients that missed the pending window still delete
    // the obsolete exact rule.
    const legacyBeforeGbaPending = await listAssetRuleDiff(env, { since: 0, limit: 500, platform: "gba" });
    assert.deepEqual(legacyBeforeGbaPending.upserts.map((u) => u.repo), ["gizlet.io/idy/gba-metroid"]);

    // 1. Release enters pending (tombstones the exact rule).
    await db.pool.query("UPDATE releases SET status = 'pending' WHERE repo = $1", ["gizlet.io/idy/gba-metroid"]);
    const legacyAtPending = await listAssetRuleDiff(env, { since: legacyBeforeGbaPending.rev, limit: 500, platform: "gba" });
    assert.deepEqual(legacyAtPending.deletes, [{ repo: "gizlet.io/idy/gba-metroid", asset: "rom" }]);

    // 2. Republished as ready with generic = true while exact-only client still holds rev from before pending.
    await db.pool.query(
      "UPDATE release_assets SET generic = true, detect_json = '[{\"extensions\":[\".gba\"]}]'::jsonb WHERE repo = $1 AND name = 'rom'",
      ["gizlet.io/idy/gba-metroid"],
    );
    await db.pool.query("UPDATE releases SET status = 'ready' WHERE repo = $1", ["gizlet.io/idy/gba-metroid"]);

    const legacyMissedPending = await listAssetRuleDiff(env, { since: legacyBeforeGbaPending.rev, limit: 500, platform: "gba" });
    assert.deepEqual(legacyMissedPending.deletes, [{ repo: "gizlet.io/idy/gba-metroid", asset: "rom" }]);
    assert.equal(legacyMissedPending.upserts.length, 0);
    // Client that already synced during pending gets no duplicate delete.
    const legacySawPending = await listAssetRuleDiff(env, { since: legacyAtPending.rev, limit: 500, platform: "gba" });
    assert.equal(legacySawPending.deletes.length, 0);
    // New client (?generic=1) sees the republished generic descriptor.
    const newGba = await listAssetRuleDiff(env, { since: 0, limit: 500, platform: "gba", includeGeneric: true });
    assert.equal(newGba.upserts.some((u) => u.repo === "gizlet.io/idy/gba-metroid" && u.generic === true), true);
  } finally {
    await db.close();
  }
});
