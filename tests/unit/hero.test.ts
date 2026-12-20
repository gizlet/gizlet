import assert from "node:assert/strict";
import { test } from "node:test";
import { featured, getGizlet, listGizlets, summary } from "../../src/db.ts";
import { createTestPg, testEnv } from "./pg-test.ts";
import { MAX_THEMES, pageCss, patternClass, themeClass } from "../../public/static/app/theme.js";
import { shows, styles } from "../../public/static/app/views/home.js";

const TARGET = "aarch64-unknown-linux-gnu";

test("homepage batches all Hero and shelf styles on initial load and keeps them on navigation", () => {
  const cards = Array.from({ length: 52 }, (_, i) => ({
    repo: `github.com/o/card-${i}`,
    color: `#${(i + 1).toString(16).padStart(6, "0")}`,
    pattern_url: `https://gizlet.io/assets/${i}/pattern.png`,
  }));
  const data = { star: cards[0], moreStars: cards.slice(1, 51), sections: [{ gizlets: [cards[0], cards[51]] }] };
  const urls = styles(data).map((path: string) => new URL(path, "https://gizlet.io"));
  const colors = urls.filter((u: URL) => u.pathname.startsWith("/_theme/")).map((u: URL) => u.pathname.split("/").at(-1)!.slice(0, -4).split("-"));
  const patterns = urls.filter((u: URL) => u.pathname === "/_patterns.css").map((u: URL) => u.searchParams.getAll("r"));
  for (const batch of [...colors, ...patterns]) assert.ok(batch.length <= MAX_THEMES);
  assert.deepEqual(colors.flat(), cards.map((g) => g.color.slice(1)));
  assert.deepEqual(patterns.flat(), cards.map((g) => g.repo).sort());
  const css = pageCss(shows(data));
  for (const g of cards) {
    assert.ok(css.includes(`.${themeClass(g.color)} `));
    assert.ok(css.includes(`.${patternClass(g.repo)} `));
  }
});

async function seedApp(
  pool: import("pg").Pool,
  opts: {
    repo: string;
    appId: string;
    name: string;
    kind?: "app" | "service" | "runtime";
    visibility?: string;
    publish?: boolean;
    awesome?: boolean;
    hero?: boolean;
    flame?: number;
    downloads?: number;
    createdSec?: number;
    updatedSec?: number;
  },
) {
  const kind = opts.kind ?? "app";
  const tag = "v1.0.0";
  const version = "1.0.0";
  const created = opts.createdSec ?? 1_700_000_000;
  const updated = opts.updatedSec ?? created;
  const [, owner = "o", nameRepo = "r"] = opts.repo.split("/");
  await pool.query(
    `INSERT INTO gizlets (
       repo, owner, name_repo, app_id, name, kind, category,
       visibility, publish, awesome, hero, flame, downloads, latest_tag, stable_tag, version,
       created_at, updated_at, checked_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, 'game',
       $7, $8, $9, $10, $11, $12, $13, $13, $14,
       to_timestamp($15), to_timestamp($16), to_timestamp($16)
     )`,
    [
      opts.repo,
      owner,
      nameRepo,
      opts.appId,
      opts.name,
      kind,
      opts.visibility ?? "listed",
      opts.publish ?? true,
      opts.awesome ?? false,
      opts.hero ?? false,
      opts.flame ?? 0,
      opts.downloads ?? 0,
      tag,
      version,
      created,
      updated,
    ],
  );
  const spec = {
    id: opts.appId,
    name: opts.name,
    version,
    kind,
    packages: [
      {
        target: TARGET,
        tier: "lite",
        ...(kind === "runtime" ? { rootfs: "runtime.sqfs", mount_names: ["rt.sqfs"] } : { entry: "bin/app" }),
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
     VALUES ($1, $2, $3, $4, 'lite', $5, 1024, $6, 1)`,
    [
      opts.repo,
      tag,
      `${opts.appId}-${version}-${TARGET}-lite.gzl`,
      TARGET,
      kind === "runtime" ? "" : "bin/app",
      "a".repeat(64),
    ],
  );
}

test("hero flag filters independently of awesome, sorts by requested sort, and drives featured().hero with fallback", async () => {
  const db = await createTestPg();
  const env = testEnv(db.pool);
  try {
    // Non-hero awesome with highest flame
    await seedApp(db.pool, {
      repo: "github.com/o/awesome-only",
      appId: "dev.o.awesome-only",
      name: "Awesome Only",
      awesome: true,
      hero: false,
      flame: 500,
      downloads: 900,
    });
    // Hero only (awesome=false), high downloads, lower flame
    await seedApp(db.pool, {
      repo: "github.com/o/hero-dl",
      appId: "dev.o.hero-dl",
      name: "Hero Downloads",
      awesome: false,
      hero: true,
      flame: 20,
      downloads: 800,
    });
    // Both awesome and hero, higher flame, lower downloads
    await seedApp(db.pool, {
      repo: "github.com/o/hero-fame",
      appId: "dev.o.hero-fame",
      name: "Hero Fame",
      awesome: true,
      hero: true,
      flame: 120,
      downloads: 100,
    });
    // Hero but unpublished -> must never appear in Store discovery
    await seedApp(db.pool, {
      repo: "github.com/o/hero-hidden",
      appId: "dev.o.hero-hidden",
      name: "Hero Hidden",
      visibility: "published",
      hero: true,
      flame: 999,
      downloads: 999,
    });
    // Runtime marked hero in DB -> must never leak into discovery or featured().hero
    await seedApp(db.pool, {
      repo: "github.com/gizlet/runtime-hero",
      appId: "io.gizlet.runtime-hero",
      name: "Runtime Hero",
      kind: "runtime",
      hero: true,
      flame: 999,
      downloads: 999,
    });

    const heroDlRow = (await getGizlet(env, "github.com/o/hero-dl"))!;
    const awesomeOnlyRow = (await getGizlet(env, "github.com/o/awesome-only"))!;
    assert.equal(summary(env, heroDlRow).hero, true);
    assert.equal(summary(env, heroDlRow).awesome, false);
    assert.equal(summary(env, awesomeOnlyRow).hero, false);
    assert.equal(summary(env, awesomeOnlyRow).awesome, true);
    assert.deepEqual(summary(env, heroDlRow).marks, []);

    // hero=true sorted by fame -> hero-fame then hero-dl (independent of awesome)
    const byFame = await listGizlets(env, { hero: true, channel: "stable", sort: "fame", limit: 50 });
    assert.deepEqual(
      byFame.map((g) => g.repo),
      ["github.com/o/hero-fame", "github.com/o/hero-dl"],
    );

    // hero=true sorted by downloads -> hero-dl then hero-fame
    const byDownloads = await listGizlets(env, { hero: true, channel: "stable", sort: "downloads", limit: 50 });
    assert.deepEqual(
      byDownloads.map((g) => g.repo),
      ["github.com/o/hero-dl", "github.com/o/hero-fame"],
    );

    const ordinary = await listGizlets(env, { hero: false, channel: "stable", limit: 50 });
    assert.deepEqual(ordinary.map((g) => g.repo), ["github.com/o/awesome-only"]);

    // awesome=true is unaffected by hero=true
    const onlyAwesome = await listGizlets(env, { awesome: true, channel: "stable", sort: "fame", limit: 50 });
    assert.deepEqual(
      onlyAwesome.map((g) => g.repo),
      ["github.com/o/awesome-only", "github.com/o/hero-fame"],
    );

    // featured().hero returns hero=true entries (default rank), while sections[0] ("featured") stays topRows
    const feat = await featured(env, { target: TARGET, tier: "lite" }, "stable");
    assert.deepEqual(
      feat.hero.map((g) => g.repo),
      ["github.com/o/hero-fame", "github.com/o/hero-dl"],
    );
    const featSection = feat.sections.find((s) => s.id === "featured")!;
    assert.equal(featSection.gizlets[0]!.repo, "github.com/o/awesome-only");

    // Clearing all hero flags makes featured().hero fall back to default topRows
    await db.pool.query("UPDATE gizlets SET hero = false");
    const fallback = await featured(env, { target: TARGET, tier: "lite" }, "stable");
    assert.equal(fallback.hero[0]!.repo, "github.com/o/awesome-only");
    assert.equal(fallback.hero.length, 3);

    // The carousel can be longer than one catalog page without changing the ordinary shelf.
    for (let n = 1; n <= 51; n++) {
      await seedApp(db.pool, { repo: `github.com/o/card-${n}`, appId: `dev.o.card-${n}`, name: `Card ${n}`, hero: true, flame: n });
    }
    const large = await featured(env, { target: TARGET, tier: "lite" }, "stable");
    assert.equal(large.hero.length, 51);
    assert.equal(large.hero[0]!.repo, "github.com/o/card-51");
    assert.equal(large.hero.at(-1)!.repo, "github.com/o/card-1");
    assert.equal(large.sections.find((s) => s.id === "featured")!.gizlets.length, 24);
  } finally {
    await db.close();
  }
});
