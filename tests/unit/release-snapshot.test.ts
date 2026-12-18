// The guard refreshLatest writes behind (src/release-snapshot.ts), on the Postgres schema in PGlite.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Pool } from "pg";
import { releasesSnapshot, releasesSnapshotSql } from "../../src/release-snapshot.ts";
import { createTestPg } from "./pg-test.ts";

async function database() {
  const pg = await createTestPg();
  await pg.pool.query(
    "INSERT INTO gizlets (repo, owner, name_repo, app_id, name, created_at, updated_at, checked_at) VALUES ('github.com/o/g', 'o', 'g', 'dev.o.g', 'g', to_timestamp(0), to_timestamp(0), to_timestamp(0))",
  );
  return pg;
}

const addRelease = (pool: Pool, tag: string, status: string, publish: boolean) =>
  pool.query(
    "INSERT INTO releases (repo, tag, version, status, spec_json, published_at, updated_at) VALUES ('github.com/o/g', $1, $2, $3, $4::jsonb, to_timestamp(0), to_timestamp(0))",
    [tag, tag.slice(1), status, JSON.stringify(publish ? {} : { publish: false })],
  );

const read = async (pool: Pool) =>
  releasesSnapshot((await pool.query<{ tag: string; revision: number; status: string }>("SELECT tag, revision, status FROM releases WHERE repo = 'github.com/o/g'")).rows);

/** refreshLatest's guarded write of the publish flag it derived from the releases it read. */
const write = async (pool: Pool, publish: boolean, snapshot: string) =>
  (await pool.query(`UPDATE gizlets SET publish = $1 WHERE repo = $2 AND ${releasesSnapshotSql("$2")} = $3`, [publish, "github.com/o/g", snapshot])).rowCount ?? 0;

const publishFlag = async (pool: Pool) => (await pool.query<{ publish: boolean }>("SELECT publish FROM gizlets")).rows[0]!.publish;

test("the fingerprint in SQL matches the one in the Worker", async () => {
  const { pool, close } = await database();
  try {
    assert.equal((await pool.query<{ s: string }>(`SELECT ${releasesSnapshotSql("'github.com/o/g'")} AS s`)).rows[0]!.s, "");
    assert.equal(await read(pool), "");
    await addRelease(pool, "v1.0.0", "ready", true);
    await addRelease(pool, "v1.10.0", "failed", false);
    await addRelease(pool, "v1.2.0", "checking", true);
    assert.equal((await pool.query<{ s: string }>(`SELECT ${releasesSnapshotSql("'github.com/o/g'")} AS s`)).rows[0]!.s, await read(pool));
  } finally {
    await close();
  }
});

test("an older refresh that overlaps a newer one cannot undo its opt-out", async () => {
  const { pool, close } = await database();
  try {
    await addRelease(pool, "v1.0.0", "ready", true);
    // Refresh A reads the releases (only v1.0.0, which publishes) and pauses before writing.
    const stale = await read(pool);
    // v2.0.0 opts out, and refresh B, which read it, writes publish = false.
    await addRelease(pool, "v2.0.0", "checking", false);
    assert.equal(await write(pool, false, await read(pool)), 1);
    // A resumes: its write is refused, so it reads again (and derives false this time).
    assert.equal(await write(pool, true, stale), 0);
    assert.equal(await publishFlag(pool), false);
    // A release changing state since it was read also refuses the write.
    const checking = await read(pool);
    await pool.query("UPDATE releases SET status = 'failed', revision = revision + 1 WHERE tag = 'v2.0.0'");
    assert.equal(await write(pool, true, checking), 0);
    assert.equal(await write(pool, false, await read(pool)), 1);
    assert.equal(await publishFlag(pool), false);
  } finally {
    await close();
  }
});
