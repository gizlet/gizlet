import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import type { Env } from "../../src/env.ts";
import { fameWork } from "../../src/fame.ts";
import { cleanup, scheduledFame } from "../../src/maintenance.ts";
import { d1, migrated } from "./d1-sqlite.ts";

function fixture() {
  const db = migrated();
  const env = { DB: d1(db), HYPERDRIVE: { connectionString: "postgres://localhost:1" } } as unknown as Env;
  return { db, env };
}

test("idle Fame maintenance releases stale render locks without using Postgres", async (t) => {
  const { db, env } = fixture();
  t.after(() => db.close());
  const query = t.mock.method(pg.Pool.prototype, "query", () => { throw Error("unexpected query"); });
  const connect = t.mock.method(pg.Pool.prototype, "connect", () => { throw Error("unexpected connection"); });
  db.exec(`UPDATE seasons SET backfilled_at=1;
    INSERT INTO fame_cards(user_id,season,side,frame,rendering_at) VALUES ('a',0,'front','card',1);
    INSERT INTO fame_pending(kind,target,created_at) VALUES ('author','repo',1)`);
  await scheduledFame(env, () => assert.fail("unexpected author check"));
  assert.equal(db.prepare("SELECT rendering_at FROM fame_cards").get()!.rendering_at, null);
  assert.equal(query.mock.callCount(), 0);
  assert.equal(connect.mock.callCount(), 0);
});

test("Fame handles backfill, both pending kinds and settlement when due", async (t) => {
  const { db, env } = fixture();
  t.after(() => db.close());
  const tick = () => scheduledFame(env, () => async () => false);
  assert.equal(await fameWork(env), "backfill");
  await tick();
  assert.equal(await fameWork(env), null);
  for (const kind of ["gizlet", "device"]) {
    db.prepare("INSERT INTO fame_pending(kind,target,user_id,created_at) VALUES (?,?,?,1)").run(kind, "test", kind === "device" ? "u" : "");
    assert.equal(await fameWork(env), "judge");
    await tick();
    assert.equal(await fameWork(env), null);
  }
  db.prepare("UPDATE seasons SET ends_at=?").run(Date.now());
  assert.equal(await fameWork(env), null);
  db.exec("UPDATE seasons SET ends_at=1");
  assert.equal(await fameWork(env), "settle");
  await tick();
  assert.ok(db.prepare("SELECT settled_at FROM seasons").get()!.settled_at);
});

test("each cleanup tick tries both queues on one pool even after a cloud failure", async (t) => {
  const env = { HYPERDRIVE: { connectionString: "postgres://localhost:1" } } as Env;
  const errors = t.mock.method(console, "error", () => {});
  const scans: pg.Pool[] = [];
  t.mock.method(pg.Pool.prototype, "query", async function(this: pg.Pool, sql: string) {
    if (sql.includes("FROM cloud_profile")) {
      scans.push(this);
      throw Error("cloud unavailable");
    }
    if (sql.includes("UPDATE account_deletion_cleanup")) scans.push(this);
    return { rows: [] };
  });
  await cleanup(env);
  await cleanup(env);
  assert.equal(scans.length, 4);
  assert.equal(scans[0], scans[1]);
  assert.equal(scans[2], scans[3]);
  assert.notEqual(scans[0], scans[2]);
  assert.deepEqual(errors.mock.calls.map(c => c.arguments.slice(0, 2)), [["cleanup failed", "cloud"], ["cleanup failed", "cloud"]]);
});
