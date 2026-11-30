// The guard refreshLatest writes behind (src/release-snapshot.ts), on the D1 schema in SQLite.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { releasesSnapshot, releasesSnapshotSql } from "../../src/release-snapshot.ts";

const DIR = new URL("../../migrations/d1/", import.meta.url);

function database(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  for (const f of readdirSync(DIR).filter((f) => f.endsWith(".sql")).sort()) db.exec(readFileSync(new URL(f, DIR), "utf8"));
  db.prepare(
    "INSERT INTO gizlets (repo, owner, name_repo, app_id, name, created_at, updated_at, checked_at) VALUES ('github.com/o/g', 'o', 'g', 'dev.o.g', 'g', 0, 0, 0)",
  ).run();
  return db;
}

const addRelease = (db: DatabaseSync, tag: string, status: string, publish: boolean) =>
  db
    .prepare("INSERT INTO releases (repo, tag, version, status, spec_json, published_at, updated_at) VALUES ('github.com/o/g', ?, ?, ?, ?, 0, 0)")
    .run(tag, tag.slice(1), status, JSON.stringify(publish ? {} : { publish: false }));

const read = (db: DatabaseSync) =>
  releasesSnapshot(db.prepare("SELECT tag, revision, status FROM releases WHERE repo = 'github.com/o/g'").all() as { tag: string; revision: number; status: string }[]);

/** refreshLatest's guarded write of the publish flag it derived from the releases it read. */
const write = (db: DatabaseSync, publish: number, snapshot: string) =>
  db.prepare(`UPDATE gizlets SET publish = ? WHERE repo = ? AND ${releasesSnapshotSql("?")} = ?`).run(publish, "github.com/o/g", "github.com/o/g", snapshot).changes;

const publishFlag = (db: DatabaseSync) => db.prepare("SELECT publish FROM gizlets").get()!.publish;

test("the fingerprint in SQL matches the one in the Worker", () => {
  const db = database();
  assert.equal(db.prepare(`SELECT ${releasesSnapshotSql("'github.com/o/g'")} AS s`).get()!.s, "");
  assert.equal(read(db), "");
  addRelease(db, "v1.0.0", "ready", true);
  addRelease(db, "v1.10.0", "failed", false);
  addRelease(db, "v1.2.0", "checking", true);
  assert.equal(db.prepare(`SELECT ${releasesSnapshotSql("'github.com/o/g'")} AS s`).get()!.s, read(db));
});

test("an older refresh that overlaps a newer one cannot undo its opt-out", () => {
  const db = database();
  addRelease(db, "v1.0.0", "ready", true);
  // Refresh A reads the releases (only v1.0.0, which publishes) and pauses before writing.
  const stale = read(db);
  // v2.0.0 opts out, and refresh B, which read it, writes publish = 0.
  addRelease(db, "v2.0.0", "checking", false);
  assert.equal(write(db, 0, read(db)), 1);
  // A resumes: its write is refused, so it reads again (and derives 0 this time).
  assert.equal(write(db, 1, stale), 0);
  assert.equal(publishFlag(db), 0);
  // A release changing state since it was read also refuses the write.
  const checking = read(db);
  db.prepare("UPDATE releases SET status = 'failed', revision = revision + 1 WHERE tag = 'v2.0.0'").run();
  assert.equal(write(db, 1, checking), 0);
  assert.equal(write(db, 0, read(db)), 1);
  assert.equal(publishFlag(db), 0);
});
