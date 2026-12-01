// The local Postgres (scripts/pg-server.ts): connections at once never interleave inside a query
// or a transaction, even when each protocol message is written on its own, as from a Worker.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { SessionQueue, servePGlite } from "../../scripts/pg-server.ts";

let db: PGlite;
let server: Awaited<ReturnType<typeof servePGlite>>;

before(async () => {
  db = await PGlite.create();
  server = await servePGlite(db, 0);
});

after(async () => {
  await server.stop();
  await db.close();
});

/** A client that writes each protocol message separately, a moment apart, like pg-cloudflare. */
async function workerLikeClient(): Promise<pg.Client> {
  const client = new pg.Client(server.url);
  await client.connect();
  const conn = (client as unknown as { connection: { stream: { cork?: unknown; writable: boolean; write: (b: Buffer) => void }; _send: (b: Buffer) => boolean } }).connection;
  let chain = Promise.resolve();
  conn.stream.cork = undefined;
  conn._send = (buf) => {
    chain = chain.then(() => new Promise((r) => setTimeout(() => r(conn.stream.writable ? conn.stream.write(buf) : undefined), 1)));
    return true;
  };
  return client;
}

test("queries and transactions on two connections at once do not interleave", async () => {
  const [a, b] = await Promise.all([workerLikeClient(), workerLikeClient()]);
  try {
    for (let i = 0; i < 30; i++) {
      const [x, y] = await Promise.all([a.query("SELECT $1::int + $2::int AS n", [i, 1]), b.query("SELECT $1::text AS s", [`x${i}`])]);
      assert.equal(x.rows[0].n, i + 1);
      assert.equal(y.rows[0].s, `x${i}`);
    }
    await a.query("CREATE TEMP TABLE t (n int)");
    for (let i = 0; i < 10; i++) {
      await Promise.all([
        (async () => {
          await a.query("BEGIN");
          await a.query("INSERT INTO t VALUES ($1)", [i]);
          await a.query("ROLLBACK");
        })(),
        // b shares PGlite's one session, so it would see a's row if it ran inside a's transaction.
        b.query("SELECT count(*)::int AS n FROM t WHERE n >= $1", [0]).then((r) => assert.equal(r.rows[0].n, 0)),
      ]);
    }
  } finally {
    await Promise.all([a.end(), b.end()]);
  }
});

test("a connection that closes mid-transaction gives the session back, rolled back", async () => {
  const a = await workerLikeClient();
  await a.query("CREATE TABLE IF NOT EXISTS dropped (n int)");
  await a.query("BEGIN");
  await a.query("INSERT INTO dropped VALUES ($1)", [1]);
  a.on("error", () => {});
  (a as unknown as { connection: { stream: { destroy: () => void } } }).connection.stream.destroy();
  const b = await workerLikeClient();
  try {
    const r = await b.query("SELECT count(*)::int AS n FROM dropped WHERE n = $1", [1]);
    assert.equal(r.rows[0].n, 0);
  } finally {
    await b.end();
  }
});

test("a connection that closes while its message executes gives the session back once it ends", async () => {
  // A stand-in for PGlite whose execution waits on `gate`: a message starting with B begins a
  // transaction, SYNC and ROLLBACK are logged, and every reply ends with ReadyForQuery.
  const log: string[] = [];
  let inTransaction = false;
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const ready = () => new Uint8Array([0x5a, 0, 0, 0, 5, inTransaction ? 0x54 : 0x49]);
  const stub = {
    runExclusive: <T>(fn: () => Promise<T>) => fn(),
    isInTransaction: () => inTransaction,
    exec: async (sql: string) => {
      log.push(sql);
      if (sql === "ROLLBACK") inTransaction = false;
    },
    execProtocolRawStream: async (message: Uint8Array, { onRawData }: { onRawData: (d: Uint8Array) => void }) => {
      const name = message[0] === 0x53 ? "SYNC" : String.fromCharCode(message[0]!);
      log.push(name);
      if (name === "B") {
        await gate;
        inTransaction = true;
      }
      onRawData(ready());
    },
  };
  const queue = new SessionQueue(stub as unknown as PGlite);
  const first = queue.enqueue(1, new Uint8Array([0x42]), () => {});
  await new Promise((r) => setImmediate(r));
  // Handler 1 disconnects mid-BEGIN, as PGLiteSocketHandler.detach does.
  queue.clearQueueForHandler(1);
  const cleared = queue.clearTransactionIfNeeded(1);
  open();
  await Promise.all([first, cleared]);
  const second = queue.enqueue(2, new Uint8Array([0x51]), () => {});
  const stalled = new Promise((_, reject) => setTimeout(() => reject(new Error("the session stayed with the closed connection")), 1000).unref());
  await Promise.race([second, stalled]);
  assert.deepEqual(log, ["B", "SYNC", "ROLLBACK", "Q"]);
  assert.equal(inTransaction, false);
});
