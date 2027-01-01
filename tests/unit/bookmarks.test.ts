import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addBookmark,
  listBookmarks,
  MAX_BOOKMARKS,
  mergeBookmarks,
  normalizeBookmarkRepo,
  removeBookmark,
} from "../../src/bookmarks.ts";
import type { Env } from "../../src/env.ts";
import {
  applyBookmarkDelta,
  normalizeBookmarkKey,
  parseLocalBookmarks,
  pruneLocalBookmarks,
  readLocalBookmarks,
  SAVED_KEY,
  writeLocalBookmarks,
} from "../../public/static/app/behaviors/featured.js";
import { createTestPg, seedUser, testEnv } from "./pg-test.ts";

async function seedGizlet(
  pool: Awaited<ReturnType<typeof createTestPg>>["pool"],
  repo: string,
  opts: { visibility?: string; kind?: string; latestTag?: string | null } = {},
) {
  const [, owner, nameRepo] = repo.split("/");
  const visibility = opts.visibility ?? "listed";
  const kind = opts.kind ?? "app";
  const latestTag = opts.latestTag === undefined ? "v1.0.0" : opts.latestTag;
  await pool.query(
    `INSERT INTO gizlets (repo, owner, name_repo, app_id, name, kind, visibility, latest_tag, created_at, updated_at, checked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now(), now(), now())`,
    [repo, owner, nameRepo, `dev.${owner}.${nameRepo}`, nameRepo, kind, visibility, latestTag],
  );
}

test("normalizeBookmarkRepo and frontend normalizeBookmarkKey agree on case normalization and validation", () => {
  const cases: Array<[string, string | null]> = [
    ["github.com/Gizlet/Overeaten", "github.com/gizlet/overeaten"],
    ["  GITHUB.COM/Fixture-Org/ROM-GBA.Fixture_1  ", "github.com/fixture-org/rom-gba.fixture_1"],
    ["Gizlet.IO/Alice-1/My-Game", "gizlet.io/alice-1/my-game"],
    ["github.com/owner/.", null],
    ["github.com/owner/..", null],
    ["github.com/-bad/repo", null],
    ["gizlet.io/bad--handle/game", null],
    ["gizlet.io/bad-/game", null],
    ["example.com/owner/repo", null],
    ["github.com/owner/repo/extra", null],
    ["github.com/owner", null],
    [`github.com/owner/${"a".repeat(200)}`, null],
  ];
  for (const [input, expected] of cases) {
    assert.equal(normalizeBookmarkRepo(input), expected, `backend: ${input}`);
    assert.equal(normalizeBookmarkKey(input), expected, `frontend: ${input}`);
  }
  assert.equal(normalizeBookmarkKey(null), null);
  assert.equal(normalizeBookmarkKey(123), null);
});

test("parseLocalBookmarks, readLocalBookmarks and writeLocalBookmarks normalize uppercase keys and never swallow write failures", () => {
  const parsed = parseLocalBookmarks(
    JSON.stringify([
      "GITHUB.COM/Fixture-Org/Rocket-Snail",
      "github.com/fixture-org/rocket-snail",
      "bad/key",
      "Gizlet.IO/Owner/Blue",
      "github.com/owner/..",
    ]),
  );
  assert.deepEqual(parsed, {
    keys: ["github.com/fixture-org/rocket-snail", "gizlet.io/owner/blue"],
    normalized: true,
  });
  assert.deepEqual(parseLocalBookmarks("{corrupt"), { keys: [], normalized: false });

  // readLocalBookmarks normalizes legacy uppercase keys in place when storage is writable.
  const store = new Map<string, string>([
    [SAVED_KEY, JSON.stringify(["GITHUB.COM/Fixture-Org/Rocket-Snail"])],
  ]);
  const memoryStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  };
  assert.deepEqual(readLocalBookmarks(memoryStorage), {
    keys: ["github.com/fixture-org/rocket-snail"],
    unreadable: false,
  });
  assert.equal(store.get(SAVED_KEY), JSON.stringify(["github.com/fixture-org/rocket-snail"]));

  // writeLocalBookmarks removes the key when cleared and returns false when storage throws.
  assert.equal(writeLocalBookmarks([], memoryStorage), true);
  assert.equal(store.has(SAVED_KEY), false);

  const blockedStorage = {
    getItem: () => { throw new Error("SecurityError"); },
    setItem: () => { throw new Error("QuotaExceededError"); },
    removeItem: () => { throw new Error("SecurityError"); },
  };
  assert.deepEqual(readLocalBookmarks(blockedStorage), { keys: [], unreadable: true });
  assert.equal(writeLocalBookmarks(["github.com/fixture-org/rocket-snail"], blockedStorage), false);

  // Accessing globalThis.localStorage when its property getter throws must be caught safely.
  const originalDesc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() { throw new Error("SecurityError: storage denied"); },
  });
  try {
    assert.deepEqual(readLocalBookmarks(), { keys: [], unreadable: true });
    assert.equal(writeLocalBookmarks(["github.com/fixture-org/rocket-snail"]), false);
    assert.deepEqual(pruneLocalBookmarks(["github.com/fixture-org/rocket-snail"]), {
      remaining: [],
      pruned: false,
      failed: false,
    });
  } finally {
    if (originalDesc) Object.defineProperty(globalThis, "localStorage", originalDesc);
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }

  // Pruning only submitted keys preserves concurrent additions from another tab and removes the key when empty.
  store.set(SAVED_KEY, JSON.stringify(["github.com/fixture-org/rocket-snail", "github.com/fixture-org/hello-gizlet"]));
  assert.deepEqual(pruneLocalBookmarks(["github.com/fixture-org/rocket-snail"], memoryStorage), {
    remaining: ["github.com/fixture-org/hello-gizlet"],
    pruned: true,
    failed: false,
  });
  assert.equal(store.get(SAVED_KEY), JSON.stringify(["github.com/fixture-org/hello-gizlet"]));
  assert.deepEqual(pruneLocalBookmarks(["github.com/fixture-org/hello-gizlet"], memoryStorage), {
    remaining: [],
    pruned: true,
    failed: false,
  });
  assert.equal(store.has(SAVED_KEY), false);

  // Readable-but-unwritable storage reports prune failure instead of claiming the key was cleared.
  const readOnlyStorage = {
    getItem: (k: string) => (k === SAVED_KEY ? JSON.stringify(["github.com/fixture-org/rocket-snail"]) : null),
    setItem: () => { throw new Error("SecurityError"); },
    removeItem: () => { throw new Error("SecurityError"); },
  };
  assert.deepEqual(pruneLocalBookmarks(["github.com/fixture-org/rocket-snail"], readOnlyStorage), {
    remaining: ["github.com/fixture-org/rocket-snail"],
    pruned: false,
    failed: true,
  });

  // Concurrent cross-tab deltas merge additively instead of clobbering each other's bookmarks.
  const tabA = new Set(["github.com/o/a"]);
  const tabB = new Set(["github.com/o/b"]);
  const tabAAfterB = applyBookmarkDelta(tabA, { type: "set", key: "github.com/o/b", saved: true })!;
  const tabBAfterA = applyBookmarkDelta(tabB, { type: "set", key: "github.com/o/a", saved: true })!;
  assert.deepEqual([...tabAAfterB].sort(), ["github.com/o/a", "github.com/o/b"]);
  assert.deepEqual([...tabBAfterA].sort(), ["github.com/o/a", "github.com/o/b"]);
  const afterRemove = applyBookmarkDelta(tabAAfterB, { type: "set", key: "github.com/o/a", saved: false })!;
  assert.deepEqual([...afterRemove], ["github.com/o/b"]);
});

test("bookmarks CRUD is private per user, idempotent, ordered newest-first, and isolated from likes", async () => {
  const db = await createTestPg();
  try {
    await seedUser(db.pool, "u1");
    await seedUser(db.pool, "u2");
    await seedGizlet(db.pool, "github.com/o/first");
    await seedGizlet(db.pool, "gizlet.io/o/second");
    const env = testEnv(db.pool) as unknown as Env;

    assert.deepEqual(await addBookmark(env, "u1", "github.com/o/first"), { added: true });
    assert.deepEqual(await addBookmark(env, "u1", "github.com/o/first"), { added: false });
    await db.pool.query(
      "UPDATE bookmarks SET created_at = now() - interval '10 seconds' WHERE user_id = 'u1' AND repo = 'github.com/o/first'",
    );
    assert.deepEqual(await addBookmark(env, "u1", "gizlet.io/o/second"), { added: true });

    // Private per account and newest-first.
    assert.deepEqual(await listBookmarks(env, "u1"), ["gizlet.io/o/second", "github.com/o/first"]);
    assert.deepEqual(await listBookmarks(env, "u2"), []);

    // Never mutates gizlets.like_count.
    const likes = (await db.pool.query<{ like_count: number }>("SELECT like_count FROM gizlets WHERE repo = 'github.com/o/first'")).rows[0]!;
    assert.equal(likes.like_count, 0);

    // Missing FK gizlet returns structured not_found problem.
    assert.deepEqual(await addBookmark(env, "u1", "github.com/o/missing"), { problem: "not_found" });

    // Idempotent removal works even after a gizlet becomes unpublished.
    await db.pool.query("UPDATE gizlets SET visibility = 'unpublished' WHERE repo = 'gizlet.io/o/second'");
    assert.equal(await removeBookmark(env, "u1", "gizlet.io/o/second"), true);
    assert.equal(await removeBookmark(env, "u1", "gizlet.io/o/second"), false);
    assert.deepEqual(await listBookmarks(env, "u1"), ["github.com/o/first"]);
  } finally {
    await db.close();
  }
});

test("mergeBookmarks normalizes, deduplicates, preserves local order, skips ineligible entries, and enforces MAX_BOOKMARKS", async () => {
  const db = await createTestPg();
  try {
    await seedUser(db.pool, "u1");
    await seedGizlet(db.pool, "github.com/o/existing");
    await seedGizlet(db.pool, "github.com/o/alpha");
    await seedGizlet(db.pool, "gizlet.io/o/beta");
    await seedGizlet(db.pool, "github.com/o/hidden", { visibility: "unpublished" });
    await seedGizlet(db.pool, "github.com/o/blocked", { visibility: "blocked" });
    await seedGizlet(db.pool, "github.com/o/rt", { kind: "runtime" });
    await seedGizlet(db.pool, "github.com/o/unreleased", { latestTag: null });
    const env = testEnv(db.pool) as unknown as Env;

    await addBookmark(env, "u1", "github.com/o/existing");
    await db.pool.query(
      "UPDATE bookmarks SET created_at = now() - interval '1 minute' WHERE user_id = 'u1' AND repo = 'github.com/o/existing'",
    );

    const merged = await mergeBookmarks(env, "u1", [
      "GITHUB.COM/O/Existing",
      "github.com/O/Alpha",
      "github.com/o/alpha",
      "Gizlet.IO/O/Beta",
      "github.com/o/hidden",
      "github.com/o/blocked",
      "github.com/o/rt",
      "github.com/o/unreleased",
      "github.com/o/does-not-exist",
      "not-a-valid-key",
    ]);

    assert.deepEqual(merged.added, ["github.com/o/alpha", "gizlet.io/o/beta"]);
    assert.deepEqual(merged.bookmarks, ["gizlet.io/o/beta", "github.com/o/alpha", "github.com/o/existing"]);
    assert.deepEqual(merged.skipped, [
      "not-a-valid-key",
      "github.com/o/hidden",
      "github.com/o/blocked",
      "github.com/o/rt",
      "github.com/o/unreleased",
      "github.com/o/does-not-exist",
    ]);
    assert.equal(merged.limit_reached, false);

    // Re-merging the same valid repos is a clean idempotent no-op.
    const again = await mergeBookmarks(env, "u1", ["github.com/o/alpha", "gizlet.io/o/beta"]);
    assert.deepEqual(again.added, []);
    assert.deepEqual(again.skipped, []);
    assert.equal(again.limit_reached, false);
  } finally {
    await db.close();
  }
});

test("addBookmark and mergeBookmarks enforce MAX_BOOKMARKS while keeping idempotent re-adds working at the cap", async () => {
  const db = await createTestPg();
  try {
    await seedUser(db.pool, "u-cap");
    const env = testEnv(db.pool) as unknown as Env;

    // Seed MAX_BOOKMARKS + 2 gizlets in one bulk query and bookmark MAX_BOOKMARKS - 1 of them.
    const total = MAX_BOOKMARKS + 2;
    await db.pool.query(
      `INSERT INTO gizlets (repo, owner, name_repo, app_id, name, kind, visibility, latest_tag, created_at, updated_at, checked_at)
       SELECT 'github.com/o/g' || i, 'o', 'g' || i, 'dev.o.g' || i, 'G' || i, 'app', 'listed', 'v1.0.0', now(), now(), now()
         FROM generate_series(1, $1) AS s(i)`,
      [total],
    );
    await db.pool.query(
      `INSERT INTO bookmarks (user_id, repo, created_at)
       SELECT 'u-cap', 'github.com/o/g' || i, now() - ((($1 - i) + 10) * interval '1 second')
         FROM generate_series(1, $1) AS s(i)`,
      [MAX_BOOKMARKS - 1],
    );

    // Merging 3 new repos when only 1 slot remains keeps the newest candidate (g502) and skips g500, g501.
    const merged = await mergeBookmarks(env, "u-cap", [
      `github.com/o/g${MAX_BOOKMARKS}`,
      `github.com/o/g${MAX_BOOKMARKS + 1}`,
      `github.com/o/g${MAX_BOOKMARKS + 2}`,
    ]);
    assert.equal(merged.limit_reached, true);
    assert.deepEqual(merged.added, [`github.com/o/g${MAX_BOOKMARKS + 2}`]);
    assert.deepEqual(merged.skipped, [`github.com/o/g${MAX_BOOKMARKS}`, `github.com/o/g${MAX_BOOKMARKS + 1}`]);
    assert.equal(merged.bookmarks.length, MAX_BOOKMARKS);
    assert.equal(merged.bookmarks[0], `github.com/o/g${MAX_BOOKMARKS + 2}`);

    // At the cap: adding a new repo fails with too_many_bookmarks, re-adding an existing one succeeds idempotently.
    assert.deepEqual(await addBookmark(env, "u-cap", `github.com/o/g${MAX_BOOKMARKS}`), { problem: "too_many_bookmarks" });
    assert.deepEqual(await addBookmark(env, "u-cap", "github.com/o/g1"), { added: false });

    // Removing one frees a slot.
    assert.equal(await removeBookmark(env, "u-cap", "github.com/o/g1"), true);
    assert.deepEqual(await addBookmark(env, "u-cap", `github.com/o/g${MAX_BOOKMARKS}`), { added: true });
  } finally {
    await db.close();
  }
});
