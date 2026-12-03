// The rules of Fame (src/fame-rules.ts): what earns points, the keys that count once, tiers and the season ring.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_THRESHOLDS, FAME_POINTS, judge, parseThresholds, recordKey, ringDays, tierIndex } from "../../src/fame-rules.ts";

const listed = { listed: true, userId: "u1", author: false };

test("points follow the table: downloads 1/1, likes 1/5, comments 2/10, ratings 1/0, listing 50, awesome 100", () => {
  assert.deepEqual(FAME_POINTS, {
    download: { user: 1, gizlet: 1 },
    like: { user: 1, gizlet: 5 },
    comment: { user: 2, gizlet: 10 },
    rate: { user: 1, gizlet: 0 },
    list: { user: 0, gizlet: 50 },
    awesome: { user: 0, gizlet: 100 },
  });
});

test("an action on a listed gizlet by someone who does not develop it scores", () => {
  for (const action of ["download", "like", "comment", "rate"] as const) assert.deepEqual(judge({ action, ...listed }), { outcome: "scored", kind: action });
});

test("nothing scores before the gizlet is listed, for its developers, or for a handheld that has not signed in", () => {
  assert.equal(judge({ action: "like", ...listed, listed: false }).outcome, "not_listed");
  assert.equal(judge({ action: "download", ...listed, listed: false, userId: null, author: null }).outcome, "not_listed");
  assert.equal(judge({ action: "like", ...listed, author: true }).outcome, "author");
  assert.equal(judge({ action: "download", ...listed, userId: null, author: null }).outcome, "unclaimed");
});

test("taking back, replies and changing a rating earn nothing", () => {
  for (const action of ["unlike", "uncomment", "rerate", "unlist", "unawesome"] as const) assert.equal(judge({ action, ...listed }).outcome, "no_points");
  assert.equal(judge({ action: "comment", ...listed, reply: true }).outcome, "reply");
});

test("a listing and an awesome mark score for the gizlet whoever does them, once listed", () => {
  assert.deepEqual(judge({ action: "list", listed: true, userId: null, author: null }), { outcome: "scored", kind: "list" });
  assert.deepEqual(judge({ action: "awesome", listed: true, userId: null, author: null }), { outcome: "scored", kind: "awesome" });
  assert.equal(judge({ action: "awesome", listed: false, userId: null, author: null }).outcome, "not_listed");
});

test("keys count once a season per account, gizlet and kind; listings and awesome marks once ever", () => {
  assert.equal(recordKey(0, "like", "github.com/a/b", "u1"), "s0:u1:github.com/a/b:like");
  assert.notEqual(recordKey(0, "like", "github.com/a/b", "u1"), recordKey(1, "like", "github.com/a/b", "u1"));
  assert.notEqual(recordKey(0, "like", "github.com/a/b", "u1"), recordKey(0, "download", "github.com/a/b", "u1"));
  assert.equal(recordKey(0, "list", "github.com/a/b", null), "github.com/a/b:list");
  assert.equal(recordKey(3, "awesome", "github.com/a/b", "u9"), recordKey(0, "awesome", "github.com/a/b", null));
});

test("tiers: the highest threshold reached, with season 0's defaults", () => {
  assert.deepEqual(DEFAULT_THRESHOLDS, [0, 100, 300, 800, 2000, 5000, 10000]);
  assert.equal(tierIndex(0, DEFAULT_THRESHOLDS), 0);
  assert.equal(tierIndex(99, DEFAULT_THRESHOLDS), 0);
  assert.equal(tierIndex(100, DEFAULT_THRESHOLDS), 1);
  assert.equal(tierIndex(9999, DEFAULT_THRESHOLDS), 5);
  assert.equal(tierIndex(250_000, DEFAULT_THRESHOLDS), 6);
});

test("a season's thresholds are seven rising numbers from 0, else the defaults", () => {
  assert.deepEqual(parseThresholds("[0,50,150,400,1000,2500,5000]"), [0, 50, 150, 400, 1000, 2500, 5000]);
  for (const bad of ["[1,50,150,400,1000,2500,5000]", "[0,50,40,400,1000,2500,5000]", "[0,1,2]", "nope", null]) assert.deepEqual(parseThresholds(bad), DEFAULT_THRESHOLDS);
});

const DAY = 86_400_000;
const at = (s: string) => Date.parse(`${s}T00:00:00Z`);

test("season 0's ring shows its last 30 days, ending today", () => {
  const ring = ringDays({ number: 0, started_at: at("2026-09-01"), ends_at: null }, at("2026-12-03") + 5 * 3600_000);
  assert.equal(ring.days.length, 30);
  assert.equal(ring.days.at(-1), "2026-12-03");
  assert.equal(ring.days[0], "2026-11-04");
  assert.equal(ring.elapsed, 30);
});

test("a young season 0 still shows its last 30 days, with the days before it began", () => {
  const ring = ringDays({ number: 0, started_at: at("2026-12-01") + 3600_000, ends_at: null }, at("2026-12-03") + 3600_000);
  assert.equal(ring.days.length, 30);
  assert.equal(ring.days[0], "2026-11-04");
  assert.equal(ring.days.at(-1), "2026-12-03");
  assert.equal(ring.elapsed, 30);
});

test("an ended season 0 shows the 30 days up to its end", () => {
  const ring = ringDays({ number: 0, started_at: at("2026-09-01"), ends_at: at("2027-01-01") }, at("2027-02-10"));
  assert.equal(ring.days.at(-1), "2026-12-31");
  assert.equal(ring.days.length, 30);
});

test("a monthly season shows every day from its start to its end", () => {
  const span = { number: 1, started_at: at("2027-01-01"), ends_at: at("2027-02-01") };
  const during = ringDays(span, at("2027-01-10") + DAY / 2);
  assert.equal(during.days.length, 31);
  assert.equal(during.elapsed, 10);
  const after = ringDays(span, at("2027-03-01"));
  assert.equal(after.elapsed, 31);
  assert.equal(after.days.at(-1), "2027-01-31");
});
