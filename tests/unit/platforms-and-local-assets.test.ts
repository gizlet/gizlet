import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { exploreFacets, featured, getGizlet, launcherSummary, listGizlets, platformAwesomeCounts, summary } from "../../src/db.ts";
import { MESSAGES } from "../../src/i18n.ts";
import { DEFAULT_PLATFORMS, getPlatformIds, listPlatforms, resolvePlatformFromList } from "../../src/platforms.ts";
import { GAME_PLATFORMS, parseGizletToml, specRequiresLocalAssets } from "../../src/schema.ts";
import { checkInstalledUpdates } from "../../src/updates.ts";
import { render as renderExplore } from "../../public/static/app/views/explore.js";
import { render as renderGizlet } from "../../public/static/app/views/gizlet.js";
import { createTestPg, testEnv } from "./pg-test.ts";

const TARGET = "aarch64-unknown-linux-gnu";

async function seedGizlet(
  pool: import("pg").Pool,
  opts: {
    repo: string;
    appId: string;
    name: string;
    platform?: string;
    awesome?: boolean;
    hero?: boolean;
    requiresLocalAssets?: boolean;
    assets?: Array<Record<string, unknown>>;
    tag?: string;
    version?: string;
    repositoryId?: number;
  },
) {
  const tag = opts.tag ?? "v1.0.0";
  const version = opts.version ?? "1.0.0";
  const [, owner = "o", nameRepo = "r"] = opts.repo.split("/");
  const nowSec = 1_700_000_000;
  const spec = {
    id: opts.appId,
    name: opts.name,
    version,
    kind: "app",
    category: "game",
    platform: opts.platform ?? "native",
    ...(opts.assets ? { assets: opts.assets } : {}),
    packages: [{ target: TARGET, tier: "lite", entry: "bin/app", ...(opts.assets ? { assets: opts.assets.map((a) => a.name) } : {}) }],
  };
  await pool.query(
    `INSERT INTO gizlets (
       repo, owner, name_repo, repository_id, app_id, name, kind, category, platform, tags,
       visibility, publish, awesome, hero, latest_tag, stable_tag, version,
       created_at, updated_at, checked_at
       ${opts.requiresLocalAssets !== undefined ? ", requires_local_assets" : ""}
     ) VALUES (
       $1, $2, $3, $4, $5, $6, 'app', 'game', $7, ARRAY['action']::text[],
       'listed', true, $8, $9, $10, $10, $11,
       to_timestamp($12), to_timestamp($12), to_timestamp($12)
       ${opts.requiresLocalAssets !== undefined ? ", $13" : ""}
     )`,
    opts.requiresLocalAssets !== undefined
      ? [opts.repo, owner, nameRepo, opts.repositoryId ?? 1, opts.appId, opts.name, opts.platform ?? "native", opts.awesome ?? false, opts.hero ?? false, tag, version, nowSec, opts.requiresLocalAssets]
      : [opts.repo, owner, nameRepo, opts.repositoryId ?? 1, opts.appId, opts.name, opts.platform ?? "native", opts.awesome ?? false, opts.hero ?? false, tag, version, nowSec],
  );
  await pool.query(
    `INSERT INTO releases (repo, tag, version, status, warnings, spec_json, repository_id, published_at, updated_at)
     VALUES ($1, $2, $3, 'ready', '[]'::jsonb, $4::jsonb, $5, to_timestamp($6), to_timestamp($6))`,
    [opts.repo, tag, version, JSON.stringify(spec), opts.repositoryId ?? 1, nowSec],
  );
  await pool.query(
    `INSERT INTO packages (repo, tag, file, target, tier, entry, size, sha256, revision)
     VALUES ($1, $2, $3, $4, 'lite', 'bin/app', 1024, $5, 1)`,
    [opts.repo, tag, `${opts.appId}-${version}-${TARGET}-lite.gzl`, TARGET, "a".repeat(64)],
  );
}

test("migration 0036 seeds all 36 platforms and dynamic DB platforms flow into TOML, Explore views, and counts", async () => {
  const db = await createTestPg();
  const env = testEnv(db.pool);
  try {
    const all = await listPlatforms(env, { includeDisabled: true });
    assert.equal(all.length, GAME_PLATFORMS.length);
    assert.deepEqual(
      all.map((p) => p.id),
      [...GAME_PLATFORMS],
    );
    assert.equal(all.find((p) => p.id === "native")?.system, true);
    assert.equal(all.find((p) => p.id === "port")?.system, true);
    assert.equal(all.find((p) => p.id === "portmaster")?.enabled, false);
    assert.equal(all.find((p) => p.id === "fbneo")?.preserves_rom_stem, true);
    assert.equal(all.find((p) => p.id === "gba")?.preserves_rom_stem, false);
    assert.deepEqual(all.find((p) => p.id === "gba")?.save_import, {
      extensions: [".srm", ".sav"],
      companion_extensions: [".rtc"],
      target_ext: ".srm",
      max_bytes: 16 * 1024 * 1024,
    });
    assert.deepEqual(all.find((p) => p.id === "n64")?.save_import, {
      extensions: [".srm"],
      companion_extensions: [],
      target_ext: ".srm",
      max_bytes: 16 * 1024 * 1024,
    });
    assert.equal(all.find((p) => p.id === "psp")?.save_import, null);
    assert.deepEqual(
      all,
      [...DEFAULT_PLATFORMS],
      "DB platforms after migration 0045 must match spec/platforms.json (single source of truth)",
    );

    const enabled = await listPlatforms(env);
    assert.equal(enabled.length, GAME_PLATFORMS.length - 1);
    assert.equal(enabled.some((p) => p.id === "portmaster"), false);

    // Insert a brand-new platform into DB and verify it flows cleanly without code changes.
    await db.pool.query(
      `INSERT INTO platforms (id, name, names, color, aliases, folder_hints, sort_order, enabled, system)
       VALUES ('c64', 'C64', '{"zh-CN":"康懋达64"}'::jsonb, '#3f51b5', ARRAY['commodore64'], ARRAY['c64','commodore64'], 370, true, false)`,
    );

    const ids = await getPlatformIds(env, { includeDisabled: true });
    assert.equal(ids.has("c64"), true);

    const updated = await listPlatforms(env, { includeDisabled: true });
    assert.equal(resolvePlatformFromList(updated, "Commodore64"), "c64");
    assert.equal(resolvePlatformFromList(updated, "FC"), "nes");

    const toml = `
id = "dev.o.c64demo"
name = "C64 Demo"
version = "1.0.0"
kind = "app"
category = "game"
platform = "c64"
[[packages]]
target = "${TARGET}"
tier = "lite"
entry = "bin/app"
`;
    assert.throws(() => parseGizletToml(toml), /platform must be one of/);
    const parsed = parseGizletToml(toml, "github.com/o/c64demo", { allowedPlatforms: ids });
    assert.equal(parsed.platform, "c64");
    assert.equal(specRequiresLocalAssets(parsed), false);

    await seedGizlet(db.pool, { repo: "github.com/o/c64demo", appId: "dev.o.c64demo", name: "C64 Demo", platform: "c64", awesome: true });
    const counts = await platformAwesomeCounts(env, { target: TARGET, tier: "lite" }, "stable");
    assert.equal(counts.c64, 1);

    // Web Explore & detail views use dynamic platformNames / platform_name for custom DB platforms.
    const exploreHtml = String(
      renderExplore(
        {
          f: { kind: "app", category: "game", platform: "c64", sort: "default", picks: false },
          offset: 0,
          pageSize: 24,
          more: false,
          counts: { shown: 1, all: 1, games: 1, apps: 0, launchers: 0, services: 0 },
          filters: { totals: {}, tags: [] },
          platformNames: { c64: "康懋达64" },
          platforms: [{ id: "c64", n: 1 }],
          genres: { game: [], app: [], service: [] },
          gizlets: [{ repo: "github.com/o/c64demo", name: "C64 Demo", names: {}, kind: "app", category: "game", platform: "c64", platform_name: "康懋达64", version: "1.0.0", fame: 0 }],
          hasPlatforms: true,
        },
        { t: MESSAGES["zh-CN"], lang: "zh-CN" },
      ),
    );
    assert.match(exploreHtml, /康懋达64/);

    const detailHtml = String(
      renderGizlet(
        {
          repo: "github.com/o/c64demo",
          name: "C64 Demo",
          names: {},
          kind: "app",
          category: "game",
          platform: "c64",
          platform_name: "康懋达64",
          description: "",
          descriptions: {},
          version: "1.0.0",
          visibility: "listed",
          publish: true,
          private: false,
          likes: 0,
          comments: 0,
          marks: [],
          rating: { average: null, count: 0 },
          screenshots: [],
          developer: { login: "o", kind: "user", name: null, bio: null, location: null, followers: null, github_url: "https://github.com/o", page_url: "https://gizlet.io/github.com/o", href: "/github.com/o", avatar_url: null, links: [] },
          links: [],
          owner: "o",
          license: null,
          updated_at: "2026-01-01T00:00:00Z",
          downloads: 0,
          tags: [],
          background: [],
          permissions: [],
          optional_assets: [],
          why: null,
          controls: [],
          packages: [],
          runtime_deps: [],
          mount_names: [],
          dev: null,
          about: null,
          thread: { comments: [], next_cursor: null },
          more: [],
          short: null,
          host: "gizlet.io",
          history: [],
          flame: 0,
          quality_available: false,
        },
        { t: MESSAGES["zh-CN"], lang: "zh-CN" },
      ),
    );
    assert.match(detailHtml, /康懋达64/);
  } finally {
    await db.close();
  }
});

test("migration 0037 backfills requires_local_assets from releases.spec_json without touching releases or queueing scans", async () => {
  const db = await createTestPg("0037_");
  const env = testEnv(db.pool);
  try {
    // 1. Required non-download local asset (ROM shell) -> must backfill true & clear awesome/hero
    await seedGizlet(db.pool, {
      repo: "github.com/o/rom-shell",
      appId: "dev.o.romshell",
      name: "ROM Shell",
      platform: "nes",
      awesome: true,
      hero: true,
      assets: [{ name: "rom", mount: "rom/game.nes", kind: "file", download: false, required: true }],
    });
    // 2. Optional non-download local asset -> stays false & awesome
    await seedGizlet(db.pool, {
      repo: "github.com/o/opt-local",
      appId: "dev.o.optlocal",
      name: "Optional Local",
      platform: "port",
      awesome: true,
      assets: [{ name: "hd", mount: "hd", kind: "dir", download: false, required: false }],
    });
    // 3. Hosted required asset pack (.gzla, download=true) -> stays false & awesome
    await seedGizlet(db.pool, {
      repo: "github.com/o/hosted-pack",
      appId: "dev.o.hostedpack",
      name: "Hosted Pack",
      platform: "nes",
      awesome: true,
      assets: [{ name: "data", mount: "data", kind: "dir", file: "dev.o.hostedpack-assets-data.gzla", download: true, required: true }],
    });

    const beforeScans = (await db.pool.query("SELECT COUNT(*)::int AS n FROM scan_jobs")).rows[0].n;
    const beforeRevs = (await db.pool.query("SELECT repo, revision FROM releases ORDER BY repo")).rows;

    const sql0037 = readFileSync(new URL("../../migrations/pg/0037_gizlets_requires_local_assets.sql", import.meta.url), "utf8");
    await db.pglite.exec(sql0037);

    const afterScans = (await db.pool.query("SELECT COUNT(*)::int AS n FROM scan_jobs")).rows[0].n;
    const afterRevs = (await db.pool.query("SELECT repo, revision FROM releases ORDER BY repo")).rows;
    assert.equal(afterScans, beforeScans, "migration 0037 must not enqueue antivirus scan jobs");
    assert.deepEqual(afterRevs, beforeRevs, "migration 0037 must not modify releases");

    const rows = (
      await db.pool.query(
        `SELECT repo, requires_local_assets, awesome, hero, discover_store, discover_store_dev, discover_web
           FROM gizlets
          ORDER BY repo`,
      )
    ).rows;
    const byRepo = Object.fromEntries(rows.map((r) => [r.repo, r]));

    assert.equal(byRepo["github.com/o/rom-shell"].requires_local_assets, true);
    assert.equal(byRepo["github.com/o/rom-shell"].awesome, false);
    assert.equal(byRepo["github.com/o/rom-shell"].hero, false);
    assert.equal(byRepo["github.com/o/rom-shell"].discover_store, false);
    assert.equal(byRepo["github.com/o/rom-shell"].discover_store_dev, false);
    assert.equal(byRepo["github.com/o/rom-shell"].discover_web, true);

    assert.equal(byRepo["github.com/o/opt-local"].requires_local_assets, false);
    assert.equal(byRepo["github.com/o/opt-local"].awesome, true);
    assert.equal(byRepo["github.com/o/opt-local"].discover_store, true);

    assert.equal(byRepo["github.com/o/hosted-pack"].requires_local_assets, false);
    assert.equal(byRepo["github.com/o/hosted-pack"].awesome, true);
    assert.equal(byRepo["github.com/o/hosted-pack"].discover_store, true);

    // mv_explore_facets: total_count includes all 3, listed_count excludes rom-shell.
    const mv = (await db.pool.query("SELECT platform, total_count::int, listed_count::int FROM mv_explore_facets WHERE tag = '' ORDER BY platform")).rows;
    assert.deepEqual(mv, [
      { platform: "nes", total_count: 2, listed_count: 1 },
      { platform: "port", total_count: 1, listed_count: 1 },
    ]);

    // Store discovery excludes rom-shell while self-contained NES homebrew stays in Store!
    const deviceList = await listGizlets(env, { scope: "device", target: TARGET, tier: "lite", channel: "stable", limit: 20 });
    assert.deepEqual(
      deviceList.map((g) => g.repo).sort(),
      ["github.com/o/hosted-pack", "github.com/o/opt-local"],
    );

    const webList = await listGizlets(env, { scope: "web", channel: "stable", limit: 20 });
    assert.equal(webList.length, 3);
    const localOnly = await listGizlets(env, { scope: "web", requiresLocalAssets: true, channel: "stable", limit: 20 });
    assert.deepEqual(
      localOnly.map((g) => g.repo),
      ["github.com/o/rom-shell"],
    );

    const feat = await featured(env, { target: TARGET, tier: "lite" }, "stable");
    assert.equal(feat.platform_awesome_counts.nes, 1, "only self-contained NES homebrew counts in Store");
    assert.equal(feat.platform_awesome_counts.port, 1);

    // Live exploreFacets matches mv_explore_facets.
    const liveFacets = (await exploreFacets(env, {})).filter((b) => b.tag === "");
    assert.equal(liveFacets.find((b) => b.platform === "nes")?.total_count, 2);
    assert.equal(liveFacets.find((b) => b.platform === "nes")?.listed_count, 1);

    // launcherSummary, summary, and POST /api/v1/updates all surface requires_local_assets.
    const romRow = (await getGizlet(env, "github.com/o/rom-shell"))!;
    assert.equal(launcherSummary(env, romRow).requires_local_assets, true);
    assert.equal(summary(env, romRow).requires_local_assets, true);

    const upd = await checkInstalledUpdates(env, {
      target: TARGET,
      tier: "lite",
      maxSplit: 2,
      installed: [
        { repo: "github.com/o/rom-shell", repository_id: 1, id: "dev.o.romshell", version: "1.0.0", channel: "stable" },
        { repo: "github.com/o/hosted-pack", repository_id: 1, id: "dev.o.hostedpack", version: "1.0.0", channel: "stable" },
      ],
    });
    assert.equal(upd[0]?.requires_local_assets, true);
    assert.equal(upd[1]?.requires_local_assets, false);

    // Flipping requires_local_assets back to false triggers discover_store/discover_store_dev recomputation.
    await db.pool.query("UPDATE gizlets SET requires_local_assets = false WHERE repo = 'github.com/o/rom-shell'");
    const flipped = (await db.pool.query("SELECT discover_store, discover_store_dev FROM gizlets WHERE repo = 'github.com/o/rom-shell'")).rows[0];
    assert.equal(flipped.discover_store, true);
    assert.equal(flipped.discover_store_dev, true);
  } finally {
    await db.close();
  }
});
