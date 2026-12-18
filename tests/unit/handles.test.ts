// Handles (src/handles.ts) against Postgres (PGlite, with migrations/pg applied): GitHub's rules,
// reserved words, a developer's login kept for their account, one change in 30 days, and an old
// handle held 90 days, leading to the new one.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pg_trgm } from "@electric-sql/pglite/contrib/pg_trgm";
import pg from "pg";
import { servePGlite } from "../../scripts/pg-server.ts";
import type { Env } from "../../src/env.ts";
import { ensureHandle, findHandle, githubVerified, HANDLE_CHANGE_MS, HANDLE_HOLD_MS, handleFormatProblem, resolveHandle, setHandle, userById } from "../../src/handles.ts";
import { testEnv } from "./pg-test.ts";

const DIR = new URL("../../migrations/pg/", import.meta.url);

let db: PGlite;
let server: Awaited<ReturnType<typeof servePGlite>>;
let pool: pg.Pool;
let env: Env;

before(async () => {
  db = await PGlite.create(undefined, { extensions: { pg_trgm } });
  for (const f of readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort()) await db.exec(readFileSync(new URL(f, DIR), "utf8"));
  server = await servePGlite(db, 0);
  pool = new pg.Pool({ connectionString: server.url, max: 1 });
  // fixture-org has a gizlet on Gizlet; its login is for the account linked to it.
  await pool.query(
    "INSERT INTO gizlets (repo, owner, name_repo, app_id, name, created_at, updated_at, checked_at) VALUES ('github.com/fixture-org/game', 'fixture-org', 'game', 'game', 'game', to_timestamp(0), to_timestamp(0), to_timestamp(0))",
  );
  env = testEnv(pool) as unknown as Env;
});

after(async () => {
  await pool.end();
  await server.stop();
  await db.close();
});

async function account(id: string, githubLogin: string | null = null) {
  await pool.query(`INSERT INTO "user" (id, name, email, "emailVerified", "githubLogin") VALUES ($1, $1, $2, true, $3)`, [id, `${id}@example.com`, githubLogin]);
  return (await userById(pool, id))!;
}

test("handles follow GitHub's rules for user names and avoid the site's reserved words", () => {
  for (const ok of ["idy", "a", "octo-cat", "A1-b2-C3", "x".repeat(39)]) assert.equal(handleFormatProblem(ok), null, ok);
  for (const bad of ["", "-idy", "idy-", "i--dy", "i_dy", "i.dy", "x".repeat(40), "名字"]) assert.equal(handleFormatProblem(bad), "format", bad);
  for (const word of ["admin", "Account", "explore", "api"]) assert.equal(handleFormatProblem(word), "reserved", word);
});

test("an account with GitHub linked gets its login, unless someone has it", async () => {
  const dev = await account("dev", "Octo-Dev");
  assert.equal(await ensureHandle(env, pool, dev), "Octo-Dev");
  assert.ok(githubVerified((await userById(pool, "dev"))!));
  const plain = await account("plain");
  assert.equal(await ensureHandle(env, pool, plain), null);
  // Someone took the login before its GitHub account was linked here.
  const early = await account("early");
  assert.deepEqual(await setHandle(env, pool, early, "late-dev"), { handle: "late-dev" });
  const late = await account("late", "late-dev");
  assert.equal(await ensureHandle(env, pool, late), null);
});

test("an account's GitHub login finds it before it has a handle, and becomes its handle", async () => {
  await account("quiet", "Quiet-Dev");
  assert.equal(await resolveHandle(pool, "quiet-dev"), null);
  const found = await findHandle(env, pool, "quiet-dev");
  assert.equal(found && "user" in found && found.user.id, "quiet");
  assert.equal((await userById(pool, "quiet"))!.handle, "Quiet-Dev");
  // Someone else has the login as a handle: that is whom it names.
  await account("squatter-login", "late-dev-2");
  const squat = await account("squatter");
  assert.deepEqual(await setHandle(env, pool, squat, "late-dev-2"), { handle: "late-dev-2" });
  const named = await findHandle(env, pool, "late-dev-2");
  assert.equal(named && "user" in named && named.user.id, "squatter");
  assert.equal(await findHandle(env, pool, "nobody-here"), null);
  assert.equal(await findHandle(env, pool, "admin"), null);
});

test("taken, reserved and developers' logins are refused, in any case", async () => {
  const someone = await account("someone");
  assert.deepEqual(await setHandle(env, pool, someone, "octo-dev"), { problem: "taken" });
  assert.deepEqual(await setHandle(env, pool, someone, "settings"), { problem: "reserved" });
  assert.deepEqual(await setHandle(env, pool, someone, "Fixture-Org"), { problem: "protected" });
  // The account linked to that GitHub login may use it, and the card says so.
  const org = await account("org-admin", "fixture-org");
  assert.deepEqual(await setHandle(env, pool, org, "fixture-org"), { handle: "fixture-org" });
  assert.ok(githubVerified((await userById(pool, "org-admin"))!));
});

test("a handle changes once in 30 days; the old one leads to the new one for 90 days and nobody else takes it", async () => {
  const t0 = Date.now();
  let user = await account("mover");
  assert.deepEqual(await setHandle(env, pool, user, "first-name", t0), { handle: "first-name" });
  // The first handle starts no wait.
  user = (await userById(pool, "mover"))!;
  assert.deepEqual(await setHandle(env, pool, user, "second-name", t0), { handle: "second-name" });
  user = (await userById(pool, "mover"))!;
  const soon = await setHandle(env, pool, user, "third-name", t0 + HANDLE_CHANGE_MS - 1000);
  assert.equal("problem" in soon && soon.problem, "too_soon");
  // Changing only the case is not a change.
  assert.deepEqual(await setHandle(env, pool, user, "Second-Name", t0 + 1000), { handle: "Second-Name" });
  assert.deepEqual(await resolveHandle(pool, "first-name"), { moved: "Second-Name" });
  assert.equal((await resolveHandle(pool, "SECOND-NAME") as { user: { id: string } }).user.id, "mover");
  const other = await account("other");
  assert.deepEqual(await setHandle(env, pool, other, "first-name"), { problem: "taken" });
  // After 90 days the old handle is free again.
  await pool.query(`UPDATE "handleHold" SET "expiresAt" = $1 WHERE handle = 'first-name'`, [new Date(t0 + HANDLE_HOLD_MS - DAY_AGO)]);
  assert.equal(await resolveHandle(pool, "first-name"), null);
  assert.deepEqual(await setHandle(env, pool, other, "first-name"), { handle: "first-name" });
  // And after 30 days the account may change again, taking back a handle held for it.
  user = (await userById(pool, "mover"))!;
  assert.deepEqual(await setHandle(env, pool, user, "third-name", t0 + HANDLE_CHANGE_MS + 1000), { handle: "third-name" });
});

test("two handle changes at once take turns: the second waits 30 days, and the first one's old handle is held", async () => {
  const t0 = Date.now();
  let user = await account("racer");
  assert.deepEqual(await setHandle(env, pool, user, "race-start", t0), { handle: "race-start" });
  user = (await userById(pool, "racer"))!;
  // Both start from the same account as it was read.
  const [a, b] = await Promise.all([setHandle(env, pool, user, "race-a", t0 + 1000), setHandle(env, pool, user, "race-b", t0 + 1000)]);
  const results = [a, b].map((r) => ("handle" in r ? r.handle : r.problem)).sort();
  assert.deepEqual(results, ["race-a", "too_soon"]);
  assert.deepEqual(await resolveHandle(pool, "race-start"), { moved: "race-a" });
  const other = await account("race-other");
  assert.deepEqual(await setHandle(env, pool, other, "race-b"), { handle: "race-b" });
});

const DAY_AGO = HANDLE_HOLD_MS + 24 * 60 * 60 * 1000;
