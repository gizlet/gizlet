// The D1 migrations, applied in order to an in-memory SQLite: what each one does to rows that exist.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

const DIR = new URL("../../migrations/d1/", import.meta.url);
const files = readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort();

/** A database with the migrations before `name` applied. */
function before(name: string): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const f of files.filter((f) => f < name)) db.exec(readFileSync(new URL(f, DIR), "utf8"));
  return db;
}

const apply = (db: DatabaseSync, name: string) => db.exec(readFileSync(new URL(name, DIR), "utf8"));

test("0014_community keeps unpublished gizlets unpublished and makes votes likes", () => {
  const db = before("0014_community.sql");
  const add = db.prepare(
    "INSERT INTO gizlets (repo, owner, name_repo, app_id, name, visibility, visibility_locked, created_at, updated_at, checked_at) VALUES (?, 'o', ?, ?, ?, ?, ?, 0, 0, 0)",
  );
  for (const [name, visibility, locked] of [["waiting", "unlisted", 0], ["taken", "unlisted", 1], ["picked", "listed", 1], ["bad", "blocked", 1]] as const) {
    add.run(`github.com/o/${name}`, name, `dev.o.${name}`, name, visibility, locked);
  }
  db.prepare("INSERT INTO gizlet_votes (repo, user_id) VALUES (?, ?)").run("github.com/o/waiting", "u1");
  db.prepare("INSERT INTO gizlet_votes (repo, user_id) VALUES (?, ?)").run("github.com/o/waiting", "u2");

  apply(db, "0014_community.sql");

  const states = Object.fromEntries(db.prepare("SELECT name, visibility FROM gizlets").all().map((r) => [r.name, r.visibility]));
  assert.deepEqual(states, { waiting: "published", taken: "unpublished", picked: "listed", bad: "blocked" });
  assert.equal(db.prepare("SELECT like_count AS n FROM gizlets WHERE name = 'waiting'").get()!.n, 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM likes WHERE created_at > 0").get()!.n, 2);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name = 'gizlet_votes'").get()!.n, 0);
});
