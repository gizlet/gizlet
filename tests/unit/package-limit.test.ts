import assert from "node:assert/strict";
import { test } from "node:test";
import type { Env } from "../../src/env.ts";
import {
  appPackageLimitForBuild,
  appPackageLimitForRelease,
  DEFAULT_APP_PACKAGE_LIMIT_BYTES,
} from "../../src/package-limit.ts";
import { createTestPg, testEnv } from "./pg-test.ts";

const MIB = 1024 * 1024;

test("per-gizlet app package limit overrides org fallback and user caps", async (t) => {
  const db = await createTestPg();
  t.after(() => db.close());
  const { pool } = db;
  const env = testEnv(pool) as unknown as Env;

  await pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt", "githubLogin", "appPackageLimitBytes")
     VALUES ('usr_alice', 'Alice', 'alice@example.com', true, now(), now(), 'alice', $1)`,
    [256 * MIB],
  );

  // Org repository with no matching user row starts at default 100 MiB.
  await pool.query(
    `INSERT INTO gizlets (repo, owner, name_repo, app_id, name, created_at, updated_at, checked_at)
     VALUES ('github.com/gizlet/supertux', 'gizlet', 'supertux', 'io.gizlet.supertux', 'SuperTux', now(), now(), now())`,
  );
  assert.equal(await appPackageLimitForRelease(env, "github.com/gizlet/supertux", "v0.7.0.6"), DEFAULT_APP_PACKAGE_LIMIT_BYTES);

  // Setting gizlets.app_package_limit_bytes unblocks org repos directly.
  await pool.query("UPDATE gizlets SET app_package_limit_bytes = $1 WHERE repo = $2", [512 * MIB, "github.com/gizlet/supertux"]);
  assert.equal(await appPackageLimitForRelease(env, "github.com/gizlet/supertux", "v0.7.0.6"), 512 * MIB);

  // Clearing the override (NULL) returns to the default limit.
  await pool.query("UPDATE gizlets SET app_package_limit_bytes = NULL WHERE repo = $1", ["github.com/gizlet/supertux"]);
  assert.equal(await appPackageLimitForRelease(env, "github.com/gizlet/supertux", "v0.7.0.6"), DEFAULT_APP_PACKAGE_LIMIT_BYTES);

  // Personal repository inherits user's cap when override is NULL, and obeys per-gizlet override when set.
  await pool.query(
    `INSERT INTO gizlets (repo, owner, name_repo, app_id, name, created_at, updated_at, checked_at)
     VALUES ('github.com/alice/big-game', 'alice', 'big-game', 'io.alice.big-game', 'Big Game', now(), now(), now())`,
  );
  assert.equal(await appPackageLimitForRelease(env, "github.com/alice/big-game", "v1.0.0"), 256 * MIB);
  assert.equal(await appPackageLimitForBuild(env, "github.com/alice/big-game", "usr_alice"), 256 * MIB);

  await pool.query("UPDATE gizlets SET app_package_limit_bytes = $1 WHERE repo = $2", [1024 * MIB, "github.com/alice/big-game"]);
  assert.equal(await appPackageLimitForRelease(env, "github.com/alice/big-game", "v1.0.0"), 1024 * MIB);
  assert.equal(await appPackageLimitForBuild(env, "github.com/alice/big-game", "usr_alice"), 1024 * MIB);

  // Brand-new hosted repo without a gizlets row yet falls back cleanly to the uploader's limit.
  assert.equal(await appPackageLimitForBuild(env, "gizlet.io/alice/brand-new", "usr_alice"), 256 * MIB);
  assert.equal(await appPackageLimitForBuild(env, "gizlet.io/alice/brand-new", null), DEFAULT_APP_PACKAGE_LIMIT_BYTES);
});
