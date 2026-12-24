import assert from "node:assert/strict";
import { test } from "node:test";
import { findGenre, INSTALLER, LAUNCHER } from "../../src/categories.ts";
import { encodeListCursor, exploreFacets, exploreTotal, featured, getGizlet, launcherSummary, listGizlets, listRuntimes, platformAwesomeCounts, summary } from "../../src/db.ts";
import { LOCALES, MESSAGES } from "../../src/i18n.ts";
import { GAME_PLATFORMS } from "../../src/schema.ts";
import { render as renderExplore } from "../../public/static/app/views/explore.js";
import { render as renderGizlet } from "../../public/static/app/views/gizlet.js";
import { createTestPg, testEnv } from "./pg-test.ts";

const TARGET = "aarch64-unknown-linux-gnu";

async function seedApp(
  pool: import("pg").Pool,
  opts: {
    repo: string;
    appId: string;
    name: string;
    kind?: "app" | "service" | "runtime";
    category?: string;
    platform?: string | null;
    tags?: string[];
    visibility?: string;
    publish?: boolean;
    awesome?: boolean;
    flame?: number;
    createdSec?: number;
    updatedSec?: number;
    tag?: string;
    version?: string;
    stable?: boolean;
    tier?: "lite" | "full";
    target?: string;
    specJson?: Record<string, unknown>;
    entry?: string;
    sha256?: string | null;
  },
) {
  const kind = opts.kind ?? "app";
  const tag = opts.tag ?? "v1.0.0";
  const version = opts.version ?? "1.0.0";
  const stable = opts.stable ?? true;
  const created = opts.createdSec ?? 1_700_000_000;
  const updated = opts.updatedSec ?? created;
  const [, owner = "o", nameRepo = "r"] = opts.repo.split("/");
  await pool.query(
    `INSERT INTO gizlets (
       repo, owner, name_repo, app_id, name, kind, category, platform, tags,
       visibility, publish, awesome, flame, latest_tag, stable_tag, version,
       created_at, updated_at, checked_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9::text[],
       $10, $11, $12, $13, $14, $15, $16,
       to_timestamp($17), to_timestamp($18), to_timestamp($18)
     )`,
    [
      opts.repo,
      owner,
      nameRepo,
      opts.appId,
      opts.name,
      kind,
      opts.category ?? "game",
      opts.platform === undefined ? null : opts.platform,
      opts.tags ?? [],
      opts.visibility ?? "listed",
      opts.publish ?? true,
      opts.awesome ?? false,
      opts.flame ?? 0,
      tag,
      stable ? tag : null,
      version,
      created,
      updated,
    ],
  );
  const spec = opts.specJson ?? {
    id: opts.appId,
    name: opts.name,
    version,
    kind,
    packages: [
      {
        target: opts.target ?? TARGET,
        tier: opts.tier ?? "lite",
        ...(kind === "runtime" ? { rootfs: "runtime.sqfs", mount_names: ["rt.sqfs"] } : { entry: opts.entry ?? "bin/app" }),
      },
    ],
  };
  await pool.query(
    `INSERT INTO releases (repo, tag, version, status, warnings, spec_json, published_at, updated_at)
     VALUES ($1, $2, $3, 'ready', '[]'::jsonb, $4::jsonb, to_timestamp($5), to_timestamp($5))`,
    [opts.repo, tag, version, JSON.stringify(spec), updated],
  );
  await pool.query(
    `INSERT INTO packages (repo, tag, file, target, tier, entry, size, sha256, revision)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1)`,
    [
      opts.repo,
      tag,
      `${opts.appId}-${version}-${opts.target ?? TARGET}-${opts.tier ?? "lite"}.gzl`,
      opts.target ?? TARGET,
      opts.tier ?? "lite",
      opts.entry ?? (kind === "runtime" ? "" : "bin/app"),
      1024,
      opts.sha256 === undefined ? "a".repeat(64) : opts.sha256,
    ],
  );
}

test("device discovery counts each repository once and pages the union of both targets", async () => {
  const db = await createTestPg();
  const env = testEnv(db.pool);
  const musl = "aarch64-unknown-linux-musl";
  try {
    for (const [name, target, flame] of [["gnu", TARGET, 10], ["both", TARGET, 20], ["musl", musl, 30], ["other", "x86_64-unknown-linux-musl", 40]] as const) {
      await seedApp(db.pool, { repo: `github.com/o/${name}`, appId: `dev.o.${name}`, name, target, awesome: true, flame });
    }
    await db.pool.query(
      `INSERT INTO packages (repo, tag, file, target, tier, entry, size, sha256, revision)
       SELECT repo, tag, 'second.gzl', $1, tier, entry, size, sha256, revision FROM packages WHERE repo = 'github.com/o/both'`, [musl],
    );
    await seedApp(db.pool, { repo: "gizlet.io/o/hosted", appId: "dev.o.hosted", name: "hosted", awesome: true, target: musl });
    await db.pool.query("UPDATE packages SET split = 2 WHERE repo = 'gizlet.io/o/hosted'");
    const device = { target: TARGET, tier: "lite", hosted: false, maxSplit: 2 } as const;
    const union = { ...device, compat: musl };
    for (const channel of ["stable", "dev"] as const) {
      assert.equal((await platformAwesomeCounts(env, device, channel)).native, 2);
      assert.equal((await platformAwesomeCounts(env, { ...device, target: musl }, channel)).native, 2);
      const counts = await platformAwesomeCounts(env, union, channel);
      assert.equal(counts.native, 3);
      assert.deepEqual((await featured(env, union, channel)).platform_awesome_counts, counts);
      assert.equal((await platformAwesomeCounts(env, { ...union, hosted: true, maxSplit: 1 }, channel)).native, 3);
      assert.equal((await platformAwesomeCounts(env, { ...union, hosted: true }, channel)).native, 4);
      const query = { ...union, channel, sort: "fame", awesome: true, limit: 2 } as const;
      const page = await listGizlets(env, query);
      assert.deepEqual(page.map((g) => g.name), ["musl", "both"]);
      const cursor = encodeListCursor("fame", page[1]!, 2);
      assert.deepEqual((await listGizlets(env, { ...query, cursor })).map((g) => g.name), ["gnu"]);
      const card = launcherSummary(env, page[0]!);
      const full = summary(env, page[0]!);
      assert.deepEqual({ ...full, ...card }, full);
      assert.ok(JSON.stringify(card).length < JSON.stringify(full).length);
    }
  } finally {
    await db.close();
  }
});

test("awesome flag filters without touching marks/score, mark=awesome stays no-op, and sort=newest keyset paginates", async () => {
  const db = await createTestPg();
  const env = testEnv(db.pool);
  try {
    await seedApp(db.pool, {
      repo: "github.com/o/alpha",
      appId: "dev.o.alpha",
      name: "Alpha",
      platform: null, // counts under native
      tags: ["action"],
      awesome: true,
      flame: 50,
      createdSec: 1_700_000_100,
    });
    await seedApp(db.pool, {
      repo: "github.com/o/beta",
      appId: "dev.o.beta",
      name: "Beta",
      platform: "gba",
      tags: ["rpg"],
      awesome: false,
      flame: 999,
      createdSec: 1_700_000_200,
    });
    await seedApp(db.pool, {
      repo: "github.com/o/gamma",
      appId: "dev.o.gamma",
      name: "Gamma",
      platform: "port",
      tags: ["puzzle"],
      awesome: true,
      flame: 10,
      createdSec: 1_700_000_200, // tie with beta on created_at -> repo ASC puts beta before gamma
    });
    await seedApp(db.pool, {
      repo: "github.com/o/svc",
      appId: "dev.o.svc",
      name: "Svc",
      kind: "service",
      category: "app",
      tags: ["network"],
      awesome: true,
      flame: 5,
      createdSec: 1_700_000_050,
    });
    // Runtime should never leak into featured/listGizlets/platform_awesome_counts even if awesome=true.
    await seedApp(db.pool, {
      repo: "github.com/gizlet/runtime-godot4",
      appId: "io.gizlet.runtime-godot4",
      name: "Godot 4 Runtime",
      kind: "runtime",
      awesome: true,
      createdSec: 1_700_000_999,
    });

    const alphaRow = (await getGizlet(env, "github.com/o/alpha"))!;
    const betaRow = (await getGizlet(env, "github.com/o/beta"))!;
    assert.equal(summary(env, alphaRow).awesome, true);
    assert.equal(summary(env, betaRow).awesome, false);
    assert.deepEqual(summary(env, alphaRow).marks, []);

    // awesome=true returns only awesome non-runtime entries
    const onlyAwesome = await listGizlets(env, { awesome: true, channel: "stable", sort: "fame", limit: 20 });
    assert.deepEqual(
      onlyAwesome.map((g) => g.repo),
      ["github.com/o/alpha", "github.com/o/gamma", "github.com/o/svc"],
    );

    // Omitting awesome returns all listed (including awesome), excluding runtime
    const allListed = await listGizlets(env, { channel: "stable", sort: "fame", limit: 20 });
    assert.deepEqual(
      allListed.map((g) => g.repo),
      ["github.com/o/beta", "github.com/o/alpha", "github.com/o/gamma", "github.com/o/svc"],
    );

    // Legacy mark=awesome remains a no-op returning all listed
    const legacy = await listGizlets(env, { mark: "awesome", channel: "stable", sort: "fame", limit: 20 });
    assert.equal(legacy.length, 4);

    // Multiple genres OR semantics
    const orGenres = await listGizlets(env, {
      genres: [findGenre("action")!, findGenre("rpg")!],
      channel: "stable",
      sort: "fame",
      limit: 20,
    });
    assert.deepEqual(
      orGenres.map((g) => g.repo),
      ["github.com/o/beta", "github.com/o/alpha"],
    );

    // sort=newest ordering + keyset cursor pagination (including timestamp tiebreaker)
    const p1 = await listGizlets(env, { channel: "stable", sort: "newest", limit: 2 });
    assert.deepEqual(
      p1.map((g) => g.repo),
      ["github.com/o/beta", "github.com/o/gamma"],
    );
    const cur1 = encodeListCursor("newest", p1[1]!, 2);
    const p2 = await listGizlets(env, { channel: "stable", sort: "newest", limit: 2, cursor: cur1 });
    assert.deepEqual(
      p2.map((g) => g.repo),
      ["github.com/o/alpha", "github.com/o/svc"],
    );
    const cur2 = encodeListCursor("newest", p2[1]!, 4);
    const p3 = await listGizlets(env, { channel: "stable", sort: "newest", limit: 2, cursor: cur2 });
    assert.deepEqual(p3, []);

    // featured.platform_awesome_counts includes all 36 GAME_PLATFORMS + service + launcher + installer
    const feat = await featured(env, { target: TARGET, tier: "lite" }, "stable");
    assert.equal(Object.keys(feat.platform_awesome_counts).length, GAME_PLATFORMS.length + 3);
    assert.equal(feat.platform_awesome_counts.launcher, 0);
    assert.equal(feat.platform_awesome_counts.installer, 0);
    assert.equal(feat.platform_awesome_counts.native, 1);
    assert.equal(feat.platform_awesome_counts.port, 1);
    assert.equal(feat.platform_awesome_counts.service, 1);
    assert.equal(feat.platform_awesome_counts.gba, 0);
    assert.equal(feat.hero.some((g) => g.kind === "runtime"), false);
  } finally {
    await db.close();
  }
});

test("launchers have a shelf of their own: no platform lists them, and the counts stay disjoint", async () => {
  const db = await createTestPg();
  const env = testEnv(db.pool);
  try {
    await seedApp(db.pool, { repo: "github.com/o/game", appId: "dev.o.game", name: "Game", platform: null, tags: ["action"], awesome: true, flame: 30 });
    await seedApp(db.pool, { repo: "github.com/o/tool", appId: "dev.o.tool", name: "Tool", category: "app", platform: "native", tags: ["utility"], awesome: true, flame: 20 });
    await seedApp(db.pool, { repo: "github.com/o/shelf", appId: "dev.o.shelf", name: "Shelf", category: "app", platform: null, tags: ["launcher"], awesome: true, flame: 10 });
    // A legacy alias counts as the launcher tag too.
    await seedApp(db.pool, { repo: "github.com/o/home", appId: "dev.o.home", name: "Home", category: "app", platform: "native", tags: ["home-screen"], awesome: true, flame: 5 });
    await seedApp(db.pool, { repo: "github.com/o/svc", appId: "dev.o.svc", name: "Svc", kind: "service", category: "app", tags: ["network"], awesome: true, flame: 1 });

    const repos = (rows: { repo: string }[]) => rows.map((g) => g.repo);
    const base = { channel: "stable" as const, sort: "fame" as const, limit: 20 };
    assert.deepEqual(repos(await listGizlets(env, { ...base, platform: "native" })), ["github.com/o/game", "github.com/o/tool"], "native leaves launchers out");
    assert.deepEqual(repos(await listGizlets(env, { ...base, kind: "app", category: "app", platform: "native" })), ["github.com/o/tool"]);
    assert.deepEqual(repos(await listGizlets(env, { ...base, kind: "app", category: "app", genres: [findGenre("launcher")!] })), ["github.com/o/shelf", "github.com/o/home"], "the shelf the handheld's Launchers card asks for");
    assert.deepEqual(repos(await listGizlets(env, { ...base, category: "launcher" })), ["github.com/o/shelf", "github.com/o/home"], "category=launcher queries the launcher shelf directly");
    assert.deepEqual(repos(await listGizlets(env, { ...base, kind: "app", category: "app" })), ["github.com/o/tool"], "category=app excludes launchers and installers");
    assert.deepEqual(repos(await listGizlets(env, { ...base, kind: "app", category: "app", excludeGenres: [findGenre("launcher")!] })), ["github.com/o/tool"]);
    assert.equal((await listGizlets(env, base)).length, 5, "everything still lists them");

    const feat = await featured(env, { target: TARGET, tier: "lite" }, "stable");
    assert.equal(feat.platform_awesome_counts.native, 2);
    assert.equal(feat.platform_awesome_counts.launcher, 2);
    assert.equal(feat.platform_awesome_counts.installer, 0);
    assert.equal(feat.platform_awesome_counts.service, 1);
    const sum = Object.values(feat.platform_awesome_counts).reduce((a, b) => a + b, 0);
    assert.equal(sum, 5, "every awesome gizlet is in exactly one bucket");

    // Explore's facets: launchers once, under their own category, with no platform or genre rows,
    // even one that also has another app tag; live (search) and materialized alike.
    await seedApp(db.pool, { repo: "github.com/o/both", appId: "dev.o.both", name: "Both", category: "app", platform: null, tags: ["launcher", "utility"], flame: 2 });
    const facetsOf = (rows: { kind: string; category: string; platform: string; tag: string; total_count: number }[]) =>
      rows.filter((r) => r.total_count > 0).map((r) => `${r.kind}/${r.category}/${r.platform}/${r.tag}=${r.total_count}`).sort();
    const want = [
      "app/app/native/=1",
      "app/app/native/utility=1",
      "app/game/native/=1",
      "app/game/native/action=1",
      "app/launcher//=3",
      "service///=1",
      "service///network=1",
    ];
    assert.deepEqual(facetsOf(await exploreFacets(env, {})), want, "the live query");
    await db.pool.query("REFRESH MATERIALIZED VIEW mv_explore_facets");
    const mv = await db.pool.query("SELECT kind, category, platform, tag, total_count::int AS total_count FROM mv_explore_facets");
    assert.deepEqual(facetsOf(mv.rows), want, "mv_explore_facets");
    const utility = await listGizlets(env, { ...base, kind: "app", genres: [findGenre("utility")!], excludeGenres: [findGenre("launcher")!] });
    assert.deepEqual(repos(utility), ["github.com/o/tool"], "an app genre lists no launchers, as its count says");
  } finally {
    await db.close();
  }
});

test("installers have a handheld-only shelf: disjoint counts, API filtering, and excluded from Web Explore", async () => {
  const db = await createTestPg();
  const env = testEnv(db.pool);
  try {
    await seedApp(db.pool, { repo: "github.com/o/game", appId: "dev.o.game", name: "Game", platform: null, tags: ["action"], awesome: true, flame: 50 });
    await seedApp(db.pool, { repo: "github.com/o/pm-game", appId: "dev.o.pm", name: "Legacy PM", platform: "portmaster", tags: ["action"], awesome: true, flame: 45 });
    await seedApp(db.pool, { repo: "github.com/o/tool", appId: "dev.o.tool", name: "Tool", category: "app", platform: "native", tags: ["utility"], awesome: true, flame: 40 });
    await seedApp(db.pool, { repo: "github.com/o/shelf", appId: "dev.o.shelf", name: "Shelf", category: "app", platform: "native", tags: ["launcher"], awesome: true, flame: 30 });
    await seedApp(db.pool, { repo: "github.com/o/inst-nes", appId: "dev.o.inst-nes", name: "NES Installer", category: "app", platform: "native", tags: ["installer"], awesome: true, flame: 25 });
    await seedApp(db.pool, { repo: "github.com/o/inst-port", appId: "dev.o.inst-port", name: "Port Installer", category: "app", platform: null, tags: ["installers", "utility"], awesome: true, flame: 20 });
    // Launcher takes precedence over installer if a row carries both tags.
    await seedApp(db.pool, { repo: "github.com/o/dual", appId: "dev.o.dual", name: "Dual", category: "app", platform: "native", tags: ["launcher", "installer"], awesome: true, flame: 15 });
    await seedApp(db.pool, { repo: "github.com/o/svc", appId: "dev.o.svc", name: "Svc", kind: "service", category: "app", tags: ["network"], awesome: true, flame: 10 });

    const repos = (rows: { repo: string }[]) => rows.map((g) => g.repo);
    const base = { channel: "stable" as const, sort: "fame" as const, limit: 20 };

    // Disjoint shelf queries in db.ts.
    assert.deepEqual(repos(await listGizlets(env, { ...base, category: "installer" })), ["github.com/o/inst-nes", "github.com/o/inst-port"]);
    assert.deepEqual(repos(await listGizlets(env, { ...base, genres: [INSTALLER] })), ["github.com/o/inst-nes", "github.com/o/inst-port"], "bare tag=installer keeps launcher precedence");
    assert.deepEqual(repos(await listGizlets(env, { ...base, kind: "app", category: "app", genres: [INSTALLER] })), ["github.com/o/inst-nes", "github.com/o/inst-port"]);
    assert.deepEqual(repos(await listGizlets(env, { ...base, category: "launcher" })), ["github.com/o/shelf", "github.com/o/dual"]);
    assert.deepEqual(repos(await listGizlets(env, { ...base, kind: "app", category: "app", genres: [LAUNCHER] })), ["github.com/o/shelf", "github.com/o/dual"]);
    assert.deepEqual(repos(await listGizlets(env, { ...base, genres: [LAUNCHER, INSTALLER] })), ["github.com/o/shelf", "github.com/o/inst-nes", "github.com/o/inst-port", "github.com/o/dual"]);
    assert.deepEqual(repos(await listGizlets(env, { ...base, category: "app" })), ["github.com/o/tool"], "category=app excludes both launchers and installers");
    assert.deepEqual(repos(await listGizlets(env, { ...base, category: "app", genres: [findGenre("utility")!] })), ["github.com/o/tool"]);
    assert.deepEqual(repos(await listGizlets(env, { ...base, category: "game" })), ["github.com/o/game", "github.com/o/pm-game"]);
    assert.deepEqual(repos(await listGizlets(env, { ...base, platform: "native" })), ["github.com/o/game", "github.com/o/tool"]);
    assert.deepEqual(repos(await listGizlets(env, { ...base, platform: "portmaster" })), ["github.com/o/pm-game"]);
    assert.equal((await listGizlets(env, base)).length, 8, "unfiltered device list includes everything");

    // platformAwesomeCounts partitions all 8 awesome gizlets across disjoint buckets including installer.
    const feat = await featured(env, { target: TARGET, tier: "lite" }, "stable");
    assert.equal(Object.keys(feat.platform_awesome_counts).length, GAME_PLATFORMS.length + 3);
    assert.equal(feat.platform_awesome_counts.native, 2);
    assert.equal(feat.platform_awesome_counts.portmaster, 1);
    assert.equal(feat.platform_awesome_counts.launcher, 2);
    assert.equal(feat.platform_awesome_counts.installer, 2);
    assert.equal(feat.platform_awesome_counts.service, 1);
    assert.equal(Object.values(feat.platform_awesome_counts).reduce((a, b) => a + b, 0), 8);
    assert.deepEqual(
      feat.sections.find((s) => s.id === "apps")?.gizlets.map((g) => g.repo),
      ["github.com/o/tool"],
      "featured apps section excludes launchers and installers",
    );

    // Live exploreFacets, mv_explore_facets, and exploreTotal exclude pure installers while keeping dual-tag under launcher.
    const facetsOf = (rows: { kind: string; category: string; platform: string; tag: string; total_count: number }[]) =>
      rows.filter((r) => r.total_count > 0).map((r) => `${r.kind}/${r.category}/${r.platform}/${r.tag}=${r.total_count}`).sort();
    const want = [
      "app/app/native/=1",
      "app/app/native/utility=1",
      "app/game/native/=1",
      "app/game/native/action=1",
      "app/game/portmaster/=1",
      "app/game/portmaster/action=1",
      "app/launcher//=2",
      "service///=1",
      "service///network=1",
    ];
    assert.deepEqual(facetsOf(await exploreFacets(env, {})), want, "live exploreFacets");
    await db.pool.query("REFRESH MATERIALIZED VIEW mv_explore_facets");
    const mv = await db.pool.query("SELECT kind, category, platform, tag, total_count::int AS total_count FROM mv_explore_facets");
    assert.deepEqual(facetsOf(mv.rows), want, "mv_explore_facets");
    assert.equal(await exploreTotal(env), 6, "exploreTotal excludes installers");

    // Web home call (`excludeGenres: [INSTALLER]`) excludes installers from hero and every section.
    const webFeat = await featured(env, {}, undefined, { excludeGenres: [INSTALLER] });
    const webFeatRepos = [...webFeat.hero.map((g) => g.repo), ...webFeat.sections.flatMap((s) => s.gizlets.map((g) => g.repo))];
    assert.equal(webFeatRepos.includes("github.com/o/inst-nes"), false);
    assert.equal(webFeatRepos.includes("github.com/o/inst-port"), false);
    assert.equal(webFeatRepos.includes("github.com/o/dual"), true, "launcher precedence preserved when excluding installers");

    // Web Explore view omits PortMaster from both desktop nav and mobile filter panel, and has no Installers tab.
    for (const lang of LOCALES) {
      const t = MESSAGES[lang];
      const html = String(
        renderExplore(
          {
            f: { q: undefined, kind: "app", category: "game", platform: undefined, genre: undefined, sort: "default", picks: false },
            offset: 0,
            pageSize: 24,
            more: false,
            counts: { shown: 2, all: 6, games: 2, apps: 1, launchers: 2, services: 1 },
            platforms: GAME_PLATFORMS.map((id) => ({ id, n: id === "native" || id === "portmaster" ? 1 : 0 })),
            filters: { tags: [], totals: {} },
            genres: { game: [], app: [], service: [] },
            gizlets: [],
          },
          { t, lang },
        ),
      );
      assert.doesNotMatch(html, /platform=portmaster/, lang);
      assert.doesNotMatch(html, /data-value="portmaster"/, lang);
      assert.doesNotMatch(html, /category=installer/, lang);

      // Direct installer detail page renders localized assets.scan and store.install permissions.
      const instHtml = String(
        renderGizlet(
          {
            repo: "github.com/o/inst-nes",
            name: "NES Installer",
            names: {},
            kind: "app",
            category: "app",
            platform: "native",
            color: null,
            version: "1.0.0",
            tag: "v1.0.0",
            icon_url: null,
            cover_url: null,
            pattern_url: null,
            play_url: null,
            fame: 0,
            description: "Installs NES games",
            descriptions: {},
            github_url: "https://github.com/o/inst-nes",
            private: false,
            visibility: "listed",
            publish: true,
            likes: 0,
            comments: 0,
            marks: [],
            rating: { avg: 0, count: 0 },
            dev_only: false,
            screenshots: [],
            developer: { login: "o", kind: "org", name: "O", bio: null, location: null, followers: null, github_url: "https://github.com/o", page_url: "https://gizlet.io/github.com/o", avatar_url: null, links: [] },
            links: [],
            owner: "o",
            license: "MIT",
            updated_at: "2026-12-21T00:00:00Z",
            downloads: 0,
            tags: ["installer"],
            background: [],
            permissions: ["apps.read", "apps.launch", "assets.scan", "store.install"],
            optional_assets: [],
            why: null,
            controls: [],
            packages: [],
            runtime_deps: [],
            mount_names: [],
            runner: null,
            args: [],
            payload: null,
            rootfs: null,
            dev: null,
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
      assert.ok(instHtml.includes(t.share.permission["assets.scan"]), lang);
      assert.ok(instHtml.includes(t.share.permission["store.install"]), lang);
    }
  } finally {
    await db.close();
  }
});

test("listRuntimes returns listed ready runtimes for target/tier/channel sorted by lower(name)", async () => {
  const db = await createTestPg();
  const env = testEnv(db.pool);
  try {
    await seedApp(db.pool, {
      repo: "github.com/gizlet/runtime-z",
      appId: "io.gizlet.runtime-z",
      name: "zeta Runtime",
      kind: "runtime",
      tier: "lite",
    });
    await seedApp(db.pool, {
      repo: "github.com/gizlet/runtime-a",
      appId: "io.gizlet.runtime-a",
      name: "Alpha Runtime",
      kind: "runtime",
      tier: "full",
    });
    await seedApp(db.pool, {
      repo: "github.com/gizlet/runtime-dev",
      appId: "io.gizlet.runtime-dev",
      name: "Beta Dev Runtime",
      kind: "runtime",
      tag: "v0.1.0-dev.1",
      version: "0.1.0-dev.1",
      stable: false,
    });
    await seedApp(db.pool, {
      repo: "github.com/gizlet/runtime-unlisted",
      appId: "io.gizlet.runtime-unlisted",
      name: "Hidden Runtime",
      kind: "runtime",
      visibility: "published",
    });
    await seedApp(db.pool, {
      repo: "github.com/gizlet/runtime-x64",
      appId: "io.gizlet.runtime-x64",
      name: "X64 Runtime",
      kind: "runtime",
      target: "x86_64-pc-windows-msvc",
    });
    await seedApp(db.pool, {
      repo: "github.com/gizlet/runtime-nomirror",
      appId: "io.gizlet.runtime-nomirror",
      name: "Unmirrored Runtime",
      kind: "runtime",
      sha256: null,
    });
    await seedApp(db.pool, {
      repo: "github.com/gizlet/normal-app",
      appId: "io.gizlet.normal-app",
      name: "AAA Normal App",
      kind: "app",
    });

    const stableLite = await listRuntimes(env, { target: TARGET, tier: "lite", channel: "stable" });
    assert.deepEqual(
      stableLite.map((r) => r.repo),
      ["github.com/gizlet/runtime-z"],
    );
    assert.equal(stableLite[0]!.package.rootfs, "runtime.sqfs");
    assert.deepEqual(stableLite[0]!.package.mount_names, ["rt.sqfs"]);
    assert.equal(stableLite[0]!.package.entry, null);

    const stableFull = await listRuntimes(env, { target: TARGET, tier: "full", channel: "stable" });
    assert.deepEqual(
      stableFull.map((r) => r.repo),
      ["github.com/gizlet/runtime-a", "github.com/gizlet/runtime-z"],
    );

    const devFull = await listRuntimes(env, { target: TARGET, tier: "full", channel: "dev" });
    assert.deepEqual(
      devFull.map((r) => r.repo),
      ["github.com/gizlet/runtime-a", "github.com/gizlet/runtime-dev", "github.com/gizlet/runtime-z"],
    );
  } finally {
    await db.close();
  }
});

test("gallery, device filters and saved cards share the public catalog's release and visibility rules", async () => {
  const db = await createTestPg();
  const env = testEnv(db.pool);
  try {
    const records = [
      ["github.com/demo/game", "listed", TARGET],
      ["gizlet.io/demo/game", "published", "aarch64-apple-darwin"],
      ["github.com/demo/desktop", "listed", "x86_64-pc-windows-msvc"],
      ["github.com/demo/hidden", "unpublished", TARGET],
      ["github.com/demo/blocked", "blocked", TARGET],
      ["github.com/demo/optout", "listed", TARGET],
    ] as const;
    for (const [i, [repo, visibility, target]] of records.entries()) {
      await seedApp(db.pool, { repo, name: `Demo ${i}`, appId: `dev.demo.game${i}`, platform: "gba", awesome: true, visibility, target, publish: !repo.endsWith("optout") });
      await db.pool.query("UPDATE gizlets SET targets = ARRAY[$2]::text[], web_play = true, screenshots = jsonb_build_array('shot.png') WHERE repo = $1", [repo, target]);
    }
    const repos = records.map(([repo]) => repo);
    const saved = () => listGizlets(env, { repos, limit: 24, scope: "web", hosted: true });
    const shelf = () => listGizlets(env, { awesome: true, limit: 10, galleryArt: true, platform: "gba" });
    assert.deepEqual((await saved()).map((g) => g.repo).sort(), repos.slice(0, 3).sort());
    assert.deepEqual((await shelf()).map((g) => g.repo).sort(), [repos[0], repos[2]].sort());
    assert.deepEqual((await shelf())[0]!.screenshots, ["shot.png"]);
    assert.deepEqual((await saved())[0]!.screenshots, []);
    for (const [device, expected] of [["handheld", [repos[0]]], ["macos", [repos[1]]], ["windows", [repos[2]]], ["web", [repos[0], repos[2]]]] as const) {
      const found = await listGizlets(env, { scope: "web", limit: 10, device, platform: "gba" });
      assert.deepEqual(found.map((g) => g.repo).sort(), [...expected].sort(), device);
      const facets = await exploreFacets(env, { device });
      assert.equal(facets.find((f) => f.platform === "gba" && !f.tag)?.total_count, found.length, device);
    }
    await db.pool.query("UPDATE gizlets SET visibility = 'blocked' WHERE repo = $1", [repos[0]]);
    await db.pool.query("UPDATE releases SET status = 'failed' WHERE repo = $1", [repos[2]]);
    assert.deepEqual((await saved()).map((g) => g.repo), [repos[1]]);
    assert.deepEqual(await shelf(), []);
  } finally {
    await db.close();
  }
});
