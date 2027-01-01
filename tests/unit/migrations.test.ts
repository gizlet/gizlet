// Postgres migrations (migrations/pg/*.sql), applied in order to an in-memory PGlite:
// verifies triggers, constraints, SQL projections, FK cascades, materialized views, and baseline seeds.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { genreCondition } from "../../src/catalog-filters.ts";
import { findGenre } from "../../src/categories.ts";
import { isGizletDeletedError, sqlBinder } from "../../src/pg.ts";
import { storedClassification } from "../../src/schema.ts";
import { createTestPg, PG_MIGRATIONS, seedUser } from "./pg-test.ts";

const PG_DIR = new URL("../../migrations/pg/", import.meta.url);

test("all Postgres migrations apply cleanly and 0016_initial_seeds.sql is idempotent", async () => {
  const db = await createTestPg();
  try {
    const seedFile = PG_MIGRATIONS.find((f) => f.startsWith("0016_"));
    assert.ok(seedFile, "0016_initial_seeds.sql must exist");

    const beforePosts = Number((await db.pool.query<{ n: number }>("SELECT count(*) AS n FROM blog_posts")).rows[0]!.n);
    const beforeTrans = Number((await db.pool.query<{ n: number }>("SELECT count(*) AS n FROM blog_translations")).rows[0]!.n);
    const beforeFeatured = Number((await db.pool.query<{ n: number }>("SELECT count(*) AS n FROM blog_featured")).rows[0]!.n);
    assert.ok(beforePosts >= 1, "baseline blog posts should be seeded");
    assert.ok(beforeTrans >= 3, "baseline blog translations should be seeded");
    assert.ok(beforeFeatured >= 1, "blog_featured should be seeded");

    // Re-running 0016_initial_seeds.sql must be a clean no-op.
    await db.pglite.exec(readFileSync(new URL(seedFile, PG_DIR), "utf8"));
    assert.equal(Number((await db.pool.query<{ n: number }>("SELECT count(*) AS n FROM blog_posts")).rows[0]!.n), beforePosts);
    assert.equal(Number((await db.pool.query<{ n: number }>("SELECT count(*) AS n FROM blog_translations")).rows[0]!.n), beforeTrans);
    assert.equal(Number((await db.pool.query<{ n: number }>("SELECT count(*) AS n FROM blog_featured")).rows[0]!.n), beforeFeatured);

    // Season 0 and system_state watermarks are present.
    const s0 = (await db.pool.query<{ number: number; backfilled_at: Date | null }>("SELECT number, backfilled_at FROM seasons WHERE number = 0")).rows[0];
    assert.equal(s0?.number, 0);
    assert.equal(s0?.backfilled_at, null);
    const keys = (await db.pool.query<{ key: string }>("SELECT key FROM system_state ORDER BY key")).rows.map((r) => r.key);
    assert.deepEqual(keys, ["explore_facets_dirty", "explore_facets_refreshed", "fame_leaderboard_refreshed"]);

    // blog_posts identity sequence is past the max seeded id so a fresh insert succeeds cleanly.
    const inserted = (
      await db.pool.query<{ id: number }>(
        `INSERT INTO blog_posts (slug, title, created_by, updated_by, created_at, updated_at)
         VALUES ('fresh-after-seed', 'Fresh', 'editor', 'editor', now(), now())
         RETURNING id`,
      )
    ).rows[0]!;
    assert.ok(inserted.id > beforePosts);
  } finally {
    await db.close();
  }
});

test("deleted_gizlets cascades only the selected gizlet, blocks late writes with P0001, and ignores misses", async () => {
  const db = await createTestPg();
  try {
    await seedUser(db.pool, "u1");
    await db.pglite.exec(`
      INSERT INTO gizlets (repo, repository_id, owner, name_repo, app_id, name, visibility, created_at, updated_at, checked_at) VALUES
        ('github.com/o/gone', 7, 'o', 'gone', 'dev.o.gone', 'Gone', 'listed', to_timestamp(1), to_timestamp(1), to_timestamp(1)),
        ('github.com/o/kept', 8, 'o', 'kept', 'dev.o.kept', 'Kept', 'listed', to_timestamp(1), to_timestamp(1), to_timestamp(1));
      INSERT INTO releases (repo, tag, version, status, spec_json, published_at, updated_at) VALUES
        ('github.com/o/gone', 'v1', '1.0.0', 'ready', '{}'::jsonb, to_timestamp(1), to_timestamp(1)),
        ('github.com/o/kept', 'v1', '1.0.0', 'ready', '{}'::jsonb, to_timestamp(1), to_timestamp(1));
      INSERT INTO packages (repo, tag, file, target, tier, entry, revision) VALUES
        ('github.com/o/gone', 'v1', 'a.gzl', 'aarch64-unknown-linux-gnu', 'lite', 'bin/a', 1),
        ('github.com/o/kept', 'v1', 'b.gzl', 'aarch64-unknown-linux-gnu', 'lite', 'bin/b', 1);
      INSERT INTO release_assets (repo, tag, revision, name, file) VALUES
        ('github.com/o/gone', 'v1', 1, 'data', 'a.gzla'),
        ('github.com/o/kept', 'v1', 1, 'data', 'b.gzla');
      INSERT INTO likes (repo, user_id, created_at) VALUES
        ('github.com/o/gone', 'u1', to_timestamp(1)),
        ('github.com/o/kept', 'u1', to_timestamp(1));
      INSERT INTO bookmarks (user_id, repo, created_at) VALUES
        ('u1', 'github.com/o/gone', to_timestamp(1)),
        ('u1', 'github.com/o/kept', to_timestamp(1));
      INSERT INTO ratings (repo, user_id, stars, created_at, updated_at) VALUES
        ('github.com/o/gone', 'u1', 5, to_timestamp(1), to_timestamp(1));
      INSERT INTO marks (repo, mark, created_at) VALUES
        ('github.com/o/gone', 'scanned', to_timestamp(1)),
        ('github.com/o/kept', 'scanned', to_timestamp(1));
      INSERT INTO comments (repo, user_id, author_name, body, created_at) VALUES
        ('github.com/o/gone', 'u1', 'U1', 'hi', to_timestamp(1)),
        ('github.com/o/kept', 'u1', 'U1', 'hi', to_timestamp(1));
      INSERT INTO links (id, gizlet, repo, repository_id, user_id, created_at) VALUES
        ('gone-link', 'id:7', 'github.com/o/gone', 7, 'u1', to_timestamp(1)),
        ('kept-link', 'id:8', 'github.com/o/kept', 8, 'u1', to_timestamp(1));
      INSERT INTO repo_upload_state (repo) VALUES ('github.com/o/gone'), ('github.com/o/kept');
      INSERT INTO hosted_builds (repo, build, version, status, toml, source, created_at, expires_at) VALUES
        ('github.com/o/gone', 1, '1.0.0', 'ready', '', 'upload', to_timestamp(1), to_timestamp(2)),
        ('github.com/o/kept', 1, '1.0.0', 'ready', '', 'upload', to_timestamp(1), to_timestamp(2));
      INSERT INTO hosted_blobs (repo, sha256, size, parts, object, created_at) VALUES
        ('github.com/o/gone', 'aa', 1, 1, 'obj', to_timestamp(1)),
        ('github.com/o/kept', 'aa', 1, 1, 'obj', to_timestamp(1));
      INSERT INTO hosted_tags (repo, tag, build, created_at) VALUES
        ('github.com/o/gone', 'v1', 1, to_timestamp(1)),
        ('github.com/o/kept', 'v1', 1, to_timestamp(1));
      INSERT INTO misses (repo, checked_at) VALUES ('github.com/o/gone', to_timestamp(1));
    `);

    await db.pool.query("INSERT INTO deleted_gizlets (repo) VALUES ('github.com/o/gone')");

    // Everything belonging to 'gone' is removed; 'kept' is untouched.
    for (const table of [
      "gizlets",
      "releases",
      "packages",
      "release_assets",
      "likes",
      "bookmarks",
      "marks",
      "comments",
      "links",
      "repo_upload_state",
      "hosted_builds",
      "hosted_blobs",
      "hosted_tags",
    ]) {
      assert.equal(
        Number((await db.pool.query<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE repo = 'github.com/o/gone'`)).rows[0]!.n),
        0,
        `${table} should delete gone`,
      );
      assert.equal(
        Number((await db.pool.query<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE repo = 'github.com/o/kept'`)).rows[0]!.n),
        1,
        `${table} should preserve kept`,
      );
    }
    assert.equal(Number((await db.pool.query<{ n: number }>("SELECT count(*) AS n FROM misses WHERE repo = 'github.com/o/gone'")).rows[0]!.n), 0);

    // Late re-index or interaction on a deleted gizlet raises P0001 (gizlet_deleted).
    await assert.rejects(
      db.pool.query(
        `INSERT INTO gizlets (repo, owner, name_repo, app_id, name, created_at, updated_at, checked_at)
         VALUES ('github.com/o/gone', 'o', 'gone', 'dev.o.gone', 'Gone', now(), now(), now())`,
      ),
      (err) => isGizletDeletedError(err),
    );
    for (const sql of [
      "INSERT INTO likes (repo, user_id, created_at) VALUES ('github.com/o/gone', 'u1', now())",
      "INSERT INTO bookmarks (user_id, repo, created_at) VALUES ('u1', 'github.com/o/gone', now())",
      "INSERT INTO ratings (repo, user_id, stars, created_at, updated_at) VALUES ('github.com/o/gone', 'u1', 5, now(), now())",
      "INSERT INTO marks (repo, mark, created_at) VALUES ('github.com/o/gone', 'scanned', now())",
      "INSERT INTO comments (repo, user_id, author_name, body, created_at) VALUES ('github.com/o/gone', 'u1', 'U1', 'late', now())",
    ]) {
      await assert.rejects(db.pool.query(sql), (err) => isGizletDeletedError(err));
    }

    // Late miss insert on a deleted gizlet is silently ignored (RETURN NULL trigger).
    await db.pool.query("INSERT INTO misses (repo, checked_at) VALUES ('github.com/o/gone', now())");
    assert.equal(Number((await db.pool.query<{ n: number }>("SELECT count(*) AS n FROM misses WHERE repo = 'github.com/o/gone'")).rows[0]!.n), 0);
  } finally {
    await db.close();
  }
});

test("gizlets/releases/packages triggers maintain discovery projections, install_matrix, and search_text", async () => {
  const db = await createTestPg();
  try {
    const repo = "github.com/o/proj";
    await db.pool.query(
      `INSERT INTO gizlets (repo, owner, name_repo, app_id, name, names, description, descriptions, tags, visibility, publish, latest_tag, stable_tag, created_at, updated_at, checked_at)
       VALUES ($1, 'o', 'proj', 'dev.o.proj', 'Rocket', '{"zh-CN":"火箭"}'::jsonb, 'Fast', '{"ja":"速い"}'::jsonb, ARRAY['arcade']::text[], 'listed', true, 'v1', 'v1', now(), now(), now())`,
      [repo],
    );
    // Before any ready release exists, discovery flags are false and search_text strips JSON locale keys.
    const before = (await db.pool.query<{ discover_web: boolean; discover_store: boolean; search_text: string; install_matrix: string[] }>(
      "SELECT discover_web, discover_store, search_text, install_matrix FROM gizlets WHERE repo = $1",
      [repo],
    )).rows[0]!;
    assert.equal(before.discover_web, false);
    assert.equal(before.discover_store, false);
    assert.deepEqual(before.install_matrix, []);
    assert.ok(before.search_text.includes("火箭"));
    assert.ok(before.search_text.includes("速い"));
    assert.equal(before.search_text.includes("zh-cn"), false);

    // Adding a ready release flips discover_web / discover_store on automatically via trigger.
    await db.pool.query(
      `INSERT INTO releases (repo, tag, version, status, warnings, spec_json, published_at, updated_at)
       VALUES ($1, 'v1', '1.0.0', 'ready', '[]'::jsonb, '{}'::jsonb, now(), now())`,
      [repo],
    );
    const afterRel = (await db.pool.query<{ discover_web: boolean; discover_web_stable: boolean; discover_store: boolean; discover_store_dev: boolean }>(
      "SELECT discover_web, discover_web_stable, discover_store, discover_store_dev FROM gizlets WHERE repo = $1",
      [repo],
    )).rows[0]!;
    assert.deepEqual(afterRel, { discover_web: true, discover_web_stable: true, discover_store: true, discover_store_dev: true });

    // Adding a split=1 package updates install_matrix automatically via packages_sync_discovery trigger.
    await db.pool.query(
      `INSERT INTO packages (repo, tag, file, target, tier, entry, revision, split)
       VALUES ($1, 'v1', 'a.gzl', 'aarch64-unknown-linux-gnu', 'lite', 'bin/a', 1, 1)`,
      [repo],
    );
    const afterPkg = (await db.pool.query<{ install_matrix: string[] }>("SELECT install_matrix FROM gizlets WHERE repo = $1", [repo])).rows[0]!;
    assert.ok(afterPkg.install_matrix.includes("s:aarch64-unknown-linux-gnu:lite:1"));
    assert.ok(afterPkg.install_matrix.includes("s:*:lite:1"));
    assert.ok(afterPkg.install_matrix.includes("l:aarch64-unknown-linux-gnu:lite:1"));
    assert.ok(afterPkg.install_matrix.includes("d:aarch64-unknown-linux-gnu:lite:1"));

    // Warnings hide published (non-listed) gizlets from discover_web, while listed gizlets stay discoverable.
    await db.pool.query("UPDATE releases SET warnings = '[\"missing icon\"]'::jsonb WHERE repo = $1 AND tag = 'v1'", [repo]);
    assert.equal((await db.pool.query<{ discover_web: boolean }>("SELECT discover_web FROM gizlets WHERE repo = $1", [repo])).rows[0]!.discover_web, true);
    await db.pool.query("UPDATE gizlets SET visibility = 'published' WHERE repo = $1", [repo]);
    assert.equal((await db.pool.query<{ discover_web: boolean; discover_store: boolean }>("SELECT discover_web, discover_store FROM gizlets WHERE repo = $1", [repo])).rows[0]!.discover_web, false);

    // Changing kind to 'runtime' hides from all discovery flags.
    await db.pool.query("UPDATE releases SET warnings = '[]'::jsonb WHERE repo = $1 AND tag = 'v1'", [repo]);
    await db.pool.query("UPDATE gizlets SET visibility = 'listed', kind = 'runtime' WHERE repo = $1", [repo]);
    const rt = (await db.pool.query<{ discover_web: boolean; discover_store: boolean; discover_store_dev: boolean }>(
      "SELECT discover_web, discover_store, discover_store_dev FROM gizlets WHERE repo = $1",
      [repo],
    )).rows[0]!;
    assert.deepEqual(rt, { discover_web: false, discover_store: false, discover_store_dev: false });
  } finally {
    await db.close();
  }
});

test("blog_posts format check, translation cleanup trigger, and blog_helpful cascades work cleanly", async () => {
  const db = await createTestPg();
  try {
    await seedUser(db.pool, "u1");
    await assert.rejects(
      db.pool.query(
        `INSERT INTO blog_posts (slug, title, format, created_by, updated_by, created_at, updated_at)
         VALUES ('bad-fmt', 'Bad', 'rst', 'u1', 'u1', now(), now())`,
      ),
    );
    const { rows: [{ id }] } = await db.pool.query<{ id: number }>(
      `INSERT INTO blog_posts (slug, title, translation_key, published_slug, published_translation_key, format, published_format, created_by, updated_by, created_at, updated_at)
       VALUES ('fmt-ok', 'OK', 'k1', 'fmt-ok', 'k1', 'html', 'html', 'u1', 'u1', now(), now())
       RETURNING id`,
    );
    await db.pool.query(
      `INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body) VALUES
       ($1, 'k1', 'ja', 'T1', '', 'B1'),
       ($1, 'k2', 'ja', 'T2', '', 'B2')`,
      [id],
    );
    // Moving draft to k2 keeps both k1 (published) and k2 (draft).
    await db.pool.query("UPDATE blog_posts SET translation_key = 'k2' WHERE id = $1", [id]);
    assert.equal(Number((await db.pool.query<{ n: number }>("SELECT count(*) AS n FROM blog_translations WHERE post_id = $1", [id])).rows[0]!.n), 2);
    // Publishing k2 triggers blog_drop_old_translations to delete superseded k1.
    await db.pool.query("UPDATE blog_posts SET published_translation_key = 'k2' WHERE id = $1", [id]);
    const remainingKeys = (await db.pool.query<{ translation_key: string }>("SELECT translation_key FROM blog_translations WHERE post_id = $1", [id])).rows.map((r) => r.translation_key);
    assert.deepEqual(remainingKeys, ["k2"]);

    // blog_helpful enforces PK (post_id, user_id) and cascades when post is deleted.
    await db.pool.query("INSERT INTO blog_helpful (post_id, user_id, created_at) VALUES ($1, 'u1', now())", [id]);
    await assert.rejects(db.pool.query("INSERT INTO blog_helpful (post_id, user_id, created_at) VALUES ($1, 'u1', now())", [id]));
    await db.pool.query("DELETE FROM blog_posts WHERE id = $1", [id]);
    assert.equal(Number((await db.pool.query<{ n: number }>("SELECT count(*) AS n FROM blog_helpful WHERE post_id = $1", [id])).rows[0]!.n), 0);
  } finally {
    await db.close();
  }
});

test("Postgres canonical classification SQL functions agree with storedClassification and genreCondition", async () => {
  const db = await createTestPg();
  try {
    const rows = [
      ["github.com/o/emu", "dev.o.emu", "app", "app", ["utility", "retroarch"], "1.0.0"],
      ["github.com/gizlet/browser", "io.gizlet.browser", "app", "app", ["web", "utilities", "gamepad"], "0.1.2"],
      ["github.com/o/learn", "dev.o.learn", "app", "learning", ["utility"], "1.0.0"],
      ["github.com/o/svc", "dev.o.svc", "service", "app", ["server"], "1.0.0"],
    ] as const;
    for (const [repo, appId, kind, category, tags, version] of rows) {
      await db.pool.query(
        `INSERT INTO gizlets (repo, owner, name_repo, app_id, name, kind, category, tags, version, created_at, updated_at, checked_at)
         VALUES ($1, 'o', 'n', $2, 'N', $3, $4, $5::text[], $6, now(), now(), now())`,
        [repo, appId, kind, category, [...tags], version],
      );
      const expected = storedClassification({ id: appId, kind, category, tags: [...tags], version }, repo);
      const sqlRow = (
        await db.pool.query<{ cat: string; ctags: string[] }>(
          `SELECT gizlet_canonical_category(kind, category, tags) AS cat,
                  gizlet_canonical_tags(repo, app_id, version, kind, category, tags) AS ctags
             FROM gizlets WHERE repo = $1`,
          [repo],
        )
      ).rows[0]!;
      assert.equal(sqlRow.cat, expected.category, repo);
      assert.deepEqual([...sqlRow.ctags].sort(), [...expected.tags].sort(), repo);
    }

    const { params, bind } = sqlBinder();
    const emuWhere = genreCondition(findGenre("emulator")!, bind);
    const matched = (await db.pool.query<{ repo: string }>(`SELECT repo FROM gizlets WHERE ${emuWhere}`, params)).rows.map((r) => r.repo);
    assert.deepEqual(matched, ["github.com/o/emu"]);
  } finally {
    await db.close();
  }
});

test("schema check constraints, Schema 5 defaults, and cross-domain user FK cascades hold", async () => {
  const db = await createTestPg();
  try {
    await seedUser(db.pool, "u-del");
    await db.pool.query(
      `INSERT INTO gizlets (repo, owner, name_repo, app_id, name, created_at, updated_at, checked_at)
       VALUES ('github.com/o/app', 'o', 'app', 'dev.o.app', 'App', now(), now(), now())`,
    );
    await db.pool.query(
      `INSERT INTO releases (repo, tag, version, status, spec_json, published_at, updated_at)
       VALUES ('github.com/o/app', 'v1', '1.0.0', 'ready', '{}'::jsonb, now(), now())`,
    );
    // Schema 5 defaults on release_assets and packages.
    await db.pool.query(
      "INSERT INTO packages (repo, tag, file, target, tier, entry, revision) VALUES ('github.com/o/app', 'v1', 'a.gzl', 'aarch64-unknown-linux-gnu', 'lite', 'bin/a', 1)",
    );
    await db.pool.query(
      "INSERT INTO release_assets (repo, tag, revision, name, file) VALUES ('github.com/o/app', 'v1', 1, 'audio', 'a.gzla')",
    );
    const pkg = (await db.pool.query<{ assets_json: unknown; split: number }>("SELECT assets_json, split FROM packages WHERE repo = 'github.com/o/app'")).rows[0]!;
    assert.deepEqual(pkg, { assets_json: [], split: 0 });
    const asset = (await db.pool.query<{ kind: string; download: boolean; required: boolean; mount: string }>(
      "SELECT kind, download, required, mount FROM release_assets WHERE repo = 'github.com/o/app'",
    )).rows[0]!;
    assert.deepEqual(asset, { kind: "dir", download: true, required: true, mount: "" });

    // Check constraints on ratings, download_counters, and handheld_ports.
    await assert.rejects(db.pool.query("INSERT INTO ratings (repo, user_id, stars, created_at, updated_at) VALUES ('github.com/o/app', 'u-del', 6, now(), now())"));
    await assert.rejects(db.pool.query("INSERT INTO download_counters (repo, shard, delta) VALUES ('github.com/o/app', 16, 1)"));
    await assert.rejects(db.pool.query("INSERT INTO handheld_ports (handheld, progress, estimated_release_date) VALUES ('r36s', 'voting', '2027-01')"));
    await db.pool.query("INSERT INTO handheld_ports (handheld, progress, estimated_release_date) VALUES ('r36s', 'developing', '2027-01')");

    // Deleting a user cascades owned tables and sets NULL on history/ownership tables.
    await db.pglite.exec(`
      INSERT INTO likes (repo, user_id, created_at) VALUES ('github.com/o/app', 'u-del', now());
      INSERT INTO bookmarks (user_id, repo, created_at) VALUES ('u-del', 'github.com/o/app', now());
      INSERT INTO wants (handheld, user_id, created_at) VALUES ('r36s', 'u-del', now());
      INSERT INTO input_mappings (user_id, mapping, updated_at) VALUES ('u-del', '{}'::jsonb, now());
      INSERT INTO user_social_links (user_id, platform, handle, url) VALUES ('u-del', 'bilibili', 'UP', '');
      INSERT INTO user_social_links (user_id, platform, handle, url) VALUES ('u-del', 'qq', '123456789', 'https://wpa.qq.com/msgrd?v=3&uin=123456789&site=qq&menu=yes');
      INSERT INTO comments (repo, user_id, author_name, body, created_at) VALUES ('github.com/o/app', 'u-del', 'U', 'hi', now());
      INSERT INTO hosted_gizlets (repo, owner_user_id, owner, slug, app_id, name, repository_id, version, created_at)
        VALUES ('gizlet.io/u-del/app', 'u-del', 'u-del', 'app', 'io.gizlet.app', 'App', 900001, '1.0.0', now());
    `);
    // CHECK constraints on user_social_links reject unknown platform, http:// URL, and empty handle.
    await assert.rejects(db.pool.query("INSERT INTO user_social_links (user_id, platform, handle, url) VALUES ('u-del', 'myspace', 'u', 'https://myspace.com/u')"));
    await assert.rejects(db.pool.query("INSERT INTO user_social_links (user_id, platform, handle, url) VALUES ('u-del', 'x', 'u', 'http://x.com/u')"));
    await assert.rejects(db.pool.query("INSERT INTO user_social_links (user_id, platform, handle, url) VALUES ('u-del', 'x', '', 'https://x.com/u')"));

    await db.pool.query(`DELETE FROM "user" WHERE id = 'u-del'`);
    for (const table of ["likes", "bookmarks", "wants", "input_mappings", "user_social_links"]) {
      assert.equal(Number((await db.pool.query<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE user_id = 'u-del'`)).rows[0]!.n), 0, table);
    }
    assert.equal((await db.pool.query<{ user_id: string | null }>("SELECT user_id FROM comments WHERE repo = 'github.com/o/app'")).rows[0]!.user_id, null);
    assert.equal((await db.pool.query<{ owner_user_id: string | null }>("SELECT owner_user_id FROM hosted_gizlets WHERE repo = 'gizlet.io/u-del/app'")).rows[0]!.owner_user_id, null);
  } finally {
    await db.close();
  }
});
