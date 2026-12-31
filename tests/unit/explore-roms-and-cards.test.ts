import assert from "node:assert/strict";
import { test } from "node:test";
import { exploreFacets, listGizlets } from "../../src/db.ts";
import { LOCALES, MESSAGES } from "../../src/i18n.ts";
import { markExploreFacetsDirty, refreshMaterializedViewsIfDirty } from "../../src/pg.ts";
import { safeTruncate } from "../../public/static/app/text.js";
import { cart, cartSubtitle, disambiguationContext, slugLabel } from "../../public/static/app/ui.js";
import { href, render as renderExplore } from "../../public/static/app/views/explore.js";
import { render as renderGizlet, sheet as renderSheet } from "../../public/static/app/views/gizlet.js";
import { createTestPg, testEnv } from "./pg-test.ts";

const TARGET = "aarch64-unknown-linux-gnu";

async function seedEntry(
  pool: import("pg").Pool,
  opts: {
    repo: string;
    appId: string;
    name: string;
    names?: Record<string, string>;
    platform: string;
    visibility?: "listed" | "published";
    requiresLocalAssets?: boolean;
    repositoryId?: number;
  },
) {
  const tag = "v0.1.0-dev.1";
  const version = "0.1.0-dev.1";
  const [, owner = "idy", nameRepo = "item"] = opts.repo.split("/");
  const nowSec = 1_750_000_000;
  const assets = opts.requiresLocalAssets
    ? [{ name: "rom", mount: "rom/game.zip", kind: "file", download: false, required: true }]
    : undefined;
  const spec = {
    id: opts.appId,
    name: opts.name,
    ...(opts.names ? { names: opts.names } : {}),
    version,
    kind: "app",
    category: "game",
    platform: opts.platform,
    ...(assets ? { assets } : {}),
    packages: [{ target: TARGET, tier: "lite", entry: "bin/app", ...(assets ? { assets: ["rom"] } : {}) }],
  };
  await pool.query(
    `INSERT INTO gizlets (
       repo, owner, name_repo, repository_id, app_id, name, names, kind, category, platform, tags,
       visibility, publish, requires_local_assets, latest_tag, stable_tag, version,
       created_at, updated_at, checked_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7::jsonb, 'app', 'game', $8, ARRAY['arcade']::text[],
       $9, true, $10, $11, $11, $12,
       to_timestamp($13), to_timestamp($13), to_timestamp($13)
     )`,
    [
      opts.repo,
      owner,
      nameRepo,
      opts.repositoryId ?? 100,
      opts.appId,
      opts.name,
      JSON.stringify(opts.names ?? {}),
      opts.platform,
      opts.visibility ?? "listed",
      Boolean(opts.requiresLocalAssets),
      tag,
      version,
      nowSec,
    ],
  );
  await pool.query(
    `INSERT INTO releases (repo, tag, version, status, warnings, spec_json, repository_id, published_at, updated_at)
     VALUES ($1, $2, $3, 'ready', '[]'::jsonb, $4::jsonb, $5, to_timestamp($6), to_timestamp($6))`,
    [opts.repo, tag, version, JSON.stringify(spec), opts.repositoryId ?? 100, nowSec],
  );
  await pool.query(
    `INSERT INTO packages (repo, tag, file, target, tier, entry, size, sha256, revision)
     VALUES ($1, $2, $3, $4, 'lite', 'bin/app', 1024, $5, 1)`,
    [opts.repo, tag, `${opts.appId}-${version}-${TARGET}-lite.gzl`, TARGET, "b".repeat(64)],
  );
}

test("safeTruncate never splits Roman numerals, years, or Latin words mid-token", () => {
  // Street Fighter III must never degrade into "Street Fighter II…"
  for (const width of [12, 16, 18, 19, 20, 22, 24]) {
    const out = safeTruncate("Street Fighter III 2nd Impact: Giant Attack", width);
    assert.doesNotMatch(out, /Street Fighter II(?:…|$)/, `width=${width} produced ${out}`);
    assert.ok(out.endsWith("…"), `width=${width} should ellipsize: ${out}`);
  }
  assert.equal(safeTruncate("Street Fighter III 2nd Impact: Giant Attack", 22), "Street Fighter III…");
  assert.equal(safeTruncate("Street Fighter III: New Generation", 20), "Street Fighter III…");
  assert.equal(safeTruncate("Lode Runner IV - Teikoku Karano Dasshutsu", 16), "Lode Runner IV…");
  assert.equal(safeTruncate("The Legend of Sword and Fairy", 28), "The Legend of Sword and…");
  assert.doesNotMatch(safeTruncate("The Legend of Sword and Fairy", 28), /Fa…/);
  assert.equal(safeTruncate("Oriental Legend Super", 26), "Oriental Legend Super");
  assert.equal(safeTruncate("III", 2), "III");
});

test("cart disambiguates duplicate localized titles, identical-English clones, and local-asset ROMs", () => {
  const entries = [
    {
      repo: "gizlet.io/idy/fbneo-bubble-bobble",
      name: "Bubble Bobble",
      names: { "zh-CN": "泡泡龙" },
      kind: "app",
      category: "game",
      platform: "fbneo",
      requires_local_assets: true,
      version: "0.1.0-dev.1",
      fame: 50,
    },
    {
      repo: "gizlet.io/idy/fbneo-puzzle-bobble",
      name: "Puzzle Bobble",
      names: { "zh-CN": "泡泡龙" },
      kind: "app",
      category: "game",
      platform: "fbneo",
      requires_local_assets: true,
      version: "0.1.0-dev.1",
      fame: 50,
    },
    {
      repo: "gizlet.io/idy/fbneo-tetris",
      name: "Tetris",
      names: { "zh-CN": "俄罗斯方块" },
      kind: "app",
      category: "game",
      platform: "fbneo",
      requires_local_assets: true,
      version: "0.1.0-dev.1",
      fame: 50,
    },
    {
      repo: "gizlet.io/idy/fbneo-tetris-1988",
      name: "Tetris",
      names: { "zh-CN": "俄罗斯方块" },
      kind: "app",
      category: "game",
      platform: "fbneo",
      requires_local_assets: true,
      version: "0.1.0-dev.1",
      fame: 50,
    },
    {
      repo: "gizlet.io/idy/fbneo-street-fighter-iii-2nd-impact-giant-attack",
      name: "Street Fighter III 2nd Impact: Giant Attack",
      names: { "zh-CN": "街头霸王 3：二度冲击" },
      kind: "app",
      category: "game",
      platform: "fbneo",
      requires_local_assets: true,
      version: "0.1.0-dev.1",
      fame: 51,
    },
    {
      repo: "github.com/gizlet/rocket-snail",
      name: "Rocket Snail",
      names: { "zh-CN": "火箭蜗牛" },
      kind: "app",
      category: "game",
      platform: "native",
      requires_local_assets: false,
      version: "1.0.0",
      fame: 99,
    },
  ];

  const ctx = disambiguationContext(entries, "zh-CN");
  assert.equal(slugLabel(entries[3]!), "tetris-1988");

  // Same zh-CN, distinct canonical English -> variant subtitle uses canonical English
  assert.deepEqual(cartSubtitle(entries[0]!, "zh-CN", ctx), { text: "Bubble Bobble", full: "Bubble Bobble", variant: true });
  assert.deepEqual(cartSubtitle(entries[1]!, "zh-CN", ctx), { text: "Puzzle Bobble", full: "Puzzle Bobble", variant: true });

  // Same zh-CN AND identical English -> variant subtitle uses platform-stripped slug
  assert.deepEqual(cartSubtitle(entries[2]!, "zh-CN", ctx), { text: "tetris", full: "tetris", variant: true });
  assert.deepEqual(cartSubtitle(entries[3]!, "zh-CN", ctx), { text: "tetris-1988", full: "tetris-1988", variant: true });

  // Local-asset entry with long English name -> safe non-misleading canonical subtitle (never "Street Fighter II…")
  const sf3Sub = cartSubtitle(entries[4]!, "zh-CN", ctx);
  assert.ok(sf3Sub);
  assert.equal(sf3Sub.variant, false);
  assert.match(sf3Sub.text, /Street Fighter III/);
  assert.doesNotMatch(sf3Sub.text, /Street Fighter II…/);

  // Unique self-contained native app -> no subtitle or My ROMs badge
  assert.equal(cartSubtitle(entries[5]!, "zh-CN", ctx), null);

  const sf3Html = String(cart(entries[4]!, MESSAGES["zh-CN"], "zh-CN", { disambiguate: ctx }));
  assert.match(sf3Html, /class="cart-roms-badge"/);
  assert.match(sf3Html, /我的 ROM/);
  assert.match(sf3Html, /class="cart-sub"[^>]*>Street Fighter III/);

  const tetris1988Html = String(cart(entries[3]!, MESSAGES["zh-CN"], "zh-CN", { disambiguate: ctx }));
  assert.match(tetris1988Html, /class="cart-sub is-variant"[^>]*>tetris-1988</);

  const nativeHtml = String(cart(entries[5]!, MESSAGES["zh-CN"], "zh-CN", { disambiguate: ctx }));
  assert.doesNotMatch(nativeHtml, /cart-roms-badge|cart-sub/);
});

test("migration 0039 mv_explore_facets local_assets_count matches live exploreFacets and Web Explore Store vs My ROMs split", async () => {
  const db = await createTestPg();
  const devEnv = testEnv(db.pool, { DEV_HOST_OVERRIDE: "1" });
  const prodEnv = testEnv(db.pool, { DEV_HOST_OVERRIDE: "0" });
  try {
    await seedEntry(db.pool, {
      repo: "github.com/o/native-hit",
      appId: "dev.o.nativehit",
      name: "Native Hit",
      names: { "zh-CN": "原生佳作" },
      platform: "native",
      visibility: "listed",
      requiresLocalAssets: false,
      repositoryId: 1,
    });
    await seedEntry(db.pool, {
      repo: "gizlet.io/idy/fbneo-sf3",
      appId: "io.gizlet.fbneo.sf3",
      name: "Street Fighter III 2nd Impact: Giant Attack",
      names: { "zh-CN": "街头霸王 3：二度冲击" },
      platform: "fbneo",
      visibility: "listed",
      requiresLocalAssets: true,
      repositoryId: 2,
    });
    await seedEntry(db.pool, {
      repo: "gizlet.io/idy/fbneo-orlegend",
      appId: "io.gizlet.fbneo.orlegend",
      name: "Oriental Legend",
      names: { "zh-CN": "西游释厄传" },
      platform: "fbneo",
      visibility: "listed",
      requiresLocalAssets: true,
      repositoryId: 3,
    });
    await seedEntry(db.pool, {
      repo: "gizlet.io/idy/dos-pal",
      appId: "io.gizlet.dos.pal",
      name: "The Legend of Sword and Fairy",
      names: { "zh-CN": "仙剑奇侠传" },
      platform: "dos",
      visibility: "published",
      requiresLocalAssets: true,
      repositoryId: 4,
    });

    // MV refresh in prod matches live SQL facets including local_assets_count.
    await markExploreFacetsDirty(prodEnv);
    await refreshMaterializedViewsIfDirty(prodEnv);
    const sortKey = (b: { kind: string; category: string; platform: string; tag: string }) =>
      `${b.kind}|${b.category}|${b.platform}|${b.tag}`;
    const mvFacets = (await exploreFacets(prodEnv, {})).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    const liveFacets = (await exploreFacets(devEnv, {})).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
    assert.deepEqual(mvFacets, liveFacets);
    const fbneoFacet = mvFacets.find((b) => b.platform === "fbneo" && b.tag === "");
    assert.equal(fbneoFacet?.total_count, 2);
    assert.equal(fbneoFacet?.listed_count, 0);
    assert.equal(fbneoFacet?.local_assets_count, 2);

    const nativeFacet = mvFacets.find((b) => b.platform === "native" && b.tag === "");
    assert.equal(nativeFacet?.total_count, 1);
    assert.equal(nativeFacet?.listed_count, 1);
    assert.equal(nativeFacet?.local_assets_count, 0);

    // listGizlets separates store (requiresLocalAssets=false) from roms (requiresLocalAssets=true) cleanly.
    const storeRows = await listGizlets(devEnv, { scope: "web", kind: "app", category: "game", requiresLocalAssets: false, limit: 20 });
    assert.deepEqual(storeRows.map((g) => g.repo), ["github.com/o/native-hit"]);

    const romRows = await listGizlets(devEnv, { scope: "web", kind: "app", category: "game", requiresLocalAssets: true, limit: 20 });
    assert.deepEqual(
      romRows.map((g) => g.repo).sort(),
      ["gizlet.io/idy/dos-pal", "gizlet.io/idy/fbneo-orlegend", "gizlet.io/idy/fbneo-sf3"],
    );

    const fbneoGizlets = [
      {
        repo: "gizlet.io/idy/fbneo-sf3",
        name: "Street Fighter III 2nd Impact: Giant Attack",
        names: { "zh-CN": "街头霸王 3：二度冲击" },
        kind: "app",
        category: "game",
        platform: "fbneo",
        requires_local_assets: true,
        version: "0.1.0-dev.1",
        fame: 51,
      },
      {
        repo: "gizlet.io/idy/fbneo-orlegend",
        name: "Oriental Legend",
        names: { "zh-CN": "西游释厄传" },
        kind: "app",
        category: "game",
        platform: "fbneo",
        requires_local_assets: true,
        version: "0.1.0-dev.1",
        fame: 51,
      },
    ];

    const baseExplore = {
      f: { kind: "app", category: "game", platform: "fbneo", sort: "default", picks: false },
      offset: 0,
      pageSize: 24,
      more: false,
      counts: { shown: 2, all: 4, games: 4, apps: 0, launchers: 0, services: 0 },
      libraryCounts: { all: 2, store: 0, listed: 0, roms: 2 },
      filters: { totals: { fbneo: { "": [2, 0, 0, 2] } }, tags: [] },
      platformNames: { fbneo: "FBNeo", native: "原生" },
      platforms: [{ id: "native", n: 1 }, { id: "fbneo", n: 2 }],
      genres: { game: [], app: [], service: [] },
      gizlets: fbneoGizlets,
      hasPlatforms: true,
    };

    // Explore on platform=fbneo renders Store vs My ROMs tabs, guidance note, and ROM card badges.
    const fbneoHtml = String(renderExplore(baseExplore, { t: MESSAGES["zh-CN"], lang: "zh-CN" }));
    assert.match(fbneoHtml, /class="explore-library"/);
    assert.match(fbneoHtml, /class="library-note"/);
    assert.match(fbneoHtml, /并非未上架/);
    assert.match(fbneoHtml, /class="cart-roms-badge"/);

    // picks=1 on platform=fbneo yields 0 instant-play Store items, with clear My ROMs recovery CTA (not bare "unlisted").
    const fbneoPicksHtml = String(
      renderExplore(
        {
          ...baseExplore,
          f: { ...baseExplore.f, picks: true },
          counts: { ...baseExplore.counts, shown: 0 },
          gizlets: [],
        },
        { t: MESSAGES["zh-CN"], lang: "zh-CN" },
      ),
    );
    assert.match(fbneoPicksHtml, /查看我的 ROM 兼容库（2）/);
    assert.match(fbneoPicksHtml, /library=roms/);
    assert.doesNotMatch(fbneoPicksHtml, /picks=1&amp;library=roms/);

    // href() serializes library cleanly.
    assert.equal(
      href({ kind: "app", category: "game", platform: "fbneo", library: "roms", sort: "default", picks: false }),
      "/explore?kind=app&category=game&platform=fbneo&library=roms",
    );

    // Native-only slice (0 ROM entries) omits the library bar to keep layout compact.
    const nativeHtml = String(
      renderExplore(
        {
          ...baseExplore,
          f: { kind: "app", category: "game", platform: "native", sort: "default", picks: false },
          counts: { ...baseExplore.counts, shown: 1 },
          libraryCounts: { all: 1, store: 1, listed: 1, roms: 0 },
          gizlets: [{ repo: "github.com/o/native-hit", name: "Native Hit", names: {}, kind: "app", category: "game", platform: "native", requires_local_assets: false, version: "1.0.0", fame: 10 }],
        },
        { t: MESSAGES["zh-CN"], lang: "zh-CN" },
      ),
    );
    assert.doesNotMatch(nativeHtml, /class="explore-library"|class="library-note"/);
  } finally {
    await db.close();
  }
});

test("gizlet detail page and quick sheet show My ROMs compatibility status instead of Store pick when requires_local_assets is true", () => {
  const base = {
    repo: "gizlet.io/idy/fbneo-sf3",
    name: "Street Fighter III 2nd Impact: Giant Attack",
    names: { "zh-CN": "街头霸王 3：二度冲击" },
    descriptions: {},
    kind: "app",
    category: "game",
    platform: "fbneo",
    publish: true,
    visibility: "listed",
    requires_local_assets: true,
    developer: { login: "idy", followers: null },
    likes: 0,
    comments: 0,
    thread: { comments: [] },
    updated_at: "2026-12-25T00:00:00Z",
    links: [],
    screenshots: [],
    controls: [],
    tags: [],
    packages: [],
    more: [],
  };

  for (const lang of LOCALES) {
    const t = MESSAGES[lang];
    const pageHtml = String(renderGizlet(base, { t, lang }));
    const sheetHtml = String(renderSheet(base, { t, lang }));
    assert.ok(pageHtml.includes(t.community.gizlet.myRoms), lang);
    assert.ok(pageHtml.includes(t.community.gizlet.myRomsText), lang);
    assert.ok(!pageHtml.includes(t.community.gizlet.pickText), `${lang}: should not claim item is in handheld Store`);
    assert.ok(sheetHtml.includes(t.community.gizlet.myRoms), lang);
    assert.ok(!sheetHtml.includes(t.community.gizlet.pick), `${lang}: sheet kicker should not show Store pick`);

    // Even when visibility is "published", requires_local_assets shows My ROMs compatibility instead of "Not in Store yet".
    const pubHtml = String(renderGizlet({ ...base, visibility: "published" }, { t, lang }));
    assert.ok(pubHtml.includes(t.community.gizlet.myRoms), lang);
    assert.ok(!pubHtml.includes(t.community.gizlet.publishedText), lang);
  }
});
