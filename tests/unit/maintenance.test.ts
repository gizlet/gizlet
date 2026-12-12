import assert from "node:assert/strict";
import { test } from "node:test";
import pg from "pg";
import { cleanupHints, finishCleanup, hintCleanup } from "../../src/cleanup-hints.ts";
import type { Env } from "../../src/env.ts";
import { fameWork } from "../../src/fame.ts";
import { scheduleMaintenance } from "../../src/maintenance.ts";
import { d1, migrated } from "./d1-sqlite.ts";

function fixture() {
  const db = migrated();
  const env = { DB: d1(db), HYPERDRIVE: { connectionString: "postgres://localhost:1" } } as unknown as Env;
  const tick = async (refresh = false) => {
    const work: Promise<unknown>[] = [];
    scheduleMaintenance(env, { waitUntil: p => work.push(p) }, refresh, () => async () => false);
    await Promise.all(work);
  };
  return { db, env, tick };
}

test("an idle heartbeat finishes D1 maintenance without querying or connecting to Postgres", async (t) => {
  const { db, env, tick } = fixture();
  t.after(() => db.close());
  const query = t.mock.method(pg.Pool.prototype, "query", () => { throw Error("unexpected query"); });
  const connect = t.mock.method(pg.Pool.prototype, "connect", () => { throw Error("unexpected connection"); });
  const errors = t.mock.method(console, "error", () => {});
  db.exec(`UPDATE cleanup_hints SET due_at=NULL;
    UPDATE seasons SET backfilled_at=1;
    INSERT INTO fame_cards(user_id,season,side,frame,rendering_at) VALUES ('a',0,'front','card',1);
    INSERT INTO fame_pending(kind,target,created_at) VALUES ('author','repo',1)`);
  await hintCleanup(env, "cloud", 60_000);
  assert.equal(await fameWork(env), null);
  await tick();
  assert.equal(db.prepare("SELECT rendering_at FROM fame_cards").get()!.rendering_at, null);
  assert.equal(query.mock.callCount(), 0);
  assert.equal(connect.mock.callCount(), 0);
  assert.equal(errors.mock.callCount(), 0);
});

test("backfill, either pending kind and settlement get an account pool only when due", async (t) => {
  const { db, env, tick } = fixture();
  t.after(() => db.close());
  db.exec("UPDATE cleanup_hints SET due_at=NULL");
  const errors = t.mock.method(console, "error", () => {});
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
  assert.equal(errors.mock.callCount(), 0);
});

test("a later writer invalidates the scan even when its deadline does not win, and missing hints bootstrap", async (t) => {
  const { db, env } = fixture();
  t.after(() => db.close());
  assert.deepEqual((await cleanupHints(env)).map(h => h.due_at), [0, 0]);
  db.exec("UPDATE cleanup_hints SET due_at=NULL");
  const cloud = async () => (await cleanupHints(env)).find(h => h.kind === "cloud")!;
  await hintCleanup(env, "cloud", 60_000);
  const snapshot = await cloud();
  assert.ok(snapshot.due_at! > Date.now());
  await hintCleanup(env, "cloud", 120_000);
  await finishCleanup(env, snapshot, null);
  assert.equal((await cloud()).due_at, snapshot.due_at);
  assert.notEqual((await cloud()).version, snapshot.version);
  // A reconciliation found overdue work while the writer posted a later hint.
  await finishCleanup(env, snapshot, 123);
  assert.equal((await cloud()).due_at, 123);
  await finishCleanup(env, snapshot, Date.now() + 60_000);
  assert.equal((await cloud()).due_at, 123);
  db.exec("DELETE FROM cleanup_hints WHERE kind='cloud'");
  assert.equal((await cloud()).due_at, 0);
  assert.equal((await cleanupHints(env)).find(h => h.kind === "account")!.due_at, null);
});

test("bootstrap, refresh and D1 failure scan both queues once on a shared pool, even after a failed sweep", async (t) => {
  const { db, env, tick } = fixture();
  t.after(() => db.close());
  db.exec("UPDATE seasons SET backfilled_at=1");
  const errors = t.mock.method(console, "error", () => {});
  const scans: pg.Pool[] = [];
  t.mock.method(pg.Pool.prototype, "query", async function(this: pg.Pool, sql: string) {
    if (sql.includes("FROM cloud_profile")) {
      scans.push(this);
      throw Error("cloud unavailable");
    }
    if (sql.startsWith("DELETE FROM account_deletion_check")) scans.push(this);
    return { rows: sql.includes("min(retry_at)") ? [{ due: null }] : [] };
  });
  const check = async (force: boolean) => {
    scans.length = 0;
    await tick(force);
    assert.equal(scans.length, 2);
    assert.equal(scans[0], scans[1]);
  };
  await check(false);
  const hints = await cleanupHints(env);
  assert.equal(hints.find(h => h.kind === "account")!.due_at, null);
  assert.ok(hints.find(h => h.kind === "cloud")!.due_at! <= Date.now());
  await check(true);
  db.exec("DROP TABLE cleanup_hints");
  await check(false);
  for (const message of ["cleanup failed", "cleanup hint read failed", "cleanup hint write failed"]) {
    assert.ok(errors.mock.calls.some(c => c.arguments[0].startsWith(message)), message);
  }
});
