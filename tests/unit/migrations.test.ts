// The D1 migrations, applied in order to an in-memory SQLite: what each one does to rows that exist.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { publishedPost } from "../../src/blog.ts";
import { renderBlogPost } from "../../src/markdown.ts";
import { genreCondition } from "../../src/catalog-filters.ts";
import { findGenre } from "../../src/categories.ts";
import { parseGizletToml, sameSpec, storedSpec } from "../../src/schema.ts";

const DIR = new URL("../../migrations/d1/", import.meta.url);
const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();

/** A database with the migrations before `name` applied. */
function before(name: string): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const f of files.filter((f) => f < name)) db.exec(readFileSync(new URL(f, DIR), "utf8"));
  return db;
}

const apply = (db: DatabaseSync, name: string) => db.exec(readFileSync(new URL(name, DIR), "utf8"));

test("0054 retires derived cleanup hints and leaves pending Fame work intact", () => {
  const migration = "0054_retire_cleanup_hints.sql";
  const db = before(migration);
  db.exec(`UPDATE cleanup_hints SET due_at=123;
    INSERT INTO fame_pending(kind,target,created_at) VALUES ('gizlet','test',1)`);
  apply(db, migration);
  assert.equal(db.prepare("SELECT 1 FROM sqlite_master WHERE name='cleanup_hints'").get(), undefined);
  assert.ok(db.prepare("SELECT 1 FROM fame_pending WHERE kind='gizlet' AND target='test'").get());
  db.close();
});

/**
 * `db` as src/blog.ts reads it: with the columns its queries name that later migrations add, so a
 * migration's posts can be read as the site reads them.
 */
function reader(db: DatabaseSync) {
  const has = (column: string) => db.prepare("SELECT 1 FROM pragma_table_info('blog_posts') WHERE name = ?").get(column);
  if (!has("published_format")) apply(db, "0043_blog_format.sql");
  if (!has("helpful_count")) apply(db, "0057_blog_helpful.sql");
  return { DB: { prepare: (sql: string) => ({ bind: (...values: string[]) => ({ first: async () => db.prepare(sql).get(...values) ?? null }) }) } } as never;
}

test("the desktop guide replaces the published shell tutorial in every language and keeps an editor's draft", async () => {
  const migration = "0028_desktop_card_guide.sql";
  const db = before(migration);
  const slug = "flash-gizlet-os-r36s";
  try {
    db.prepare("UPDATE blog_posts SET body = 'Unpublished draft' WHERE slug = ?").run(slug);
    apply(db, migration);
    const env = reader(db);
    for (const locale of ["en", "zh-CN", "zh-TW", "ja"] as const) {
      const guide = await publishedPost(env as never, slug, locale);
      const os = await publishedPost(env as never, "gizlet-os", locale);
      assert.equal(guide?.locale, locale);
      assert.match(guide.body, /\/install#desktop/);
      assert.match(guide.body, /TF1/);
      assert.doesNotMatch(guide.body, /PowerShell|brew install|curl|jq --version/);
      assert.equal(os?.locale, locale);
      assert.match(os.body, /\/install#desktop/);
      assert.doesNotMatch(os.body, /\/install\/r36s#flash/);
    }
    assert.equal(db.prepare("SELECT body FROM blog_posts WHERE slug = ?").get(slug)?.body, "Unpublished draft");
  } finally {
    db.close();
  }
});

test("the Fame guide is published in every site language and can be seeded again safely", async () => {
  const migration = "0026_fame_guide.sql";
  const db = before(migration);
  try {
    apply(db, migration);
    apply(db, migration);
    assert.equal(db.prepare("SELECT count(*) AS total FROM blog_posts WHERE slug = 'earn-fame'").get()!.total, 1);
    assert.equal(db.prepare("SELECT count(*) AS total FROM blog_translations WHERE post_id = (SELECT id FROM blog_posts WHERE slug = 'earn-fame')").get()!.total, 3);
    const env = reader(db);
    for (const locale of ["en", "zh-CN", "zh-TW", "ja"] as const) {
      const article = await publishedPost(env as never, "earn-fame", locale);
      assert.ok(article);
      assert.equal(article.locale, locale);
      assert.match(article.body, /195/);
      assert.match(article.body, /\/account#security/);
      assert.match(article.body, /\*\*0/);
      assert.equal(article.published_at, article.revised_at);
    }
  } finally {
    db.close();
  }
});

test("the Fame guide migration leaves an existing draft or publication untouched", () => {
  for (const published of [false, true]) {
    const migration = "0026_fame_guide.sql";
    const db = before(migration);
    try {
      db.prepare("INSERT INTO blog_posts (slug, title, body, published_slug, created_by, updated_by, created_at, updated_at) VALUES (?, 'Existing title', 'Existing body', ?, 'editor', 'editor', 1, 1)")
        .run(published ? "new-draft-slug" : "earn-fame", published ? "earn-fame" : null);
      apply(db, migration);
      const posts = db.prepare("SELECT title, body, published_slug, created_by FROM blog_posts WHERE slug = 'earn-fame' OR published_slug = 'earn-fame'").all();
      assert.equal(posts.length, 1);
      assert.deepEqual({ ...posts[0] }, { title: "Existing title", body: "Existing body", published_slug: published ? "earn-fame" : null, created_by: "editor" });
      assert.equal(db.prepare("SELECT count(*) AS total FROM blog_translations WHERE post_id IN (SELECT id FROM blog_posts WHERE slug = 'earn-fame' OR published_slug = 'earn-fame')").get()!.total, 0);
    } finally {
      db.close();
    }
  }
});

test("every post moves into one of the blog's four sections, by its address first and then by its old category, and off a section's address", () => {
  const migration = "0034_blog_sections.sql";
  const db = before(migration);
  try {
    const add = db.prepare(`INSERT INTO blog_posts (slug, title, body, category, published_slug, published_title, published_body, published_category, created_by, updated_by, created_at, updated_at)
      VALUES (?, 't', 'b', ?, ?, 't', 'b', ?, 'editor', 'editor', 1, 1)`);
    // The two posts made in the editor on gizlet.io, published; and drafts named only by their old category.
    add.run("skill-for-agents", "Guides", "skill-for-agents", "Guides");
    add.run("your-first-gizlet-in-one-sentence", "Guides", "your-first-gizlet-in-one-sentence", "Guides");
    add.run("dev-notes", "开发", null, null);
    add.run("howto", "Guides", null, null);
    add.run("launch", "Hardware", null, null);
    // Published under an old address: the published copy goes by that one.
    add.run("renamed-draft", "Field notes", "gizlet-os-old", "Field notes");
    // At a section's address, drafted and published: both move aside, keeping the post's own.
    add.run("users", "Guides", "users", "Guides");
    add.run("agents", "Hardware", null, null);
    apply(db, migration);
    const moved = db.prepare("SELECT id, slug, published_slug FROM blog_posts WHERE slug LIKE 'users-%' OR slug LIKE 'agents-%' ORDER BY slug").all();
    assert.deepEqual(moved.map((r) => [r.slug, r.published_slug]), [[`agents-${moved[0]!.id}`, null], [`users-${moved[1]!.id}`, `users-${moved[1]!.id}`]]);
    db.exec("DELETE FROM blog_posts WHERE slug LIKE 'users-%' OR slug LIKE 'agents-%'");
    const rows = Object.fromEntries(db.prepare("SELECT slug, category, published_category FROM blog_posts").all().map((r) => [r.slug, [r.category, r.published_category]]));
    assert.deepEqual(rows, {
      "flash-gizlet-os-r36s": ["users", "users"],
      "gizlet-os": ["users", "users"],
      "publish-a-playable-gizlet": ["developers", "developers"],
      "earn-fame": ["developers", "developers"],
      "skill-for-agents": ["agents", "agents"],
      "your-first-gizlet-in-one-sentence": ["developers", "developers"],
      "dev-notes": ["developers", null],
      howto: ["users", null],
      launch: ["news", null],
      "renamed-draft": ["news", "news"],
    });
  } finally {
    db.close();
  }
});

test("a post at a section's address moves to one no other post has, drafted or published", () => {
  const migration = "0034_blog_sections.sql";
  const db = before(migration);
  try {
    const add = db.prepare(`INSERT INTO blog_posts (id, slug, title, body, published_slug, published_title, published_body, created_by, updated_by, created_at, updated_at)
      VALUES (?, ?, 't', 'b', ?, 't', 'b', 'editor', 'editor', 1, 1)`);
    add.run(50, "news", "news");
    // <name>-<id> is another post's draft, and <name>-<id>-1 another's published address.
    add.run(51, "news-50", null);
    add.run(52, "other", "news-50-1");
    // Published at a section's address, drafted at another.
    add.run(61, "users-renamed", "users");
    apply(db, migration);
    const rows = Object.fromEntries(db.prepare("SELECT id, slug, published_slug FROM blog_posts WHERE id IN (50, 51, 52, 61)").all().map((r) => [r.id, [r.slug, r.published_slug]]));
    assert.deepEqual(rows, { 50: ["news-50-2", "news-50-2"], 51: ["news-50", null], 52: ["other", "news-50-1"], 61: ["users-renamed", "users-61"] });
  } finally {
    db.close();
  }
});

test("a deletion removes only the selected Store entry and prevents a late index from restoring it", () => {
  const migration = "0021_deleted_gizlets.sql";
  const db = before(migration);
  const add = db.prepare("INSERT INTO gizlets (repo, repository_id, owner, name_repo, app_id, name, created_at, updated_at, checked_at) VALUES (?, ?, 'owner', 'app', 'app', 'App', 0, 0, 0)");
  for (const [repo, id] of [["first", 123], ["second", 456]] as const) {
    add.run(repo, id);
    db.prepare("INSERT INTO likes VALUES (?, 'user', 0)").run(repo);
    db.prepare("INSERT INTO links VALUES (?, ?, ?, ?, 'user', NULL, 0)").run(repo, `id:${id}`, repo, id);
  }
  db.exec("INSERT INTO infected VALUES ('hash', 'first', 'v1', 'infected', 0)");
  apply(db, migration);
  db.exec("INSERT INTO deleted_gizlets (repo) VALUES ('first')");
  for (const table of ["gizlets", "likes", "links"]) {
    assert.deepEqual(db.prepare(`SELECT repo FROM ${table}`).all().map((row) => row.repo), ["second"]);
  }
  assert.equal(db.prepare("SELECT sha256 FROM infected").get()?.sha256, "hash");
  assert.throws(() => add.run("first", 123), /deleted gizlet/);
  for (const sql of [
    "INSERT INTO likes VALUES ('first', 'user', 1)",
    "INSERT INTO ratings VALUES ('first', 'user', 5, 1, 1)",
    "INSERT INTO marks VALUES ('first', 'awesome', NULL, 1)",
    "INSERT INTO comments (repo, user_id, author_name, body, created_at) VALUES ('first', 'user', 'User', 'Hello', 1)",
  ]) assert.throws(() => db.exec(sql), /gizlet_deleted/);
  db.exec("INSERT OR REPLACE INTO misses VALUES ('first', 1)");
  assert.equal(db.prepare("SELECT repo FROM misses WHERE repo = 'first'").get(), undefined);
  db.close();
});

test("unmodified upstream releases stay discoverable and do not need re-indexing across both backfills", () => {
  const db = before("0019_learning_tag.sql");
  const add = db.prepare(`INSERT INTO gizlets (repo, owner, name_repo, app_id, name, kind, version, category, tags, created_at, updated_at, checked_at)
    VALUES (?, 'owner', 'name', ?, 'Name', 'app', '0.1.3', ?, ?, 1, 2, 3)`);
  const release = db.prepare("INSERT INTO releases (repo, tag, version, status, spec_json, published_at, updated_at) VALUES (?, 'v0.1.3', '0.1.3', 'ready', ?, 1, 2)");
  const sources = [
    ["github.com/owner/reader", "dev.reader", "learning", "subcategories", []],
    ["github.com/owner/lessons", "dev.lessons", "learning", "tags", ["emulation", "reading"]],
    ["github.com/owner/emulator", "dev.emulator", "app", "subcategories", ["emulator", "utility"]],
    ["github.com/owner/retro", "dev.retro", "app", "tags", ["education", "libretro"]],
    ["github.com/gizlet/browser", "io.gizlet.browser", "app", "subcategories", ["utility"]],
  ] as const;
  const fresh = sources.map(([repo, id, category, field, tags]) => {
    const upstream = `id = "${id}"\nname = "Name"\nversion = "0.1.3"\ncategory = "${category}"\n${field} = ${JSON.stringify(tags)}
[[packages]]\ntarget = "aarch64-unknown-linux-gnu"\ntier = "lite"\nentry = "bin/app"`;
    const parsed = parseGizletToml(upstream, repo);
    add.run(repo, id, category, JSON.stringify(tags));
    release.run(repo, JSON.stringify({ ...parsed, category, tags }));
    return { repo, parsed };
  });
  const verify = () => {
    for (const { repo, parsed } of fresh) {
      const { spec_json } = db.prepare("SELECT spec_json FROM releases WHERE repo = ?").get(repo)!;
      assert.ok(sameSpec(String(spec_json), parsed, repo), repo);
      assert.deepEqual(storedSpec(String(spec_json), repo), parsed, repo);
    }
    for (const tag of ["learning", "emulator", "productivity", "utility"]) {
      const params: string[] = [];
      const where = genreCondition(findGenre(tag)!, (value) => { params.push(String(value)); return "?"; });
      const found = db.prepare(`SELECT repo FROM gizlets WHERE ${where} ORDER BY repo`).all(...params);
      assert.deepEqual(found.map((row) => row.repo), fresh.filter(({ parsed }) => parsed.tags.includes(tag)).map(({ repo }) => repo).sort(), tag);
    }
  };
  verify();
  apply(db, "0019_learning_tag.sql");
  apply(db, "0020_emulators_and_browser.sql");
  verify();
  db.close();
});

test("0020 moves emulator listings and corrects only the released Gizlet Browser metadata", () => {
  const migration = "0020_emulators_and_browser.sql";
  const db = before(migration);
  const add = db.prepare(`INSERT INTO gizlets (repo, owner, name_repo, app_id, name, kind, category, tags, version, created_at, updated_at, checked_at)
    VALUES (?, 'owner', 'name', ?, 'Name', ?, ?, ?, ?, 1, 2, 3)`);
  const release = db.prepare("INSERT INTO releases (repo, tag, version, status, spec_json, published_at, updated_at) VALUES (?, ?, ?, 'ready', ?, 1, 2)");
  const browser = "github.com/gizlet/browser";
  const rows = [
    ["emulation-center", "emulation-center", "app", "app", ["emulator", "utility"], "1", "game", ["emulator"]],
    ["retroarch", "retroarch", "app", "app", ["retro", "libretro"], "1", "game", ["emulator"]],
    ["a-service", "a-service", "service", "app", ["network"], "1", "app", ["network"]],
    ["a-game", "a-game", "app", "game", ["puzzle", "emulator"], "1", "game", ["puzzle", "emulator"]],
    [browser, "io.gizlet.browser", "app", "app", ["utility"], "0.1.3", "app", ["productivity", "learning"]],
    ["github.com/other/browser", "io.gizlet.browser", "app", "app", ["utility"], "0.1.3", "app", ["utility"]],
  ] as const;
  for (const [repo, id, kind, category, tags, version] of rows) {
    add.run(repo, id, kind, category, JSON.stringify(tags), version);
    release.run(repo, `v${version}`, version, JSON.stringify({ id, kind, category, tags, version, publish: false }));
  }
  release.run(browser, "v0.1.1", "0.1.1", JSON.stringify({ id: "io.gizlet.browser", category: "app", tags: [] }));
  release.run(browser, "v0.2.0", "0.2.0", JSON.stringify({ id: "io.gizlet.browser", category: "app", tags: ["utility"] }));
  for (let pass = 0; pass < 2; pass++) {
    apply(db, migration);
    for (const [repo, , , , , version, category, tags] of rows) {
      const listing = db.prepare("SELECT category, tags FROM gizlets WHERE repo = ?").get(repo)!;
      const snapshot = JSON.parse(String(db.prepare("SELECT spec_json FROM releases WHERE repo = ? AND tag = ?").get(repo, `v${version}`)!.spec_json));
      assert.deepEqual([listing.category, JSON.parse(String(listing.tags))], [category, tags], repo);
      assert.deepEqual([snapshot.category, snapshot.tags, snapshot.publish], [category, tags, false], repo);
    }
    const releaseTags = (tag: string) => JSON.parse(String(db.prepare("SELECT spec_json FROM releases WHERE repo = ? AND tag = ?").get(browser, tag)!.spec_json)).tags;
    assert.deepEqual(releaseTags("v0.1.1"), ["productivity", "learning"]);
    assert.deepEqual(releaseTags("v0.2.0"), ["utility"]);
  }
  db.close();
});

test("0019 migrates current and historical learning classifications exactly once", () => {
  const migration = "0019_learning_tag.sql";
  const db = before(migration);
  const add = db.prepare("INSERT INTO gizlets (repo, owner, name_repo, app_id, name, kind, category, tags, created_at, updated_at, checked_at) VALUES (?, 'o', ?, ?, ?, ?, ?, ?, 11, 12, 13)");
  const release = db.prepare("INSERT INTO releases (repo, tag, version, status, spec_json, published_at, updated_at) VALUES (?, ?, '1', 'ready', ?, 14, 15)");
  for (const [repo, kind, category, tags] of [
    ["library", "app", "learning", ["reading", "education", "learning"]],
    ["vocabulary", "app", "app", ["education", "media"]],
    ["puzzle", "app", "learning", []],
    ["game", "app", "game", ["puzzle"]],
    ["service", "service", "app", ["network"]],
  ] as const) {
    add.run(repo, repo, repo, repo, kind, category, JSON.stringify(tags));
    release.run(repo, "v1", JSON.stringify({ kind, category, tags, color: "#123456" }));
  }
  release.run("library", "v0", JSON.stringify({ category: "learning", color: "#123456" }));
  const snapshot = () => [
    db.prepare("SELECT * FROM gizlets ORDER BY repo").all(),
    db.prepare("SELECT * FROM releases ORDER BY repo, tag").all(),
  ];
  apply(db, migration);
  const expected: Record<string, string[]> = { library: ["reading", "learning"], vocabulary: ["media", "learning"], puzzle: ["learning"], game: ["puzzle"], service: ["network"] };
  for (const row of db.prepare("SELECT repo, category, tags, updated_at FROM gizlets").all()) {
    assert.equal(row.category, row.repo === "game" ? "game" : "app");
    assert.deepEqual(JSON.parse(String(row.tags)), expected[String(row.repo)]);
    assert.equal(row.updated_at, 12);
  }
  for (const row of db.prepare("SELECT repo, tag, spec_json, status, revision FROM releases").all()) {
    const spec = JSON.parse(String(row.spec_json));
    assert.equal(spec.category, row.repo === "game" ? "game" : "app");
    assert.deepEqual(spec.tags, row.tag === "v0" ? ["learning"] : expected[String(row.repo)]);
    assert.equal(spec.color, "#123456");
    assert.equal(row.status, "ready");
    assert.equal(row.revision, 1);
  }
  const once = snapshot();
  apply(db, migration);
  assert.deepEqual(snapshot(), once);
  db.close();
});

test("0017_blog_languages keeps legacy published slugs, dates and original copy separate from drafts", async () => {
  const db = before("0017_blog_languages.sql");
  db.exec(`INSERT INTO blog_posts (slug, title, created_by, updated_by, created_at, updated_at)
    VALUES ('next-address', '私有草稿', 'editor', 'editor', 1, 3), ('never-live', 'Draft', 'editor', 'editor', 1, 1);
    UPDATE blog_posts SET published_slug = 'old-address', published_title = '原文', published_summary = '摘要',
    published_body = '正文', published_at = 2, revised_at = 2, revision = 3 WHERE slug = 'next-address'`);
  apply(db, "0017_blog_languages.sql");
  const env = reader(db);
  const post = await publishedPost(env, "old-address", "ja");
  assert.deepEqual({ ...post }, {
    slug: "old-address", title: "原文", summary: "摘要", body: "正文", published_at: 2, revised_at: 2,
    category: "uncategorized", tags: "[]", locale: "en", format: "markdown", helpful_count: 0,
  });
  assert.equal(await publishedPost(env, "next-address", "en"), null);
  assert.equal(await publishedPost(env, "never-live", "en"), null);
  assert.deepEqual({ ...db.prepare("SELECT title, revision, category FROM blog_posts WHERE slug = 'next-address'").get() },
    { title: "私有草稿", revision: 3, category: "uncategorized" });
  db.close();
});

test("0014_community keeps unpublished gizlets unpublished and makes votes likes", () => {
  const db = before("0014_community.sql");
  const add = db.prepare(
    "INSERT INTO gizlets (repo, owner, name_repo, app_id, name, visibility, visibility_locked, created_at, updated_at, checked_at) VALUES (?, 'o', ?, ?, ?, ?, ?, 0, 0, 0)",
  );
  for (const [name, visibility, locked] of [["waiting", "unlisted", 0], ["taken", "unlisted", 1], ["picked", "listed", 1], ["bad", "blocked", 1]] as const) {
    add.run(`github.com/o/${name}`, name, `dev.o.${name}`, name, visibility, locked);
  }
  db.prepare("INSERT INTO gizlet_votes (repo, user_id) VALUES (?, ?)").run("github.com/o/waiting", "u1");
  db.prepare("INSERT INTO gizlet_votes (repo, user_id) VALUES (?, ?)").run("github.com/o/waiting", "u2");

  apply(db, "0014_community.sql");

  const states = Object.fromEntries(db.prepare("SELECT name, visibility FROM gizlets").all().map((r) => [r.name, r.visibility]));
  assert.deepEqual(states, { waiting: "published", taken: "unpublished", picked: "listed", bad: "blocked" });
  assert.equal(db.prepare("SELECT like_count AS n FROM gizlets WHERE name = 'waiting'").get()!.n, 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM likes WHERE created_at > 0").get()!.n, 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'gizlet_votes'").get()!.n, 0);
});

test("0029_fame_seasons starts season 0 and keeps the downloads counted before as each gizlet's flame", () => {
  const migration = "0029_fame_seasons.sql";
  const db = before(migration);
  db.prepare("INSERT INTO gizlets (repo, owner, name_repo, app_id, name, downloads, created_at, updated_at, checked_at) VALUES ('github.com/o/a', 'o', 'a', 'a', 'a', 42, 0, 0, 0)").run();
  const started = Date.now();
  apply(db, migration);
  const s0 = db.prepare("SELECT * FROM seasons").all();
  assert.equal(s0.length, 1);
  assert.equal(s0[0]!.number, 0);
  assert.equal(s0[0]!.ends_at, null);
  assert.equal(s0[0]!.tiers, "[0,100,300,800,2000,5000,10000]");
  assert.ok(Math.abs(Number(s0[0]!.started_at) - started) < 5000);
  assert.deepEqual({ ...db.prepare("SELECT downloads, fame_base, flame FROM gizlets").get() }, { downloads: 42, fame_base: 42, flame: 42 });
});

test("0032_zhizi_os names Gizlet OS 质子 OS in the Chinese posts only, keeping editors' drafts and tags", async () => {
  const migration = "0032_zhizi_os.sql";
  const db = before(migration);
  try {
    const revision = (slug: string) => db.prepare("SELECT revision FROM blog_posts WHERE slug = ?").get(slug)!.revision;
    const revisions = { os: revision("gizlet-os"), fame: revision("earn-fame") };
    const tags = db.prepare("SELECT tags, published_tags FROM blog_posts WHERE slug = 'gizlet-os'").get();
    db.prepare("UPDATE blog_posts SET body = '一份草稿：在 Gizlet OS 上运行。' WHERE slug = 'flash-gizlet-os-r36s'").run();
    apply(db, migration);
    const env = reader(db);

    for (const [locale, name, title, device] of [
      ["zh-CN", "质子 OS", "质子 OS：装进口袋的掌机 Linux", "arm64 的质子 OS 设备"],
      ["zh-TW", "質子 OS", "質子 OS：裝進口袋的掌機 Linux", "arm64 的質子 OS 裝置"],
    ] as const) {
      const os = await publishedPost(env as never, "gizlet-os", locale);
      assert.equal(os?.locale, locale);
      assert.equal(os.title, title);
      assert.ok(os.summary.startsWith(`${name}（Gizlet OS）`), os.summary);
      assert.ok(os.body.includes(device), "the space before the name goes after a Chinese character");
      assert.doesNotMatch(os.body, /Gizlet OS/);
      const guide = await publishedPost(env as never, "flash-gizlet-os-r36s", locale);
      assert.ok(guide?.body.includes(`原${locale === "zh-CN" ? "来" : "來"}的${name} 卡`), guide?.body);
    }
    for (const locale of ["en", "ja"] as const) {
      const os = await publishedPost(env as never, "gizlet-os", locale);
      assert.equal(os?.locale, locale);
      assert.match(os.title, /^Gizlet OS/);
      assert.doesNotMatch(os.title + os.summary + os.body, /质子|質子/);
    }

    assert.equal(db.prepare("SELECT body FROM blog_posts WHERE slug = 'flash-gizlet-os-r36s'").get()!.body, "一份草稿：在质子 OS 上运行。");
    assert.deepEqual({ ...db.prepare("SELECT tags, published_tags FROM blog_posts WHERE slug = 'gizlet-os'").get() }, { ...tags });
    assert.equal(revision("gizlet-os"), revisions.os + 1, "an editor with the old draft open is told it is stale");
    assert.equal(revision("earn-fame"), revisions.fame, "a post without Gizlet OS in Chinese keeps its revision");
  } finally {
    db.close();
  }
});

test("0030_fame_seasons_guide rewrites the seeded Fame guide in every language and leaves an edited one alone", async () => {
  const migration = "0030_fame_seasons_guide.sql";
  const db = before(migration);
  apply(db, migration);
  const env = reader(db);
  for (const [locale, title] of [["en", "Earn Fame: seasons, cards and the contributor leaderboard"], ["zh-CN", "获得 Fame：赛季、卡片和贡献榜"], ["zh-TW", "獲得 Fame：賽季、卡片和貢獻榜"], ["ja", "Fame を獲得する：シーズン、カード、貢献ランキング"]] as const) {
    const article = await publishedPost(env as never, "earn-fame", locale);
    assert.ok(article);
    assert.equal(article.title, title);
    assert.match(article.body, /16 Fame/);
    assert.match(article.body, /\/account#fame/);
    assert.match(article.body, /\/account#security/);
    assert.doesNotMatch(article.body, /195/);
  }
  assert.equal(db.prepare("SELECT count(*) AS n FROM blog_translations WHERE translation_key = 'earn-fame-v1'").get()!.n, 0);

  const edited = before(migration);
  edited.prepare("UPDATE blog_posts SET body = 'Our own words', published_body = 'Our own words', updated_by = 'editor' WHERE slug = 'earn-fame'").run();
  apply(edited, migration);
  const kept = edited.prepare("SELECT title, published_body, translation_key FROM blog_posts WHERE slug = 'earn-fame'").get()!;
  assert.deepEqual({ ...kept }, { title: "Earn Fame and join the contributor leaderboard", published_body: "Our own words", translation_key: "earn-fame-v1" });
});

test("0033_r36max2_supported moves the R36MAX2's wants to its new id once per account and drops its port state", () => {
  const migration = "0033_r36max2_supported.sql";
  const db = before(migration);
  const want = db.prepare("INSERT INTO wants (handheld, user_id, created_at) VALUES (?, ?, ?)");
  want.run("wiki:R36MAX_2", "a", 1);
  want.run("wiki:R36MAX_2", "b", 2);
  want.run("r36max2", "b", 3);
  want.run("wiki:R36MAX", "a", 4);
  db.prepare("INSERT INTO handheld_ports (handheld, progress, estimated_release_date) VALUES (?, 'developing', '2026-12-31')").run("wiki:R36MAX_2");
  db.prepare("INSERT INTO handheld_ports (handheld, progress) VALUES (?, 'voting')").run("wiki:R36MAX");
  apply(db, migration);
  assert.deepEqual(db.prepare("SELECT handheld, user_id, created_at FROM wants ORDER BY handheld, user_id").all().map((row) => ({ ...row })), [
    { handheld: "r36max2", user_id: "a", created_at: 1 },
    { handheld: "r36max2", user_id: "b", created_at: 3 },
    { handheld: "wiki:R36MAX", user_id: "a", created_at: 4 },
  ]);
  assert.deepEqual(db.prepare("SELECT handheld FROM handheld_ports").all().map((row) => row.handheld), ["wiki:R36MAX"]);
});

test("0035_r36_family_guide names the R36S and R36MAX2 in the desktop guide, keeping editors' changes, and is a no-op the second time", async () => {
  const migration = "0035_r36_family_guide.sql";
  const db = before(migration);
  try {
    const slug = "flash-gizlet-os-r36s";
    const post = () => ({ ...db.prepare("SELECT id, revision, revised_at, tags, published_tags, summary, body, published_summary, published_body FROM blog_posts WHERE slug = ?").get(slug)! });
    const translations = () => db.prepare("SELECT locale, summary, body FROM blog_translations WHERE post_id = ? ORDER BY locale").all(post().id).map((row) => ({ ...row }));
    const other = () => ({ ...db.prepare("SELECT revision, revised_at, published_body FROM blog_posts WHERE slug = 'gizlet-os'").get()! });
    // As on gizlet.io: an editor added a screenshot to every language. Here an editor has also rewritten one sentence.
    const shot = '\n\n![The Gizlet launcher](/assets/blog/images/abf411813d569b7cf070cf7d385fb1f5.webp "Look for the Gizlet launcher.")';
    db.prepare("UPDATE blog_translations SET body = body || ? WHERE post_id = ?").run(shot, post().id);
    db.prepare("UPDATE blog_posts SET body = body || ?1, published_body = published_body || ?1, revised_at = 1 WHERE slug = ?2").run(shot, slug);
    db.prepare("UPDATE blog_translations SET body = replace(body, 'Insert the card into TF1 with the R36S powered off.', 'Put the card in TF1.') WHERE post_id = ? AND locale = 'en'").run(post().id);
    const { revision } = post();
    const untouched = other();
    apply(db, migration);

    const env = reader(db);
    for (const [locale, image, original, slot] of [
      ["en", "download the R36 system image under Updates; the R36S and R36MAX2 use the same image.", "Turn off your R36S or R36MAX2,", "Put the card in TF1."],
      ["zh-CN", "下载 R36 系统镜像（R36S 和 R36MAX2 用同一个镜像）", "将 R36S 或 R36MAX2 关机，", "把卡插入已关机掌机的 TF1 卡槽"],
      ["zh-TW", "下載 R36 系統映像檔（R36S 和 R36MAX2 使用同一個映像檔）", "將 R36S 或 R36MAX2 關機，", "將卡片插入已關機掌機的 TF1 卡槽"],
      ["ja", "R36S と R36MAX2 は同じイメージを使います。", "R36S または R36MAX2 の電源を切り、", "電源を切った携帯機の TF1 スロット"],
    ] as const) {
      const guide = await publishedPost(env as never, slug, locale);
      assert.equal(guide?.locale, locale);
      assert.match(guide.summary, /R36S.*R36MAX2/, locale);
      for (const text of [image, original, slot, "ST7703", shot.trim()]) assert.ok(guide.body.includes(text), `${locale}: ${text}`);
      assert.doesNotMatch(guide.body, /R36S (system image|系统镜像|系統映像檔|用のシステムイメージ)|R36S powered off|已关机的 R36S|已關機的 R36S|切った R36S/, locale);
    }

    const after = post();
    for (const tags of [after.tags, after.published_tags]) assert.deepEqual(JSON.parse(tags as string), ["getting-started", "R36S", "Gizlet OS", "R36MAX2"]);
    assert.equal(after.revision, revision + 1, "an editor with the old draft open is told it is stale");
    assert.ok((after.revised_at as number) > 1, "readers see the guide as revised");
    assert.deepEqual(other(), untouched, "other posts that mention the R36S are left alone");

    const once = { post: after, translations: translations() };
    apply(db, migration);
    assert.deepEqual({ post: post(), translations: translations() }, once);
  } finally {
    db.close();
  }
});

test("0036_blog_categories_and_translations moves gizlet-os and earn-fame and adds missing locales to publish-a-playable-gizlet", async () => {
  const migration = "0036_blog_categories_and_translations.sql";
  const db = before(migration);
  try {
    apply(db, migration);
    const cats = Object.fromEntries(
      db.prepare("SELECT slug, category, published_category FROM blog_posts WHERE slug IN ('gizlet-os', 'earn-fame', 'publish-a-playable-gizlet')")
        .all().map((r) => [r.slug, [r.category, r.published_category]]),
    );
    assert.deepEqual(cats, {
      "gizlet-os": ["news", "news"],
      "earn-fame": ["users", "users"],
      "publish-a-playable-gizlet": ["developers", "developers"],
    });
    const env = reader(db);
    for (const locale of ["en", "zh-CN", "zh-TW", "ja"] as const) {
      const post = await publishedPost(env as never, "publish-a-playable-gizlet", locale);
      assert.ok(post, `missing ${locale}`);
      assert.equal(post.locale, locale);
      assert.match(post.body, /gizlet\.io\/github\.com\/gizlet\/overeaten/);
    }
    const beforeRevs = db.prepare("SELECT slug, revision FROM blog_posts ORDER BY slug").all();
    apply(db, migration);
    assert.deepEqual(db.prepare("SELECT slug, revision FROM blog_posts ORDER BY slug").all(), beforeRevs);
  } finally {
    db.close();
  }
});

test("0037–0039 seed user, developer and agent guides in all four locales cleanly and idempotently", async () => {
  const db = before("0037_blog_user_manuals.sql");
  try {
    db.prepare(`INSERT INTO blog_posts (slug, title, body, category, published_slug, published_title, published_body, published_category, created_by, updated_by, created_at, updated_at)
      VALUES ('handhelds', 'Custom handhelds', 'Custom body', 'users', 'handhelds', 'Custom handhelds', 'Custom body', 'users', 'editor', 'editor', 1, 1)`).run();
    for (const f of ["0037_blog_user_manuals.sql", "0038_blog_developer_guides.sql", "0039_blog_agent_references.sql"]) {
      apply(db, f);
      apply(db, f);
    }
    assert.equal(db.prepare("SELECT title FROM blog_posts WHERE slug = 'handhelds'").get()!.title, "Custom handhelds");
    assert.equal(db.prepare("SELECT count(*) AS n FROM blog_translations WHERE post_id = (SELECT id FROM blog_posts WHERE slug = 'handhelds')").get()!.n, 0);

    const expected: Record<string, string> = {
      "launcher-basics": "users",
      "desktop-launcher": "users",
      "device-sign-in": "users",
      openrouter: "users",
      "follow-gizlet": "users",
      "how-gizlet-works": "developers",
      "choose-a-stack": "developers",
      "handheld-game-design": "developers",
      "publish-to-store": "developers",
      "agent-raylib-performance": "agents",
      "agent-runtime": "agents",
      "agent-gizlet-toml": "agents",
      "agent-repo-map": "agents",
    };
    const env = reader(db);
    for (const [slug, category] of Object.entries(expected)) {
      for (const locale of ["en", "zh-CN", "zh-TW", "ja"] as const) {
        const post = await publishedPost(env as never, slug, locale);
        assert.ok(post, `missing ${slug} [${locale}]`);
        assert.equal(post.category, category);
        assert.equal(post.locale, locale);
        const rendered = renderBlogPost(post.body);
        assert.ok(rendered.headings.length >= 2, `${slug} [${locale}] should have section headings`);
      }
    }
  } finally {
    db.close();
  }
});

test("0040_r36max2_blog names the R36MAX2 in three posts, keeping editors' text, and publishes the News post once", async () => {
  const migration = "0040_r36max2_blog.sql";
  const db = before(migration);
  try {
    // skill-for-agents and your-first-gizlet-in-one-sentence were written on gizlet.io; these hold their R36S sentences.
    const post = db.prepare(`INSERT INTO blog_posts (slug, title, summary, body, source_locale, category, tags, translation_key, published_slug, published_title,
      published_summary, published_body, published_source_locale, published_category, published_tags, published_translation_key, published_at, revised_at,
      created_by, updated_by, published_by, created_at, updated_at)
      VALUES (?1, ?1, '', ?2, ?3, 'agents', '[]', ?1, ?1, ?1, '', ?2, ?3, 'agents', '[]', ?1, 1, 1, 'editor', 'editor', 'editor', 1, 1) RETURNING id`);
    const copy = db.prepare("INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body) VALUES (?, ?, ?, 'T', '', ?)");
    const seed = (slug: string, source: string, bodies: Record<string, string>) => {
      const { id } = post.get(slug, bodies[source]!, source)!;
      for (const [locale, body] of Object.entries(bodies)) if (locale !== source) copy.run(id, slug, locale, body);
    };
    seed("skill-for-agents", "en", {
      en: "- Unless told otherwise, the target is the R36S handheld: a 640×480 screen, the D-pad, A and B. Follow `GIZLET_SWAP_AB`.",
      "zh-CN": "- 除非另有说明，目标是 R36S 掌机：640×480 屏幕、十字键、A 和 B。确认与返回遵循 `GIZLET_SWAP_AB`。",
      "zh-TW": "- 除非另有說明，目標是 R36S 掌機：640×480 螢幕、十字鍵、A 和 B。確認與返回遵循 `GIZLET_SWAP_AB`。",
      ja: "- 指定がなければ対象は R36S 携帯機で、640×480 の画面、十字キー、A と B です。決定と戻るは `GIZLET_SWAP_AB` に従います。",
    });
    seed("your-first-gizlet-in-one-sentence", "zh-CN", {
      en: "Overeaten and The Little Prince are the kind of Gizlets you can make this way: real 3D games that run on a Gizlet OS handheld such as the R36S.",
      "zh-CN": "Overeaten 和小王子就是这类 Gizlet：能在 R36S 等质子 OS 掌机上运行的真 3D 游戏。",
      "zh-TW": "Overeaten 和小王子就是這類 Gizlet：能在 R36S 等質子 OS 掌機上執行的真 3D 遊戲。",
      ja: "Overeaten と星の王子さまは、R36S などの Gizlet OS 携帯機で動く本格的な 3D ゲームです。",
    });
    // An editor has already described the eMMC in the Japanese Gizlet OS post.
    const os = { ...db.prepare("SELECT id, published_translation_key AS key FROM blog_posts WHERE slug = 'gizlet-os'").get()! };
    db.prepare("UPDATE blog_translations SET body = body || '\n\n編集者の注記：eMMC は `/media/emmc/p4` にあります。' WHERE post_id = ? AND translation_key = ? AND locale = 'ja'").run(os.id, os.key);
    db.prepare("UPDATE blog_posts SET revised_at = 1").run();
    const state = () => ({
      posts: db.prepare("SELECT * FROM blog_posts ORDER BY id").all().map((row) => ({ ...row })),
      translations: db.prepare("SELECT * FROM blog_translations ORDER BY post_id, translation_key, locale").all().map((row) => ({ ...row })),
    });
    // With the columns later migrations add, which take no part in this one, in every snapshot.
    const env = reader(db);
    const before0040 = state();
    apply(db, migration);
    const after = state();

    const count = (text: string, part: string) => text.split(part).length - 1;
    for (const locale of ["en", "zh-CN", "zh-TW", "ja"] as const) {
      const guide = await publishedPost(env as never, "gizlet-os", locale);
      assert.equal(guide?.locale, locale);
      assert.ok(guide.body.includes("R36MAX2") && guide.body.includes("1024×768"), locale);
      assert.equal(count(guide.body, "/media/emmc/"), 1, `${locale}: one eMMC line, the editor's in ja`);
      const skill = await publishedPost(env as never, "skill-for-agents", locale);
      assert.ok(skill?.body.includes("R36S") && skill.body.includes("R36MAX2") && skill.body.includes("1024×768"), locale);
      assert.equal(count(skill.body, "R36MAX2"), 1, locale);
      assert.match((await publishedPost(env as never, "your-first-gizlet-in-one-sentence", locale))!.body, /R36S.{1,6}R36MAX2/, locale);
      const news = await publishedPost(env as never, "gizlet-os-on-r36max2", locale);
      assert.equal(news?.locale, locale);
      assert.match(news.title, /R36MAX2/);
      for (const text of ["/install/r36max2", "/blog/handhelds", "/blog/flash-gizlet-os-r36s", "/blog/agent-raylib-performance", "/media/emmc/", "ST7703", "v0.4.50"]) assert.ok(news.body.includes(text), `${locale}: ${text}`);
    }
    assert.ok((await publishedPost(env as never, "gizlet-os", "ja"))!.body.includes("編集者の注記"), "the editor's text stays");

    const changed = after.posts.filter((p) => JSON.stringify(p) !== JSON.stringify(before0040.posts.find((b) => b.id === p.id))).map((p) => p.slug);
    assert.deepEqual(changed.sort(), ["gizlet-os", "gizlet-os-on-r36max2", "skill-for-agents", "your-first-gizlet-in-one-sentence"]);
    for (const slug of ["gizlet-os", "skill-for-agents", "your-first-gizlet-in-one-sentence"]) {
      const [b, a] = [before0040, after].map((s) => s.posts.find((p) => p.slug === slug)!);
      assert.equal(a.revision, (b.revision as number) + 1, slug);
      assert.ok((a.revised_at as number) > 1, slug);
    }
    const news = after.posts.find((p) => p.slug === "gizlet-os-on-r36max2")!;
    assert.deepEqual([news.published_slug, news.category, news.published_category, JSON.parse(news.published_tags as string)], ["gizlet-os-on-r36max2", "news", "news", ["Gizlet OS", "R36MAX2"]]);

    apply(db, migration);
    assert.deepEqual(state(), after, "a second run changes nothing");
  } finally {
    db.close();
  }
});

test("0041_blog_featured pins the first Gizlet, install and handhelds guides that are published, in that order, and moves posts off /blog/map", () => {
  const migration = "0041_blog_featured.sql";
  const db = before(migration);
  try {
    const add = db.prepare(`INSERT INTO blog_posts (slug, title, body, category, published_slug, published_title, published_body, published_category, created_by, updated_by, created_at, updated_at)
      VALUES (?, 't', 'b', 'users', ?, 't', 'b', 'users', 'editor', 'editor', 1, 1)`);
    // Made in the editor on gizlet.io, so not seeded here; a draft of the same name elsewhere is not it.
    add.run("your-first-gizlet-in-one-sentence", "your-first-gizlet-in-one-sentence");
    // Published at the map's address and drafted at another; drafted at it, unpublished.
    add.run("old-map", "map");
    add.run("map", null);
    apply(db, migration);
    const pinned = db.prepare("SELECT p.published_slug AS slug FROM blog_featured f JOIN blog_posts p ON p.id = f.post_id ORDER BY f.position").all().map((r) => r.slug);
    assert.deepEqual(pinned, ["your-first-gizlet-in-one-sentence", "flash-gizlet-os-r36s", "handhelds"]);
    const moved = db.prepare("SELECT id, slug, published_slug FROM blog_posts WHERE slug IN ('old-map') OR slug LIKE 'map-%' ORDER BY id").all();
    assert.deepEqual(moved.map((r) => [r.slug, r.published_slug]), [["old-map", `map-${moved[0]!.id}`], [`map-${moved[1]!.id}`, null]]);
    // A pin goes with its post.
    db.exec("PRAGMA foreign_keys = ON; DELETE FROM blog_posts WHERE published_slug = 'handhelds'");
    assert.equal(db.prepare("SELECT count(*) AS n FROM blog_featured").get()!.n, 2);
  } finally {
    db.close();
  }
});

test("0042 publishes a localised user API reference once and respects an editor's claim on its address", async () => {
  const migration = "0042_blog_agent_user_api.sql";
  const slug = "agent-user-api";
  const db = before(migration);
  try {
    const addDraft = db.prepare("INSERT INTO blog_posts (slug, title, published_slug, created_by, updated_by, created_at, updated_at) VALUES (?, 'Existing post', ?, 'editor', 'editor', 1, 1)");
    for (const [draft, live] of [[slug, null], ["draft-at-new-address", slug]] as const) {
      addDraft.run(draft, live);
      apply(db, migration);
      assert.equal(db.prepare("SELECT title FROM blog_posts WHERE slug = ? OR published_slug = ?").get(slug, slug)?.title, "Existing post");
      assert.equal(db.prepare("SELECT count(*) AS n FROM blog_translations WHERE post_id = (SELECT id FROM blog_posts WHERE slug = ?)").get(draft)?.n, 0);
      db.prepare("DELETE FROM blog_posts WHERE slug = ?").run(draft);
    }

    apply(db, migration);
    const env = reader(db);
    for (const locale of ["en", "zh-CN", "zh-TW", "ja"] as const) {
      const post = await publishedPost(env, slug, locale);
      assert.ok(post);
      assert.deepEqual([post.locale, post.category], [locale, "agents"]);
      const { html } = renderBlogPost(post.body);
      for (const text of ['href="/account#security"', "Authorization: Bearer $GIZLET_API_KEY", "GET /me/fame/history", "DELETE /me/devices/{id}", "POST P/revisions/{revision}/restore", "POST /audio/transcriptions", "openrouter_unlinked"]) {
        assert.ok(html.includes(text), `${locale}: ${text}`);
      }
    }
    // Re-running the seed must preserve a subsequent editorial change to a translation.
    db.prepare("UPDATE blog_translations SET title = 'Edited title' WHERE post_id = (SELECT id FROM blog_posts WHERE slug = ?) AND locale = 'ja'").run(slug);
    apply(db, migration);
    assert.equal((await publishedPost(env, slug, "ja"))?.title, "Edited title");
    assert.equal(db.prepare("SELECT count(*) AS n FROM blog_translations WHERE post_id = (SELECT id FROM blog_posts WHERE slug = ?)").get(slug)?.n, 3);
  } finally {
    db.close();
  }
});

test("0043_blog_format makes every post Markdown, drafted and published, and takes no other format", async () => {
  const migration = "0043_blog_format.sql";
  const db = before(migration);
  try {
    db.exec(`INSERT INTO blog_posts (slug, title, body, category, published_slug, published_title, published_body, published_category, published_tags, published_translation_key, published_at, revised_at, created_by, updated_by, created_at, updated_at)
      VALUES ('live', 'Live', '# Hi', 'news', 'live', 'Live', '# Hi', 'news', '[]', '', 1, 1, 'editor', 'editor', 1, 1)`);
    apply(db, migration);
    assert.deepEqual({ ...db.prepare("SELECT format, published_format FROM blog_posts WHERE slug = 'live'").get() }, { format: "markdown", published_format: "markdown" });
    assert.equal((await publishedPost(reader(db), "live", "en"))?.format, "markdown");
    db.exec("UPDATE blog_posts SET format = 'html' WHERE slug = 'live'");
    assert.throws(() => db.exec("UPDATE blog_posts SET format = 'mdx' WHERE slug = 'live'"), /CHECK constraint failed/);
    assert.throws(() => db.exec("UPDATE blog_posts SET published_format = NULL WHERE slug = 'live'"), /NOT NULL constraint failed/);
  } finally {
    db.close();
  }
});

test("0044_blog_adaptive_screen has agents lay out from the screen's size in two posts, keeping editors' text, once", async () => {
  const migration = "0044_blog_adaptive_screen.sql";
  const db = before(migration);
  try {
    // skill-for-agents was written on gizlet.io; this holds its R36S sentence as 0040 left it. agent-runtime is 0039's.
    const bodies: Record<string, string> = {
      en: "- Unless told otherwise, the target is the R36S handheld: a 640×480 screen, the D-pad, A and B. The same package runs on the R36MAX2, so the layout should also scale to its 1024×768 screen. Follow `GIZLET_SWAP_AB`.",
      "zh-CN": "- 除非另有说明，目标是 R36S 掌机：640×480 屏幕、十字键、A 和 B。同一个安装包也能在 R36MAX2 上运行，布局还要能放大到它的 1024×768 屏幕。确认与返回遵循 `GIZLET_SWAP_AB`。",
      "zh-TW": "- 除非另有說明，目標是 R36S 掌機：640×480 螢幕、十字鍵、A 和 B。同一個安裝包也能在 R36MAX2 上執行，版面還要能放大到它的 1024×768 螢幕。確認與返回遵循 `GIZLET_SWAP_AB`。",
      ja: "- 指定がなければ対象は R36S 携帯機で、640×480 の画面、十字キー、A と B です。同じパッケージが R36MAX2 でも動くため、レイアウトはその 1024×768 の画面にも拡大できるようにします。決定と戻るは `GIZLET_SWAP_AB` に従います。",
    };
    const { id } = db.prepare(`INSERT INTO blog_posts (slug, title, summary, body, source_locale, category, tags, translation_key, published_slug, published_title,
      published_summary, published_body, published_source_locale, published_category, published_tags, published_translation_key, published_at, revised_at,
      created_by, updated_by, published_by, created_at, updated_at)
      VALUES ('skill-for-agents', 'S', '', ?1, 'en', 'agents', '[]', 'k', 'skill-for-agents', 'S', '', ?1, 'en', 'agents', '[]', 'k', 1, 1, 'editor', 'editor', 'editor', 1, 1) RETURNING id`).get(bodies.en!)!;
    for (const [locale, body] of Object.entries(bodies)) if (locale !== "en") db.prepare("INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body) VALUES (?, 'k', ?, 'T', '', ?)").run(id, locale, body);
    // An editor has added a note to the Japanese runtime reference.
    const runtime = { ...db.prepare("SELECT id, published_translation_key AS key FROM blog_posts WHERE slug = 'agent-runtime'").get()! };
    db.prepare("UPDATE blog_translations SET body = body || '\n\n編集者の注記。' WHERE post_id = ? AND translation_key = ? AND locale = 'ja'").run(runtime.id, runtime.key);
    db.prepare("UPDATE blog_posts SET revised_at = 1").run();
    const state = () => ({
      posts: db.prepare("SELECT * FROM blog_posts ORDER BY id").all().map((row) => ({ ...row })),
      translations: db.prepare("SELECT * FROM blog_translations ORDER BY post_id, translation_key, locale").all().map((row) => ({ ...row })),
    });
    const env = reader(db);
    const before0044 = state();
    apply(db, migration);
    const after = state();

    for (const locale of ["en", "zh-CN", "zh-TW", "ja"] as const) {
      for (const slug of ["skill-for-agents", "agent-runtime"]) {
        const post = await publishedPost(env as never, slug, locale);
        assert.equal(post?.locale, locale, `${slug} [${locale}]`);
        assert.ok(post.body.includes("640×480") && post.body.includes("1024×768"), `${slug} [${locale}]`);
      }
      const skill = (await publishedPost(env as never, "skill-for-agents", locale))!.body;
      assert.ok(skill.includes("GIZLET_SWAP_AB"), `${locale}: the rest of the sentence stays`);
      assert.doesNotMatch(skill, /R36S 掌[机機]：640|R36S handheld: a 640|640×480 の画面、十字/, locale);
    }
    assert.match((await publishedPost(env as never, "skill-for-agents", "en"))!.body, /Lay out from the screen's actual size/);
    assert.match((await publishedPost(env as never, "agent-runtime", "en"))!.body, /runs full-screen at the screen's own size/);
    assert.ok((await publishedPost(env as never, "agent-runtime", "ja"))!.body.includes("編集者の注記"), "the editor's text stays");

    const changed = after.posts.filter((p) => JSON.stringify(p) !== JSON.stringify(before0044.posts.find((b) => b.id === p.id))).map((p) => p.slug);
    assert.deepEqual(changed.sort(), ["agent-runtime", "skill-for-agents"]);
    for (const slug of ["agent-runtime", "skill-for-agents"]) {
      const [b, a] = [before0044, after].map((s) => s.posts.find((p) => p.slug === slug)!);
      assert.equal(a.revision, (b.revision as number) + 1, slug);
      assert.ok((a.revised_at as number) > 1, slug);
    }

    apply(db, migration);
    assert.deepEqual(state(), after, "a second run changes nothing");
  } finally {
    db.close();
  }
});

test("0045_blog_web_play_screenshots asks for 1024×768 screenshots in three posts and a web package in skill-for-agents, keeping editors' text, once", async () => {
  const migration = "0045_blog_web_play_screenshots.sql";
  const db = before(migration);
  try {
    // skill-for-agents was written on gizlet.io; these are its sentences as 0044 left them.
    const bodies: Record<string, string> = {
      en: "- Give the project `./scripts/dev.sh run`. Ship Windows and macOS packages alongside the Gizlet OS package unless the app cannot run there.\n- Art: a full-bleed icon, three to eight real screenshots at 640×480 or 1280×960 in one UI language.\n- Verify the exact release in the Store, then give the user its install link.",
      "zh-CN": "- 除非应用无法在 Windows 和 macOS 上运行，否则在质子 OS 包之外也提供这两个平台的包。\n- 美术：三到八张 640×480 或 1280×960 的真实截图（界面语言统一）。\n- 在 Store 里核实刚发布的那个版本，然后把安装链接给用户。",
      "zh-TW": "- 除非應用程式無法在 Windows 和 macOS 上執行，否則在質子 OS 套件之外也提供這兩個平台的套件。\n- 美術：三到八張 640×480 或 1280×960 的真實截圖（介面語言統一）。\n- 在 Store 裡核實剛發布的那個版本，然後把安裝連結給使用者。",
      ja: "- アプリが動かない場合を除き、Gizlet OS 用のパッケージに加えて Windows と macOS 用も出荷します。\n- アート：UI 言語をそろえた 640×480 または 1280×960 の実際のスクリーンショット 3〜8 枚。\n- 公開したそのリリースを Store で確認し、インストール用のリンクをユーザーに渡します。",
    };
    const { id } = db.prepare(`INSERT INTO blog_posts (slug, title, summary, body, source_locale, category, tags, translation_key, published_slug, published_title,
      published_summary, published_body, published_source_locale, published_category, published_tags, published_translation_key, published_at, revised_at,
      created_by, updated_by, published_by, created_at, updated_at)
      VALUES ('skill-for-agents', 'S', '', ?1, 'en', 'agents', '[]', 'k', 'skill-for-agents', 'S', '', ?1, 'en', 'agents', '[]', 'k', 1, 1, 'editor', 'editor', 'editor', 1, 1) RETURNING id`).get(bodies.en!)!;
    for (const [locale, body] of Object.entries(bodies)) if (locale !== "en") db.prepare("INSERT INTO blog_translations (post_id, translation_key, locale, title, summary, body) VALUES (?, 'k', ?, 'T', '', ?)").run(id, locale, body);
    // An editor has added a note to the Chinese design guide.
    const design = { ...db.prepare("SELECT id, published_translation_key AS key FROM blog_posts WHERE slug = 'handheld-game-design'").get()! };
    db.prepare("UPDATE blog_translations SET body = body || '\n\n编辑注：示例。' WHERE post_id = ? AND translation_key = ? AND locale = 'zh-CN'").run(design.id, design.key);
    db.prepare("UPDATE blog_posts SET revised_at = 1").run();
    const state = () => ({
      posts: db.prepare("SELECT * FROM blog_posts ORDER BY id").all().map((row) => ({ ...row })),
      translations: db.prepare("SELECT * FROM blog_translations ORDER BY post_id, translation_key, locale").all().map((row) => ({ ...row })),
    });
    const env = reader(db);
    const before0045 = state();
    apply(db, migration);
    const after = state();

    const play: Record<string, string> = { en: "**Play online**", "zh-CN": "**在线玩**", "zh-TW": "**線上玩**", ja: "**ブラウザで遊ぶ**" };
    for (const locale of ["en", "zh-CN", "zh-TW", "ja"] as const) {
      for (const slug of ["skill-for-agents", "agent-gizlet-toml", "handheld-game-design"]) {
        const post = await publishedPost(env as never, slug, locale);
        assert.equal(post?.locale, locale, `${slug} [${locale}]`);
        assert.ok(post.body.includes("1024×768"), `${slug} [${locale}]: 1024×768`);
        assert.doesNotMatch(post.body, /640×480 (or|或|または) 1280×960/, `${slug} [${locale}]`);
      }
      const skill = (await publishedPost(env as never, "skill-for-agents", locale))!.body;
      assert.equal(skill.split("wasm32-unknown-emscripten").length - 1, 1, locale);
      assert.equal(skill.split(play[locale]!).length - 1, 2, `${locale}: ship a web package, then play the release`);
    }
    assert.ok((await publishedPost(env as never, "handheld-game-design", "zh-CN"))!.body.includes("编辑注"), "the editor's text stays");
    const toml = (await publishedPost(env as never, "agent-gizlet-toml", "zh-CN"))!.body;
    assert.ok(toml.includes("推荐 1024×768"), "agent-gizlet-toml gets its own sentence, not the design guide's");

    const changed = after.posts.filter((p) => JSON.stringify(p) !== JSON.stringify(before0045.posts.find((b) => b.id === p.id))).map((p) => p.slug);
    assert.deepEqual(changed.sort(), ["agent-gizlet-toml", "handheld-game-design", "skill-for-agents"]);
    for (const slug of changed) {
      const [b, a] = [before0045, after].map((s) => s.posts.find((p) => p.slug === slug)!);
      assert.equal(a.revision, (b.revision as number) + 1, slug);
      assert.ok((a.revised_at as number) > 1, slug);
    }

    apply(db, migration);
    assert.deepEqual(state(), after, "a second run changes nothing");
  } finally {
    db.close();
  }
});

test("0048_gizlet_management backfills release sources and cleans up management rows and unreleased hosted links on delete", () => {
  const migration = "0048_gizlet_management.sql";
  const db = before(migration);
  try {
    db.exec(`
      INSERT INTO gizlets (repo, owner, name_repo, app_id, name, repository_id, created_at, updated_at, checked_at)
      VALUES
        ('github.com/o/gh', 'o', 'gh', 'io.gizlet.gh', 'GH', 101, 1, 1, 1),
        ('gizlet.io/alice/up', 'alice', 'up', 'io.gizlet.up', 'Up', 1000000000001, 1, 1, 1);
      INSERT INTO releases (repo, tag, version, status, spec_json, published_at, updated_at)
      VALUES
        ('github.com/o/gh', 'v1.0.0', '1.0.0', 'ready', '{}', 1, 1),
        ('gizlet.io/alice/up', 'v0.1.0-dev.1', '0.1.0-dev.1', 'ready', '{}', 1, 1);
      INSERT INTO hosted_gizlets (repo, owner_user_id, owner, slug, app_id, name, repository_id, version, created_at)
      VALUES ('gizlet.io/alice/draft', 'u1', 'alice', 'draft', 'io.gizlet.draft', 'Draft', 1000000000002, '0.1.0', 1);
      INSERT INTO links (id, gizlet, repo, repository_id, created_at)
      VALUES ('draft-link', 'id:1000000000002', 'gizlet.io/alice/draft', 1000000000002, 1);
    `);
    apply(db, migration);
    assert.equal(db.prepare("SELECT source FROM releases WHERE repo = 'github.com/o/gh'").get()?.source, "github");
    assert.equal(db.prepare("SELECT source FROM releases WHERE repo = 'gizlet.io/alice/up'").get()?.source, "uploaded");

    db.exec(`
      INSERT INTO promoted_releases (repo, tag, source_tag, source_revision, source_packages, source_art, promoted_by, created_at)
      VALUES ('github.com/o/gh', 'v1.0.1', 'v1.0.1-dev.1', 1, '[]', '[]', 'u1', 1);
      INSERT INTO package_lineage (repo, tag, source_sha256)
      VALUES ('github.com/o/gh', 'v1.0.1', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
      INSERT INTO repo_upload_state (repo, next_build) VALUES ('github.com/o/gh', 2);
      INSERT INTO hosted_builds (repo, build, version, status, toml, source, created_at, expires_at)
      VALUES ('github.com/o/gh', 1, '1.0.1', 'submitted', '', 'web', 1, 2);
      INSERT INTO hosted_tags (repo, tag, build, created_at) VALUES ('github.com/o/gh', 'v1.0.1-dev.1', 1, 1);
      INSERT INTO hosted_blobs (repo, sha256, size, parts, object, created_at)
      VALUES ('github.com/o/gh', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 10, 1, 'hosted/github.com/o/gh/blobs/a', 1);
      INSERT INTO deleted_gizlets (repo, purged_at) VALUES ('github.com/o/gh', 1), ('gizlet.io/alice/draft', 1);
    `);
    assert.equal(db.prepare("SELECT count(*) AS n FROM promoted_releases").get()?.n, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM package_lineage").get()?.n, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM repo_upload_state").get()?.n, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM hosted_builds WHERE repo = 'github.com/o/gh'").get()?.n, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM hosted_tags WHERE repo = 'github.com/o/gh'").get()?.n, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM hosted_blobs WHERE repo = 'github.com/o/gh'").get()?.n, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM links WHERE id = 'draft-link'").get()?.n, 0);
  } finally {
    db.close();
  }
});

test("0057_blog_helpful adds helpful_count with default 0, enforces one mark per post and account, and cascades on delete", () => {
  const migration = "0057_blog_helpful.sql";
  const db = before(migration);
  try {
    db.exec(`
      PRAGMA foreign_keys = ON;
      INSERT INTO blog_posts (slug, title, published_slug, published_title, published_at, revised_at, created_by, updated_by, created_at, updated_at)
      VALUES ('existing-post', 'Existing', 'existing-post', 'Existing', 1, 1, 'u1', 'u1', 1, 1);
    `);

    apply(db, migration);

    const post = db.prepare("SELECT id, helpful_count FROM blog_posts WHERE slug = 'existing-post'").get() as { id: number; helpful_count: number };
    assert.equal(post.helpful_count, 0);

    db.prepare("INSERT INTO blog_helpful (post_id, user_id, created_at) VALUES (?, 'user-a', 10)").run(post.id);
    assert.throws(() => db.prepare("INSERT INTO blog_helpful (post_id, user_id, created_at) VALUES (?, 'user-a', 20)").run(post.id));
    db.prepare("INSERT INTO blog_helpful (post_id, user_id, created_at) VALUES (?, 'user-b', 20)").run(post.id);
    assert.equal(db.prepare("SELECT count(*) AS n FROM blog_helpful WHERE post_id = ?").get(post.id)?.n, 2);

    db.prepare("DELETE FROM blog_posts WHERE id = ?").run(post.id);
    assert.equal(db.prepare("SELECT count(*) AS n FROM blog_helpful WHERE post_id = ?").get(post.id)?.n, 0);
  } finally {
    db.close();
  }
});

test("0051_explicit_stable_and_direct_blobs backfills stable pointers by version precedence, drops promoted_releases, preserves package_lineage, and keeps deletion trigger working", () => {
  const migration = "0051_explicit_stable_and_direct_blobs.sql";
  const db = before(migration);
  try {
    db.exec(`
      INSERT INTO gizlets (repo, owner, name_repo, app_id, name, repository_id, created_at, updated_at, checked_at)
      VALUES
        ('github.com/o/multi', 'o', 'multi', 'io.gizlet.multi', 'Multi', 201, 1, 1, 1),
        ('github.com/o/maint', 'o', 'maint', 'io.gizlet.maint', 'Maint', 204, 1, 1, 1),
        ('github.com/o/port', 'o', 'port', 'io.gizlet.port', 'Port', 205, 1, 1, 1),
        ('gizlet.io/alice/devonly', 'alice', 'devonly', 'io.gizlet.devonly', 'DevOnly', 1000000000202, 1, 1, 1),
        ('github.com/o/promoted', 'o', 'promoted', 'io.gizlet.promoted', 'Promoted', 203, 1, 1, 1);
      INSERT INTO releases (repo, tag, version, status, source, spec_json, published_at, updated_at)
      VALUES
        ('github.com/o/multi', 'v0.1.0', '0.1.0', 'ready', 'github', '{}', 100, 100),
        ('github.com/o/multi', 'v0.2.0', '0.2.0', 'ready', 'github', '{}', 200, 200),
        ('github.com/o/multi', 'v0.3.0-dev.1', '0.3.0-dev.1', 'ready', 'github', '{}', 300, 300),
        ('github.com/o/multi', 'v0.4.0', '0.4.0', 'failed', 'github', '{}', 400, 400),
        -- v2.0.0 indexed BEFORE maintenance release v1.9.1 and numeric v10.0.0 vs v2.0.0: version order must win over published_at
        ('github.com/o/maint', 'v2.0.0', '2.0.0', 'ready', 'github', '{}', 100, 100),
        ('github.com/o/maint', 'v1.9.1', '1.9.1', 'ready', 'github', '{}', 900, 900),
        ('github.com/o/maint', 'v10.0.0', '10.0.0', 'ready', 'github', '{}', 50, 50),
        -- 4-component port version ordering (1.20.4.12 > 1.20.4.5 even when 1.20.4.5 is indexed later)
        ('github.com/o/port', 'v1.20.4.12', '1.20.4.12', 'ready', 'github', '{}', 100, 100),
        ('github.com/o/port', 'v1.20.4.5', '1.20.4.5', 'ready', 'github', '{}', 500, 500),
        ('gizlet.io/alice/devonly', 'v0.1.0-dev.1', '0.1.0-dev.1', 'ready', 'uploaded', '{}', 100, 100),
        ('github.com/o/promoted', 'v1.0.0', '1.0.0', 'ready', 'promoted', '{}', 100, 100);
      INSERT INTO package_lineage (repo, tag, source_sha256)
      VALUES ('github.com/o/promoted', 'v1.0.0', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    `);

    apply(db, migration);

    const multi = db.prepare("SELECT stable_tag, previous_stable_tag FROM gizlets WHERE repo = 'github.com/o/multi'").get();
    assert.deepEqual({ ...multi }, { stable_tag: "v0.2.0", previous_stable_tag: "v0.1.0" });

    const maint = db.prepare("SELECT stable_tag, previous_stable_tag FROM gizlets WHERE repo = 'github.com/o/maint'").get();
    assert.deepEqual({ ...maint }, { stable_tag: "v10.0.0", previous_stable_tag: "v2.0.0" });

    const port = db.prepare("SELECT stable_tag, previous_stable_tag FROM gizlets WHERE repo = 'github.com/o/port'").get();
    assert.deepEqual({ ...port }, { stable_tag: "v1.20.4.12", previous_stable_tag: "v1.20.4.5" });

    const devonly = db.prepare("SELECT stable_tag, previous_stable_tag FROM gizlets WHERE repo = 'gizlet.io/alice/devonly'").get();
    assert.deepEqual({ ...devonly }, { stable_tag: null, previous_stable_tag: null });

    const prom = db.prepare("SELECT stable_tag, previous_stable_tag FROM gizlets WHERE repo = 'github.com/o/promoted'").get();
    assert.deepEqual({ ...prom }, { stable_tag: "v1.0.0", previous_stable_tag: null });
    assert.equal(db.prepare("SELECT source, stable_checked_revision FROM releases WHERE repo = 'github.com/o/promoted'").get()?.source, "uploaded");
    assert.equal(db.prepare("SELECT stable_checked_revision FROM releases WHERE repo = 'github.com/o/promoted'").get()?.stable_checked_revision, 1);
    assert.equal(db.prepare("SELECT stable_checked_revision FROM releases WHERE repo = 'github.com/o/multi' AND tag = 'v0.4.0'").get()?.stable_checked_revision, null);

    // promoted_releases is dropped; package_lineage survives with legacy rows intact for quarantine propagation.
    assert.equal(db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'promoted_releases'").get()?.n, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM package_lineage WHERE repo = 'github.com/o/promoted'").get()?.n, 1);

    // Deletion trigger works cleanly and cleans up package_lineage along with upload state.
    db.exec(`
      INSERT INTO package_lineage (repo, tag, source_sha256)
      VALUES ('github.com/o/multi', 'v0.2.0', 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
      INSERT INTO repo_upload_state (repo, next_build) VALUES ('github.com/o/multi', 4);
      INSERT INTO hosted_builds (repo, build, version, tag, status, toml, source, upload_token_hash, created_at, expires_at)
      VALUES ('github.com/o/multi', 3, '0.3.0-dev.3', 'v0.3.0-dev.3', 'uploading', '', 'web', 'deadbeef', 1, 2);
      INSERT INTO deleted_gizlets (repo, purged_at) VALUES ('github.com/o/multi', 1);
    `);
    assert.equal(db.prepare("SELECT count(*) AS n FROM package_lineage WHERE repo = 'github.com/o/multi'").get()?.n, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM repo_upload_state WHERE repo = 'github.com/o/multi'").get()?.n, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM hosted_builds WHERE repo = 'github.com/o/multi'").get()?.n, 0);
  } finally {
    db.close();
  }
});

test("0059_split_assets adds packages.assets_json/split, creates release_assets, and deletes release_assets in remove_gizlet trigger", () => {
  const migration = "0059_split_assets.sql";
  const db = before(migration);
  try {
    db.exec(`
      INSERT INTO gizlets (repo, owner, name_repo, app_id, name, repository_id, created_at, updated_at, checked_at)
      VALUES ('github.com/o/split', 'o', 'split', 'io.gizlet.split', 'Split', 901, 1, 1, 1);
      INSERT INTO releases (repo, tag, version, status, source, spec_json, published_at, updated_at)
      VALUES ('github.com/o/split', 'v1.0.0', '1.0.0', 'ready', 'github', '{}', 100, 100);
      INSERT INTO packages (repo, tag, revision, target, tier, file, entry)
      VALUES ('github.com/o/split', 'v1.0.0', 1, 'aarch64-unknown-linux-gnu', 'lite', 'pkg.gzl', 'bin/app');
    `);

    apply(db, migration);

    const existingPkg = db.prepare("SELECT assets_json, split FROM packages WHERE repo = 'github.com/o/split'").get();
    assert.deepEqual({ ...existingPkg }, { assets_json: "[]", split: 0 });

    db.exec(`
      INSERT INTO release_assets (repo, tag, revision, name, mount, file, size, sha256, object)
      VALUES ('github.com/o/split', 'v1.0.0', 1, 'audio', 'assets/audio', 'io.gizlet.split-asset-audio.gzla', 1024, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'github.com/o/split/assets/aaaa.gzla');
    `);
    assert.equal(db.prepare("SELECT count(*) AS n FROM release_assets WHERE repo = 'github.com/o/split'").get()?.n, 1);

    db.exec("INSERT INTO deleted_gizlets (repo, purged_at) VALUES ('github.com/o/split', 1)");
    assert.equal(db.prepare("SELECT count(*) AS n FROM release_assets WHERE repo = 'github.com/o/split'").get()?.n, 0);
    assert.equal(db.prepare("SELECT count(*) AS n FROM packages WHERE repo = 'github.com/o/split'").get()?.n, 0);
  } finally {
    db.close();
  }
});

test("0061_asset_slots_v5 adds Schema 5 columns to release_assets with Schema 4 defaults and partial detect index", () => {
  const migration = "0061_asset_slots_v5.sql";
  const db = before(migration);
  try {
    db.exec(`
      INSERT INTO gizlets (repo, owner, name_repo, app_id, name, repository_id, created_at, updated_at, checked_at)
      VALUES ('github.com/o/s5', 'o', 's5', 'io.gizlet.s5', 'S5', 902, 1, 1, 1);
      INSERT INTO releases (repo, tag, version, status, source, spec_json, published_at, updated_at)
      VALUES ('github.com/o/s5', 'v1.0.0', '1.0.0', 'ready', 'github', '{}', 100, 100);
      INSERT INTO release_assets (repo, tag, revision, name, mount, file, size, sha256, object)
      VALUES ('github.com/o/s5', 'v1.0.0', 1, 'audio', 'assets/audio', 'io.gizlet.s5-assets-audio.gzla', 1024, 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', 'github.com/o/s5/assets/aaaa.gzla');
    `);

    apply(db, migration);

    const existing = db
      .prepare("SELECT kind, download, required, title, titles_json, detect_json FROM release_assets WHERE repo = 'github.com/o/s5' AND name = 'audio'")
      .get();
    assert.deepEqual({ ...existing }, { kind: "dir", download: 1, required: 1, title: null, titles_json: null, detect_json: null });

    // Local unhosted slot with detect_json and NULL size/sha256/object
    db.exec(`
      INSERT INTO release_assets (repo, tag, revision, name, mount, file, size, sha256, object, kind, download, required, title, titles_json, detect_json)
      VALUES ('github.com/o/s5', 'v1.0.0', 1, 'rom', 'rom/game.gba', '', NULL, NULL, NULL, 'file', 0, 1, 'GBA ROM', '{"zh-CN":"GBA 游戏 ROM"}', '[{"extensions":[".gba"]}]');
    `);
    const localRow = db
      .prepare("SELECT kind, download, required, file, size, sha256, object, title, titles_json, detect_json FROM release_assets WHERE repo = 'github.com/o/s5' AND name = 'rom'")
      .get();
    assert.deepEqual(
      { ...localRow },
      {
        kind: "file",
        download: 0,
        required: 1,
        file: "",
        size: null,
        sha256: null,
        object: null,
        title: "GBA ROM",
        titles_json: '{"zh-CN":"GBA 游戏 ROM"}',
        detect_json: '[{"extensions":[".gba"]}]',
      },
    );
    const idx = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'idx_release_assets_detect'").get();
    assert.equal(idx?.name, "idx_release_assets_detect");
  } finally {
    db.close();
  }
});

test("0062_blog_handhelds_multi_soc updates handhelds guide in all four locales cleanly and idempotently", async () => {
  const migration = "0062_blog_handhelds_multi_soc.sql";
  const db = before(migration);
  try {
    apply(db, migration);
    const env = reader(db);
    for (const locale of ["en", "zh-CN", "zh-TW", "ja"] as const) {
      const post = await publishedPost(env as never, "handhelds", locale);
      assert.ok(post, `missing handhelds [${locale}]`);
      assert.equal(post.locale, locale);
      assert.match(post.body, /RG35XX Pro/);
      assert.match(post.body, /TRIMUI Brick Pro/);
      assert.match(post.body, /allwinner\/h700-lpddr3/);
      assert.doesNotMatch(post.body, /no longer drives the original R36S|不再支持原版 R36S|不再支援原版 R36S|ST7703\*\* パネルには対応していません/);
    }
    const beforeRev = db.prepare("SELECT revision FROM blog_posts WHERE slug = 'handhelds'").get() as { revision: number };
    apply(db, migration);
    const afterRev = db.prepare("SELECT revision FROM blog_posts WHERE slug = 'handhelds'").get() as { revision: number };
    assert.equal(afterRev.revision, beforeRev.revision);
  } finally {
    db.close();
  }
});

test("0063_handheld_catalog_dedupe migrates wants and ports from duplicate wiki IDs idempotently", () => {
  const migration = "0063_handheld_catalog_dedupe.sql";
  const db = before(migration);
  try {
    db.exec(`
      INSERT INTO wants (user_id, handheld, created_at) VALUES
        ('u1', 'wiki:GameForce_Chi', 100),
        ('u2', 'wiki:GameForce_Chi', 101),
        ('u2', 'gameforce', 102),
        ('u3', 'wiki:Anbernic_RG_ARC', 103);
      INSERT INTO handheld_ports (handheld, progress, estimated_release_date) VALUES
        ('wiki:Miyoo_Flip_V2', 'voting', NULL),
        ('wiki:BOYHOM_M17', 'developing', '2026-12-31'),
        ('sjgam-m17', 'voting', NULL);
    `);
    apply(db, migration);
    apply(db, migration);

    const wants = db.prepare("SELECT user_id, handheld FROM wants ORDER BY user_id, handheld").all() as Array<{ user_id: string; handheld: string }>;
    assert.deepEqual(
      wants.map((r) => ({ user_id: r.user_id, handheld: r.handheld })),
      [
        { user_id: "u1", handheld: "gameforce" },
        { user_id: "u2", handheld: "gameforce" },
        { user_id: "u3", handheld: "rg-arc-s" },
      ],
    );
    const ports = db.prepare("SELECT handheld, progress FROM handheld_ports ORDER BY handheld").all() as Array<{ handheld: string; progress: string }>;
    assert.deepEqual(
      ports.map((r) => ({ handheld: r.handheld, progress: r.progress })),
      [
        { handheld: "miyoo-355-flip", progress: "voting" },
        { handheld: "sjgam-m17", progress: "voting" },
      ],
    );
  } finally {
    db.close();
  }
});
