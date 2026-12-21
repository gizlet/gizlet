import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import type { Env } from "../../src/env.ts";
import { fameWork } from "../../src/fame.ts";
import { cleanup, scheduledFame } from "../../src/maintenance.ts";
import { createTestPg, seedUser, testEnv } from "./pg-test.ts";

async function fixture() {
  const db = await createTestPg();
  const env = testEnv(db.pool) as unknown as Env;
  return { db, env };
}

test("idle Fame maintenance releases stale render locks without calling authors", async (t) => {
  const { db, env } = await fixture();
  t.after(() => db.close());
  await seedUser(db.pool, "a");
  const query = t.mock.method(pg.Pool.prototype, "query", () => { throw Error("unexpected query"); });
  const connect = t.mock.method(pg.Pool.prototype, "connect", () => { throw Error("unexpected connection"); });
  await db.pglite.exec(`
    UPDATE seasons SET backfilled_at = to_timestamp(1);
    INSERT INTO fame_cards(user_id, season, side, frame, rendering_at) VALUES ('a', 0, 'front', 'card', to_timestamp(1));
    INSERT INTO fame_pending(kind, target, created_at) VALUES ('author', 'repo', to_timestamp(1));
  `);
  await scheduledFame(env, () => assert.fail("unexpected author check"));
  const card = (await db.pool.query<{ rendering_at: Date | null }>("SELECT rendering_at FROM fame_cards")).rows[0];
  assert.equal(card?.rendering_at, null);
  assert.equal(query.mock.callCount(), 0);
  assert.equal(connect.mock.callCount(), 0);
});

test("Fame handles backfill, both pending kinds and settlement when due", async (t) => {
  const { db, env } = await fixture();
  t.after(() => db.close());
  const tick = () => scheduledFame(env, () => async () => false);
  assert.equal(await fameWork(env), "backfill");
  await tick();
  assert.equal(await fameWork(env), null);
  for (const kind of ["gizlet", "device"]) {
    await db.pool.query("INSERT INTO fame_pending(kind, target, user_id, created_at) VALUES ($1, $2, $3, to_timestamp(1))", [kind, "test", kind === "device" ? "u" : ""]);
    assert.equal(await fameWork(env), "judge");
    await tick();
    assert.equal(await fameWork(env), null);
  }
  await db.pool.query("UPDATE seasons SET ends_at = $1", [new Date(Date.now())]);
  assert.equal(await fameWork(env), null);
  await db.pool.query("UPDATE seasons SET ends_at = to_timestamp(1)");
  assert.equal(await fameWork(env), "settle");
  await tick();
  const season = (await db.pool.query<{ settled_at: Date | null }>("SELECT settled_at FROM seasons WHERE number = 0")).rows[0];
  assert.ok(season?.settled_at);
});

test("each cleanup tick tries all maintenance queues on one pool even after a cloud failure", async (t) => {
  const env = { HYPERDRIVE: { connectionString: "postgres://localhost:1" } } as Env;
  const errors = t.mock.method(console, "error", () => {});
  const scans: pg.Pool[] = [];
  t.mock.method(pg.Pool.prototype, "query", async function(this: pg.Pool, sql: string) {
    if (sql.includes("FROM cloud_profile")) {
      scans.push(this);
      throw Error("cloud unavailable");
    }
    if (sql.includes("UPDATE account_deletion_cleanup") || sql.includes('DELETE FROM "lanGatewayPeer"')) scans.push(this);
    return { rows: [], rowCount: 0 };
  });
  await cleanup(env);
  await cleanup(env);
  assert.equal(scans.length, 6);
  assert.equal(scans[0], scans[1]);
  assert.equal(scans[1], scans[2]);
  assert.equal(scans[3], scans[4]);
  assert.equal(scans[4], scans[5]);
  assert.notEqual(scans[0], scans[3]);
  assert.deepEqual(errors.mock.calls.map(c => c.arguments.slice(0, 2)), [["cleanup failed", "cloud"], ["cleanup failed", "cloud"]]);
});
