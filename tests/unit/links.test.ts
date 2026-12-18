import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { Pool } from "pg";
import type { Env } from "../../src/env.ts";
import { createTestPg, seedUser, testEnv } from "./pg-test.ts";
import {
  adoptRepositoryId,
  bindLinks,
  claimLink,
  currentLink,
  DEFAULT_LINK_MIN_LENGTH,
  gizletKey,
  LINK_MAX,
  LINK_MIN,
  linkProblem,
  minLengthOf,
  normalizeLinkId,
  releaseLink,
  RESERVED,
  resolveLink,
  sameGizlet,
} from "../../src/links.ts";

test("short link ids: lowercase letters, digits and single hyphens, from a letter to a letter or digit", () => {
  for (const ok of ["browser", "rocket-snail", "a1b", "x-1-y", "abc", "a".repeat(LINK_MAX)]) assert.equal(linkProblem(ok), null, ok);
  for (const bad of ["1abc", "-abc", "abc-", "ab--cd", "ab_cd", "ab.cd", "ab cd", "Abc", "über", ""]) assert.equal(linkProblem(bad), "format", bad);
  assert.equal(linkProblem("a".repeat(LINK_MAX + 1)), "too_long");
});

test("ids are compared lowercase", () => {
  assert.equal(normalizeLinkId("  Browser "), "browser");
  assert.equal(linkProblem(normalizeLinkId("Rocket-Snail")), null);
});

test("each account has a minimum length, 6 unless an admin changed it, never under 3", () => {
  assert.equal(DEFAULT_LINK_MIN_LENGTH, 6);
  assert.equal(minLengthOf(null), 6);
  assert.equal(minLengthOf(undefined), 6);
  assert.equal(minLengthOf(3), 3);
  assert.equal(linkProblem("snail", minLengthOf(null)), "too_short");
  assert.equal(linkProblem("snails", minLengthOf(null)), null);
  assert.equal(linkProblem("tea", 3), null);
  // The global minimum holds whatever the account's.
  assert.equal(linkProblem("ab", 1), "too_short");
  assert.equal(LINK_MIN, 3);
});

test("the site's own paths and kept words are reserved", () => {
  for (const id of ["account", "login", "device", "devices", "explore", "install", "flash", "open", "static", "admin", "api", "settings", "store", "gizlet", "help", "about"]) {
    assert.equal(linkProblem(id, 3), "reserved", id);
  }
  assert.ok(RESERVED.has("me") && RESERVED.has("u"));
  // Every single-segment path src/site.ts routes is reserved.
  const site = readFileSync(new URL("../../src/site.ts", import.meta.url), "utf8");
  const routes = [...site.matchAll(/site\.get\("\/([a-z][a-z0-9-]*)[/"]/g)].map((m) => m[1]!);
  assert.ok(routes.length >= 8);
  for (const r of routes) assert.ok(RESERVED.has(r), `${r} is routed but not reserved`);
});

test("a link belongs to a gizlet by GitHub repository id where both know it, else by repository", () => {
  const g = { repo: "github.com/a/b", repository_id: 42 };
  assert.equal(gizletKey(g), "id:42");
  assert.equal(gizletKey({ repo: "github.com/a/c", repository_id: null }), "repo:github.com/a/c");
  assert.equal(sameGizlet({ gizlet: "id:42" }, { repo: "github.com/a/renamed", repository_id: 42 }), true);
  assert.equal(sameGizlet({ gizlet: "id:43" }, g), false);
  // Set before GitHub's id was known.
  assert.equal(sameGizlet({ gizlet: "repo:github.com/a/b" }, g), true);
  assert.equal(sameGizlet({ gizlet: "repo:github.com/a/c" }, { repo: "github.com/a/c", repository_id: null }), true);
});

// --- Claims against Postgres (PGlite) ---------------------------------------------------------------

async function insertGizlet(pool: Pool, repo: string, repository_id: number | null, updatedAt = 0) {
  const parts = repo.split("/");
  const owner = parts[1] ?? "o";
  const nameRepo = parts[2] ?? "r";
  const ts = new Date(updatedAt);
  await pool.query(
    `INSERT INTO gizlets (repo, owner, name_repo, repository_id, app_id, name, visibility, created_at, updated_at, checked_at)
     VALUES ($1, $2, $3, $4, $5, $6, 'listed', $7, $7, $7)`,
    [repo, owner, nameRepo, repository_id, `dev.${owner}.${nameRepo}`, nameRepo, ts],
  );
}

async function setup(...gizlets: { repo: string; repository_id: number | null }[]) {
  const pg = await createTestPg();
  for (const id of ["u1", "u2", "user"]) await seedUser(pg.pool, id);
  for (const g of gizlets) await insertGizlet(pg.pool, g.repo, g.repository_id);
  const env = testEnv(pg.pool) as unknown as Env;
  return { pool: pg.pool, env, close: pg.close };
}

const a = { repo: "github.com/o/a", repository_id: 1 };
const b = { repo: "github.com/o/b", repository_id: 2 };

test("two gizlets claiming one id at once: one wins, the other is told it is taken", async () => {
  const { pool, env, close } = await setup(a, b);
  try {
    const results = await Promise.all([claimLink(env, a, "shared", "u1"), claimLink(env, b, "shared", "u2")]);
    assert.deepEqual(results.map((r) => r.ok).sort(), [false, true]);
    const winner = results[0]!.ok ? a : b;
    assert.deepEqual((await pool.query("SELECT gizlet, expires_at FROM links WHERE id = 'shared'")).rows[0], { gizlet: gizletKey(winner), expires_at: null });
  } finally {
    await close();
  }
});

test("one gizlet claiming two ids at once keeps one current id; the other is held for it", async () => {
  const { pool, env, close } = await setup(a, b);
  try {
    const results = await Promise.all([claimLink(env, a, "first", "u1"), claimLink(env, a, "second", "u1")]);
    assert.ok(results.every((r) => r.ok));
    const rows = (await pool.query<{ id: string; expires_at: Date | null }>("SELECT id, expires_at FROM links ORDER BY id")).rows;
    assert.equal(rows.filter((r) => r.expires_at === null).length, 1);
    assert.equal(rows.length, 2);
    // The held one is still this gizlet's: nobody else can take it, and it can be taken back.
    const held = rows.find((r) => r.expires_at !== null)!.id;
    assert.deepEqual(await claimLink(env, b, held, "u2"), { ok: false, code: "taken" });
    assert.deepEqual(await claimLink(env, a, held, "u1"), { ok: true, id: held });
    assert.equal(await currentLink(env, a), held);
  } finally {
    await close();
  }
});

test("a lapsed id is free again, and an admin moves a live one", async () => {
  const { pool, env, close } = await setup(a, b);
  try {
    await claimLink(env, a, "old-one", "u1");
    await releaseLink(env, a);
    assert.deepEqual(await claimLink(env, b, "old-one", "u2"), { ok: false, code: "taken" });
    await pool.query("UPDATE links SET expires_at = to_timestamp(1) WHERE id = 'old-one'");
    assert.deepEqual(await claimLink(env, b, "old-one", "u2"), { ok: true, id: "old-one" });
    assert.deepEqual(await claimLink(env, a, "old-one", null, true), { ok: true, id: "old-one" });
    assert.equal(await currentLink(env, a), "old-one");
    assert.equal(await currentLink(env, b), null);
  } finally {
    await close();
  }
});

test("a late claim cannot reserve an id for a deleted gizlet", async () => {
  const { pool, env, close } = await setup(a, b);
  try {
    await pool.query("DELETE FROM gizlets WHERE repo = $1", [a.repo]);
    assert.deepEqual(await claimLink(env, a, "available", "user"), { ok: false, code: "not_found" });
    assert.deepEqual(await claimLink(env, b, "available", "user"), { ok: true, id: "available" });
  } finally {
    await close();
  }
});

test("a link follows its repository's id, never another repository created at its path", async () => {
  const { pool, env, close } = await setup();
  try {
    await insertGizlet(pool, "github.com/o/a", 1);
    await claimLink(env, a, "follow-me", "u1");
    assert.equal((await resolveLink(env, "follow-me"))?.gizlet.repo, "github.com/o/a");
    // Renamed: found by its id under the new name.
    await pool.query("UPDATE gizlets SET repo = 'github.com/o/renamed'");
    assert.equal((await resolveLink(env, "follow-me"))?.gizlet.repo, "github.com/o/renamed");
    // Deleted, and another repository created at the old path: the link leads nowhere.
    await pool.query("DELETE FROM gizlets");
    await insertGizlet(pool, "github.com/o/a", 99);
    assert.equal(await resolveLink(env, "follow-me"), null);
  } finally {
    await close();
  }
});

test("a gizlet indexed without GitHub's id takes the one GitHub confirms, and so do its links", async () => {
  const { pool, env, close } = await setup();
  try {
    await insertGizlet(pool, "github.com/o/web", null);
    await insertGizlet(pool, "github.com/o/other", null);
    await pool.query(
      `INSERT INTO releases (repo, tag, version, status, spec_json, published_at, updated_at, repository_id)
       VALUES ('github.com/o/web', 'v1.0.0', '1.0.0', 'ready', '{}'::jsonb, to_timestamp(0), to_timestamp(0), NULL),
              ('github.com/o/other', 'v1.0.0', '1.0.0', 'ready', '{}'::jsonb, to_timestamp(0), to_timestamp(0), NULL)`,
    );
    const web = { repo: "github.com/o/web", repository_id: null };
    await claimLink(env, web, "early-one", "u1");
    assert.equal((await pool.query<{ gizlet: string }>("SELECT gizlet FROM links WHERE id = 'early-one'")).rows[0]!.gizlet, "repo:github.com/o/web");
    // Setting a link again: the permission check returned GitHub's id 7.
    const bound = await adoptRepositoryId(env, web, 7);
    assert.equal(bound.repository_id, 7);
    assert.equal((await pool.query<{ repository_id: number }>("SELECT repository_id FROM gizlets WHERE repo = 'github.com/o/web'")).rows[0]!.repository_id, 7);
    // Its releases indexed while the id was unknown are not taken for that repository's: the path
    // may have changed hands since. They are indexed again under the id (src/api.ts, src/registry.ts).
    assert.deepEqual(
      (await pool.query("SELECT repo, repository_id FROM releases ORDER BY repo")).rows,
      [
        { repo: "github.com/o/other", repository_id: null },
        { repo: "github.com/o/web", repository_id: null },
      ],
    );
    assert.deepEqual(await claimLink(env, bound, "later-one", "u1"), { ok: true, id: "later-one" });
    assert.deepEqual(
      (await pool.query("SELECT id, gizlet FROM links ORDER BY id")).rows,
      [
        { id: "early-one", gizlet: "id:7" },
        { id: "later-one", gizlet: "id:7" },
      ],
    );
    // The repository is deleted and another is indexed at its path: neither link leads there.
    await pool.query("DELETE FROM gizlets");
    await insertGizlet(pool, "github.com/o/web", null);
    assert.equal(await resolveLink(env, "later-one"), null);
    assert.equal(await resolveLink(env, "early-one"), null);
  } finally {
    await close();
  }
});

test("adopting an id that already has a current link keeps one current link, holding the path's", async () => {
  const { pool, env, close } = await setup({ repo: "github.com/o/old", repository_id: 7 });
  try {
    // Linked under its old name, then indexed from the web under its new one and linked there too.
    await claimLink(env, { repo: "github.com/o/old", repository_id: 7 }, "by-id", "u1");
    const renamed = { repo: "github.com/o/new", repository_id: null };
    await insertGizlet(pool, "github.com/o/new", null, 1000);
    await claimLink(env, renamed, "by-path", "u1");
    const bound = await adoptRepositoryId(env, renamed, 7);
    const rows = (await pool.query<{ id: string; gizlet: string; expires_at: Date | null }>("SELECT id, gizlet, expires_at FROM links ORDER BY id")).rows;
    assert.deepEqual(
      rows.map((r) => [r.id, r.gizlet, r.expires_at === null]),
      [
        ["by-id", "id:7", true],
        ["by-path", "id:7", false],
      ],
    );
    assert.equal(await currentLink(env, bound), "by-id");
    // Both still lead to the repository, under its new name.
    assert.equal((await resolveLink(env, "by-path"))?.gizlet.repo, "github.com/o/new");
  } finally {
    await close();
  }
});

test("links set before the id was known move onto it when indexing learns it", async () => {
  const { pool, env, close } = await setup();
  try {
    await insertGizlet(pool, "github.com/o/web", null);
    await claimLink(env, { repo: "github.com/o/web", repository_id: null }, "set-by-admin", null, true);
    // What src/registry.ts indexRelease runs inside its transaction when a publish brings the id.
    await pool.query("UPDATE gizlets SET repository_id = 9");
    await bindLinks(pool, "github.com/o/web", 9);
    assert.equal((await pool.query<{ gizlet: string }>("SELECT gizlet FROM links WHERE id = 'set-by-admin'")).rows[0]!.gizlet, "id:9");
    // Another repository at the path later is not its target.
    await pool.query("DELETE FROM gizlets");
    await insertGizlet(pool, "github.com/o/web", 10);
    assert.equal(await resolveLink(env, "set-by-admin"), null);
  } finally {
    await close();
  }
});

test("an unreleased hosted gizlet can reserve a Gizlet ID before its first release, resolving once indexed", async () => {
  const { pool, env, close } = await setup(a);
  try {
    const hosted = { repo: "gizlet.io/alice/rocket", repository_id: 1_000_000_000_001 };
    const deletedHosted = { repo: "gizlet.io/alice/gone", repository_id: 1_000_000_000_002 };
    await pool.query(
      `INSERT INTO hosted_gizlets (repo, owner, slug, app_id, name, repository_id, version, created_at, deleted_at)
       VALUES ($1, 'alice', 'rocket', 'io.gizlet.rocket', 'Rocket', $2, '1.0.0', to_timestamp(0), NULL),
              ($3, 'alice', 'gone', 'io.gizlet.gone', 'Gone', $4, '1.0.0', to_timestamp(0), to_timestamp(100))`,
      [hosted.repo, hosted.repository_id, deletedHosted.repo, deletedHosted.repository_id],
    );

    // Deleted hosted gizlet cannot reserve a Gizlet ID.
    assert.deepEqual(await claimLink(env, deletedHosted, "gone-id", "u1"), { ok: false, code: "not_found" });

    // Active unreleased hosted gizlet reserves its Gizlet ID.
    assert.deepEqual(await claimLink(env, hosted, "rocket-id", "u1"), { ok: true, id: "rocket-id" });
    assert.equal(await currentLink(env, hosted), "rocket-id");
    // Cannot be taken by another gizlet while reserved, and does not resolve publicly until indexed.
    assert.deepEqual(await claimLink(env, a, "rocket-id", "u2"), { ok: false, code: "taken" });
    assert.equal(await resolveLink(env, "rocket-id"), null);

    // Once indexed into gizlets, the reserved Gizlet ID resolves immediately.
    await insertGizlet(pool, hosted.repo, hosted.repository_id);
    assert.equal((await resolveLink(env, "rocket-id"))?.gizlet.repo, hosted.repo);
  } finally {
    await close();
  }
});
