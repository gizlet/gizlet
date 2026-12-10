import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import type { Env } from "../../src/env.ts";
import { deletePrefix, pruneRevisions, pruneTagRevisions } from "../../src/r2.ts";

/** Just enough of an R2 bucket for list (with a delimiter, paged) and delete. */
function bucket(keys: string[], pageSize = 2) {
  const store = new Set(keys);
  return {
    store,
    async list({ prefix = "", delimiter, cursor }: { prefix?: string; delimiter?: string; cursor?: string }) {
      const under = [...store].filter((k) => k.startsWith(prefix)).sort();
      const entries = delimiter
        ? [...new Set(under.map((k) => (k.indexOf(delimiter, prefix.length) >= 0 ? k.slice(0, k.indexOf(delimiter, prefix.length) + 1) : k)))]
        : under;
      const from = Number(cursor ?? 0);
      const page = entries.slice(from, from + pageSize);
      return {
        objects: page.filter((k) => store.has(k)).map((key) => ({ key })),
        delimitedPrefixes: page.filter((k) => !store.has(k)),
        truncated: from + pageSize < entries.length,
        cursor: String(from + pageSize),
      };
    },
    async delete(k: string | string[]) {
      for (const key of [k].flat()) store.delete(key);
    },
  };
}

test("superseded revisions' package objects are deleted, newer ones and other tags kept", async () => {
  const root = "github.com/o/r/v1.0.0/packages/";
  const b = bucket([
    `${root}r1/a1/x.gzl`,
    `${root}r1/a2/x.gzl`,
    `${root}r2/b1/x.gzl`,
    `${root}r10/c1/x.gzl`,
    `${root}r3/d1/x.gzl`,
    `${root}r4/e1/x.gzl`,
    "github.com/o/r/v1.0.0/repo/store/icon.png",
    "github.com/o/r/v0.9.0/packages/r1/z/x.gzl",
  ]);
  await pruneRevisions({ BUCKET: b } as unknown as Env, "github.com/o/r", "v1.0.0", 4);
  assert.deepEqual([...b.store].sort(), [
    "github.com/o/r/v0.9.0/packages/r1/z/x.gzl",
    `${root}r10/c1/x.gzl`,
    `${root}r4/e1/x.gzl`,
    "github.com/o/r/v1.0.0/repo/store/icon.png",
  ]);
});

test("a prefix is deleted whole, however many pages it spans", async () => {
  const keys = Array.from({ length: 9 }, (_, i) => `github.com/o/r/v1/packages/r1/k${i}`);
  const b = bucket([...keys, "github.com/o/r/v2/repo/icon.png"]);
  await deletePrefix({ BUCKET: b } as unknown as Env, "github.com/o/r/v1/");
  assert.deepEqual([...b.store], ["github.com/o/r/v2/repo/icon.png"]);
});

test("pruneTagRevisions preserves source revisions referenced by pending promotions until they settle", async () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(`
      CREATE TABLE releases (repo TEXT NOT NULL, tag TEXT NOT NULL, status TEXT NOT NULL, PRIMARY KEY (repo, tag));
      CREATE TABLE promoted_releases (repo TEXT NOT NULL, tag TEXT NOT NULL, source_tag TEXT NOT NULL, source_revision INTEGER NOT NULL, PRIMARY KEY (repo, tag));
      INSERT INTO releases VALUES
        ('github.com/o/r', 'v1.0.0-dev.1', 'ready'),
        ('github.com/o/r', 'v1.0.0', 'pending');
      INSERT INTO promoted_releases VALUES ('github.com/o/r', 'v1.0.0', 'v1.0.0-dev.1', 2);
    `);
    const fakeDb = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({
          all: async () => ({ results: db.prepare(sql).all(...(args as never[])) }),
        }),
      }),
    };
    const root = "github.com/o/r/v1.0.0-dev.1/packages/";
    const b = bucket([
      `${root}r1/a/pkg.gzl`,
      `${root}r2/b/pkg.gzl`,
      `${root}r3/c/pkg.gzl`,
    ]);
    const env = { DB: fakeDb, BUCKET: b } as unknown as Env;

    // Republishing v1.0.0-dev.1 as r3 while v1.0.0 promotion from r2 is still pending keeps r2 and drops r1.
    await pruneTagRevisions(env, "github.com/o/r", "v1.0.0-dev.1", 3);
    assert.deepEqual([...b.store].sort(), [`${root}r2/b/pkg.gzl`, `${root}r3/c/pkg.gzl`]);

    // Once v1.0.0 settles as ready, r2 is pruned cleanly.
    db.exec("UPDATE releases SET status = 'ready' WHERE repo = 'github.com/o/r' AND tag = 'v1.0.0'");
    await pruneTagRevisions(env, "github.com/o/r", "v1.0.0-dev.1", 3);
    assert.deepEqual([...b.store].sort(), [`${root}r3/c/pkg.gzl`]);
  } finally {
    db.close();
  }
});
