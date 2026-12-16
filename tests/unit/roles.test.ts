import assert from "node:assert/strict";
import { test } from "node:test";
import { effectiveRoles, isBootstrapAdmin, parseBootstrapAdmins, rolesOf } from "../../src/roles.ts";

test("parseBootstrapAdmins parses id: and email: entries and ignores invalid or mutable selectors", () => {
  const empty = parseBootstrapAdmins(undefined);
  assert.equal(empty.ids.size, 0);
  assert.equal(empty.emails.size, 0);

  const parsed = parseBootstrapAdmins(
    " , id:usr_01J, EMAIL:Ops@Gizlet.io , id:, email:invalid, handle:idy, github:idy, bare@gizlet.io, id:bad space, email:bad space@gizlet.io ",
  );
  assert.deepEqual([...parsed.ids], ["usr_01J"]);
  assert.deepEqual([...parsed.emails], ["ops@gizlet.io"]);
});

test("isBootstrapAdmin matches exact id or verified email case-insensitively", () => {
  const raw = "id:usr_boot,email:ops@gizlet.io";

  assert.equal(isBootstrapAdmin({ id: "usr_boot", email: "other@example.com", emailVerified: false }, raw), true);
  assert.equal(isBootstrapAdmin({ id: "USR_BOOT", email: "other@example.com", emailVerified: true }, raw), false);
  assert.equal(isBootstrapAdmin({ id: "usr_other", email: "OPS@GIZLET.IO", emailVerified: true }, raw), true);
  assert.equal(isBootstrapAdmin({ id: "usr_other", email: "ops@gizlet.io", emailVerified: false }, raw), false);
  assert.equal(isBootstrapAdmin({ id: "usr_other", email: "ops@gizlet.io", emailVerified: null }, raw), false);
  assert.equal(isBootstrapAdmin({ id: "usr_other", email: "ops@gizlet.io" }, raw), false);
  assert.equal(isBootstrapAdmin({ id: "usr_boot", email: "ops@gizlet.io", emailVerified: true }, ""), false);
});

test("effectiveRoles and rolesOf overlay BOOTSTRAP_ADMINS onto Postgres staffRole rows", async () => {
  assert.deepEqual(effectiveRoles([], true), ["admin"]);
  assert.deepEqual(effectiveRoles(["curator"], true), ["admin", "curator"]);
  assert.deepEqual(effectiveRoles(["admin", "editor"], true), ["admin", "editor"]);
  assert.deepEqual(effectiveRoles(["curator", "editor"], false), ["editor", "curator"]);

  const fakePool = (rows: { role: string }[]) => ({
    query: async () => ({ rows }),
  });

  assert.deepEqual(
    await rolesOf(
      fakePool([]) as never,
      { id: "usr_boot", email: "nobody@example.com", emailVerified: false },
      "id:usr_boot",
    ),
    ["admin"],
  );
  assert.deepEqual(
    await rolesOf(
      fakePool([{ role: "editor" }]) as never,
      { id: "usr_mail", email: "OPS@gizlet.io", emailVerified: true },
      "email:ops@gizlet.io",
    ),
    ["admin", "editor"],
  );
  assert.deepEqual(
    await rolesOf(
      fakePool([]) as never,
      { id: "usr_unverified", email: "ops@gizlet.io", emailVerified: false },
      "email:ops@gizlet.io",
    ),
    [],
  );
});
