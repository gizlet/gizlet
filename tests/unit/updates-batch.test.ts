import assert from "node:assert/strict";
import { test } from "node:test";
import type { Env } from "../../src/env.ts";
import type { Channel, SplitLevel, Tier } from "../../src/schema.ts";
import { checkInstalledUpdates, type InstalledCheckItem } from "../../src/updates.ts";
import { d1, migrated } from "./d1-sqlite.ts";

const TARGET = "aarch64-unknown-linux-gnu";
const OTHER_TARGET = "x86_64-unknown-linux-gnu";
const NOW = Date.now();
const SHA_A = "a".repeat(64);
const SHA_B = "b".repeat(64);
const SHA_C = "c".repeat(64);

interface CountingD1 {
  db: D1Database;
  roundTrips: number;
  statements: number;
  batchCalls: number;
  singleCalls: number;
  reset(): void;
}

/** Wraps the in-memory SQLite D1 shim to count every network round-trip (`batch` or direct query). */
function countingD1(raw: ReturnType<typeof migrated>): CountingD1 {
  const inner = d1(raw);
  const state: CountingD1 = {
    db: null as unknown as D1Database,
    roundTrips: 0,
    statements: 0,
    batchCalls: 0,
    singleCalls: 0,
    reset() {
      this.roundTrips = 0;
      this.statements = 0;
      this.batchCalls = 0;
      this.singleCalls = 0;
    },
  };

  function wrapStmt(stmt: ReturnType<typeof inner.prepare>) {
    return {
      _inner: stmt,
      bind(...params: unknown[]) {
        return wrapStmt(stmt.bind(...params));
      },
      async first<T>(column?: string) {
        state.roundTrips += 1;
        state.statements += 1;
        state.singleCalls += 1;
        return stmt.first<T>(column);
      },
      async all<T>() {
        state.roundTrips += 1;
        state.statements += 1;
        state.singleCalls += 1;
        return stmt.all<T>();
      },
      async run() {
        state.roundTrips += 1;
        state.statements += 1;
        state.singleCalls += 1;
        return stmt.run();
      },
    };
  }

  state.db = {
    prepare(sql: string) {
      return wrapStmt(inner.prepare(sql));
    },
    async batch(stmts: Array<{ _inner: ReturnType<typeof inner.prepare> }>) {
      state.roundTrips += 1;
      state.batchCalls += 1;
      state.statements += stmts.length;
      return inner.batch(stmts.map((s) => s._inner));
    },
  } as unknown as D1Database;

  return state;
}

function makeEnv(db: D1Database): Env {
  return {
    DB: db,
    SITE_ORIGIN: "https://gizlet.io",
    DL_ORIGIN: "https://gizlet.io/assets",
    REFRESH_AFTER_SECONDS: "120",
  } as unknown as Env;
}

function seedGizlet(
  db: ReturnType<typeof migrated>,
  opts: {
    repo: string;
    repositoryId?: number | null;
    appId: string;
    name?: string;
    kind?: "app" | "service" | "runtime";
    visibility?: "listed" | "published" | "unpublished" | "blocked";
    latestTag?: string | null;
    stableTag?: string | null;
    previousStableTag?: string | null;
    version?: string | null;
    checkedAt?: number;
  },
) {
  const [, owner, nameRepo] = opts.repo.split("/");
  db.prepare(
    `INSERT INTO gizlets (
       repo, owner, name_repo, repository_id, app_id, name, kind, category, tags,
       latest_tag, stable_tag, previous_stable_tag, version, targets, tiers, visibility, publish,
       created_at, updated_at, checked_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 'game', '[]', ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
  ).run(
    opts.repo,
    owner!,
    nameRepo!,
    opts.repositoryId === undefined ? 100 : opts.repositoryId,
    opts.appId,
    opts.name ?? nameRepo!,
    opts.kind ?? "app",
    opts.latestTag === undefined ? "v1.0.0" : opts.latestTag,
    opts.stableTag === undefined ? "v1.0.0" : opts.stableTag,
    opts.previousStableTag ?? null,
    opts.version === undefined ? "1.0.0" : opts.version,
    JSON.stringify([TARGET]),
    JSON.stringify(["lite"]),
    opts.visibility ?? "listed",
    NOW,
    NOW,
    opts.checkedAt ?? NOW,
  );
}

function seedRelease(
  db: ReturnType<typeof migrated>,
  opts: {
    repo: string;
    tag: string;
    version: string;
    appId: string;
    kind?: "app" | "service" | "runtime";
    repositoryId?: number | null;
    status?: "ready" | "mirroring" | "failed";
    source?: "github" | "uploaded";
    revision?: number;
    publishedAt?: number;
    packages: Array<{
      file: string;
      target?: string;
      tier?: "lite" | "full";
      entry?: string;
      rootfs?: string;
      runner?: string;
      runtimes?: string[];
      mount_names?: string[];
      assets?: string[];
      split?: 0 | 1 | 2;
      sha256?: string | null;
      size?: number;
    }>;
    assets?: Array<{
      name: string;
      file: string;
      mount?: string;
      kind?: "dir" | "file";
      download?: boolean;
      required?: boolean;
      size?: number | null;
      sha256?: string | null;
      detect?: unknown[];
    }>;
  },
) {
  const revision = opts.revision ?? 1;
  const spec = {
    schema: 5,
    id: opts.appId,
    name: opts.appId,
    version: opts.version,
    kind: opts.kind ?? "app",
    ...(opts.kind === "app" || !opts.kind ? { category: "game" } : {}),
    ...(opts.assets?.length
      ? {
          assets: opts.assets.map((a) => ({
            name: a.name,
            file: a.file,
            mount: a.mount ?? "",
            ...(a.kind ? { kind: a.kind } : {}),
            ...(a.download !== undefined ? { download: a.download } : {}),
            ...(a.required !== undefined ? { required: a.required } : {}),
            ...(a.detect ? { detect: a.detect } : {}),
          })),
        }
      : {}),
    packages: opts.packages.map((p) => ({
      file: p.file,
      target: p.target ?? TARGET,
      tier: p.tier ?? "lite",
      ...(p.entry ? { entry: p.entry } : {}),
      ...(p.rootfs ? { rootfs: p.rootfs } : {}),
      ...(p.runner ? { runner: p.runner } : {}),
      ...(p.runtimes ? { runtimes: p.runtimes } : {}),
      ...(p.mount_names ? { mount_names: p.mount_names } : {}),
      ...(p.assets ? { assets: p.assets } : {}),
    })),
  };

  db.prepare(
    `INSERT INTO releases (
       repo, tag, version, status, source, revision, spec_json, mirrored,
       published_at, updated_at, repository_id
     ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
  ).run(
    opts.repo,
    opts.tag,
    opts.version,
    opts.status ?? "ready",
    opts.source ?? "github",
    revision,
    JSON.stringify(spec),
    opts.publishedAt ?? NOW,
    NOW,
    opts.repositoryId === undefined ? 100 : opts.repositoryId,
  );

  for (const p of opts.packages) {
    db.prepare(
      `INSERT INTO packages (
         repo, tag, file, target, tier, entry, size, sha256, object, revision, assets_json, split
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      opts.repo,
      opts.tag,
      p.file,
      p.target ?? TARGET,
      p.tier ?? "lite",
      p.entry ?? "",
      p.size ?? 1024,
      p.sha256 === undefined ? SHA_A : p.sha256,
      `${opts.repo}/${opts.tag}/${p.file}`,
      revision,
      JSON.stringify(p.assets ?? []),
      p.split ?? 0,
    );
  }

  for (const a of opts.assets ?? []) {
    db.prepare(
      `INSERT INTO release_assets (
         repo, tag, revision, name, file, mount, size, sha256, object, kind, download, required, detect_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      opts.repo,
      opts.tag,
      revision,
      a.name,
      a.file,
      a.mount ?? "",
      a.download === false ? null : (a.size ?? 4096),
      a.download === false ? null : (a.sha256 ?? SHA_B),
      a.download === false ? null : `${opts.repo}/assets/${a.sha256 ?? SHA_B}.gzla`,
      a.kind ?? "dir",
      a.download === false ? 0 : 1,
      a.required === false ? 0 : 1,
      a.detect ? JSON.stringify(a.detect) : null,
    );
  }
}

async function postUpdates(
  env: Env,
  body: { target: string; tier?: Tier; split?: SplitLevel; installed: Array<Partial<InstalledCheckItem> & { repo: string; id: string; version: string }> },
  refreshedKeys?: string[],
) {
  const gizlets = await checkInstalledUpdates(env, {
    target: body.target,
    tier: body.tier ?? "lite",
    maxSplit: body.split ?? 0,
    installed: body.installed.map((one) => ({
      repo: one.repo,
      repository_id: one.repository_id ?? null,
      id: one.id,
      version: one.version,
      channel: (one.channel ?? null) as Channel | null,
    })),
    hosts: ["gizlet.io"],
    onKnownGizlet: refreshedKeys
      ? (g, ref) => {
          if (Date.now() - g.checked_at >= 120_000) refreshedKeys.push(ref.key);
        }
      : undefined,
  });
  return { gizlets };
}

test("POST /api/v1/updates scales in constant D1 round-trips for 60 mixed packages with transitive runtimes and split assets", async () => {
  const raw = migrated();
  const counter = countingD1(raw);
  const env = makeEnv(counter.db);

  // Two-hop runtime chain: runner -> base-rt (NOT in installed[] so Wave 1 + Wave 2 both exercise).
  seedGizlet(raw, {
    repo: "github.com/test/base-rt",
    repositoryId: 2001,
    appId: "dev.test.base-rt",
    kind: "runtime",
    latestTag: "v1.0.0",
    stableTag: "v1.0.0",
    version: "1.0.0",
  });
  seedRelease(raw, {
    repo: "github.com/test/base-rt",
    tag: "v1.0.0",
    version: "1.0.0",
    appId: "dev.test.base-rt",
    kind: "runtime",
    repositoryId: 2001,
    packages: [{ file: "base-rt.gzl", rootfs: "base.sqfs", mount_names: ["base.sqfs"] }],
  });

  seedGizlet(raw, {
    repo: "github.com/test/runner-rt",
    repositoryId: 2002,
    appId: "dev.test.runner-rt",
    kind: "runtime",
    latestTag: "v2.0.0",
    stableTag: "v2.0.0",
    version: "2.0.0",
  });
  seedRelease(raw, {
    repo: "github.com/test/runner-rt",
    tag: "v2.0.0",
    version: "2.0.0",
    appId: "dev.test.runner-rt",
    kind: "runtime",
    repositoryId: 2002,
    packages: [
      {
        file: "runner-rt.gzl",
        entry: "bin/run",
        rootfs: "runner.sqfs",
        runtimes: ["github.com/test/base-rt"],
      },
    ],
  });

  // 60 apps: 30 current, 25 updates with runner dependency, 5 Schema 5 split-asset updates
  const installed: Array<Partial<InstalledCheckItem> & { repo: string; id: string; version: string }> = [];
  for (let i = 0; i < 60; i++) {
    const repo = `github.com/test/app-${i}`;
    const appId = `dev.test.app-${i}`;
    const repoId = 3000 + i;
    const isSplit = i >= 55;
    const isUpdate = i >= 30;
    const usesRunner = i >= 15 && i < 55;

    seedGizlet(raw, {
      repo,
      repositoryId: repoId,
      appId,
      latestTag: "v2.0.0",
      stableTag: "v2.0.0",
      version: "2.0.0",
    });

    if (isSplit) {
      // Also seed an older revision (revision = 1) in release_assets to ensure batch lookup isolates exact revision.
      raw
        .prepare(
          `INSERT INTO release_assets (repo, tag, revision, name, file, mount, size, sha256, object, kind, download, required)
           VALUES (?, 'v2.0.0', 1, 'stale', 'stale.gzla', 'old', 999, ?, 'stale', 'dir', 1, 1)`,
        )
        .run(repo, SHA_C);
      seedRelease(raw, {
        repo,
        tag: "v2.0.0",
        version: "2.0.0",
        appId,
        repositoryId: repoId,
        revision: 2,
        packages: [{ file: `app-${i}.gzl`, entry: "bin/game", assets: ["common", "roms"], split: 2 }],
        assets: [
          { name: "common", file: `app-${i}-assets-common.gzla`, mount: "assets", download: true, required: true },
          { name: "roms", file: "", mount: "roms/game.rom", kind: "file", download: false, required: true, detect: [{ extensions: [".rom"] }] },
        ],
      });
    } else {
      seedRelease(raw, {
        repo,
        tag: "v2.0.0",
        version: "2.0.0",
        appId,
        repositoryId: repoId,
        packages: [
          {
            file: `app-${i}.gzl`,
            entry: "bin/game",
            ...(usesRunner ? { runner: "github.com/test/runner-rt" } : {}),
          },
        ],
      });
    }

    installed.push({
      repo,
      repository_id: repoId,
      id: appId,
      version: isUpdate ? "1.0.0" : "2.0.0",
      channel: "stable",
    });
  }

  counter.reset();
  const data = await postUpdates(env, { target: TARGET, tier: "lite", split: 2, installed });
  assert.equal(data.gizlets.length, 60);

  // Round-trip 1 (60 apps) + Round-trip 2 (Wave-1 runner-rt + 5 split assets) + Round-trip 3 (Wave-2 base-rt) = 3 total!
  assert.equal(counter.roundTrips, 3, `expected 3 D1 round-trips for 60 items with 2-hop unloaded runtimes, got ${counter.roundTrips}`);
  assert.equal(counter.singleCalls, 0, "must not issue per-item single D1 queries");

  // Verify topological runtime closure [base-rt, runner-rt] on both current and update items.
  const currentWithRt = data.gizlets[20]!;
  assert.equal(currentWithRt.status, "current");
  assert.deepEqual(
    (currentWithRt.runtimes as Array<{ repo: string }>).map((r) => r.repo),
    ["github.com/test/base-rt", "github.com/test/runner-rt"],
  );

  const updateWithRt = data.gizlets[35]!;
  assert.equal(updateWithRt.status, "update");
  assert.deepEqual(
    (updateWithRt.runtimes as Array<{ repo: string }>).map((r) => r.repo),
    ["github.com/test/base-rt", "github.com/test/runner-rt"],
  );

  // Verify Schema 5 split assets only return revision 2 assets (not stale revision 1).
  const splitUpdate = data.gizlets[58]!;
  assert.equal(splitUpdate.status, "update");
  const pkg = splitUpdate.package as { assets: Array<{ name: string; download: boolean }> };
  assert.deepEqual(
    pkg.assets.map((a) => [a.name, a.download]),
    [
      ["common", true],
      ["roms", false],
    ],
  );

  // When all installed items (including the runtimes) are already up to date, it takes ONLY 1 round-trip
  // (skips release_assets completely because no update offers a split package!).
  const allCurrent = [
    ...installed.map((one) => ({ ...one, version: "2.0.0" })),
    { repo: "github.com/test/runner-rt", repository_id: 2002, id: "dev.test.runner-rt", version: "2.0.0", channel: "stable" },
    { repo: "github.com/test/base-rt", repository_id: 2001, id: "dev.test.base-rt", version: "1.0.0", channel: "stable" },
  ];
  counter.reset();
  const data2 = await postUpdates(env, { target: TARGET, tier: "lite", split: 2, installed: allCurrent });
  assert.equal(data2.gizlets.length, 62);
  assert.equal(counter.roundTrips, 1, `expected 1 D1 round-trip when runtimes are included and no split updates apply, got ${counter.roundTrips}`);
  assert.ok(data2.gizlets.every((g) => g.status === "current"));
});

test("POST /api/v1/updates preserves all statuses, channel semantics, split gating, cycle detection, and refresh dedup", async () => {
  const raw = migrated();
  const counter = countingD1(raw);
  const env = makeEnv(counter.db);

  // 1. Blocked gizlet
  seedGizlet(raw, { repo: "github.com/test/blocked", repositoryId: 1, appId: "dev.test.blocked", visibility: "blocked" });

  // 2. Unverified (repository_id: null) + repository_changed
  seedGizlet(raw, { repo: "github.com/test/normal", repositoryId: 10, appId: "dev.test.normal", latestTag: "v1.0.0", stableTag: "v1.0.0", version: "1.0.0" });
  seedRelease(raw, {
    repo: "github.com/test/normal",
    tag: "v1.0.0",
    version: "1.0.0",
    appId: "dev.test.normal",
    repositoryId: 10,
    packages: [{ file: "normal.gzl", entry: "bin/n" }],
  });

  // 3. Dev-only hosted gizlet (stable_tag = null):
  //    - channel: "stable" -> status: "current" (no stable release yet)
  //    - channel: null     -> status: "no_package"
  //    - channel: "dev"    -> status: "update"
  seedGizlet(raw, {
    repo: "gizlet.io/alice/devonly",
    repositoryId: 20,
    appId: "dev.alice.devonly",
    latestTag: "v0.2.0-dev.1",
    stableTag: null,
    version: "0.2.0-dev.1",
  });
  seedRelease(raw, {
    repo: "gizlet.io/alice/devonly",
    tag: "v0.2.0-dev.1",
    version: "0.2.0-dev.1",
    appId: "dev.alice.devonly",
    repositoryId: 20,
    source: "uploaded",
    packages: [{ file: "devonly.gzl", entry: "bin/d" }],
  });

  // 4. Gizlet with ready stable_tag only on ANOTHER target -> channel: "stable" must report "no_package" (not "current")
  seedGizlet(raw, {
    repo: "github.com/test/other-target",
    repositoryId: 21,
    appId: "dev.test.other",
    latestTag: "v1.0.0",
    stableTag: "v1.0.0",
    version: "1.0.0",
  });
  seedRelease(raw, {
    repo: "github.com/test/other-target",
    tag: "v1.0.0",
    version: "1.0.0",
    appId: "dev.test.other",
    repositoryId: 21,
    packages: [{ file: "other.gzl", target: OTHER_TARGET, entry: "bin/o" }],
  });

  // 5. Downgrade on explicit channel: "stable" vs current when channel omitted
  seedGizlet(raw, {
    repo: "github.com/test/rollback",
    repositoryId: 30,
    appId: "dev.test.rollback",
    latestTag: "v2.0.0-dev.1",
    stableTag: "v1.0.0",
    version: "1.0.0",
  });
  seedRelease(raw, {
    repo: "github.com/test/rollback",
    tag: "v1.0.0",
    version: "1.0.0",
    appId: "dev.test.rollback",
    repositoryId: 30,
    packages: [{ file: "rollback.gzl", entry: "bin/r" }],
  });

  // 6. id_changed
  seedGizlet(raw, { repo: "github.com/test/renamed", repositoryId: 40, appId: "dev.test.newid", latestTag: "v2.0.0", stableTag: "v2.0.0", version: "2.0.0" });
  seedRelease(raw, {
    repo: "github.com/test/renamed",
    tag: "v2.0.0",
    version: "2.0.0",
    appId: "dev.test.newid",
    repositoryId: 40,
    packages: [{ file: "renamed.gzl", entry: "bin/r" }],
  });

  // 7. Split gating: split = 2 package requested by client with split = 1 -> launcher_upgrade_required
  seedGizlet(raw, { repo: "github.com/test/split5", repositoryId: 50, appId: "dev.test.split5", latestTag: "v2.0.0", stableTag: "v2.0.0", version: "2.0.0" });
  seedRelease(raw, {
    repo: "github.com/test/split5",
    tag: "v2.0.0",
    version: "2.0.0",
    appId: "dev.test.split5",
    repositoryId: 50,
    packages: [{ file: "split5.gzl", entry: "bin/s", assets: ["dlc"], split: 2 }],
    assets: [{ name: "dlc", file: "split5-assets-dlc.gzla", mount: "dlc", download: true, required: false }],
  });

  // 8. Cyclic runtime dependency (rt-a -> rt-b -> rt-a) -> no_package on update, [] on current, never loops infinitely
  for (const [name, dep, repoId] of [
    ["rt-a", "github.com/test/rt-b", 60],
    ["rt-b", "github.com/test/rt-a", 61],
  ] as const) {
    seedGizlet(raw, {
      repo: `github.com/test/${name}`,
      repositoryId: repoId,
      appId: `dev.test.${name}`,
      kind: "runtime",
      latestTag: "v1.0.0",
      stableTag: "v1.0.0",
      version: "1.0.0",
    });
    seedRelease(raw, {
      repo: `github.com/test/${name}`,
      tag: "v1.0.0",
      version: "1.0.0",
      appId: `dev.test.${name}`,
      kind: "runtime",
      repositoryId: repoId,
      packages: [{ file: `${name}.gzl`, entry: "bin/rt", rootfs: "rt.sqfs", runtimes: [dep] }],
    });
  }
  seedGizlet(raw, { repo: "github.com/test/cycle-app", repositoryId: 62, appId: "dev.test.cycle", latestTag: "v2.0.0", stableTag: "v2.0.0", version: "2.0.0" });
  seedRelease(raw, {
    repo: "github.com/test/cycle-app",
    tag: "v2.0.0",
    version: "2.0.0",
    appId: "dev.test.cycle",
    repositoryId: 62,
    packages: [{ file: "cycle.gzl", entry: "bin/c", runner: "github.com/test/rt-a" }],
  });

  // 9. Stale GitHub gizlet (checked_at = 0) listed twice in installed[] -> background refresh scheduled only once
  seedGizlet(raw, {
    repo: "github.com/test/stale",
    repositoryId: 70,
    appId: "dev.test.stale",
    latestTag: "v1.0.0",
    stableTag: "v1.0.0",
    version: "1.0.0",
    checkedAt: 0,
  });
  seedRelease(raw, {
    repo: "github.com/test/stale",
    tag: "v1.0.0",
    version: "1.0.0",
    appId: "dev.test.stale",
    repositoryId: 70,
    packages: [{ file: "stale.gzl", entry: "bin/st" }],
  });

  const installed: Array<Partial<InstalledCheckItem> & { repo: string; id: string; version: string }> = [
    { repo: "not-a-valid-repo", repository_id: 1, id: "dev.bad", version: "1.0.0" },
    { repo: "github.com/test/missing", repository_id: 1, id: "dev.missing", version: "1.0.0" },
    { repo: "github.com/test/blocked", repository_id: 1, id: "dev.test.blocked", version: "1.0.0" },
    { repo: "github.com/test/normal", repository_id: null, id: "dev.test.normal", version: "1.0.0" },
    { repo: "github.com/test/normal", repository_id: 999, id: "dev.test.normal", version: "1.0.0" },
    { repo: "gizlet.io/alice/devonly", repository_id: 20, id: "dev.alice.devonly", version: "0.1.0-dev.1", channel: "stable" },
    { repo: "gizlet.io/alice/devonly", repository_id: 20, id: "dev.alice.devonly", version: "0.1.0-dev.1" },
    { repo: "gizlet.io/alice/devonly", repository_id: 20, id: "dev.alice.devonly", version: "0.1.0-dev.1", channel: "dev" },
    { repo: "github.com/test/other-target", repository_id: 21, id: "dev.test.other", version: "0.9.0", channel: "stable" },
    { repo: "github.com/test/rollback", repository_id: 30, id: "dev.test.rollback", version: "2.0.0-dev.1", channel: "stable" },
    { repo: "github.com/test/rollback", repository_id: 30, id: "dev.test.rollback", version: "2.0.0-dev.1" },
    { repo: "github.com/test/renamed", repository_id: 40, id: "dev.test.oldid", version: "1.0.0", channel: "stable" },
    { repo: "github.com/test/split5", repository_id: 50, id: "dev.test.split5", version: "1.0.0", channel: "stable" },
    { repo: "github.com/test/cycle-app", repository_id: 62, id: "dev.test.cycle", version: "1.0.0", channel: "stable" },
    { repo: "github.com/test/cycle-app", repository_id: 62, id: "dev.test.cycle", version: "2.0.0", channel: "stable" },
    { repo: "github.com/test/stale", repository_id: 70, id: "dev.test.stale", version: "1.0.0", channel: "stable" },
    { repo: "github.com/test/stale", repository_id: 70, id: "dev.test.stale", version: "1.0.0", channel: "dev" },
  ];

  const refreshedKeys: string[] = [];
  counter.reset();
  const data = await postUpdates(env, { target: TARGET, tier: "lite", split: 1, installed }, refreshedKeys);

  assert.deepEqual(
    data.gizlets.map((g) => g.status),
    [
      "not_found",
      "not_found",
      "blocked",
      "unverified",
      "repository_changed",
      "current", // dev-only on explicit stable
      "no_package", // dev-only with omitted channel
      "update", // dev-only on dev
      "no_package", // stable_tag is ready on another target
      "update", // rollback downgrade on explicit stable
      "current", // higher version with omitted channel
      "id_changed",
      "launcher_upgrade_required", // split=2 with client split=1
      "no_package", // cyclic runtime dependency on update
      "current", // cyclic runtime dependency on current -> []
      "current",
      "current",
    ],
  );
  assert.equal(data.gizlets[9]!.downgrade, true);
  assert.equal(data.gizlets[9]!.version, "1.0.0");
  assert.deepEqual(data.gizlets[14]!.runtimes, []);

  // Round-trip 1 (all installed) + Round-trip 2 (rt-a + stableReady check) + Round-trip 3 (rt-b) = 3 total.
  assert.equal(counter.roundTrips, 3);
  assert.equal(counter.singleCalls, 0);
  // Stale repo appeared twice in installed[] but triggered background refresh only once.
  assert.deepEqual(refreshedKeys, ["github.com/test/stale"]);
});

test("POST /api/v1/updates returns immediately with 0 D1 round-trips when installed is empty or has only invalid repos", async () => {
  const raw = migrated();
  const counter = countingD1(raw);
  const env = makeEnv(counter.db);

  const empty = await postUpdates(env, { target: TARGET, tier: "lite", installed: [] });
  assert.deepEqual(empty.gizlets, []);
  assert.equal(counter.roundTrips, 0);

  const bad = await postUpdates(env, {
    target: TARGET,
    tier: "lite",
    installed: [{ repo: "invalid", repository_id: 1, id: "dev.bad", version: "1.0.0" }],
  });
  assert.equal(bad.gizlets.length, 1);
  assert.equal(bad.gizlets[0]!.status, "not_found");
  assert.equal(counter.roundTrips, 0);
});
