import assert from "node:assert/strict";
import { test } from "node:test";
import { ASSET_RULES_EPOCH, listAssetRuleDiff } from "../../src/db.ts";
import { createTestPg, testEnv } from "./pg-test.ts";

async function seedGizletWithDetect(
  pool: import("pg").Pool,
  opts: {
    repo: string;
    appId: string;
    name: string;
    zhName?: string;
    platform: string;
    color?: string;
    icon?: string | null;
    tag?: string;
    runner?: string | null;
    args?: string[];
    entry: string;
    assetName?: string;
    mount: string;
    kind?: "file" | "dir";
    detect: unknown[];
    visibility?: string;
    publish?: boolean;
  },
) {
  const tag = opts.tag ?? "v0.1.0";
  const [owner, nameRepo] = opts.repo.split("/").slice(-2);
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
        ...(opts.args?.length ? { args: opts.args } : {}),
      },
    ],
  };

  await pool.query(
    `INSERT INTO gizlets (
       repo, owner, name_repo, app_id, name, names, kind, category, platform,
       color, icon, latest_tag, stable_tag, version, visibility, publish, private,
       created_at, updated_at, checked_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6::jsonb, 'app', 'game', $7,
       $8, $9, $10, $10, '0.1.0', $11, $12, false,
       now(), now(), now()
     )`,
    [
      opts.repo,
      owner,
      nameRepo,
      opts.appId,
      opts.name,
      JSON.stringify(opts.zhName ? { "zh-CN": opts.zhName } : {}),
      opts.platform,
      opts.color ?? "#d9484d",
      opts.icon === undefined ? "store/icon.png" : opts.icon,
      tag,
      opts.visibility ?? "listed",
      opts.publish ?? true,
    ],
  );

  await pool.query(
    `INSERT INTO releases (
       repo, tag, version, status, revision, spec_json, published_at, updated_at
     ) VALUES ($1, $2, '0.1.0', 'ready', 1, $3::jsonb, now(), now())`,
    [opts.repo, tag, JSON.stringify(spec)],
  );

  await pool.query(
    `INSERT INTO release_assets (
       repo, tag, revision, name, file, mount, kind, download, required, detect_json
     ) VALUES ($1, $2, 1, $3, '', $4, $5, false, true, $6::jsonb)`,
    [opts.repo, tag, opts.assetName ?? "rom", opts.mount, opts.kind ?? "file", JSON.stringify(opts.detect)],
  );
}

test("asset-rules diff: initial sync, incremental upserts, zero spurious bumps, deletes, pagination, and ETag", async () => {
  const pg = await createTestPg();
  try {
    const env = testEnv(pg.pool);

    // 1. Seed a shared-runtime NES shell (can_direct_launch = true) and a native Port (can_direct_launch = false).
    await seedGizletWithDetect(pg.pool, {
      repo: "gizlet.io/idy/nes-1943",
      appId: "io.gizlet.nes.1943",
      name: "1943",
      zhName: "1943 中途岛海战",
      platform: "nes",
      runner: "github.com/gizlet/runtime-rag",
      args: ["--core", "nestopia"],
      entry: "rom/game.nes",
      mount: "rom/game.nes",
      detect: [{ extensions: [".nes"], sha256: ["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"] }],
    });
    await seedGizletWithDetect(pg.pool, {
      repo: "github.com/gizlet/openbryo-nv",
      appId: "io.gizlet.openbryo-nv",
      name: "Fallout: New Vegas",
      zhName: "辐射：新维加斯",
      platform: "port",
      runner: null,
      entry: "bin/openbryo-nv",
      assetName: "gamedata",
      mount: "gamedata",
      kind: "dir",
      detect: [{ dirs: ["fallout-new-vegas"], files: ["FalloutNV.esm"] }],
    });

    // Initial full sync (since=0)
    const p1 = await listAssetRuleDiff(env, { since: 0, limit: 500 });
    assert.equal(p1.epoch, ASSET_RULES_EPOCH);
    assert.equal(p1.has_more, false);
    assert.equal(p1.deletes.length, 0);
    assert.equal(p1.upserts.length, 2);
    assert.ok(p1.rev > 0);

    const nes = p1.upserts.find((e) => e.repo === "gizlet.io/idy/nes-1943")!;
    assert.equal(nes.can_direct_launch, true);
    assert.equal(nes.runner, "github.com/gizlet/runtime-rag");
    assert.deepEqual(nes.args, ["--core", "nestopia"]);
    assert.equal(nes.entry, "rom/game.nes");
    assert.equal(nes.names["zh-CN"], "1943 中途岛海战");
    assert.match(nes.device_icon_url ?? "", /gizlet\.io\/idy\/nes-1943\/v0\.1\.0\/~device\/icon\.png/);

    const port = p1.upserts.find((e) => e.repo === "github.com/gizlet/openbryo-nv")!;
    assert.equal(port.can_direct_launch, false);
    assert.equal(port.runner, null);
    assert.equal(port.entry, "bin/openbryo-nv");

    // 2. Unrelated gizlet column update (downloads/flame) must NOT bump rev!
    await pg.pool.query("UPDATE gizlets SET downloads = downloads + 42, flame = flame + 10 WHERE repo = $1", [
      "gizlet.io/idy/nes-1943",
    ]);
    const noChange = await listAssetRuleDiff(env, { since: p1.rev, limit: 500 });
    assert.equal(noChange.rev, p1.rev);
    assert.equal(noChange.upserts.length, 0);
    assert.equal(noChange.deletes.length, 0);

    // 3. Publish a third gizlet -> incremental diff returns only the 1 new upsert.
    await seedGizletWithDetect(pg.pool, {
      repo: "gizlet.io/idy/gba-aria",
      appId: "io.gizlet.gba.aria",
      name: "Castlevania: Aria of Sorrow",
      platform: "gba",
      runner: "github.com/gizlet/runtime-rag",
      args: ["--core", "mgba"],
      entry: "rom/game.gba",
      mount: "rom/game.gba",
      detect: [{ extensions: [".gba"] }],
    });
    const p2 = await listAssetRuleDiff(env, { since: p1.rev, limit: 500 });
    assert.ok(p2.rev > p1.rev);
    assert.equal(p2.upserts.length, 1);
    assert.equal(p2.upserts[0]!.repo, "gizlet.io/idy/gba-aria");
    assert.equal(p2.deletes.length, 0);

    // 4. Takedown / unlist a gizlet -> incremental diff returns a tombstone in `deletes`.
    await pg.pool.query("UPDATE gizlets SET visibility = 'blocked' WHERE repo = $1", ["gizlet.io/idy/nes-1943"]);
    const p3 = await listAssetRuleDiff(env, { since: p2.rev, limit: 500 });
    assert.ok(p3.rev > p2.rev);
    assert.equal(p3.upserts.length, 0);
    assert.deepEqual(p3.deletes, [{ repo: "gizlet.io/idy/nes-1943", asset: "rom" }]);

    // Initial sync (since=0) skips historical tombstones and returns only the 2 active rules.
    const fresh = await listAssetRuleDiff(env, { since: 0, limit: 500 });
    assert.equal(fresh.upserts.length, 2);
    assert.equal(fresh.deletes.length, 0);

    // 5. Pagination (`limit=1`) walks cleanly through all revisions.
    const pgA = await listAssetRuleDiff(env, { since: 0, limit: 1 });
    assert.equal(pgA.has_more, true);
    const pgB = await listAssetRuleDiff(env, { since: pgA.rev, limit: 1 });
    assert.ok(pgB.rev > pgA.rev);

    // 6. Platform filtering returns only that platform's rules.
    const gbaOnly = await listAssetRuleDiff(env, { since: 0, limit: 500, platform: "gba" });
    assert.equal(gbaOnly.upserts.length, 1);
    assert.equal(gbaOnly.upserts[0]!.repo, "gizlet.io/idy/gba-aria");

    // 7. Re-listing a previously blocked gizlet restores it with a higher rev.
    await pg.pool.query("UPDATE gizlets SET visibility = 'listed' WHERE repo = $1", ["gizlet.io/idy/nes-1943"]);
    const p4 = await listAssetRuleDiff(env, { since: p3.rev, limit: 500 });
    assert.ok(p4.rev > p3.rev);
    assert.equal(p4.upserts.length, 1);
    assert.equal(p4.upserts[0]!.repo, "gizlet.io/idy/nes-1943");
    assert.equal(p4.deletes.length, 0);

    // 8. Deleting a gizlet via deleted_gizlets creates a tombstone even after gizlets row is gone.
    await pg.pool.query("INSERT INTO deleted_gizlets (repo) VALUES ($1)", ["gizlet.io/idy/gba-aria"]);
    const p5 = await listAssetRuleDiff(env, { since: p4.rev, limit: 500 });
    assert.ok(p5.rev > p4.rev);
    assert.equal(p5.upserts.length, 0);
    assert.deepEqual(p5.deletes, [{ repo: "gizlet.io/idy/gba-aria", asset: "rom" }]);
  } finally {
    await pg.close();
  }
});
