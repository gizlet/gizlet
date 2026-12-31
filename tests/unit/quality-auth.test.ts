import assert from "node:assert/strict";
import { test } from "node:test";
import { createApiKey, revokeApiKey } from "../../src/api-keys.ts";
import { authorizeQualityRunnerRequest, authorizeVideoPersonalApiKey } from "../../src/quality-auth.ts";
import { setRole } from "../../src/roles.ts";
import { createTestPg } from "./pg-test.ts";

function bearer(token?: string): Headers {
  return token ? new Headers({ authorization: `Bearer ${token}` }) : new Headers();
}

test("quality runner auth works with staff Personal API Keys even when QUALITY_RUNNER_TOKEN is unset", async (t) => {
  const db = await createTestPg();
  t.after(() => db.close());

  await db.pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified") VALUES
      ('u-admin', 'Admin', 'admin@example.test', true),
      ('u-unverified', 'Unverified', 'unverified@example.test', false),
      ('u-staff', 'Staff', 'staff@example.test', true)`,
  );

  const bootstrapKey = (await createApiKey(db.pool, "u-admin", "Bootstrap", ["account"]))!;
  const unverifiedKey = (await createApiKey(db.pool, "u-unverified", "Unverified", ["account"]))!;
  const staffAccountKey = (await createApiKey(db.pool, "u-staff", "Staff Account", ["account"]))!;
  const staffPublishKey = (await createApiKey(db.pool, "u-staff", "Staff Publish", ["publish"]))!;

  // Production-like env: QUALITY_RUNNER_TOKEN is completely unset.
  const prodEnv = { BOOTSTRAP_ADMINS: "email:admin@example.test,email:unverified@example.test" };

  // Missing or invalid auth returns 401 (never 404).
  const missing = await authorizeQualityRunnerRequest(db.pool, prodEnv, bearer());
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.status, 401);

  const badGzk = await authorizeQualityRunnerRequest(db.pool, prodEnv, bearer("gzk_invalid_key"));
  assert.equal(badGzk.ok, false);
  if (!badGzk.ok) assert.equal(badGzk.status, 401);

  // Verified bootstrap admin with account scope succeeds.
  const bootstrapAuth = await authorizeQualityRunnerRequest(db.pool, prodEnv, bearer(bootstrapKey.key));
  assert.deepEqual(bootstrapAuth, { ok: true, actorId: "user:u-admin", userId: "u-admin" });

  // Unverified email matching BOOTSTRAP_ADMINS is denied.
  const unverifiedAuth = await authorizeQualityRunnerRequest(db.pool, prodEnv, bearer(unverifiedKey.key));
  assert.equal(unverifiedAuth.ok, false);
  if (!unverifiedAuth.ok) {
    assert.equal(unverifiedAuth.status, 403);
    assert.equal(unverifiedAuth.code, "forbidden");
  }

  // Non-staff user is denied; editor is denied; curator is allowed.
  const nonStaff = await authorizeQualityRunnerRequest(db.pool, prodEnv, bearer(staffAccountKey.key));
  assert.equal(nonStaff.ok, false);
  if (!nonStaff.ok) assert.equal(nonStaff.status, 403);

  await setRole(db.pool, "u-staff", "editor", true, "u-admin");
  const editorRes = await authorizeQualityRunnerRequest(db.pool, prodEnv, bearer(staffAccountKey.key));
  assert.equal(editorRes.ok, false);
  if (!editorRes.ok) assert.equal(editorRes.code, "forbidden");

  await setRole(db.pool, "u-staff", "curator", true, "u-admin");
  const curatorRes = await authorizeQualityRunnerRequest(db.pool, prodEnv, bearer(staffAccountKey.key));
  assert.deepEqual(curatorRes, { ok: true, actorId: "user:u-staff", userId: "u-staff" });

  // Publish-only key held by a curator is rejected with 403 scope (no privilege escalation).
  const publishOnlyRes = await authorizeQualityRunnerRequest(db.pool, prodEnv, bearer(staffPublishKey.key));
  assert.equal(publishOnlyRes.ok, false);
  if (!publishOnlyRes.ok) {
    assert.equal(publishOnlyRes.status, 403);
    assert.equal(publishOnlyRes.code, "scope");
  }

  // Revoking the key immediately invalidates it.
  await revokeApiKey(db.pool, "u-staff", staffAccountKey.id);
  const revokedRes = await authorizeQualityRunnerRequest(db.pool, prodEnv, bearer(staffAccountKey.key));
  assert.equal(revokedRes.ok, false);
  if (!revokedRes.ok) assert.equal(revokedRes.status, 401);

  // Optional fallback QUALITY_RUNNER_TOKEN works when set.
  const envWithFallback = { ...prodEnv, QUALITY_RUNNER_TOKEN: "secret-runner-token" };
  const fallbackOk = await authorizeQualityRunnerRequest(db.pool, envWithFallback, bearer("secret-runner-token"));
  assert.deepEqual(fallbackOk, { ok: true, actorId: "runner" });
  const fallbackBad = await authorizeQualityRunnerRequest(db.pool, envWithFallback, bearer("wrong-runner-token"));
  assert.equal(fallbackBad.ok, false);
  if (!fallbackBad.ok) assert.equal(fallbackBad.status, 401);
});

test("video Personal API Key auth strictly allows official staff (admin/curator + account scope) only", async (t) => {
  const db = await createTestPg();
  t.after(() => db.close());

  await db.pool.query(
    `INSERT INTO "user" (id, name, email, "emailVerified") VALUES
      ('u-curator', 'Curator', 'curator@example.test', true),
      ('u-dev', 'Dev', 'dev@example.test', true)`,
  );
  await setRole(db.pool, "u-curator", "curator", true, null);

  const curatorAccount = (await createApiKey(db.pool, "u-curator", "Curator Account", ["account"]))!;
  const curatorPublishOnly = (await createApiKey(db.pool, "u-curator", "Curator Publish", ["publish"]))!;
  const devAccount = (await createApiKey(db.pool, "u-dev", "Dev Account", ["account"]))!;
  const devPublish = (await createApiKey(db.pool, "u-dev", "Dev Publish", ["publish"]))!;

  // Non-gzk header yields kind: "none" so caller can fall back to runner token / staff browser session.
  assert.deepEqual(await authorizeVideoPersonalApiKey(db.pool, {}, bearer()), { kind: "none" });
  assert.deepEqual(await authorizeVideoPersonalApiKey(db.pool, {}, bearer("not-a-personal-key")), { kind: "none" });

  // Invalid gzk_ key fails immediately with 401.
  const invalid = await authorizeVideoPersonalApiKey(db.pool, {}, bearer("gzk_invalid"));
  assert.equal(invalid.kind, "error");
  if (invalid.kind === "error") assert.equal(invalid.status, 401);

  // Curator with account scope is permitted.
  const staffOk = await authorizeVideoPersonalApiKey(db.pool, {}, bearer(curatorAccount.key));
  assert.equal(staffOk.kind, "staff");
  if (staffOk.kind === "staff") assert.equal(staffOk.user.id, "u-curator");

  // Curator with publish-only scope is rejected with 403 scope.
  const staffPublish = await authorizeVideoPersonalApiKey(db.pool, {}, bearer(curatorPublishOnly.key));
  assert.equal(staffPublish.kind, "error");
  if (staffPublish.kind === "error") {
    assert.equal(staffPublish.status, 403);
    assert.equal(staffPublish.code, "scope");
  }

  // Non-staff developer with account scope is rejected with 403 forbidden.
  const nonStaffAccount = await authorizeVideoPersonalApiKey(db.pool, {}, bearer(devAccount.key));
  assert.equal(nonStaffAccount.kind, "error");
  if (nonStaffAccount.kind === "error") {
    assert.equal(nonStaffAccount.status, 403);
    assert.equal(nonStaffAccount.code, "forbidden");
  }

  // Non-staff developer with publish scope is rejected with 403 scope (no self-serve user video uploads).
  const nonStaffPublish = await authorizeVideoPersonalApiKey(db.pool, {}, bearer(devPublish.key));
  assert.equal(nonStaffPublish.kind, "error");
  if (nonStaffPublish.kind === "error") {
    assert.equal(nonStaffPublish.status, 403);
    assert.equal(nonStaffPublish.code, "scope");
  }
});
