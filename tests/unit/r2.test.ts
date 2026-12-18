import assert from "node:assert/strict";
import { test } from "node:test";
import type { Env } from "../../src/env.ts";
import { deletePrefix, pruneRevisions, TAINTED_LINEAGE_CTE } from "../../src/r2.ts";
import { createTestPg } from "./pg-test.ts";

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

test("TAINTED_LINEAGE_CTE closes legacy pre-migration package_lineage graphs in both directions", async () => {
  const db = await createTestPg();
  try {
    await db.pglite.exec(`
      INSERT INTO gizlets (repo, owner, name_repo, app_id, name, created_at, updated_at, checked_at)
      VALUES ('github.com/o/legacy', 'o', 'legacy', 'io.gizlet.legacy', 'Legacy', to_timestamp(1), to_timestamp(1), to_timestamp(1));
      INSERT INTO releases (repo, tag, version, revision, status, source, spec_json, published_at, updated_at)
      VALUES
        ('github.com/o/legacy', 'v1.0.0-dev.1', '1.0.0-dev.1', 1, 'ready', 'uploaded', '{}'::jsonb, to_timestamp(1), to_timestamp(1)),
        ('github.com/o/legacy', 'v1.0.0', '1.0.0', 1, 'ready', 'uploaded', '{}'::jsonb, to_timestamp(2), to_timestamp(2));
      INSERT INTO packages (repo, tag, revision, target, tier, file, entry, sha256, size, object)
      VALUES
        ('github.com/o/legacy', 'v1.0.0-dev.1', 1, 'aarch64-unknown-linux-gnu', 'lite', 'a.gzl', 'bin/a', 'sha_dev', 10, 'obj1'),
        ('github.com/o/legacy', 'v1.0.0', 1, 'aarch64-unknown-linux-gnu', 'lite', 'a.gzl', 'bin/a', 'sha_rewritten_stable', 10, 'obj2');
      INSERT INTO package_lineage (repo, tag, source_sha256)
      VALUES ('github.com/o/legacy', 'v1.0.0', 'sha_dev');
    `);
    const fromDev = (
      await db.pool.query<{ sha256: string }>(`${TAINTED_LINEAGE_CTE} SELECT sha256 FROM tainted ORDER BY sha256`, [
        "github.com/o/legacy",
        "v1.0.0-dev.1",
        1,
      ])
    ).rows.map((r) => r.sha256);
    assert.deepEqual(fromDev, ["sha_dev", "sha_rewritten_stable"]);

    const fromStable = (
      await db.pool.query<{ sha256: string }>(`${TAINTED_LINEAGE_CTE} SELECT sha256 FROM tainted ORDER BY sha256`, [
        "github.com/o/legacy",
        "v1.0.0",
        1,
      ])
    ).rows.map((r) => r.sha256);
    assert.deepEqual(fromStable, ["sha_dev", "sha_rewritten_stable"]);
  } finally {
    await db.close();
  }
});
