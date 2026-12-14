// Fame (src/fame.ts) over the real D1 migrations: logging and scoring, listings and handhelds judged
// again, one score per key a season, season 0's start, settling seasons and the numbers flames,
// rankings and cards share.
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  accountHistory,
  backfillSeasonZero,
  claimDevice,
  CRON_JUDGE_BUDGET,
  fameCandidatePage,
  fameOfLogins,
  forgetFameAccount,
  gizletHistory,
  JUDGE_BUDGET,
  listSeasons,
  listingState,
  maintainFame,
  noteListing,
  publicActivity,
  recordEvent,
  scheduleSeason,
  seasonAt,
  seasonStats,
  type Actor,
  type AuthorCheck,
} from "../../src/fame.ts";
import { fameLeaderboard } from "../../src/contributors.ts";
import { accounts, applyMigration, d1, migrated, MIGRATIONS } from "./d1-sqlite.ts";

const REPO = "github.com/dev/game";
const OTHER = "github.com/team/tool";

function setUp(db: DatabaseSync) {
  const env = { DB: d1(db) } as never;
  return env;
}

function addGizlet(db: DatabaseSync, repo: string, owner: string, visibility: string, downloads = 0) {
  db.prepare("INSERT INTO gizlets (repo, repository_id, owner, name_repo, app_id, name, created_at, updated_at, checked_at) VALUES (?, ?, ?, ?, ?, ?, 0, 0, 0)").run(repo, repo.length, owner, repo.split("/")[2]!, repo, repo.split("/")[2]!);
  db.prepare("UPDATE gizlets SET visibility = ?, downloads = ? WHERE repo = ?").run(visibility, downloads, repo);
}

const actor = (id: string, github: string | null = null): Actor => ({ id, name: `Name ${id}`, image: null, github, handle: `h-${id}` });
/** Developers by their GitHub login: what src/fame-authors.ts answers without asking GitHub. */
const byLogin =
  (owners: Record<string, string>): AuthorCheck =>
  async (user, repo) =>
    Boolean(user.githubLogin && owners[repo]?.toLowerCase() === user.githubLogin.toLowerCase());
const authors = byLogin({ [REPO]: "dev", [OTHER]: "team" });

/** As if season 0 ended, and the next began, `ms` earlier: settling waits half an hour after a season ends. */
const endedAgo = (db: DatabaseSync, ms: number) => {
  db.prepare("UPDATE seasons SET ends_at = ends_at - ? WHERE number = 0").run(ms);
  db.prepare("UPDATE seasons SET started_at = started_at - ? WHERE number = 1").run(ms);
};

const flame = (db: DatabaseSync, repo: string) => (db.prepare("SELECT flame FROM gizlets WHERE repo = ?").get(repo) as { flame: number }).flame;
const records = (db: DatabaseSync) => db.prepare("SELECT key, user_points, gizlet_points FROM fame_records ORDER BY key").all().map((r) => ({ ...r }));

async function current(env: never) {
  return seasonAt(await listSeasons(env), Date.now());
}

test("season 0 starts with what was there: listings, awesome marks, likes, top-level comments and ratings, never the developers'", async () => {
  const migration = MIGRATIONS.find((f) => f.startsWith("0029_fame_seasons"))!;
  const db = migrated(migration);
  addGizlet(db, REPO, "dev", "listed", 40);
  addGizlet(db, OTHER, "team", "published", 7);
  db.exec(`INSERT INTO likes VALUES ('${REPO}', 'u1', 1), ('${REPO}', 'udev', 1), ('${OTHER}', 'u1', 1);
    INSERT INTO comments (id, repo, parent_id, user_id, author_name, developer, body, created_at) VALUES
      (1, '${REPO}', NULL, 'u2', 'U2', 0, 'hi', 1), (2, '${REPO}', 1, 'u3', 'U3', 0, 'reply', 1),
      (3, '${REPO}', NULL, 'udev', 'Dev', 1, 'thanks', 1), (4, '${REPO}', NULL, 'u2', 'U2', 0, 'again', 2);
    INSERT INTO ratings VALUES ('${REPO}', 'u1', 4, 1, 1);
    INSERT INTO marks VALUES ('${REPO}', 'awesome', NULL, 1);`);
  for (const f of MIGRATIONS.filter((f) => f >= migration)) applyMigration(db, f);
  const env = setUp(db);
  // A like after season 0 began is in the log already; the start does not score it again.
  db.exec(`INSERT INTO likes VALUES ('${REPO}', 'u9', ${Date.now() + 1000})`);
  // Downloads counted before seasons stay in the flames only.
  assert.equal(flame(db, REPO), 40);
  const pool = accounts([{ id: "u1", login: null }, { id: "u2", login: "fan" }, { id: "udev", login: "dev" }]);
  assert.equal(await backfillSeasonZero(env, null), false, "it waits for the accounts' database");
  // u2's GitHub login is not the owner's: whether u2 maintains the repository is asked first.
  assert.equal(await backfillSeasonZero(env, pool as never), false, "it waits to ask who develops it");
  assert.equal(await backfillSeasonZero(env, pool as never, authors), true);
  assert.equal(await backfillSeasonZero(env, pool as never, authors), false, "once");
  assert.deepEqual(records(db), [
    { key: `${REPO}:awesome`, user_points: 0, gizlet_points: 100 },
    { key: `${REPO}:list`, user_points: 0, gizlet_points: 50 },
    { key: `s0:u1:${REPO}:like`, user_points: 1, gizlet_points: 5 },
    { key: `s0:u1:${REPO}:rate`, user_points: 1, gizlet_points: 0 },
    { key: `s0:u2:${REPO}:comment`, user_points: 2, gizlet_points: 10 },
  ]);
  assert.equal(flame(db, REPO), 40 + 165);
  assert.equal(flame(db, OTHER), 7, "a gizlet that is not listed earns nothing");
  const s0 = await current(env);
  assert.equal((await seasonStats(env, s0, "u1", null)).fame, 2);
  assert.equal((await seasonStats(env, s0, "udev", "dev")).fame, 165);
  assert.equal((await fameOfLogins(env, pool as never, ["dev"], "season")).get("dev"), 165, "the ranking adds what the card shows");
});

test("only listed gizlets earn; listing one judges again what waited, and a handheld signing in claims its downloads", async () => {
  const db = migrated();
  addGizlet(db, REPO, "dev", "published");
  const env = setUp(db);
  assert.equal(await recordEvent(env, { action: "like", repo: REPO, actor: actor("u1"), author: false }), "not_listed");
  db.exec(`INSERT INTO likes VALUES ('${REPO}', 'u1', 1)`);
  assert.equal(await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-0000000001" }), "not_listed");
  // A like taken back before the listing never counts.
  await recordEvent(env, { action: "like", repo: REPO, actor: actor("u4"), author: false });
  assert.equal(await recordEvent(env, { action: "like", repo: REPO, actor: actor("dev-account", "dev"), author: true }), "not_listed");
  db.exec(`INSERT INTO likes VALUES ('${REPO}', 'dev-account', 1)`);
  assert.equal(flame(db, REPO), 0);

  const before = await listingState(env, REPO);
  db.prepare("UPDATE gizlets SET visibility = 'listed' WHERE repo = ?").run(REPO);
  await noteListing(env, REPO, before, null, authors);
  // Listed: +50, and u1's like counts now (+5); u4 took theirs back; the developer's never counts.
  assert.equal(flame(db, REPO), 55);
  const outcomes = db.prepare("SELECT e.action, e.user_id, coalesce(v.outcome, e.outcome) AS outcome FROM fame_events e LEFT JOIN fame_verdicts v ON v.event_id = e.id ORDER BY e.id").all().map((r) => ({ ...r }));
  assert.deepEqual(outcomes, [
    { action: "like", user_id: "u1", outcome: "scored" },
    // Judged again when its handheld signs in, as it is below.
    { action: "download", user_id: null, outcome: "not_listed" },
    { action: "like", user_id: "u4", outcome: "withdrawn" },
    { action: "like", user_id: "dev-account", outcome: "author" },
    { action: "list", user_id: null, outcome: "scored" },
  ]);

  assert.equal(await claimDevice(env, "handheld-0000000001", { id: "u2" }, authors), 1);
  assert.equal(flame(db, REPO), 56);
  const s0 = await current(env);
  assert.equal((await seasonStats(env, s0, "u2", null)).fame, 1);
  assert.equal((await seasonStats(env, s0, "u2", null)).collected, 1);
  // Claimed once: signing in again finds nothing new.
  assert.equal(await claimDevice(env, "handheld-0000000001", { id: "u2" }, authors), 0);

  // One score per key: liking again, commenting again and downloading again count once.
  assert.equal(await recordEvent(env, { action: "like", repo: REPO, actor: actor("u1"), author: false }), "repeat");
  assert.equal(await recordEvent(env, { action: "comment", repo: REPO, actor: actor("u1"), author: false, detail: { comment_id: 1, parent_id: null } }), "scored");
  assert.equal(await recordEvent(env, { action: "comment", repo: REPO, actor: actor("u1"), author: false, detail: { comment_id: 2, parent_id: null } }), "repeat");
  assert.equal(await recordEvent(env, { action: "comment", repo: REPO, actor: actor("u3"), author: false, detail: { comment_id: 3, parent_id: 1 }, reply: true }), "reply");
  assert.equal(await recordEvent(env, { action: "download", repo: REPO, actor: actor("u2"), deviceId: "handheld-0000000001", author: false }), "repeat");
  assert.equal(await recordEvent(env, { action: "rate", repo: REPO, actor: actor("u1"), author: false, detail: { stars: 4 } }), "scored");
  assert.equal(await recordEvent(env, { action: "rerate", repo: REPO, actor: actor("u1"), author: false, detail: { stars: 2 } }), "no_points");
  // Taking a like back takes nothing away.
  assert.equal(await recordEvent(env, { action: "unlike", repo: REPO, actor: actor("u1") }), "no_points");
  assert.equal((await seasonStats(env, s0, "u1", null)).fame, 1 + 2 + 1);
  assert.equal(flame(db, REPO), 56 + 10);
  // Marked awesome: +100, once.
  assert.equal(await recordEvent(env, { action: "awesome", repo: REPO, actor: null }), "scored");
  assert.equal(await recordEvent(env, { action: "unawesome", repo: REPO, actor: null }), "no_points");
  assert.equal(await recordEvent(env, { action: "awesome", repo: REPO, actor: null }), "repeat");
  assert.equal(flame(db, REPO), 166);
  // The developer's card: everything their gizlet earned. The ranking says the same; so does the flame.
  const pool = accounts([{ id: "dev-account", login: "dev" }]);
  assert.equal((await seasonStats(env, s0, "dev-account", "dev")).fame, 166);
  assert.equal((await fameOfLogins(env, pool as never, ["dev"], "season")).get("dev"), 166);
  const dev = await seasonStats(env, s0, "dev-account", "dev");
  assert.deepEqual([dev.crafted_downloads, dev.crafted_likes], [1, 1]);
  // Without GitHub linked, the gizlet's points are not the account's.
  assert.equal((await seasonStats(env, s0, "dev-account", null)).fame, 0);

  // The public history: downloads by day, no account ids, handhelds or stars; nothing taken back.
  const history = await gizletHistory(env, REPO);
  const text = JSON.stringify(history);
  for (const secret of ['"u1"', '"u2"', '"u4"', '"dev-account"', "handheld-0000000001", '"stars"', '"unlike"', "user_id", "device"]) assert.ok(!text.includes(secret), `public history leaks ${secret}`);
  assert.ok(text.includes('"h-u1"'), "it names who liked it as they showed themselves");
  assert.equal(history.days[0]!.downloads, 2);
  assert.ok(history.days[0]!.events.every((e) => !("user_id" in e)));
  // The account's own history says how each was judged.
  const mine = await accountHistory(env, "u2", null);
  assert.deepEqual(
    mine.events.map((e) => [e.action, e.outcome, e.points, e.device]),
    [
      ["download", "repeat", 0, "…000001"],
      ["download", "scored", 1, "…000001"],
    ],
  );

  // Taken down, the gizlet stops adding to its developer's card and ranking alike; its fans keep theirs.
  db.prepare("UPDATE gizlets SET visibility = 'unpublished' WHERE repo = ?").run(REPO);
  assert.equal((await seasonStats(env, s0, "dev-account", "dev")).fame, 0);
  assert.equal((await fameOfLogins(env, pool as never, ["dev"], "season")).get("dev"), 0);
  assert.equal((await seasonStats(env, s0, "u1", null)).fame, 4);
});

test("a new season counts again; a settled season keeps its totals, flames add every season, and its records go after 30 days", async () => {
  const db = migrated();
  addGizlet(db, REPO, "dev", "listed", 3);
  db.prepare("UPDATE gizlets SET fame_base = 3, flame = 3 WHERE repo = ?").run(REPO);
  const env = setUp(db);
  const pool = accounts([{ id: "u1", login: null }, { id: "dev-account", login: "dev" }]);
  await maintainFame(env, pool as never);
  await recordEvent(env, { action: "list", repo: REPO, actor: null });
  assert.equal(await recordEvent(env, { action: "like", repo: REPO, actor: actor("u1"), author: false }), "scored");
  assert.equal(flame(db, REPO), 3 + 55);

  assert.equal(await scheduleSeason(env, 2, Date.now() + 100, null), "not_next");
  assert.equal(await scheduleSeason(env, 1, Date.now() - 1000, null), "too_early");
  // Season 2 scheduled after it: season 1 cannot move to its start or past it.
  assert.equal(await scheduleSeason(env, 1, Date.now() + 60_000, null), "ok");
  assert.equal(await scheduleSeason(env, 2, Date.now() + 120_000, null), "ok");
  assert.equal(await scheduleSeason(env, 1, Date.now() + 120_000, null), "too_late");
  db.exec("DELETE FROM seasons WHERE number = 2; UPDATE seasons SET ends_at = NULL WHERE number = 1");
  assert.equal(await scheduleSeason(env, 1, Date.now() + 80, [0, 10, 20, 30, 40, 50, 60]), "ok");
  await new Promise((resolve) => setTimeout(resolve, 120));
  const [s0, s1] = await listSeasons(env);
  assert.equal(s0!.ends_at, s1!.started_at);
  assert.equal((await current(env)).number, 1);
  assert.equal(await scheduleSeason(env, 1, Date.now() + 1000, null), "started");

  // Season 1: the same like counts again, and listing does not (once per gizlet, ever).
  assert.equal(await recordEvent(env, { action: "like", repo: REPO, actor: actor("u1"), author: false }), "scored");
  assert.equal(await recordEvent(env, { action: "list", repo: REPO, actor: null }), "repeat");
  assert.equal(flame(db, REPO), 3 + 55 + 5);
  assert.equal((await seasonStats(env, s1!, "u1", null)).fame, 1);
  assert.equal((await seasonStats(env, s1!, "dev-account", "dev")).tier, 0);

  assert.deepEqual((await maintainFame(env, pool as never)).settled, [], "a season settles half an hour after it ends");
  endedAgo(db, 31 * 60 * 1000);
  const done = await maintainFame(env, pool as never);
  assert.deepEqual(done.settled, [0]);
  const settled = (await listSeasons(env))[0]!;
  assert.ok(settled.settled_at);
  const dev0 = await seasonStats(env, settled, "dev-account", "dev");
  assert.equal(dev0.fame, 55);
  assert.equal(dev0.tier, 0);
  assert.equal((await seasonStats(env, settled, "u1", null)).fame, 1);
  assert.equal(flame(db, REPO), 3 + 55 + 5, "settling moves season 0 into its totals without changing the flame");
  assert.equal((await fameOfLogins(env, pool as never, ["dev"], "total")).get("dev"), 60);
  assert.equal((await fameOfLogins(env, pool as never, ["dev"], "season")).get("dev"), 5);

  // 30 days after settling, the season's records go, except listings and awesome marks.
  db.prepare("UPDATE seasons SET settled_at = ? WHERE number = 0").run(Date.now() - 31 * 86_400_000);
  assert.deepEqual((await maintainFame(env, pool as never)).purged, [0]);
  assert.deepEqual(
    db.prepare("SELECT key FROM fame_records ORDER BY key").all().map((r) => (r as { key: string }).key),
    [`${REPO}:list`, `s1:u1:${REPO}:like`],
  );
  assert.equal((await seasonStats(env, (await listSeasons(env))[0]!, "u1", null)).fame, 1, "the totals stay");
  assert.equal(await recordEvent(env, { action: "list", repo: REPO, actor: null }), "repeat", "a gizlet lists once, ever");
});

test("an awesome mark taken back before the listing counts nothing; one still there counts when listed", async () => {
  const db = migrated();
  addGizlet(db, REPO, "dev", "published");
  addGizlet(db, OTHER, "team", "published");
  const env = setUp(db);
  assert.equal(await recordEvent(env, { action: "awesome", repo: REPO, actor: null }), "not_listed");
  assert.equal(await recordEvent(env, { action: "unawesome", repo: REPO, actor: null }), "no_points");
  db.exec(`INSERT INTO marks VALUES ('${OTHER}', 'awesome', NULL, 1)`);
  assert.equal(await recordEvent(env, { action: "awesome", repo: OTHER, actor: actor("curator") }), "not_listed");
  for (const repo of [REPO, OTHER]) {
    const before = await listingState(env, repo);
    db.prepare("UPDATE gizlets SET visibility = 'listed' WHERE repo = ?").run(repo);
    await noteListing(env, repo, before, null, authors);
  }
  assert.equal(flame(db, REPO), 50);
  assert.equal(flame(db, OTHER), 150);
});

test("every season's ranking leaves out a gizlet taken down after its season settled", async () => {
  const db = migrated();
  const KEPT = "github.com/dev/kept";
  addGizlet(db, REPO, "dev", "listed");
  addGizlet(db, KEPT, "dev", "listed");
  const env = setUp(db);
  const pool = accounts([{ id: "u1", login: null }, { id: "dev-account", login: "dev" }]);
  await maintainFame(env, pool as never);
  for (const repo of [REPO, KEPT]) await recordEvent(env, { action: "list", repo, actor: null });
  await recordEvent(env, { action: "like", repo: REPO, actor: actor("u1"), author: false });
  assert.equal(await scheduleSeason(env, 1, Date.now() + 50, null), "ok");
  await new Promise((resolve) => setTimeout(resolve, 80));
  endedAgo(db, 31 * 60 * 1000);
  assert.deepEqual((await maintainFame(env, pool as never)).settled, [0]);
  assert.equal((await fameOfLogins(env, pool as never, ["dev"], "total")).get("dev"), 105);
  db.prepare("UPDATE gizlets SET visibility = 'blocked' WHERE repo = ?").run(REPO);
  assert.equal((await fameOfLogins(env, pool as never, ["dev"], "total")).get("dev"), 50);
});

test("a person's page shows activity only on gizlets a developer's page would show", async () => {
  const db = migrated();
  const SECRET = "github.com/dev/secret";
  const HIDDEN = "github.com/dev/hidden";
  for (const repo of [REPO, SECRET, HIDDEN]) {
    addGizlet(db, repo, "dev", "listed");
    db.prepare("INSERT INTO releases (repo, tag, version, status, spec_json, published_at, updated_at) VALUES (?, 'v1', '1.0.0', 'ready', '{}', 0, 0)").run(repo);
    db.prepare("UPDATE gizlets SET latest_tag = 'v1' WHERE repo = ?").run(repo);
  }
  db.prepare("UPDATE gizlets SET private = 1 WHERE repo = ?").run(SECRET);
  db.prepare("UPDATE gizlets SET publish = 0 WHERE repo = ?").run(HIDDEN);
  const env = setUp(db);
  for (const repo of [REPO, SECRET, HIDDEN]) await recordEvent(env, { action: "like", repo, actor: actor("u1"), author: false });
  assert.deepEqual((await publicActivity(env, "u1", null)).map((a) => a.repo), [REPO]);
});

test("listing a gizlet and signing a handheld in judge again everything that waited, however much", async () => {
  const db = migrated();
  addGizlet(db, REPO, "dev", "published");
  addGizlet(db, OTHER, "team", "listed");
  const env = setUp(db);
  // Many handheld downloads before the listing wait for their handhelds, not for it; the likes after them count.
  for (let i = 0; i < 300; i++) await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: `handheld-${String(i).padStart(10, "0")}` });
  for (let i = 0; i < 520; i++) {
    await recordEvent(env, { action: "like", repo: REPO, actor: actor(`fan${i}`), author: false });
    db.exec(`INSERT INTO likes VALUES ('${REPO}', 'fan${i}', 1)`);
  }
  const before = await listingState(env, REPO);
  db.prepare("UPDATE gizlets SET visibility = 'listed' WHERE repo = ?").run(REPO);
  await noteListing(env, REPO, before, null, authors);
  // The request judges its share; the cron, a share each run, the rest.
  assert.equal(flame(db, REPO), 50 + 5 * JUDGE_BUDGET);
  const pool = accounts([]);
  const runs: number[] = [];
  for (let judged = -1; judged !== 0; ) runs.push((judged = (await maintainFame(env, pool as never, authors)).judged));
  assert.deepEqual(runs, [CRON_JUDGE_BUDGET, CRON_JUDGE_BUDGET, 520 - JUDGE_BUDGET - 2 * CRON_JUDGE_BUDGET, 0]);
  assert.equal(flame(db, REPO), 50 + 5 * 520);

  // One handheld's many downloads: claimed to the last one, scored once.
  for (let i = 0; i < 520; i++) await recordEvent(env, { action: "download", repo: OTHER, actor: null, deviceId: "handheld-busy-000001" });
  assert.equal(await claimDevice(env, "handheld-busy-000001", { id: "u7" }, authors), 1);
  const waiting = () => (db.prepare("SELECT count(*) AS n FROM fame_events e LEFT JOIN fame_verdicts v ON v.event_id = e.id WHERE e.device_id = 'handheld-busy-000001' AND v.user_id IS NULL").get() as { n: number }).n;
  assert.equal(waiting(), 520 - JUDGE_BUDGET);
  while ((await maintainFame(env, pool as never, authors)).judged) {}
  assert.equal(waiting(), 0);
  assert.equal((await seasonStats(env, await current(env), "u7", null)).fame, 1);
  assert.equal((db.prepare("SELECT count(*) AS n FROM fame_pending").get() as { n: number }).n, 0);
});

test("a handheld's download counts for one account, even when two claim the handheld at once", async () => {
  const db = migrated();
  addGizlet(db, REPO, "dev", "listed");
  const env = setUp(db);
  await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-shared-0001" });
  const claims = await Promise.all([claimDevice(env, "handheld-shared-0001", { id: "u1" }, authors), claimDevice(env, "handheld-shared-0001", { id: "u2" }, authors)]);
  assert.deepEqual(claims.sort(), [0, 1]);
  const s0 = await current(env);
  const fame = (await seasonStats(env, s0, "u1", null)).fame + (await seasonStats(env, s0, "u2", null)).fame;
  assert.equal(fame, 1);
  assert.equal(flame(db, REPO), 1);
  const owner = db.prepare("SELECT v.user_id FROM fame_verdicts v").all().map((r) => (r as { user_id: string }).user_id);
  assert.equal(owner.length, 1);
  const credited = db.prepare("SELECT user_id FROM fame_records WHERE kind = 'download'").all().map((r) => (r as { user_id: string }).user_id);
  assert.deepEqual(credited, owner);
});

test("judging again that fails part-way is carried on by the cron, and a handheld's downloads logged after it signed in are claimed too", async () => {
  const db = migrated();
  addGizlet(db, REPO, "dev", "listed");
  const env = setUp(db);
  const pool = accounts([]);
  await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-flaky-00001" });
  const failing: AuthorCheck = async () => {
    throw new Error("D1 went away");
  };
  await assert.rejects(claimDevice(env, "handheld-flaky-00001", { id: "u8" }, failing), /D1 went away/);
  assert.equal((db.prepare("SELECT count(*) AS n FROM fame_pending").get() as { n: number }).n, 1, "the claim waits for the cron");
  assert.equal((await maintainFame(env, pool as never, authors)).judged, 1);
  const s0 = await current(env);
  assert.equal((await seasonStats(env, s0, "u8", null)).fame, 1);
  assert.equal((db.prepare("SELECT count(*) AS n FROM fame_pending").get() as { n: number }).n, 0);

  // Signed in already, the handheld's download arrives without its session (logged late): the cron claims it.
  addGizlet(db, OTHER, "team", "listed");
  await recordEvent(env, { action: "download", repo: OTHER, actor: null, deviceId: "handheld-flaky-00001" });
  assert.equal((db.prepare("SELECT count(*) AS n FROM fame_pending").get() as { n: number }).n, 1);
  await maintainFame(env, pool as never, authors);
  assert.equal((await seasonStats(env, s0, "u8", null)).fame, 2);
  assert.equal((await seasonStats(env, s0, "u8", null)).collected, 2);
  assert.equal((db.prepare("SELECT count(*) AS n FROM fame_pending").get() as { n: number }).n, 0);
});

test("season 0's start and a season's settling take a handful of queries, however many people there are", async () => {
  const migration = MIGRATIONS.find((f) => f.startsWith("0029_fame_seasons"))!;
  const db = migrated(migration);
  addGizlet(db, REPO, "dev", "listed");
  const like = db.prepare("INSERT INTO likes VALUES (?, ?, 1)");
  for (let i = 0; i < 1200; i++) like.run(REPO, `fan${i}`);
  for (const f of MIGRATIONS.filter((f) => f >= migration)) applyMigration(db, f);
  // D1 allows a Worker invocation only so many queries: count them.
  const real = d1(db);
  let queries = 0;
  const env = { DB: { prepare: (sql: string) => (queries++, real.prepare(sql)), batch: real.batch.bind(real) } } as never;
  const pool = accounts(Array.from({ length: 1200 }, (_, i) => ({ id: `fan${i}`, login: null })));
  assert.equal(await backfillSeasonZero(env, pool as never), true);
  assert.ok(queries < 20, `season 0's start took ${queries} queries`);
  assert.equal(flame(db, REPO), 50 + 5 * 1200);

  assert.equal(await scheduleSeason(env, 1, Date.now() + 50, null), "ok");
  await new Promise((resolve) => setTimeout(resolve, 80));
  endedAgo(db, 31 * 60 * 1000);
  queries = 0;
  assert.deepEqual((await maintainFame(env, pool as never)).settled, [0]);
  assert.ok(queries < 40, `settling took ${queries} queries`);
  assert.equal((db.prepare("SELECT count(*) AS n FROM fame_season_users WHERE season = 0").get() as { n: number }).n, 1200);
  assert.equal((await seasonStats(env, (await listSeasons(env))[0]!, "fan7", null)).fame, 1);
  assert.equal(flame(db, REPO), 50 + 5 * 1200, "settling keeps the flame");
});

test("deleting an account leaves another account's events on a handheld they both used", async () => {
  const db = migrated();
  addGizlet(db, REPO, "dev", "listed");
  const env = setUp(db);
  await recordEvent(env, { action: "download", repo: REPO, actor: actor("a"), deviceId: "handheld-shared-0002", author: false });
  // Then b signs in on it, and a download of it arrives without its session.
  await claimDevice(env, "handheld-shared-0002", { id: "b" }, authors);
  await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-shared-0002" });
  const bucket = { list: async () => ({ objects: [], truncated: false }), delete: async () => {} };
  await forgetFameAccount({ DB: d1(db), BUCKET: bucket } as never, "b");
  const kept = db.prepare("SELECT user_id, user_name, device_id FROM fame_events WHERE user_id = 'a'").get();
  assert.deepEqual({ ...kept }, { user_id: "a", user_name: "Name a", device_id: "handheld-shared-0002" });
  assert.equal((db.prepare("SELECT count(*) AS n FROM fame_events WHERE user_id IS NULL AND device_id IS NOT NULL").get() as { n: number }).n, 0);
  assert.equal((db.prepare("SELECT count(*) AS n FROM fame_pending").get() as { n: number }).n, 0);
  assert.deepEqual((await accountHistory(env, "a", null)).events.map((e) => [e.action, e.outcome]), [["download", "scored"]]);
});

test("season 0's start leaves out what a repository's maintainers did, as live scoring does", async () => {
  const migration = MIGRATIONS.find((f) => f.startsWith("0029_fame_seasons"))!;
  const db = migrated(migration);
  addGizlet(db, OTHER, "team", "listed");
  db.exec(`INSERT INTO likes VALUES ('${OTHER}', 'maint', 1), ('${OTHER}', 'fan', 1);
    INSERT INTO ratings VALUES ('${OTHER}', 'maint', 5, 1, 1);`);
  for (const f of MIGRATIONS.filter((f) => f >= migration)) applyMigration(db, f);
  const env = setUp(db);
  const pool = accounts([{ id: "maint", login: "maint-login" }, { id: "fan", login: "fan-login" }]);
  const asked: string[] = [];
  // The organization's repository: maint maintains it, as GitHub answers; the fan does not.
  const github: AuthorCheck = async (user, repo) => {
    asked.push(user.id);
    return repo === OTHER && user.id === "maint";
  };
  assert.equal(await backfillSeasonZero(env, pool as never, github), true);
  assert.deepEqual(asked.sort(), ["fan", "maint"], "each account asked once");
  assert.deepEqual(
    records(db).map((r) => (r as { key: string }).key),
    [`${OTHER}:list`, `s0:fan:${OTHER}:like`],
  );
  assert.equal((db.prepare("SELECT count(*) AS n FROM fame_pending").get() as { n: number }).n, 0);
});

test("a deleted account's handheld downloads are not claimed again by the next account on it", async () => {
  const db = migrated();
  addGizlet(db, REPO, "dev", "listed");
  const env = setUp(db);
  await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-passed-0001" });
  assert.equal(await claimDevice(env, "handheld-passed-0001", { id: "first" }, authors), 1);
  // The handheld passes to another account, then the first account is deleted.
  assert.equal(await claimDevice(env, "handheld-passed-0001", { id: "second" }, authors), 0);
  const bucket = { list: async () => ({ objects: [], truncated: false }), delete: async () => {} };
  await forgetFameAccount({ DB: d1(db), BUCKET: bucket } as never, "first");
  assert.equal(await claimDevice(env, "handheld-passed-0001", { id: "second" }, authors), 0);
  db.exec("DELETE FROM fame_devices");
  assert.equal(await claimDevice(env, "handheld-passed-0001", { id: "second" }, authors), 0);
  assert.equal(flame(db, REPO), 1);
  assert.equal((await seasonStats(env, await current(env), "second", null)).fame, 0);
});

test("the log keeps 30 days", async () => {
  const db = migrated();
  addGizlet(db, REPO, "dev", "listed");
  const env = setUp(db);
  await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-0000000002", at: Date.now() - 31 * 86_400_000 });
  await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-0000000002" });
  assert.equal((await maintainFame(env, null)).forgot, 1);
  assert.equal((db.prepare("SELECT count(*) AS n FROM fame_events").get() as { n: number }).n, 1);
});

test("a deleted account is forgotten: its name and handhelds in the log, its own points, totals and cards; gizlets keep what it gave them", async () => {
  const db = migrated();
  addGizlet(db, REPO, "dev", "listed");
  const env = setUp(db);
  await recordEvent(env, { action: "list", repo: REPO, actor: null });
  await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-0000000003" });
  await claimDevice(env, "handheld-0000000003", { id: "gone" }, authors);
  await recordEvent(env, { action: "like", repo: REPO, actor: { id: "gone", name: "Gone", image: "https://avatars.example/gone.png", github: "gone", handle: "gone" }, author: false });
  db.exec(`INSERT INTO fame_season_users VALUES (0, 'gone', 'gone', 6, 6, 0, 0, '{}', 1, 0, 0);
    INSERT INTO fame_cards (user_id, season, side, frame, version, object) VALUES ('gone', 0, 'front', 'card', 'v', 'cards/gone/s0/front-card-v.png');
    INSERT INTO fame_avatars VALUES ('gone', 'https://avatars.example/gone.png', 'avatars/0123456789abcdef.png', 0),
      ('gone', 'https://avatars.example/old.png', 'avatars/00000000000000aa.png', 0),
      ('kept', 'https://avatars.example/kept.png', 'avatars/00000000000000aa.png', 0);`);
  // Pictures copied for its card go with it, though nothing in the log names them; one another account shares stays.
  const objects = new Set(["cards/gone/s0/front-card-v.png", "avatars/0123456789abcdef.png", "avatars/00000000000000aa.png", "cards/kept/s0/front-card-v.png"]);
  const bucket = {
    list: async ({ prefix }: { prefix: string }) => ({ objects: [...objects].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
    delete: async (keys: string[]) => keys.forEach((k) => objects.delete(k)),
  };
  const before = flame(db, REPO);
  await forgetFameAccount({ DB: d1(db), BUCKET: bucket } as never, "gone");
  const s0 = await current(env);
  assert.equal((await seasonStats(env, s0, "gone", null)).fame, 0);
  assert.equal(flame(db, REPO), before, "the gizlet keeps what the account gave it");
  assert.equal((db.prepare("SELECT count(*) AS n FROM fame_events WHERE user_id = 'gone' OR device_id IS NOT NULL OR user_name IS NOT NULL OR user_image IS NOT NULL").get() as { n: number }).n, 0);
  for (const table of ["fame_season_users", "fame_devices", "fame_cards"]) assert.equal((db.prepare(`SELECT count(*) AS n FROM ${table} WHERE user_id = 'gone'`).get() as { n: number }).n, 0, table);
  assert.equal((db.prepare("SELECT count(*) AS n FROM fame_avatars WHERE user_id = 'gone'").get() as { n: number }).n, 0);
  assert.deepEqual([...objects].sort(), ["avatars/00000000000000aa.png", "cards/kept/s0/front-card-v.png"]);
});

/** A gizlet published from a computer (src/hosted.ts): gizlet.io/<handle>/<slug>, owned by an account. */
let nextHostedId = 1e12;
function host(db: DatabaseSync, repo: string, userId: string, handle: string) {
  const slug = repo.split("/")[2]!;
  db.prepare("INSERT INTO hosted_gizlets (repo, owner_user_id, owner, slug, app_id, name, repository_id, version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, '0.1.0', 0)").run(repo, userId, handle, slug, repo, slug, ++nextHostedId);
}

test("an account's Fame counts the gizlets it hosts, live and settled, never another's under a handle that is a GitHub login", async () => {
  const db = migrated();
  const HOSTED = "gizlet.io/dev-card/hosted-game";
  // Hosted by an account without GitHub, under the handle "team": another account's GitHub login.
  const STRAY = "gizlet.io/team/x";
  addGizlet(db, REPO, "dev", "listed");
  addGizlet(db, HOSTED, "dev-card", "listed");
  addGizlet(db, STRAY, "team", "listed");
  host(db, HOSTED, "dev-account", "dev-card");
  host(db, STRAY, "mail-account", "team");
  const env = setUp(db);
  const pool = accounts([
    { id: "u1", login: null },
    { id: "dev-account", login: "dev" },
    { id: "mail-account", login: null },
    { id: "team-account", login: "team" },
  ]);
  await maintainFame(env, pool as never);
  for (const repo of [REPO, HOSTED, STRAY]) {
    await recordEvent(env, { action: "list", repo, actor: null });
    assert.equal(await recordEvent(env, { action: "like", repo, actor: actor("u1"), author: false }), "scored");
  }
  // Each gizlet: 50 for its listing and 5 for u1's like.
  const check = async (season: Awaited<ReturnType<typeof current>>, when: string) => {
    const dev = await seasonStats(env, season, "dev-account", "dev");
    assert.deepEqual({ fame: dev.fame, crafted: dev.crafted, likes: dev.crafted_likes }, { fame: 110, crafted: 110, likes: 2 }, `${when}: its repository's and the one it hosts`);
    assert.equal((await seasonStats(env, season, "mail-account", null)).fame, 55, `${when}: an account without GitHub has what it hosts`);
    assert.equal((await seasonStats(env, season, "team-account", "team")).fame, 0, `${when}: nothing hosted under a handle that is its login`);
  };
  await check(await current(env), "live");
  const live = await fameOfLogins(env, pool as never, ["dev", "team"], "season");
  assert.deepEqual([live.get("dev"), live.get("team")], [110, 0], "the ranking adds what the card shows");

  assert.equal(await scheduleSeason(env, 1, Date.now() + 50, null), "ok");
  await new Promise((resolve) => setTimeout(resolve, 80));
  endedAgo(db, 31 * 60 * 1000);
  assert.deepEqual((await maintainFame(env, pool as never)).settled, [0]);
  await check((await listSeasons(env))[0]!, "settled");
  const total = await fameOfLogins(env, pool as never, ["dev", "team"], "total");
  assert.deepEqual([total.get("dev"), total.get("team")], [110, 0], "every season's ranking, the same");
});

test("settling a season gives a deleted account no totals back for the gizlets it hosted", async () => {
  const db = migrated();
  const HOSTED = "gizlet.io/gone-card/game";
  addGizlet(db, HOSTED, "gone-card", "listed");
  host(db, HOSTED, "gone", "gone-card");
  const env = setUp(db);
  // The account is deleted: Postgres no longer has it, and its Fame is forgotten.
  const pool = accounts([{ id: "u1", login: null }]);
  await maintainFame(env, pool as never);
  await recordEvent(env, { action: "list", repo: HOSTED, actor: null });
  await recordEvent(env, { action: "like", repo: HOSTED, actor: actor("u1"), author: false });
  await forgetFameAccount({ DB: d1(db), BUCKET: { list: async () => ({ objects: [], truncated: false }), delete: async () => {} } } as never, "gone");
  assert.equal(await scheduleSeason(env, 1, Date.now() + 50, null), "ok");
  await new Promise((resolve) => setTimeout(resolve, 80));
  endedAgo(db, 31 * 60 * 1000);
  assert.deepEqual((await maintainFame(env, pool as never)).settled, [0]);
  assert.equal((db.prepare("SELECT count(*) AS n FROM fame_season_users WHERE user_id = 'gone'").get() as { n: number }).n, 0);
  assert.equal((db.prepare("SELECT fame FROM fame_season_gizlets WHERE repo = ?").get(HOSTED) as { fame: number }).fame, 55, "the gizlet keeps its own");
  assert.equal((await seasonStats(env, (await listSeasons(env))[0]!, "u1", null)).fame, 1);
});

test("fameCandidatePage finds players, hosted owners and GitHub owners across live and settled seasons, excluding hidden gizlets", async () => {
  const db = migrated();
  const HOSTED = "gizlet.io/mochi/hosted-game";
  const HIDDEN = "github.com/hidden-dev/taken-down";
  addGizlet(db, REPO, "dev", "listed");
  addGizlet(db, HOSTED, "mochi", "listed");
  addGizlet(db, HIDDEN, "hidden-dev", "listed");
  host(db, HOSTED, "u-host", "mochi");
  const env = setUp(db);
  const pool = accounts([
    { id: "u-player", login: null },
    { id: "u-host", login: null },
    { id: "u-dev", login: "dev" },
    { id: "u-hidden", login: "hidden-dev" },
  ]);
  await maintainFame(env, pool as never);
  for (const repo of [REPO, HOSTED, HIDDEN]) {
    await recordEvent(env, { action: "list", repo, actor: null });
    await recordEvent(env, { action: "like", repo, actor: actor("u-player"), author: false });
  }
  // Hide HIDDEN: its owner stops appearing in GitHub candidates.
  db.prepare("UPDATE gizlets SET visibility = 'unpublished' WHERE repo = ?").run(HIDDEN);

  const live = await fameCandidatePage(env, "season", { own: 0, hosted: 0, github: 0 }, 200);
  assert.equal(live.current.number, 0);
  assert.deepEqual(live.pages.own, [{ k: "u-player", p: 3 }]);
  assert.deepEqual(live.pages.hosted, [{ k: "u-host", p: 55 }]);
  assert.deepEqual(live.pages.github, [{ k: "dev", p: 55 }]);

  // Settle season 0 and move into season 1 with no new events yet: season 1 is empty, total still sees everyone from season 0.
  assert.equal(await scheduleSeason(env, 1, Date.now() + 50, null), "ok");
  await new Promise((resolve) => setTimeout(resolve, 80));
  endedAgo(db, 31 * 60 * 1000);
  assert.deepEqual((await maintainFame(env, pool as never)).settled, [0]);

  const s1 = await fameCandidatePage(env, "season", { own: 0, hosted: 0, github: 0 }, 200);
  assert.equal(s1.current.number, 1);
  assert.deepEqual(s1.pages, { own: [], hosted: [], github: [] });

  const total = await fameCandidatePage(env, "total", { own: 0, hosted: 0, github: 0 }, 200);
  assert.equal(total.current.number, 1);
  assert.deepEqual(total.pages.own, [{ k: "u-player", p: 3 }]);
  assert.deepEqual(total.pages.hosted, [{ k: "u-host", p: 55 }]);
  assert.deepEqual(total.pages.github, [{ k: "dev", p: 55 }]);
});

/** Stand-in Postgres pool for `fameLeaderboard` queries. */
function leaderboardPool(
  users: { user_id: string; name: string | null; handle: string | null; github_login?: string | null; github_id?: string | null; created_at?: number }[],
) {
  return {
    async query(_sql: string, params: unknown[]) {
      const ids = new Set(params[0] as string[]);
      const logins = new Set((params[1] as string[]).map((l) => l.toLowerCase()));
      const rows = users
        .filter((u) => (u.handle !== null && ids.has(u.user_id)) || (u.github_id != null && u.github_login != null && logins.has(u.github_login.toLowerCase())))
        .sort((a, b) => (a.created_at ?? 0) - (b.created_at ?? 0) || a.user_id.localeCompare(b.user_id, "en"))
        .map((u) => ({
          user_id: u.user_id,
          name: u.name,
          handle: u.handle,
          created_at: new Date(u.created_at ?? 0),
          github_login: u.github_id != null ? (u.github_login ?? null) : null,
          github_id: u.github_id ?? null,
        }));
      return { rows };
    },
  };
}

test("fameLeaderboard pages past ineligible accounts (no handle, unregistered GitHub) and discovers combined-score leaders", async () => {
  const db = migrated();
  const env = setUp(db);
  // Seed gizlets: 4 unregistered GitHub owners (high Fame), 1 registered GitHub dev, and 1 combined-score account's repos.
  const seedRecord = (key: string, repo: string, owner: string, userId: string | null, userPoints: number, gizletPoints: number) => {
    db.prepare(
      "INSERT INTO fame_records (key, season, kind, repo, owner, user_id, user_points, gizlet_points, event_id, day, created_at) VALUES (?, 0, 'like', ?, ?, ?, ?, ?, NULL, '2026-12-14', 1)",
    ).run(key, repo, owner, userId, userPoints, gizletPoints);
  };
  for (let i = 1; i <= 4; i++) {
    const repo = `github.com/unreg-${i}/g`;
    addGizlet(db, repo, `unreg-${i}`, "listed");
    seedRecord(`unreg-${i}`, repo, `unreg-${i}`, null, 0, 100 + i);
  }
  addGizlet(db, REPO, "reg-dev", "listed");
  seedRecord("reg-dev-gh", REPO, "reg-dev", null, 0, 50);

  // 5 handle-less players ahead of 1 eligible player (1 Fame).
  for (let i = 1; i <= 5; i++) seedRecord(`nohandle-${i}`, REPO, "reg-dev", `nohandle-${i}`, 20 + i, 0);
  seedRecord("eligible-player", REPO, "reg-dev", "u-player", 1, 0);

  // 20 single-source eligible players with 10 Fame each, plus `u-combo` who earns 5+5+5 = 15 across
  // own, hosted and github (below the first pages of all three streams, yet #2 overall behind reg-dev).
  const pgUsers: Parameters<typeof leaderboardPool>[0] = [
    ...Array.from({ length: 5 }, (_, i) => ({ user_id: `nohandle-${i + 1}`, name: `Hidden ${i + 1}`, handle: null })),
    { user_id: "u-player", name: "Eligible Player", handle: "eligible-player", created_at: 10 },
    { user_id: "u-reg-dev", name: "Reg Dev", handle: "reg-dev", github_login: "reg-dev", github_id: "500", created_at: 20 },
  ];
  for (let i = 1; i <= 20; i++) {
    const id = `u-ten-${String(i).padStart(2, "0")}`;
    seedRecord(`ten-${i}`, REPO, "reg-dev", id, 10, 0);
    pgUsers.push({ user_id: id, name: `Ten ${i}`, handle: `ten-${String(i).padStart(2, "0")}`, created_at: 100 + i });
  }
  const COMBO_GH = "github.com/combo-gh/g";
  const COMBO_HOSTED = "gizlet.io/combo/g";
  addGizlet(db, COMBO_GH, "combo-gh", "listed");
  addGizlet(db, COMBO_HOSTED, "combo", "listed");
  host(db, COMBO_HOSTED, "u-combo", "combo");
  // Add 3 higher-scoring hosted owners without handles so u-combo's hosted=5 sits on page 2+ as well.
  for (let i = 1; i <= 3; i++) {
    const r = `gizlet.io/h-hidden-${i}/g`;
    addGizlet(db, r, `h-hidden-${i}`, "listed");
    host(db, r, `nohandle-${i}`, `h-hidden-${i}`);
    seedRecord(`h-hidden-${i}`, r, `h-hidden-${i}`, null, 0, 30 + i);
  }
  seedRecord("combo-own", REPO, "reg-dev", "u-combo", 5, 0);
  seedRecord("combo-hosted", COMBO_HOSTED, "combo", null, 0, 5);
  seedRecord("combo-gh", COMBO_GH, "combo-gh", null, 0, 5);
  pgUsers.push({ user_id: "u-combo", name: "Combo User", handle: "combo", github_login: "combo-gh", github_id: "700", created_at: 30 });

  // Small pageSize=4 forces multi-page threshold traversal across all three sources.
  const result = await fameLeaderboard(env, leaderboardPool(pgUsers) as never, "season", { pageSize: 4, maxPages: 20 });
  assert.equal(result.season, 0);
  assert.equal(result.users.length, 20);
  assert.deepEqual(
    result.users.slice(0, 3).map(({ rank, handle, fame }) => ({ rank, handle, fame })),
    [
      { rank: 1, handle: "reg-dev", fame: 50 },
      { rank: 2, handle: "combo", fame: 15 },
      { rank: 3, handle: "ten-01", fame: 10 },
    ],
  );
  // With only the handle-less players + 1 eligible player (1 Fame) in Postgres, paging still finds the 1-Fame player.
  const onlyOne = await fameLeaderboard(
    env,
    leaderboardPool(pgUsers.filter((u) => u.handle === null || u.user_id === "u-player")) as never,
    "season",
    { pageSize: 2, maxPages: 20 },
  );
  assert.deepEqual(onlyOne.users.map(({ rank, handle, fame }) => ({ rank, handle, fame })), [{ rank: 1, handle: "eligible-player", fame: 1 }]);
});
