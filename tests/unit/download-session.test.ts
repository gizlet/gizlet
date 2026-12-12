import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { makeSignature } from "better-auth/crypto";
import { servePGlite } from "../../scripts/pg-server.ts";
import { createAuth, PUBLISH_CLIENT } from "../../src/auth.ts";
import { downloadStats, downloadUser } from "../../src/download-session.ts";

test("browser downloads reuse only the signed cookie check, never revoked sessions, grants or stale user data", async (t) => {
  const db = await PGlite.create();
  const server = await servePGlite(db, 0);
  const env = { SITE_ORIGIN: "https://example.test", GITHUB_API: "https://api.github.com", MAIL_FROM: "test@example.test",
    BETTER_AUTH_SECRET: crypto.randomUUID(), HYPERDRIVE: { connectionString: server.url } as Hyperdrive };
  const a = createAuth(env);
  const { auth, pool } = a;
  t.after(async () => { await a.close(); await server.stop(); await db.close(); });
  const dir = new URL("../../migrations/pg/", import.meta.url);
  for (const file of readdirSync(dir).filter(f => f.endsWith(".sql")).sort()) await db.exec(readFileSync(new URL(file, dir), "utf8"));
  await pool.query(`INSERT INTO "user" (id,name,email,"emailVerified") VALUES ('u','Player','test@example.test',true)`);
  const session = async (token: string, client: string | null = null) => {
    await pool.query(`INSERT INTO session (id,token,"userId","expiresAt","updatedAt","clientId") VALUES ($1,$2,'u',now()+interval '7 days',now(),$3)`, [crypto.randomUUID(), token, client]);
    const signature = await makeSignature(token, env.BETTER_AUTH_SECRET);
    return { cookie: `__Secure-better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}` };
  };
  const download = async (init: Record<string, string>) => {
    const headers = new Headers(init);
    const stats = downloadStats(headers);
    const user = await downloadUser(env, headers, auth, pool, stats);
    return [stats.credential, stats.session, user?.name ?? null];
  };
  const browser = await session("browser");
  assert.deepEqual(await download({}), ["anonymous", "none", null]);
  assert.deepEqual(await download(browser), ["cookie", "live", "Player"]);
  assert.deepEqual(await download(browser), ["cookie", "revalidated", "Player"]);
  assert.deepEqual(await download({ cookie: browser.cookie.replace("browser.", "other.") }), ["cookie", "live", null]);
  await pool.query(`UPDATE "user" SET name='Renamed' WHERE id='u'`);
  assert.deepEqual(await download(browser), ["cookie", "revalidated", "Renamed"]);
  const now = Date.now();
  const advance = t.mock.method(Date, "now", () => now + 301_000);
  assert.deepEqual(await download(browser), ["cookie", "live", "Renamed"]);
  advance.mock.restore();
  await pool.query(`UPDATE session SET token='rotated' WHERE token='browser'`);
  assert.deepEqual(await download(browser), ["cookie", "live", null]);
  const signedOut = await session("signout");
  await download(signedOut);
  await auth.api.signOut({ headers: new Headers(signedOut) });
  assert.deepEqual(await download(signedOut), ["cookie", "live", null]);
  const expired = await session("expires");
  await download(expired);
  await pool.query(`UPDATE session SET "expiresAt"=now()-interval '1 minute' WHERE token='expires'`);
  assert.deepEqual(await download(expired), ["cookie", "live", null]);
  const device = await session("device", "gizlet-os");
  const publish = await session("publish", PUBLISH_CLIENT);
  for (let i = 0; i < 2; i++) {
    assert.deepEqual(await download({ authorization: "Bearer device" }), ["bearer", "live", "Renamed"]);
    assert.deepEqual(await download(device), ["cookie", "live", "Renamed"]);
    assert.deepEqual(await download(publish), ["cookie", "live", null]);
    assert.deepEqual(await download({ ...device, authorization: "Bearer publish" }), ["bearer", "live", null]);
  }
  const revoked = await session("revoke");
  await download(revoked);
  await pool.query(`DELETE FROM session WHERE token='revoke'`);
  assert.deepEqual(await download(revoked), ["cookie", "live", null]);
  const deleted = await session("delete");
  await download(deleted);
  await pool.query(`DELETE FROM "user" WHERE id='u'`);
  assert.deepEqual(await download(deleted), ["cookie", "live", null]);
});
