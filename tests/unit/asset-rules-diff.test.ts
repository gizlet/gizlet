import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import pg from "pg";
import { ASSET_RULES_EPOCH, listAssetRuleDiff } from "../../src/db.ts";
import type { Env } from "../../src/env";
import type { PgExecutor } from "../../src/pg.ts";
import { createTestPg, PG_MIGRATIONS, testEnv } from "./pg-test.ts";

const PG_MIGRATIONS_DIR = new URL("../../migrations/pg/", import.meta.url);

async function seedGizletWithDetect(
  pool: Pick<import("pg").Pool, "query">,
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
    gizletKind?: string;
    pkgAssets?: string[] | null;
    specOverride?: Record<string, unknown>;
  },
) {
  const tag = opts.tag ?? "v0.1.0";
  const [owner, nameRepo] = opts.repo.split("/").slice(-2);
  const assetName = opts.assetName ?? "rom";
  const pkgAssets = opts.pkgAssets === undefined ? [assetName] : opts.pkgAssets;
  const spec = opts.specOverride ?? {
    id: opts.appId,
    name: opts.name,
    version: "0.1.0",
    kind: opts.gizletKind ?? "app",
    category: "game",
    platform: opts.platform,
    packages: [
      {
        target: "aarch64-unknown-linux-gnu",
        tier: "lite",
        entry: opts.entry,
        ...(opts.runner ? { runner: opts.runner } : {}),
        ...(opts.args?.length ? { args: opts.args } : {}),
        ...(pkgAssets ? { assets: pkgAssets } : {}),
      },
    ],
  };

  await pool.query(
    `INSERT INTO gizlets (
       repo, owner, name_repo, app_id, name, names, kind, category, platform,
       color, icon, latest_tag, stable_tag, version, visibility, publish, private,
       created_at, updated_at, checked_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6::jsonb, $7, 'game', $8,
       $9, $10, $11, $11, '0.1.0', $12, $13, false,
       now(), now(), now()
     )`,
    [
      opts.repo,
      owner,
      nameRepo,
      opts.appId,
      opts.name,
      JSON.stringify(opts.zhName ? { "zh-CN": opts.zhName } : {}),
      opts.gizletKind ?? "app",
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

function hasLocalPostgres(): boolean {
  if (typeof process.getuid === "function" && process.getuid() === 0) return false;
  const initdb = spawnSync("initdb", ["--version"], { stdio: "ignore" });
  const pgCtl = spawnSync("pg_ctl", ["--version"], { stdio: "ignore" });
  return initdb.status === 0 && pgCtl.status === 0;
}

test("asset-rules diff: initial sync, incremental upserts, zero spurious bumps, deletes, pagination, and platform filter", async () => {
  const db = await createTestPg();
  try {
    const env = testEnv(db.pool) as unknown as Env;

    // 1. Seed a shared-runtime NES shell (can_direct_launch = true) and a native Port (can_direct_launch = false).
    await seedGizletWithDetect(db.pool, {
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
    await seedGizletWithDetect(db.pool, {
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
    assert.equal(p1.rev, p1.latest_rev);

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
    await db.pool.query("UPDATE gizlets SET downloads = downloads + 42, flame = flame + 10 WHERE repo = $1", [
      "gizlet.io/idy/nes-1943",
    ]);
    const noChange = await listAssetRuleDiff(env, { since: p1.rev, limit: 500 });
    assert.equal(noChange.rev, p1.rev);
    assert.equal(noChange.upserts.length, 0);
    assert.equal(noChange.deletes.length, 0);

    // 3. Publish a third gizlet -> incremental diff returns only the 1 new upsert.
    await seedGizletWithDetect(db.pool, {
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
    await db.pool.query("UPDATE gizlets SET visibility = 'blocked' WHERE repo = $1", ["gizlet.io/idy/nes-1943"]);
    const p3 = await listAssetRuleDiff(env, { since: p2.rev, limit: 500 });
    assert.ok(p3.rev > p2.rev);
    assert.equal(p3.upserts.length, 0);
    assert.deepEqual(p3.deletes, [{ repo: "gizlet.io/idy/nes-1943", asset: "rom" }]);

    // Initial sync (since=0) skips historical tombstones and returns only the 2 active rules,
    // advancing `rev` past the trailing tombstone in the same consistent snapshot.
    const fresh = await listAssetRuleDiff(env, { since: 0, limit: 500 });
    assert.equal(fresh.upserts.length, 2);
    assert.equal(fresh.deletes.length, 0);
    assert.equal(fresh.rev, p3.rev);
    assert.equal(fresh.latest_rev, p3.rev);

    // 5. Pagination (`limit=1`) walks cleanly through all revisions.
    const pgA = await listAssetRuleDiff(env, { since: 0, limit: 1 });
    assert.equal(pgA.has_more, true);
    assert.equal(pgA.upserts.length, 1);
    const pgB = await listAssetRuleDiff(env, { since: pgA.rev, limit: 1 });
    assert.ok(pgB.rev > pgA.rev);
    assert.equal(pgB.upserts.length, 1);

    // 6. Platform filtering returns only that platform's rules.
    const gbaOnly = await listAssetRuleDiff(env, { since: 0, limit: 500, platform: "gba" });
    assert.equal(gbaOnly.upserts.length, 1);
    assert.equal(gbaOnly.upserts[0]!.repo, "gizlet.io/idy/gba-aria");

    // 7. Re-listing a previously blocked gizlet restores it with a higher rev.
    await db.pool.query("UPDATE gizlets SET visibility = 'listed' WHERE repo = $1", ["gizlet.io/idy/nes-1943"]);
    const p4 = await listAssetRuleDiff(env, { since: p3.rev, limit: 500 });
    assert.ok(p4.rev > p3.rev);
    assert.equal(p4.upserts.length, 1);
    assert.equal(p4.upserts[0]!.repo, "gizlet.io/idy/nes-1943");
    assert.equal(p4.deletes.length, 0);

    // 8. Deleting a gizlet via deleted_gizlets creates a tombstone even after gizlets row is gone.
    await db.pool.query("INSERT INTO deleted_gizlets (repo) VALUES ($1)", ["gizlet.io/idy/gba-aria"]);
    const p5 = await listAssetRuleDiff(env, { since: p4.rev, limit: 500 });
    assert.ok(p5.rev > p4.rev);
    assert.equal(p5.upserts.length, 0);
    assert.deepEqual(p5.deletes, [{ repo: "gizlet.io/idy/gba-aria", asset: "rom" }]);
  } finally {
    await db.close();
  }
});

test("asset-rules diff: migration backfill on existing data (including null packages json) and idempotency", async () => {
  const db = await createTestPg("0026_asset_rule_revisions.sql");
  try {
    // Seed pre-0026 data: one normal listed rule, one with `packages: null`, one unpublished, one runtime.
    await seedGizletWithDetect(db.pool, {
      repo: "gizlet.io/idy/pre-nes",
      appId: "io.gizlet.pre.nes",
      name: "Pre NES",
      platform: "nes",
      runner: "github.com/gizlet/runtime-rag",
      entry: "rom/game.nes",
      mount: "rom/game.nes",
      detect: [{ extensions: [".nes"] }],
    });
    await seedGizletWithDetect(db.pool, {
      repo: "gizlet.io/idy/null-pkgs",
      appId: "io.gizlet.null.pkgs",
      name: "Null Packages Spec",
      platform: "port",
      entry: "bin/game",
      mount: "data",
      detect: [{ files: ["data.pak"] }],
      specOverride: { id: "io.gizlet.null.pkgs", name: "Null Packages Spec", packages: null },
    });
    await seedGizletWithDetect(db.pool, {
      repo: "gizlet.io/idy/unlisted-game",
      appId: "io.gizlet.unlisted",
      name: "Unlisted",
      platform: "nes",
      entry: "rom/u.nes",
      mount: "rom/u.nes",
      detect: [{ extensions: [".nes"] }],
      visibility: "published",
    });
    await seedGizletWithDetect(db.pool, {
      repo: "gizlet.io/idy/runtime-skip",
      appId: "io.gizlet.runtime",
      name: "Runtime",
      platform: "native",
      entry: "bin/rt",
      mount: "data",
      detect: [{ files: ["rt.bin"] }],
      gizletKind: "runtime",
    });

    // Apply migration 0026 onto existing data, followed by 0038 (zero backfill/churn).
    await db.pglite.exec(readFileSync(new URL("0026_asset_rule_revisions.sql", PG_MIGRATIONS_DIR), "utf8"));
    await db.pglite.exec(readFileSync(new URL("0038_generic_asset_rules.sql", PG_MIGRATIONS_DIR), "utf8"));

    const env = testEnv(db.pool) as unknown as Env;
    const snap = await listAssetRuleDiff(env, { since: 0, limit: 500 });
    assert.deepEqual(
      snap.upserts.map((u) => u.repo).sort(),
      ["gizlet.io/idy/null-pkgs", "gizlet.io/idy/pre-nes"],
    );
    assert.equal(snap.rev, 2);

    const counter = await db.pool.query<{ rev: number }>("SELECT rev FROM asset_rule_rev_counter WHERE id = 1");
    assert.equal(counter.rows[0]!.rev, 2);

    // Re-running sync_asset_rule_revisions is completely idempotent (no rev bump).
    await db.pool.query("SELECT sync_asset_rule_revisions('gizlet.io/idy/pre-nes')");
    await db.pool.query("SELECT sync_asset_rule_revisions('gizlet.io/idy/null-pkgs')");
    const counterAfter = await db.pool.query<{ rev: number }>("SELECT rev FROM asset_rule_rev_counter WHERE id = 1");
    assert.equal(counterAfter.rows[0]!.rev, 2);
  } finally {
    await db.close();
  }
});

test("asset-rules diff: commit-safe transactional revision allocation (no sequence, counter lock held until commit, rollback leaves no gaps)", async () => {
  const db = await createTestPg();
  try {
    // 1. Sequence must not exist; singleton counter table must replace it.
    const seqCheck = await db.pool.query("SELECT 1 FROM pg_class WHERE relname = 'asset_rule_rev_seq'");
    assert.equal(seqCheck.rows.length, 0, "non-transactional sequence must not be used");

    await seedGizletWithDetect(db.pool, {
      repo: "gizlet.io/idy/nes-lock",
      appId: "io.gizlet.nes.lock",
      name: "Lock Test",
      platform: "nes",
      runner: "github.com/gizlet/runtime-rag",
      entry: "rom/game.nes",
      mount: "rom/game.nes",
      detect: [{ extensions: [".nes"] }],
    });

    const beforeCounter = (await db.pool.query<{ rev: number }>("SELECT rev FROM asset_rule_rev_counter WHERE id = 1")).rows[0]!.rev;
    assert.equal(beforeCounter, 1);

    // 2. Inside an uncommitted transaction, mutating a rule locks asset_rule_rev_counter until COMMIT/ROLLBACK,
    //    and ROLLBACK reverts the counter without leaking or skipping revisions.
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("UPDATE gizlets SET name = 'Rolled Back Title' WHERE repo = $1", ["gizlet.io/idy/nes-lock"]);

      const inTxCounter = (await client.query<{ rev: number }>("SELECT rev FROM asset_rule_rev_counter WHERE id = 1")).rows[0]!.rev;
      assert.equal(inTxCounter, beforeCounter + 1);

      const locks = await client.query<{ locktype: string; mode: string }>(
        `SELECT locktype, mode
           FROM pg_locks
          WHERE granted
            AND (relation = 'asset_rule_rev_counter'::regclass OR locktype = 'advisory')`,
      );
      assert.ok(
        locks.rows.some((l) => l.locktype === "relation" && l.mode === "RowExclusiveLock"),
        `expected RowExclusiveLock on asset_rule_rev_counter during open tx, got: ${JSON.stringify(locks.rows)}`,
      );
      assert.ok(
        locks.rows.some((l) => l.locktype === "advisory"),
        `expected per-repo advisory xact lock during open tx, got: ${JSON.stringify(locks.rows)}`,
      );

      await client.query("ROLLBACK");
    } finally {
      client.release();
    }

    const afterRollback = (await db.pool.query<{ rev: number }>("SELECT rev FROM asset_rule_rev_counter WHERE id = 1")).rows[0]!.rev;
    assert.equal(afterRollback, beforeCounter, "rolled-back transaction must not advance revision counter");

    // 3. Next committed update receives the exact next contiguous revision.
    await db.pool.query("UPDATE gizlets SET name = 'Committed Title' WHERE repo = $1", ["gizlet.io/idy/nes-lock"]);
    const env = testEnv(db.pool) as unknown as Env;
    const diff = await listAssetRuleDiff(env, { since: beforeCounter, limit: 500 });
    assert.equal(diff.rev, beforeCounter + 1);
    assert.equal(diff.upserts.length, 1);
    assert.equal(diff.upserts[0]!.name, "Committed Title");
  } finally {
    await db.close();
  }
});

test(
  "asset-rules diff: concurrent transactions cannot commit revisions out of order on real Postgres",
  { skip: !hasLocalPostgres() ? "local postgres/initdb binary unavailable" : false },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), "gizlet-asset-rules-pg-"));
    const dataDir = join(dir, "data");
    const logFile = join(dir, "pg.log");
    let pool: pg.Pool | null = null;
    try {
      execFileSync("initdb", ["-D", dataDir, "--no-locale", "--encoding=UTF8", "-A", "trust"], { stdio: "ignore" });
      execFileSync(
        "pg_ctl",
        ["-D", dataDir, "-l", logFile, "-o", `-k ${dir} -c listen_addresses=''`, "start"],
        { stdio: "ignore" },
      );

      pool = new pg.Pool({ host: dir, port: 5432, database: "postgres", max: 6 });
      for (const f of PG_MIGRATIONS) {
        await pool.query(readFileSync(new URL(f, PG_MIGRATIONS_DIR), "utf8"));
      }

      const env = testEnv(pool) as unknown as Env;
      await seedGizletWithDetect(pool, {
        repo: "gizlet.io/idy/conc-a",
        appId: "io.gizlet.conc.a",
        name: "Game A",
        platform: "nes",
        runner: "github.com/gizlet/runtime-rag",
        entry: "rom/a.nes",
        mount: "rom/a.nes",
        detect: [{ extensions: [".nes"] }],
      });
      await seedGizletWithDetect(pool, {
        repo: "gizlet.io/idy/conc-b",
        appId: "io.gizlet.conc.b",
        name: "Game B",
        platform: "gba",
        runner: "github.com/gizlet/runtime-rag",
        entry: "rom/b.gba",
        mount: "rom/b.gba",
        detect: [{ extensions: [".gba"] }],
      });

      const base = await listAssetRuleDiff(env, { since: 0, limit: 500 });
      assert.equal(base.rev, 2);

      const clientA = await pool.connect();
      const clientB = await pool.connect();
      try {
        // Transaction A allocates revision 3 and stays uncommitted.
        await clientA.query("BEGIN");
        await clientA.query("UPDATE gizlets SET name = 'Game A v2' WHERE repo = $1", ["gizlet.io/idy/conc-a"]);

        // Transaction B starts concurrently and tries to allocate revision 4 and commit first.
        await clientB.query("BEGIN");
        let bFinishedUpdate = false;
        const bUpdatePromise = clientB
          .query("UPDATE gizlets SET name = 'Game B v2' WHERE repo = $1", ["gizlet.io/idy/conc-b"])
          .then(() => {
            bFinishedUpdate = true;
          });

        // Wait briefly to prove B is blocked waiting on A's row lock on asset_rule_rev_counter.
        await new Promise((r) => setTimeout(r, 150));
        assert.equal(bFinishedUpdate, false, "tx B must block until tx A commits so rev 4 cannot commit before rev 3");

        // Concurrent reader polls while A is uncommitted and B is blocked -> sees neither A nor B.
        const pollDuringOpen = await listAssetRuleDiff(env, { since: base.rev, limit: 500 });
        assert.equal(pollDuringOpen.rev, base.rev);
        assert.equal(pollDuringOpen.upserts.length, 0);

        // Commit A -> rev 3 becomes visible and B unblocks to allocate rev 4.
        await clientA.query("COMMIT");
        await bUpdatePromise;
        assert.equal(bFinishedUpdate, true);

        // Reader polling AFTER A committed and BEFORE B committed sees A (rev 3) and advances to 3.
        const pollAfterA = await listAssetRuleDiff(env, { since: pollDuringOpen.rev, limit: 500 });
        assert.equal(pollAfterA.rev, base.rev + 1);
        assert.deepEqual(
          pollAfterA.upserts.map((u) => ({ repo: u.repo, name: u.name })),
          [{ repo: "gizlet.io/idy/conc-a", name: "Game A v2" }],
        );

        // Commit B -> rev 4 becomes visible; reader polling from rev 3 sees B with zero skipped revisions.
        await clientB.query("COMMIT");
        const pollAfterB = await listAssetRuleDiff(env, { since: pollAfterA.rev, limit: 500 });
        assert.equal(pollAfterB.rev, base.rev + 2);
        assert.deepEqual(
          pollAfterB.upserts.map((u) => ({ repo: u.repo, name: u.name })),
          [{ repo: "gizlet.io/idy/conc-b", name: "Game B v2" }],
        );

        // Concurrent visibility takedown vs release status transition on the SAME repo must not deadlock
        // (both `releases_sync_asset_rules` and `releases_sync_discovery` acquire parent `gizlets` lock first).
        // Case 1: visibility update holds gizlets row -> release status update waits cleanly without deadlock.
        await pool.query("UPDATE releases SET status = 'mirroring' WHERE repo = $1", ["gizlet.io/idy/conc-a"]);
        await clientA.query("BEGIN");
        await clientA.query("UPDATE gizlets SET visibility = 'blocked' WHERE repo = $1", ["gizlet.io/idy/conc-a"]);

        await clientB.query("BEGIN");
        let releaseReadyDone = false;
        const releaseReadyPromise = clientB
          .query("UPDATE releases SET status = 'ready' WHERE repo = $1", ["gizlet.io/idy/conc-a"])
          .then(async () => {
            await clientB.query("COMMIT");
            releaseReadyDone = true;
          });

        await new Promise((r) => setTimeout(r, 150));
        assert.equal(releaseReadyDone, false, "release status update must wait on parent gizlet lock");

        await clientA.query("COMMIT");
        await releaseReadyPromise;
        assert.equal(releaseReadyDone, true);

        const afterVisFirst = await listAssetRuleDiff(env, { since: 0, limit: 500 });
        assert.equal(
          afterVisFirst.upserts.some((u) => u.repo === "gizlet.io/idy/conc-a"),
          false,
          "blocked gizlet must remain excluded after concurrent release status transition",
        );

        // Case 2: release status update runs first -> concurrent visibility takedown waits cleanly without deadlock.
        await pool.query("UPDATE gizlets SET visibility = 'listed' WHERE repo = $1", ["gizlet.io/idy/conc-a"]);
        await pool.query("UPDATE releases SET status = 'mirroring' WHERE repo = $1", ["gizlet.io/idy/conc-a"]);

        await clientB.query("BEGIN");
        await clientB.query("UPDATE releases SET status = 'ready' WHERE repo = $1", ["gizlet.io/idy/conc-a"]);

        await clientA.query("BEGIN");
        let visBlockDone = false;
        const visBlockPromise = clientA
          .query("UPDATE gizlets SET visibility = 'blocked' WHERE repo = $1", ["gizlet.io/idy/conc-a"])
          .then(async () => {
            await clientA.query("COMMIT");
            visBlockDone = true;
          });

        await new Promise((r) => setTimeout(r, 150));
        assert.equal(visBlockDone, false, "visibility takedown must wait on parent gizlet lock held by release trigger");

        await clientB.query("COMMIT");
        await visBlockPromise;
        assert.equal(visBlockDone, true);

        const afterRelFirst = await listAssetRuleDiff(env, { since: 0, limit: 500 });
        assert.equal(
          afterRelFirst.upserts.some((u) => u.repo === "gizlet.io/idy/conc-a"),
          false,
          "blocked gizlet must be tombstoned after concurrent release-first commit",
        );

        // Multi-repo quarantine propagation (reportInfected pattern) concurrent with a single-repo
        // metadata update on the second repo must not deadlock when all affected parent gizlet rows
        // are pre-locked in repo order before allocating any asset-rule revision.
        await pool.query("UPDATE gizlets SET visibility = 'listed' WHERE repo = $1", ["gizlet.io/idy/conc-a"]);
        await pool.query("UPDATE releases SET status = 'ready' WHERE repo = $1", ["gizlet.io/idy/conc-a"]);
        const sharedSha = "deadbeef".repeat(8);
        await pool.query(
          `INSERT INTO packages (repo, tag, file, target, tier, entry, revision, sha256)
           VALUES
             ('gizlet.io/idy/conc-a', 'v0.1.0', 'a.gzl', 'aarch64-unknown-linux-gnu', 'lite', 'rom/a.nes', 1, $1),
             ('gizlet.io/idy/conc-b', 'v0.1.0', 'b.gzl', 'aarch64-unknown-linux-gnu', 'lite', 'rom/b.gba', 1, $1)
           ON CONFLICT (repo, tag, file) DO UPDATE SET sha256 = EXCLUDED.sha256`,
          [sharedSha],
        );

        // Hold repo B's parent gizlet lock + asset_rule_rev_counter in clientB, while clientA runs
        // multi-repo quarantine starting at repo A and propagating to repo B.
        await clientB.query("BEGIN");
        await clientB.query("UPDATE gizlets SET name = 'Game B v3' WHERE repo = $1", ["gizlet.io/idy/conc-b"]);

        let quarantineDone = false;
        const quarantinePromise = (async () => {
          await clientA.query("BEGIN");
          await clientA.query("SELECT pg_advisory_xact_lock(hashtextextended('infected:global', 0))");
          await clientA.query(
            "INSERT INTO infected (sha256, repo, tag, error, created_at) VALUES ($1, 'gizlet.io/idy/conc-a', 'v0.1.0', 'malware', now()) ON CONFLICT (sha256) DO NOTHING",
            [sharedSha],
          );
          const locked = await clientA.query<{ repo: string }>(
            `SELECT repo
               FROM gizlets
              WHERE repo = 'gizlet.io/idy/conc-a'
                 OR repo IN (
                   SELECT r.repo FROM releases r
                    WHERE r.status <> 'failed'
                      AND EXISTS (SELECT 1 FROM packages p JOIN infected i ON i.sha256 = p.sha256
                                   WHERE p.repo = r.repo AND p.tag = r.tag AND p.revision = r.revision)
                 )
              ORDER BY repo ASC
                FOR NO KEY UPDATE`,
          );
          const lockedRepos = locked.rows.map((r) => r.repo);
          await clientA.query(
            "UPDATE releases SET scan = 'infected', status = 'failed', error = 'malware' WHERE repo = 'gizlet.io/idy/conc-a' AND tag = 'v0.1.0' AND revision = 1",
          );
          await clientA.query(
            `UPDATE releases SET status = 'failed', error = 'malware'
              WHERE repo = ANY($1::text[])
                AND status <> 'failed'
                AND EXISTS (SELECT 1 FROM packages p JOIN infected i ON i.sha256 = p.sha256
                             WHERE p.repo = releases.repo AND p.tag = releases.tag AND p.revision = releases.revision)`,
            [lockedRepos],
          );
          await clientA.query("COMMIT");
          quarantineDone = true;
        })();

        // Quarantine must wait cleanly on repo B's parent gizlet lock before taking the revision counter.
        await new Promise((r) => setTimeout(r, 150));
        assert.equal(quarantineDone, false, "multi-repo quarantine must wait on repo B parent lock before revision allocation");

        await clientB.query("COMMIT");
        await quarantinePromise;
        assert.equal(quarantineDone, true);

        const afterQuarantine = await listAssetRuleDiff(env, { since: 0, limit: 500 });
        assert.equal(afterQuarantine.upserts.length, 0, "both quarantined repos must be tombstoned without deadlocking");

        // Concurrent non-ready setStatus transition (`mirroring`) vs quarantine on the SAME repo must
        // not deadlock because both acquire parent `gizlets` FOR NO KEY UPDATE before updating `releases`.
        await pool.query("DELETE FROM infected WHERE sha256 = $1", [sharedSha]);
        await pool.query("UPDATE releases SET scan = NULL, status = 'pending', error = NULL WHERE repo = 'gizlet.io/idy/conc-a'");

        await clientA.query("BEGIN");
        await clientA.query("SELECT 1 FROM gizlets WHERE repo = 'gizlet.io/idy/conc-a' FOR NO KEY UPDATE");
        await clientA.query("UPDATE releases SET status = 'mirroring' WHERE repo = 'gizlet.io/idy/conc-a' AND tag = 'v0.1.0' AND revision = 1");

        let quarantineAfterStatusDone = false;
        const quarantineAfterStatusPromise = (async () => {
          await clientB.query("BEGIN");
          await clientB.query("SELECT pg_advisory_xact_lock(hashtextextended('infected:global', 0))");
          await clientB.query("SELECT repo FROM gizlets WHERE repo = 'gizlet.io/idy/conc-a' ORDER BY repo ASC FOR NO KEY UPDATE");
          await clientB.query("UPDATE releases SET scan = 'infected', status = 'failed', error = 'malware' WHERE repo = 'gizlet.io/idy/conc-a' AND tag = 'v0.1.0' AND revision = 1");
          await clientB.query("COMMIT");
          quarantineAfterStatusDone = true;
        })();

        await new Promise((r) => setTimeout(r, 150));
        assert.equal(quarantineAfterStatusDone, false, "quarantine must wait on parent gizlet lock held by setStatus");

        await clientA.query("COMMIT");
        await quarantineAfterStatusPromise;
        assert.equal(quarantineAfterStatusDone, true);

        const finalStatus = await pool.query<{ status: string }>("SELECT status FROM releases WHERE repo = 'gizlet.io/idy/conc-a' AND tag = 'v0.1.0'");
        assert.equal(finalStatus.rows[0]!.status, "failed");
      } finally {
        await clientA.query("ROLLBACK").catch(() => {});
        await clientB.query("ROLLBACK").catch(() => {});
        clientA.release();
        clientB.release();
      }
    } finally {
      await pool?.end().catch(() => {});
      spawnSync("pg_ctl", ["-D", dataDir, "-m", "immediate", "stop"], { stdio: "ignore" });
      rmSync(dir, { recursive: true, force: true });
    }
  },
);

test("asset-rules diff: single-query snapshot consistency and capped watermark under mismatched cached results", async () => {
  const db = await createTestPg();
  try {
    const env = testEnv(db.pool) as unknown as Env;
    await seedGizletWithDetect(db.pool, {
      repo: "gizlet.io/idy/nes-onequery",
      appId: "io.gizlet.nes.onequery",
      name: "One Query",
      platform: "nes",
      runner: "github.com/gizlet/runtime-rag",
      entry: "rom/q.nes",
      mount: "rom/q.nes",
      detect: [{ extensions: [".nes"] }],
    });

    // 1. Verify listAssetRuleDiff issues EXACTLY ONE SQL query per call across all modes.
    let queryCount = 0;
    const countingExec: PgExecutor = {
      query: ((...args: Parameters<PgExecutor["query"]>) => {
        queryCount += 1;
        return db.pool.query(...args);
      }) as PgExecutor["query"],
    };

    for (const opts of [
      { since: 0, limit: 500 },
      { since: 1, limit: 500 },
      { since: 0, limit: 500, platform: "nes" },
      { since: 1, limit: 500, platform: "nes" },
    ]) {
      queryCount = 0;
      await listAssetRuleDiff(env, opts, countingExec);
      assert.equal(queryCount, 1, `expected single SQL statement for ${JSON.stringify(opts)}, got ${queryCount}`);
    }

    // 2. Defense-in-depth: mismatched watermark (latest_rev = 101) with empty incremental page (since = 100)
    //    must NEVER advance `rev` past 100.
    const emptyMismatchExec: PgExecutor = {
      query: (async () => ({
        rows: [
          {
            latest_rev: 101,
            repo: null,
            asset: null,
            rev: null,
            deleted: null,
            platform: null,
            entry_json: null,
          },
        ],
      })) as unknown as PgExecutor["query"],
    };
    const rEmpty = await listAssetRuleDiff(env, { since: 100, limit: 500 }, emptyMismatchExec);
    assert.equal(rEmpty.rev, 100, "rev must not advance past unseen change 101 on empty page");
    assert.equal(rEmpty.latest_rev, 101);
    assert.equal(rEmpty.has_more, false);

    // 3. Defense-in-depth: mismatched watermark (latest_rev = 101) when incremental page ends at 100
    //    must advance `rev` only to 100, never 101.
    const samplePayload = {
      repo: "gizlet.io/idy/nes-onequery",
      id: "io.gizlet.nes.onequery",
      platform: "nes",
      name: "One Query",
      names: {},
      color: "#d9484d",
      tag: "v0.1.0",
      has_icon: false,
      art_revision: null,
      runner: "github.com/gizlet/runtime-rag",
      args: [],
      entry: "rom/q.nes",
      can_direct_launch: true,
      asset: "rom",
      kind: "file" as const,
      mount: "rom/q.nes",
      required: true,
      download: false,
      detect: [{ extensions: [".nes"] }],
    };
    const partialMismatchExec: PgExecutor = {
      query: (async () => ({
        rows: [
          {
            latest_rev: 101,
            latest_active_rev: 101,
            repo: samplePayload.repo,
            asset: samplePayload.asset,
            rev: 100,
            deleted: false,
            platform: "nes",
            entry_json: samplePayload,
          },
        ],
      })) as unknown as PgExecutor["query"],
    };
    const rInc = await listAssetRuleDiff(env, { since: 99, limit: 500 }, partialMismatchExec);
    assert.equal(rInc.rev, 100, "incremental sync must cap rev at highest returned row");
    assert.equal(rInc.latest_rev, 101);
    assert.equal(rInc.has_more, false);

    // 4. Initial sync (`since = 0`) when latest_active_rev = 101 exceeds highest returned row (100)
    //    must ALSO cap `rev` at 100.
    const rInitMismatch = await listAssetRuleDiff(env, { since: 0, limit: 500 }, partialMismatchExec);
    assert.equal(rInitMismatch.rev, 100, "initial sync must not advance past undelivered active revision");
    assert.equal(rInitMismatch.latest_rev, 101);

    // 5. Initial sync (`since = 0`) when all active rows up to latest_active_rev (100) were delivered
    //    and only trailing tombstones exist at 101..102 safely advances `rev` to 102.
    const trailingTombstoneExec: PgExecutor = {
      query: (async () => ({
        rows: [
          {
            latest_rev: 102,
            latest_active_rev: 100,
            repo: samplePayload.repo,
            asset: samplePayload.asset,
            rev: 100,
            deleted: false,
            platform: "nes",
            entry_json: samplePayload,
          },
        ],
      })) as unknown as PgExecutor["query"],
    };
    const rInitTrailing = await listAssetRuleDiff(env, { since: 0, limit: 500 }, trailingTombstoneExec);
    assert.equal(rInitTrailing.rev, 102);
    assert.equal(rInitTrailing.latest_rev, 102);
  } finally {
    await db.close();
  }
});

test("asset-rules diff: platform transitions emit scoped removals without corrupting global syncs", async () => {
  const db = await createTestPg();
  try {
    const env = testEnv(db.pool) as unknown as Env;

    // Seed a rule initially on `nes` with two assets (`rom` and `bios`).
    await seedGizletWithDetect(db.pool, {
      repo: "gizlet.io/idy/mover",
      appId: "io.gizlet.mover",
      name: "Platform Mover",
      platform: "nes",
      runner: "github.com/gizlet/runtime-rag",
      entry: "rom/game.nes",
      mount: "rom/game.nes",
      assetName: "rom",
      detect: [{ extensions: [".nes"] }],
    });
    await db.pool.query(
      `INSERT INTO release_assets (
         repo, tag, revision, name, file, mount, kind, download, required, detect_json
       ) VALUES ($1, 'v0.1.0', 1, 'bios', '', 'bios/sys.bin', 'file', false, false, '[{"files":["sys.bin"]}]'::jsonb)`,
      ["gizlet.io/idy/mover"],
    );

    const nesInit = await listAssetRuleDiff(env, { since: 0, limit: 500, platform: "nes" });
    const snesInit = await listAssetRuleDiff(env, { since: 0, limit: 500, platform: "snes" });
    const globalInit = await listAssetRuleDiff(env, { since: 0, limit: 500 });
    assert.equal(nesInit.upserts.length, 2);
    assert.equal(snesInit.upserts.length, 0);
    assert.equal(globalInit.upserts.length, 2);

    // 1. Move platform `nes` -> `snes` and simultaneously drop the `bios` asset.
    await db.pool.query("DELETE FROM release_assets WHERE repo = $1 AND name = 'bios'", ["gizlet.io/idy/mover"]);
    await db.pool.query("UPDATE gizlets SET platform = 'snes' WHERE repo = $1", ["gizlet.io/idy/mover"]);

    // Scoped `platform=nes` client receives deletions for BOTH assets (bios removed + rom moved away).
    const nesAfterMove = await listAssetRuleDiff(env, { since: nesInit.rev, limit: 500, platform: "nes" });
    assert.equal(nesAfterMove.upserts.length, 0);
    assert.deepEqual(
      nesAfterMove.deletes.sort((a, b) => a.asset.localeCompare(b.asset)),
      [
        { repo: "gizlet.io/idy/mover", asset: "bios" },
        { repo: "gizlet.io/idy/mover", asset: "rom" },
      ],
    );

    // Fresh `platform=nes` client (`since=0`) sees zero active rules.
    const nesFresh = await listAssetRuleDiff(env, { since: 0, limit: 500, platform: "nes" });
    assert.equal(nesFresh.upserts.length, 0);
    assert.equal(nesFresh.deletes.length, 0);

    // Scoped `platform=snes` client receives the moved `rom` upsert.
    const snesAfterMove = await listAssetRuleDiff(env, { since: snesInit.rev, limit: 500, platform: "snes" });
    assert.equal(snesAfterMove.deletes.length, 0);
    assert.equal(snesAfterMove.upserts.length, 1);
    assert.equal(snesAfterMove.upserts[0]!.asset, "rom");
    assert.equal(snesAfterMove.upserts[0]!.platform, "snes");

    // Unscoped global client receives `rom` upsert (platform='snes') and `bios` delete — NO delete for `rom`!
    const globalAfterMove = await listAssetRuleDiff(env, { since: globalInit.rev, limit: 500 });
    assert.deepEqual(
      globalAfterMove.upserts.map((u) => ({ repo: u.repo, asset: u.asset, platform: u.platform })),
      [{ repo: "gizlet.io/idy/mover", asset: "rom", platform: "snes" }],
    );
    assert.deepEqual(globalAfterMove.deletes, [{ repo: "gizlet.io/idy/mover", asset: "bios" }]);

    // 2. Move AGAIN `snes` -> `gba` before a lagging `nes` client syncs.
    await db.pool.query("UPDATE gizlets SET platform = 'gba' WHERE repo = $1", ["gizlet.io/idy/mover"]);

    // Lagging `platform=nes` client (still at nesInit.rev) STILL gets both deletions!
    const laggingNes = await listAssetRuleDiff(env, { since: nesInit.rev, limit: 500, platform: "nes" });
    assert.equal(laggingNes.upserts.length, 0);
    assert.deepEqual(
      laggingNes.deletes.sort((a, b) => a.asset.localeCompare(b.asset)),
      [
        { repo: "gizlet.io/idy/mover", asset: "bios" },
        { repo: "gizlet.io/idy/mover", asset: "rom" },
      ],
    );

    // `platform=snes` client gets deletion for `rom`.
    const snesAfterGba = await listAssetRuleDiff(env, { since: snesAfterMove.rev, limit: 500, platform: "snes" });
    assert.equal(snesAfterGba.upserts.length, 0);
    assert.deepEqual(snesAfterGba.deletes, [{ repo: "gizlet.io/idy/mover", asset: "rom" }]);

    // `platform=gba` client gets upsert for `rom`.
    const gbaAfterMove = await listAssetRuleDiff(env, { since: 0, limit: 500, platform: "gba" });
    assert.equal(gbaAfterMove.deletes.length, 0);
    assert.deepEqual(
      gbaAfterMove.upserts.map((u) => ({ repo: u.repo, asset: u.asset, platform: u.platform })),
      [{ repo: "gizlet.io/idy/mover", asset: "rom", platform: "gba" }],
    );

    // Unscoped global client syncing from globalAfterMove.rev gets ONLY upsert on `gba` (no delete!).
    const globalAfterGba = await listAssetRuleDiff(env, { since: globalAfterMove.rev, limit: 500 });
    assert.deepEqual(
      globalAfterGba.upserts.map((u) => ({ repo: u.repo, asset: u.asset, platform: u.platform })),
      [{ repo: "gizlet.io/idy/mover", asset: "rom", platform: "gba" }],
    );
    assert.equal(globalAfterGba.deletes.length, 0);

    // 3. Block while on `gba`, then re-list directly back on `nes`.
    await db.pool.query("UPDATE gizlets SET visibility = 'blocked' WHERE repo = $1", ["gizlet.io/idy/mover"]);
    const gbaBlocked = await listAssetRuleDiff(env, { since: gbaAfterMove.rev, limit: 500, platform: "gba" });
    assert.deepEqual(gbaBlocked.deletes, [{ repo: "gizlet.io/idy/mover", asset: "rom" }]);
    const globalBlocked = await listAssetRuleDiff(env, { since: globalAfterGba.rev, limit: 500 });
    assert.deepEqual(globalBlocked.deletes, [{ repo: "gizlet.io/idy/mover", asset: "rom" }]);
    assert.equal(globalBlocked.upserts.length, 0);

    // Already caught-up `platform=snes` client receives zero spurious tombstones on later takedown.
    const snesNoSpurious = await listAssetRuleDiff(env, { since: snesAfterGba.rev, limit: 500, platform: "snes" });
    assert.equal(snesNoSpurious.upserts.length, 0);
    assert.equal(snesNoSpurious.deletes.length, 0);

    // Re-list directly on `nes` (different platform from where it was blocked: `gba`).
    await db.pool.query("UPDATE gizlets SET visibility = 'listed', platform = 'nes' WHERE repo = $1", [
      "gizlet.io/idy/mover",
    ]);

    // Lagging `platform=gba` client (from before block) STILL receives its delete!
    const laggingGba = await listAssetRuleDiff(env, { since: gbaAfterMove.rev, limit: 500, platform: "gba" });
    assert.equal(laggingGba.upserts.length, 0);
    assert.deepEqual(laggingGba.deletes, [{ repo: "gizlet.io/idy/mover", asset: "rom" }]);

    // `platform=nes` client receives the restored rule on `nes`.
    const nesRestored = await listAssetRuleDiff(env, { since: nesAfterMove.rev, limit: 500, platform: "nes" });
    assert.equal(nesRestored.deletes.length, 0);
    assert.deepEqual(
      nesRestored.upserts.map((u) => ({ repo: u.repo, asset: u.asset, platform: u.platform })),
      [{ repo: "gizlet.io/idy/mover", asset: "rom", platform: "nes" }],
    );

    // Lagging unscoped client (from before block) sees ONLY the single canonical upsert on `nes` (no conflicting delete!).
    const laggingGlobal = await listAssetRuleDiff(env, { since: globalAfterGba.rev, limit: 500 });
    assert.deepEqual(
      laggingGlobal.upserts.map((u) => ({ repo: u.repo, asset: u.asset, platform: u.platform })),
      [{ repo: "gizlet.io/idy/mover", asset: "rom", platform: "nes" }],
    );
    assert.equal(laggingGlobal.deletes.length, 0);

    // Caught-up unscoped client (from after block) also sees the restored upsert on `nes`.
    const caughtUpGlobal = await listAssetRuleDiff(env, { since: globalBlocked.rev, limit: 500 });
    assert.deepEqual(
      caughtUpGlobal.upserts.map((u) => ({ repo: u.repo, asset: u.asset, platform: u.platform })),
      [{ repo: "gizlet.io/idy/mover", asset: "rom", platform: "nes" }],
    );
    assert.equal(caughtUpGlobal.deletes.length, 0);
  } finally {
    await db.close();
  }
});

test("asset-rules diff: can_direct_launch evaluates only the selected handheld package's assets", async () => {
  const db = await createTestPg();
  try {
    const env = testEnv(db.pool) as unknown as Env;

    // 1. Handheld `lite` references local `rom` (mount = entry, download=false) AND auxiliary local
    //    `bios` (mount != entry, download=false), while `full`/desktop references a required hosted
    //    `hd-pack` (download=true) AND a desktop-only detected asset `desktop-rom`.
    await seedGizletWithDetect(db.pool, {
      repo: "gizlet.io/idy/multi-pkg-ok",
      appId: "io.gizlet.multipkg.ok",
      name: "Multi-Package Direct OK",
      platform: "nes",
      runner: "github.com/gizlet/runtime-rag",
      entry: "rom/game.nes",
      mount: "rom/game.nes",
      assetName: "rom",
      detect: [{ extensions: [".nes"] }],
      specOverride: {
        id: "io.gizlet.multipkg.ok",
        name: "Multi-Package Direct OK",
        version: "0.1.0",
        kind: "app",
        category: "game",
        platform: "nes",
        packages: [
          {
            target: "aarch64-unknown-linux-gnu",
            tier: "lite",
            runner: "github.com/gizlet/runtime-rag",
            entry: "rom/game.nes",
            assets: ["rom", "bios"],
          },
          {
            target: "aarch64-unknown-linux-gnu",
            tier: "full",
            runner: "github.com/gizlet/runtime-rag",
            entry: "rom/game.nes",
            assets: ["rom", "hd-pack"],
          },
          {
            target: "x86_64-pc-windows-msvc",
            tier: "full",
            entry: "rom/desktop.nes",
            assets: ["desktop-rom", "hd-pack"],
          },
        ],
      },
    });
    await db.pool.query(
      `INSERT INTO release_assets (
         repo, tag, revision, name, file, mount, kind, download, required, detect_json
       ) VALUES
         ($1, 'v0.1.0', 1, 'bios', '', 'bios/sys.bin', 'file', false, false, '[{"files":["sys.bin"]}]'::jsonb),
         ($1, 'v0.1.0', 1, 'hd-pack', 'hd-pack.gzla', 'hd', 'dir', true, true, NULL),
         ($1, 'v0.1.0', 1, 'desktop-rom', '', 'rom/desktop.nes', 'file', false, true, '[{"extensions":[".nes"]}]'::jsonb)`,
      ["gizlet.io/idy/multi-pkg-ok"],
    );

    // 2. Handheld `lite` ITSELF references a required hosted `.gzla` pack -> can_direct_launch must be false.
    await seedGizletWithDetect(db.pool, {
      repo: "gizlet.io/idy/lite-needs-dl",
      appId: "io.gizlet.lite.needsdl",
      name: "Lite Needs Download",
      platform: "nes",
      runner: "github.com/gizlet/runtime-rag",
      entry: "rom/game.nes",
      mount: "rom/game.nes",
      assetName: "rom",
      pkgAssets: ["rom", "req-bios"],
      detect: [{ extensions: [".nes"] }],
    });
    await db.pool.query(
      `INSERT INTO release_assets (
         repo, tag, revision, name, file, mount, kind, download, required, detect_json
       ) VALUES ($1, 'v0.1.0', 1, 'req-bios', 'bios.gzla', 'bios', 'dir', true, true, NULL)`,
      ["gizlet.io/idy/lite-needs-dl"],
    );

    // 3. Handheld `lite` references NO assets (only desktop references `rom`) -> can_direct_launch must be false.
    await seedGizletWithDetect(db.pool, {
      repo: "gizlet.io/idy/lite-no-assets",
      appId: "io.gizlet.lite.noassets",
      name: "Lite Without Assets",
      platform: "nes",
      runner: "github.com/gizlet/runtime-rag",
      entry: "rom/game.nes",
      mount: "rom/game.nes",
      assetName: "rom",
      pkgAssets: null,
      detect: [{ extensions: [".nes"] }],
    });

    // 4. Runner-backed packages requiring embedded `rootfs`, `payload`, or extra `runtimes` from the .gzl
    //    cannot direct-launch without installing the package.
    for (const [slug, extra] of [
      ["with-rootfs", { rootfs: "root.sqfs" }],
      ["with-payload", { payload: "game.sqfs" }],
      ["with-runtimes", { runtimes: ["github.com/gizlet/runtime-mesa"] }],
    ] as const) {
      await seedGizletWithDetect(db.pool, {
        repo: `gizlet.io/idy/${slug}`,
        appId: `io.gizlet.${slug.replace("-", ".")}`,
        name: slug,
        platform: "nes",
        runner: "github.com/gizlet/runtime-rag",
        entry: "rom/game.nes",
        mount: "rom/game.nes",
        assetName: "rom",
        detect: [{ extensions: [".nes"] }],
        specOverride: {
          id: `io.gizlet.${slug.replace("-", ".")}`,
          name: slug,
          version: "0.1.0",
          kind: "app",
          category: "game",
          platform: "nes",
          packages: [
            {
              target: "aarch64-unknown-linux-gnu",
              tier: "lite",
              runner: "github.com/gizlet/runtime-rag",
              entry: "rom/game.nes",
              assets: ["rom"],
              ...extra,
            },
          ],
        },
      });
    }

    const snap = await listAssetRuleDiff(env, { since: 0, limit: 500 });
    const byKey = new Map(snap.upserts.map((u) => [`${u.repo}#${u.asset}`, u]));

    assert.equal(byKey.get("gizlet.io/idy/multi-pkg-ok#rom")?.can_direct_launch, true);
    assert.equal(
      byKey.get("gizlet.io/idy/multi-pkg-ok#bios")?.can_direct_launch,
      false,
      "auxiliary detected asset whose mount != entry must not be marked directly launchable",
    );
    assert.equal(byKey.get("gizlet.io/idy/multi-pkg-ok#desktop-rom")?.can_direct_launch, false);
    assert.equal(byKey.get("gizlet.io/idy/lite-needs-dl#rom")?.can_direct_launch, false);
    assert.equal(byKey.get("gizlet.io/idy/lite-no-assets#rom")?.can_direct_launch, false);
    assert.equal(byKey.get("gizlet.io/idy/with-rootfs#rom")?.can_direct_launch, false);
    assert.equal(byKey.get("gizlet.io/idy/with-payload#rom")?.can_direct_launch, false);
    assert.equal(byKey.get("gizlet.io/idy/with-runtimes#rom")?.can_direct_launch, false);
  } finally {
    await db.close();
  }
});

test("asset-rules diff: case-insensitive platform normalization and STORE_ART_ORIGIN icon URLs", async () => {
  const db = await createTestPg();
  try {
    const env = testEnv(db.pool) as unknown as Env;
    await seedGizletWithDetect(db.pool, {
      repo: "gizlet.io/idy/http-nes",
      appId: "io.gizlet.http.nes",
      name: "HTTP NES",
      platform: "nes",
      runner: "github.com/gizlet/runtime-rag",
      entry: "rom/game.nes",
      mount: "rom/game.nes",
      detect: [{ extensions: [".nes"] }],
    });

    const upper = await listAssetRuleDiff(env, { since: 0, limit: 500, platform: " NES " });
    assert.equal(upper.upserts.length, 1);
    assert.equal(upper.upserts[0]!.repo, "gizlet.io/idy/http-nes");
    assert.match(upper.upserts[0]!.device_icon_url ?? "", /^https:\/\/gizlet\.io\/assets\//);

    const cdnEnv = testEnv(db.pool, { STORE_ART_ORIGIN: "https://dl.gizway.com/assets" }) as unknown as Env;
    const cdn = await listAssetRuleDiff(cdnEnv, { since: 0, limit: 500, platform: "nes" });
    assert.equal(cdn.upserts.length, 1);
    assert.match(cdn.upserts[0]!.device_icon_url ?? "", /^https:\/\/dl\.gizway\.com\/assets\/.+\?rev=/);
  } finally {
    await db.close();
  }
});
