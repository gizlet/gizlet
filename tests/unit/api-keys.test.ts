import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import pg from "pg";
import { servePGlite } from "../../scripts/pg-server.ts";
import { apiKeyUser, createApiKey } from "../../src/api-keys.ts";

test("the database stores a key digest, and deleting its owner removes the credential", async () => {
  const database = await PGlite.create(undefined, { extensions: { pg_trgm } });
  const server = await servePGlite(database, 0);
  const pool = new pg.Pool({ connectionString: server.url });
  try {
    const migrations = new URL("../../migrations/pg/", import.meta.url);
    for (const name of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
      await pool.query(await readFile(new URL(name, migrations), "utf8"));
    }
    await pool.query(`INSERT INTO "user" (id, name, email, "emailVerified") VALUES ('owner', 'Player', 'owner@example.test', true)`);
    const issued = await createApiKey(pool, "owner", "Local client");
    assert.ok(issued);
    const stored = await pool.query("SELECT * FROM personal_api_key WHERE id = $1", [issued.id]);
    assert.equal(stored.rowCount, 1);
    assert.equal(stored.rows[0].digest, createHash("sha256").update(issued.key).digest("hex"));
    assert.equal(JSON.stringify(stored.rows[0]).includes(issued.key), false);
    assert.equal((await apiKeyUser(pool, issued.key))?.id, "owner");

    await pool.query(`DELETE FROM "user" WHERE id = 'owner'`);
    assert.equal((await pool.query("SELECT id FROM personal_api_key WHERE id = $1", [issued.id])).rowCount, 0);
    assert.equal(await apiKeyUser(pool, issued.key), null);
  } finally {
    await pool.end();
    await server.stop();
    await database.close();
  }
});
