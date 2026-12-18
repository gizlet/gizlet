import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import pg from "pg";
import { servePGlite } from "../../scripts/pg-server.ts";
import { cleanDeletedAccount, deleteVerifiedAccount } from "../../src/account-deletion.ts";
import { cleanup } from "../../src/maintenance.ts";
import type { Env } from "../../src/env.ts";

test("expired confirmation preserves the account; failed and late cloud writes are cleaned up by old user ID", async () => {
  const database = await PGlite.create(undefined, { extensions: { pg_trgm } });
  const server = await servePGlite(database, 0);
  const pool = new pg.Pool({ connectionString: server.url });
  try {
    const migrations = new URL("../../migrations/pg/", import.meta.url);
    for (const file of (await readdir(migrations)).filter((name) => name.endsWith(".sql")).sort()) {
      await pool.query(await readFile(new URL(file, migrations), "utf8"));
    }
    await pool.query(`
      INSERT INTO "user" (id,name,email,"emailVerified") VALUES
        ('old','Player','player@example.test',true),
        ('other','Other','other@example.test',true);
      INSERT INTO "session" (id,token,"userId","expiresAt","updatedAt") VALUES ('browser','test-session','old',now()+interval '1 day',now());
      INSERT INTO account (id,"userId","providerId","accountId","updatedAt") VALUES ('linked','old','github','7006',now());
      INSERT INTO account_deletion_check (user_id,session_id,account_id,challenge,proof,expires_at)
        VALUES ('old','browser','linked','state','confirmed',now()-interval '1 second');
      INSERT INTO blog_posts (id, slug, title, published_slug, published_title, published_at, revised_at, helpful_count, created_by, updated_by, created_at, updated_at)
        VALUES (99, 'cleanup-post', 'Cleanup', 'cleanup-post', 'Cleanup', to_timestamp(1), to_timestamp(1), 2, 'old', 'old', to_timestamp(1), to_timestamp(1));
      INSERT INTO blog_helpful (post_id, user_id, created_at) VALUES (99, 'old', to_timestamp(10)), (99, 'other', to_timestamp(20));`);
    const identity = { user: { id: "old" }, session: { id: "browser" } };
    assert.equal(await deleteVerifiedAccount(pool, identity, "confirmed"), false);
    assert.equal((await pool.query(`SELECT 1 FROM "user" WHERE id='old'`)).rowCount, 1);
    assert.equal((await pool.query("SELECT 1 FROM account_deletion_cleanup")).rowCount, 0);
    await pool.query("UPDATE account_deletion_check SET expires_at=now()+interval '5 minutes'");
    assert.equal(await deleteVerifiedAccount(pool, identity, "confirmed"), true);
    assert.equal(await deleteVerifiedAccount(pool, identity, "confirmed"), false);
    // Relational blog_helpful cleanup, recount, and editor reattribution happen atomically during account deletion.
    assert.equal((await pool.query("SELECT helpful_count, created_by, updated_by FROM blog_posts WHERE id = 99")).rows[0]?.helpful_count, 1);
    assert.equal((await pool.query("SELECT created_by, updated_by FROM blog_posts WHERE id = 99")).rows[0]?.created_by, "system:deleted");
    assert.equal(Number((await pool.query("SELECT count(*) AS n FROM blog_helpful WHERE user_id = 'old'")).rows[0]?.n), 0);
    assert.equal(Number((await pool.query("SELECT count(*) AS n FROM blog_helpful WHERE post_id = 99")).rows[0]?.n), 1);

    const pending = async () => (await pool.query("SELECT 1 FROM account_deletion_cleanup")).rowCount;
    assert.equal(await pending(), 1);
    const files = new Set(["users/old/profiles/save", "users/other/profiles/save"]);
    let unavailable = true;
    const env = {
      HYPERDRIVE: { connectionString: server.url },
      // Fame's card pictures (src/fame.ts purgeFameR2Objects): none for this account.
      BUCKET: { list: async () => ({ objects: [], truncated: false }), delete: async () => {} },
      CLOUD: {
        list: async ({ prefix }: { prefix: string }) => ({ objects: [...files].filter((key) => key.startsWith(prefix)).map((key) => ({ key })) }),
        delete: async (keys: string[]) => {
          if (unavailable) throw new Error("temporary R2 outage");
          for (const key of keys) files.delete(key);
        },
      },
    } as unknown as Env;
    await assert.rejects(cleanDeletedAccount(env, pool, "old"), /temporary R2 outage/);
    assert.equal(await pending(), 1);
    unavailable = false;
    await cleanup(env);
    assert.deepEqual([...files], ["users/other/profiles/save"]);
    const delayed = await pool.query(`SELECT retry_at = created_at + interval '1 hour' AS scheduled FROM account_deletion_cleanup WHERE user_id='old'`);
    assert.equal(delayed.rows[0].scheduled, true);
    files.add("users/old/profiles/late-upload");
    await cleanup(env);
    assert.ok(files.has("users/old/profiles/late-upload"));
    await pool.query("UPDATE account_deletion_cleanup SET created_at=now()-interval '2 hours', retry_at=now()");
    await cleanup(env);
    assert.deepEqual([...files], ["users/other/profiles/save"]);
    assert.equal(await pending(), 0);
  } finally {
    await pool.end();
    await server.stop();
    await database.close();
  }
});
