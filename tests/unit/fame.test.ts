// Fame (src/fame.ts) over the real Postgres schema (PGlite): logging and scoring, listings and
// handhelds judged again, one score per key a season, season 0's start, settling seasons and the
// numbers flames, rankings and cards share.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Pool, QueryResult, QueryResultRow } from "pg";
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
import type { Env } from "../../src/env.ts";
import { createTestPg, seedUser, testEnv } from "./pg-test.ts";

const REPO = "github.com/dev/game";
const OTHER = "github.com/team/tool";

function setUp(pool: Pool, extra: Record<string, unknown> = {}): Env {
  return testEnv(pool, extra) as unknown as Env;
}

async function addGizlet(pool: Pool, repo: string, owner: string, visibility: string, downloads = 0) {
  await pool.query(
    `INSERT INTO gizlets (repo, repository_id, owner, name_repo, app_id, name, visibility, downloads, fame_base, flame, created_at, updated_at, checked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, $8, to_timestamp(0), to_timestamp(0), to_timestamp(0))`,
    [repo, repo.length, owner, repo.split("/")[2]!, repo, repo.split("/")[2]!, visibility, downloads],
  );
}

const actor = (id: string, github: string | null = null): Actor => ({ id, name: `Name ${id}`, image: null, github, handle: `h-${id}` });

/** Developers by their GitHub login: what src/fame-authors.ts answers without asking GitHub. */
const byLogin =
  (owners: Record<string, string>): AuthorCheck =>
  async (user, repo) =>
    Boolean(user.githubLogin && owners[repo]?.toLowerCase() === user.githubLogin.toLowerCase());
const authors = byLogin({ [REPO]: "dev", [OTHER]: "team" });

/** As if season 0 ended, and the next began, `ms` earlier: settling waits half an hour after a season ends. */
async function endedAgo(pool: Pool, ms: number) {
  await pool.query("UPDATE seasons SET ends_at = ends_at - ($1 * interval '1 millisecond') WHERE number = 0", [ms]);
  await pool.query("UPDATE seasons SET started_at = started_at - ($1 * interval '1 millisecond') WHERE number = 1", [ms]);
}

async function flame(pool: Pool, repo: string): Promise<number> {
  return Number((await pool.query<{ flame: number }>("SELECT flame FROM gizlets WHERE repo = $1", [repo])).rows[0]!.flame);
}

async function records(pool: Pool) {
  return (await pool.query("SELECT key, user_points, gizlet_points FROM fame_records ORDER BY key")).rows;
}

async function current(env: Env) {
  return seasonAt(await listSeasons(env), Date.now());
}

test("season 0 starts with what was there: listings, likes, top-level comments and ratings, never the developers'", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    await seedUser(pool, { id: "u1", githubLogin: null });
    await seedUser(pool, { id: "u2", githubLogin: "fan" });
    await seedUser(pool, { id: "u3", githubLogin: null });
    await seedUser(pool, { id: "u9", githubLogin: null });
    await seedUser(pool, { id: "udev", githubLogin: "dev" });
    await addGizlet(pool, REPO, "dev", "listed", 40);
    await addGizlet(pool, OTHER, "team", "published", 7);
    await db.pglite.exec(`
      INSERT INTO likes (repo, user_id, created_at) VALUES
        ('${REPO}', 'u1', to_timestamp(1)),
        ('${REPO}', 'udev', to_timestamp(1)),
        ('${OTHER}', 'u1', to_timestamp(1));
      INSERT INTO comments (id, repo, parent_id, user_id, author_name, developer, body, created_at) VALUES
        (1, '${REPO}', NULL, 'u2', 'U2', false, 'hi', to_timestamp(1)),
        (2, '${REPO}', 1, 'u3', 'U3', false, 'reply', to_timestamp(1)),
        (3, '${REPO}', NULL, 'udev', 'Dev', true, 'thanks', to_timestamp(1)),
        (4, '${REPO}', NULL, 'u2', 'U2', false, 'again', to_timestamp(2));
      INSERT INTO ratings (repo, user_id, stars, created_at, updated_at) VALUES
        ('${REPO}', 'u1', 4, to_timestamp(1), to_timestamp(1));
    `);
    const env = setUp(pool);
    // A like after season 0 began is in the log already; the start does not score it again.
    await pool.query("INSERT INTO likes (repo, user_id, created_at) VALUES ($1, 'u9', $2)", [REPO, new Date(Date.now() + 1000)]);
    // Downloads counted before seasons stay in the flames only.
    assert.equal(await flame(pool, REPO), 40);
    assert.equal(await backfillSeasonZero(env, null), false, "it waits for the accounts' database");
    // u2's GitHub login is not the owner's: whether u2 maintains the repository is asked first.
    assert.equal(await backfillSeasonZero(env, pool), false, "it waits to ask who develops it");
    assert.equal(await backfillSeasonZero(env, pool, authors), true);
    assert.equal(await backfillSeasonZero(env, pool, authors), false, "once");
    assert.deepEqual(await records(pool), [
      { key: `${REPO}:list`, user_points: 0, gizlet_points: 50 },
      { key: `s0:u1:${REPO}:like`, user_points: 1, gizlet_points: 5 },
      { key: `s0:u1:${REPO}:rate`, user_points: 1, gizlet_points: 0 },
      { key: `s0:u2:${REPO}:comment`, user_points: 2, gizlet_points: 10 },
    ]);
    assert.equal(await flame(pool, REPO), 40 + 65);
    assert.equal(await flame(pool, OTHER), 7, "a gizlet that is not listed earns nothing");
    const s0 = await current(env);
    assert.equal((await seasonStats(env, s0, "u1", null)).fame, 2);
    assert.equal((await seasonStats(env, s0, "udev", "dev")).fame, 65);
    assert.equal((await fameOfLogins(env, pool, ["dev"], "season")).get("dev"), 65, "the ranking adds what the card shows");
  } finally {
    await db.close();
  }
});

test("only listed gizlets earn; listing one judges again what waited, and a handheld signing in claims its downloads", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    for (const id of ["u1", "u2", "u3", "u4"]) await seedUser(pool, id);
    await seedUser(pool, { id: "dev-account", githubLogin: "dev" });
    await addGizlet(pool, REPO, "dev", "published");
    const env = setUp(pool);
    assert.equal(await recordEvent(env, { action: "like", repo: REPO, actor: actor("u1"), author: false }), "not_listed");
    await pool.query("INSERT INTO likes (repo, user_id, created_at) VALUES ($1, 'u1', to_timestamp(1))", [REPO]);
    assert.equal(await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-0000000001" }), "not_listed");
    // A like taken back before the listing never counts.
    await recordEvent(env, { action: "like", repo: REPO, actor: actor("u4"), author: false });
    assert.equal(await recordEvent(env, { action: "like", repo: REPO, actor: actor("dev-account", "dev"), author: true }), "not_listed");
    await pool.query("INSERT INTO likes (repo, user_id, created_at) VALUES ($1, 'dev-account', to_timestamp(1))", [REPO]);
    assert.equal(await flame(pool, REPO), 0);

    const before = await listingState(env, REPO);
    await pool.query("UPDATE gizlets SET visibility = 'listed' WHERE repo = $1", [REPO]);
    await noteListing(env, REPO, before, null, authors);
    // Listed: +50, and u1's like counts now (+5); u4 took theirs back; the developer's never counts.
    assert.equal(await flame(pool, REPO), 55);
    const outcomes = (
      await pool.query("SELECT e.action, e.user_id, coalesce(v.outcome, e.outcome) AS outcome FROM fame_events e LEFT JOIN fame_verdicts v ON v.event_id = e.id ORDER BY e.id")
    ).rows;
    assert.deepEqual(outcomes, [
      { action: "like", user_id: "u1", outcome: "scored" },
      // Judged again when its handheld signs in, as it is below.
      { action: "download", user_id: null, outcome: "not_listed" },
      { action: "like", user_id: "u4", outcome: "withdrawn" },
      { action: "like", user_id: "dev-account", outcome: "author" },
      { action: "list", user_id: null, outcome: "scored" },
    ]);

    assert.equal(await claimDevice(env, "handheld-0000000001", { id: "u2" }, authors), 1);
    assert.equal(await flame(pool, REPO), 56);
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
    assert.equal(await flame(pool, REPO), 56 + 10);
    // Retired awesome actions earn nothing.
    assert.equal(await recordEvent(env, { action: "awesome", repo: REPO, actor: null }), "no_points");
    assert.equal(await recordEvent(env, { action: "unawesome", repo: REPO, actor: null }), "no_points");
    assert.equal(await flame(pool, REPO), 66);
    // The developer's card: everything their gizlet earned. The ranking says the same; so does the flame.
    assert.equal((await seasonStats(env, s0, "dev-account", "dev")).fame, 66);
    assert.equal((await fameOfLogins(env, pool, ["dev"], "season")).get("dev"), 66);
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
    await pool.query("UPDATE gizlets SET visibility = 'unpublished' WHERE repo = $1", [REPO]);
    assert.equal((await seasonStats(env, s0, "dev-account", "dev")).fame, 0);
    assert.equal((await fameOfLogins(env, pool, ["dev"], "season")).get("dev"), 0);
    assert.equal((await seasonStats(env, s0, "u1", null)).fame, 4);
  } finally {
    await db.close();
  }
});

test("a new season counts again; a settled season keeps its totals, flames add every season, and its records go after 30 days", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    await seedUser(pool, { id: "u1", githubLogin: null });
    await seedUser(pool, { id: "dev-account", githubLogin: "dev" });
    await addGizlet(pool, REPO, "dev", "listed", 3);
    const env = setUp(pool);
    await maintainFame(env, pool);
    await recordEvent(env, { action: "list", repo: REPO, actor: null });
    assert.equal(await recordEvent(env, { action: "like", repo: REPO, actor: actor("u1"), author: false }), "scored");
    assert.equal(await flame(pool, REPO), 3 + 55);

    assert.equal(await scheduleSeason(env, 2, Date.now() + 100, null), "not_next");
    assert.equal(await scheduleSeason(env, 1, Date.now() - 1000, null), "too_early");
    // Season 2 scheduled after it: season 1 cannot move to its start or past it.
    assert.equal(await scheduleSeason(env, 1, Date.now() + 60_000, null), "ok");
    assert.equal(await scheduleSeason(env, 2, Date.now() + 120_000, null), "ok");
    assert.equal(await scheduleSeason(env, 1, Date.now() + 120_000, null), "too_late");
    await db.pglite.exec("DELETE FROM seasons WHERE number = 2; UPDATE seasons SET ends_at = NULL WHERE number = 1");
    assert.equal(await scheduleSeason(env, 1, Date.now() + 80, [0, 10, 20, 30, 40, 50, 60]), "ok");
    await new Promise((resolve) => setTimeout(resolve, 120));
    const [s0, s1] = await listSeasons(env);
    assert.equal(s0!.ends_at, s1!.started_at);
    assert.equal((await current(env)).number, 1);
    assert.equal(await scheduleSeason(env, 1, Date.now() + 1000, null), "started");

    // Season 1: the same like counts again, and listing does not (once per gizlet, ever).
    assert.equal(await recordEvent(env, { action: "like", repo: REPO, actor: actor("u1"), author: false }), "scored");
    assert.equal(await recordEvent(env, { action: "list", repo: REPO, actor: null }), "repeat");
    assert.equal(await flame(pool, REPO), 3 + 55 + 5);
    assert.equal((await seasonStats(env, s1!, "u1", null)).fame, 1);
    assert.equal((await seasonStats(env, s1!, "dev-account", "dev")).tier, 0);

    assert.deepEqual((await maintainFame(env, pool)).settled, [], "a season settles half an hour after it ends");
    await endedAgo(pool, 31 * 60 * 1000);
    const done = await maintainFame(env, pool);
    assert.deepEqual(done.settled, [0]);
    const settled = (await listSeasons(env))[0]!;
    assert.ok(settled.settled_at);
    const dev0 = await seasonStats(env, settled, "dev-account", "dev");
    assert.equal(dev0.fame, 55);
    assert.equal(dev0.tier, 0);
    assert.equal((await seasonStats(env, settled, "u1", null)).fame, 1);
    assert.equal(await flame(pool, REPO), 3 + 55 + 5, "settling moves season 0 into its totals without changing the flame");
    assert.equal((await fameOfLogins(env, pool, ["dev"], "total")).get("dev"), 60);
    assert.equal((await fameOfLogins(env, pool, ["dev"], "season")).get("dev"), 5);

    // 30 days after settling, the season's records go, except once-ever records (listings and legacy awesome).
    await pool.query("UPDATE seasons SET settled_at = $1 WHERE number = 0", [new Date(Date.now() - 31 * 86_400_000)]);
    assert.deepEqual((await maintainFame(env, pool)).purged, [0]);
    assert.deepEqual(
      (await pool.query<{ key: string }>("SELECT key FROM fame_records ORDER BY key")).rows.map((r) => r.key),
      [`${REPO}:list`, `s1:u1:${REPO}:like`],
    );
    assert.equal((await seasonStats(env, (await listSeasons(env))[0]!, "u1", null)).fame, 1, "the totals stay");
    assert.equal(await recordEvent(env, { action: "list", repo: REPO, actor: null }), "repeat", "a gizlet lists once, ever");
  } finally {
    await db.close();
  }
});

test("retired awesome events earn nothing even when a gizlet is listed later", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    await addGizlet(pool, REPO, "dev", "published");
    const env = setUp(pool);
    assert.equal(await recordEvent(env, { action: "awesome", repo: REPO, actor: null }), "no_points");
    assert.equal(await recordEvent(env, { action: "unawesome", repo: REPO, actor: null }), "no_points");
    const before = await listingState(env, REPO);
    await pool.query("UPDATE gizlets SET visibility = 'listed' WHERE repo = $1", [REPO]);
    await noteListing(env, REPO, before, null, authors);
    assert.equal(await flame(pool, REPO), 50);
  } finally {
    await db.close();
  }
});

test("every season's ranking leaves out a gizlet taken down after its season settled", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    const KEPT = "github.com/dev/kept";
    await seedUser(pool, { id: "u1", githubLogin: null });
    await seedUser(pool, { id: "dev-account", githubLogin: "dev" });
    await addGizlet(pool, REPO, "dev", "listed");
    await addGizlet(pool, KEPT, "dev", "listed");
    const env = setUp(pool);
    await maintainFame(env, pool);
    for (const repo of [REPO, KEPT]) await recordEvent(env, { action: "list", repo, actor: null });
    await recordEvent(env, { action: "like", repo: REPO, actor: actor("u1"), author: false });
    assert.equal(await scheduleSeason(env, 1, Date.now() + 50, null), "ok");
    await new Promise((resolve) => setTimeout(resolve, 80));
    await endedAgo(pool, 31 * 60 * 1000);
    assert.deepEqual((await maintainFame(env, pool)).settled, [0]);
    assert.equal((await fameOfLogins(env, pool, ["dev"], "total")).get("dev"), 105);
    await pool.query("UPDATE gizlets SET visibility = 'blocked' WHERE repo = $1", [REPO]);
    assert.equal((await fameOfLogins(env, pool, ["dev"], "total")).get("dev"), 50);
  } finally {
    await db.close();
  }
});

test("a person's page shows activity only on gizlets a developer's page would show", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    await seedUser(pool, "u1");
    const SECRET = "github.com/dev/secret";
    const HIDDEN = "github.com/dev/hidden";
    for (const repo of [REPO, SECRET, HIDDEN]) {
      await addGizlet(pool, repo, "dev", "listed");
      await pool.query(
        "INSERT INTO releases (repo, tag, version, status, spec_json, published_at, updated_at) VALUES ($1, 'v1', '1.0.0', 'ready', '{}'::jsonb, to_timestamp(0), to_timestamp(0))",
        [repo],
      );
      await pool.query("UPDATE gizlets SET latest_tag = 'v1' WHERE repo = $1", [repo]);
    }
    await pool.query("UPDATE gizlets SET private = true WHERE repo = $1", [SECRET]);
    await pool.query("UPDATE gizlets SET publish = false WHERE repo = $1", [HIDDEN]);
    const env = setUp(pool);
    for (const repo of [REPO, SECRET, HIDDEN]) await recordEvent(env, { action: "like", repo, actor: actor("u1"), author: false });
    assert.deepEqual((await publicActivity(env, "u1", null)).map((a) => a.repo), [REPO]);
  } finally {
    await db.close();
  }
});

test("listing a gizlet and signing a handheld in judge again everything that waited, however much", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    await seedUser(pool, "u7");
    await pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
       SELECT 'fan' || i, 'fan' || i, 'fan' || i || '@example.test', true, now(), now()
         FROM generate_series(0, 519) AS i`,
    );
    await addGizlet(pool, REPO, "dev", "published");
    await addGizlet(pool, OTHER, "team", "listed");
    const env = setUp(pool);
    // Many handheld downloads before the listing wait for their handhelds, not for it; the likes after them count.
    for (let i = 0; i < 300; i++) await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: `handheld-${String(i).padStart(10, "0")}` });
    for (let i = 0; i < 520; i++) {
      await recordEvent(env, { action: "like", repo: REPO, actor: actor(`fan${i}`), author: false });
    }
    await pool.query(
      `INSERT INTO likes (repo, user_id, created_at)
       SELECT $1, 'fan' || i, to_timestamp(1) FROM generate_series(0, 519) AS i`,
      [REPO],
    );
    const before = await listingState(env, REPO);
    await pool.query("UPDATE gizlets SET visibility = 'listed' WHERE repo = $1", [REPO]);
    await noteListing(env, REPO, before, null, authors);
    // The request judges its share; the cron, a share each run, the rest.
    assert.equal(await flame(pool, REPO), 50 + 5 * JUDGE_BUDGET);
    const runs: number[] = [];
    for (let judged = -1; judged !== 0; ) runs.push((judged = (await maintainFame(env, pool, authors)).judged));
    assert.deepEqual(runs, [CRON_JUDGE_BUDGET, CRON_JUDGE_BUDGET, 520 - JUDGE_BUDGET - 2 * CRON_JUDGE_BUDGET, 0]);
    assert.equal(await flame(pool, REPO), 50 + 5 * 520);

    // One handheld's many downloads: claimed to the last one, scored once.
    for (let i = 0; i < 520; i++) await recordEvent(env, { action: "download", repo: OTHER, actor: null, deviceId: "handheld-busy-000001" });
    assert.equal(await claimDevice(env, "handheld-busy-000001", { id: "u7" }, authors), 1);
    const waiting = async () =>
      Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM fame_events e LEFT JOIN fame_verdicts v ON v.event_id = e.id WHERE e.device_id = 'handheld-busy-000001' AND v.user_id IS NULL")).rows[0]!.n);
    assert.equal(await waiting(), 520 - JUDGE_BUDGET);
    while ((await maintainFame(env, pool, authors)).judged) {}
    assert.equal(await waiting(), 0);
    assert.equal((await seasonStats(env, await current(env), "u7", null)).fame, 1);
    assert.equal(Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM fame_pending")).rows[0]!.n), 0);
  } finally {
    await db.close();
  }
});

test("a handheld's download counts for one account, even when two claim the handheld at once", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    await seedUser(pool, "u1");
    await seedUser(pool, "u2");
    await addGizlet(pool, REPO, "dev", "listed");
    const env = setUp(pool);
    await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-shared-0001" });
    const claims = await Promise.all([claimDevice(env, "handheld-shared-0001", { id: "u1" }, authors), claimDevice(env, "handheld-shared-0001", { id: "u2" }, authors)]);
    assert.deepEqual(claims.sort(), [0, 1]);
    const s0 = await current(env);
    const totalFame = (await seasonStats(env, s0, "u1", null)).fame + (await seasonStats(env, s0, "u2", null)).fame;
    assert.equal(totalFame, 1);
    assert.equal(await flame(pool, REPO), 1);
    const owner = (await pool.query<{ user_id: string }>("SELECT v.user_id FROM fame_verdicts v")).rows.map((r) => r.user_id);
    assert.equal(owner.length, 1);
    const credited = (await pool.query<{ user_id: string }>("SELECT user_id FROM fame_records WHERE kind = 'download'")).rows.map((r) => r.user_id);
    assert.deepEqual(credited, owner);
  } finally {
    await db.close();
  }
});

test("judging again that fails part-way is carried on by the cron, and a handheld's downloads logged after it signed in are claimed too", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    await seedUser(pool, "u8");
    await addGizlet(pool, REPO, "dev", "listed");
    const env = setUp(pool);
    await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-flaky-00001" });
    const failing: AuthorCheck = async () => {
      throw new Error("DB went away");
    };
    await assert.rejects(claimDevice(env, "handheld-flaky-00001", { id: "u8" }, failing), /DB went away/);
    assert.equal(Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM fame_pending")).rows[0]!.n), 1, "the claim waits for the cron");
    assert.equal((await maintainFame(env, pool, authors)).judged, 1);
    const s0 = await current(env);
    assert.equal((await seasonStats(env, s0, "u8", null)).fame, 1);
    assert.equal(Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM fame_pending")).rows[0]!.n), 0);

    // Signed in already, the handheld's download arrives without its session (logged late): the cron claims it.
    await addGizlet(pool, OTHER, "team", "listed");
    await recordEvent(env, { action: "download", repo: OTHER, actor: null, deviceId: "handheld-flaky-00001" });
    assert.equal(Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM fame_pending")).rows[0]!.n), 1);
    await maintainFame(env, pool, authors);
    assert.equal((await seasonStats(env, s0, "u8", null)).fame, 2);
    assert.equal((await seasonStats(env, s0, "u8", null)).collected, 2);
    assert.equal(Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM fame_pending")).rows[0]!.n), 0);
  } finally {
    await db.close();
  }
});

test("season 0's start and a season's settling take a handful of queries, however many people there are", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    await addGizlet(pool, REPO, "dev", "listed");
    await pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
       SELECT 'fan' || i, 'fan' || i, 'fan' || i || '@example.test', true, now(), now()
         FROM generate_series(0, 1199) AS i`,
    );
    await pool.query(
      `INSERT INTO likes (repo, user_id, created_at)
       SELECT $1, 'fan' || i, to_timestamp(1) FROM generate_series(0, 1199) AS i`,
      [REPO],
    );
    let queries = 0;
    const counted = {
      async query<R extends QueryResultRow = QueryResultRow>(sql: string | { text: string; values?: unknown[] }, params?: unknown[]): Promise<QueryResult<R>> {
        queries++;
        return pool.query<R>(sql as string, params);
      },
      async connect() {
        const client = await pool.connect();
        return {
          query<R extends QueryResultRow = QueryResultRow>(sql: string | { text: string; values?: unknown[] }, params?: unknown[]): Promise<QueryResult<R>> {
            queries++;
            return client.query<R>(sql as string, params);
          },
          release: () => client.release(),
        };
      },
      end: () => pool.end(),
    } as unknown as Pool;
    const env = setUp(counted);
    assert.equal(await backfillSeasonZero(env, counted), true);
    assert.ok(queries < 30, `season 0's start took ${queries} queries`);
    assert.equal(await flame(pool, REPO), 50 + 5 * 1200);

    assert.equal(await scheduleSeason(env, 1, Date.now() + 50, null), "ok");
    await new Promise((resolve) => setTimeout(resolve, 80));
    await endedAgo(pool, 31 * 60 * 1000);
    queries = 0;
    assert.deepEqual((await maintainFame(env, counted)).settled, [0]);
    assert.ok(queries < 40, `settling took ${queries} queries`);
    assert.equal(Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM fame_season_users WHERE season = 0")).rows[0]!.n), 1200);
    assert.equal((await seasonStats(env, (await listSeasons(env))[0]!, "fan7", null)).fame, 1);
    assert.equal(await flame(pool, REPO), 50 + 5 * 1200, "settling keeps the flame");
  } finally {
    await db.close();
  }
});

test("deleting an account leaves another account's events on a handheld they both used", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    await seedUser(pool, "a");
    await seedUser(pool, "b");
    await addGizlet(pool, REPO, "dev", "listed");
    const bucket = { list: async () => ({ objects: [], truncated: false }), delete: async () => {} };
    const env = setUp(pool, { BUCKET: bucket });
    await recordEvent(env, { action: "download", repo: REPO, actor: actor("a"), deviceId: "handheld-shared-0002", author: false });
    // Then b signs in on it, and a download of it arrives without its session.
    await claimDevice(env, "handheld-shared-0002", { id: "b" }, authors);
    await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-shared-0002" });
    await forgetFameAccount(env, "b");
    const kept = (await pool.query("SELECT user_id, user_name, device_id FROM fame_events WHERE user_id = 'a'")).rows[0];
    assert.deepEqual(kept, { user_id: "a", user_name: "Name a", device_id: "handheld-shared-0002" });
    assert.equal(Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM fame_events WHERE user_id IS NULL AND device_id IS NOT NULL")).rows[0]!.n), 0);
    assert.equal(Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM fame_pending")).rows[0]!.n), 0);
    assert.deepEqual((await accountHistory(env, "a", null)).events.map((e) => [e.action, e.outcome]), [["download", "scored"]]);
  } finally {
    await db.close();
  }
});

test("season 0's start leaves out what a repository's maintainers did, as live scoring does", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    await seedUser(pool, { id: "maint", githubLogin: "maint-login" });
    await seedUser(pool, { id: "fan", githubLogin: "fan-login" });
    await addGizlet(pool, OTHER, "team", "listed");
    await db.pglite.exec(`
      INSERT INTO likes (repo, user_id, created_at) VALUES
        ('${OTHER}', 'maint', to_timestamp(1)),
        ('${OTHER}', 'fan', to_timestamp(1));
      INSERT INTO ratings (repo, user_id, stars, created_at, updated_at) VALUES
        ('${OTHER}', 'maint', 5, to_timestamp(1), to_timestamp(1));
    `);
    const env = setUp(pool);
    const asked: string[] = [];
    // The organization's repository: maint maintains it, as GitHub answers; the fan does not.
    const github: AuthorCheck = async (user, repo) => {
      asked.push(user.id);
      return repo === OTHER && user.id === "maint";
    };
    assert.equal(await backfillSeasonZero(env, pool, github), true);
    assert.deepEqual(asked.sort(), ["fan", "maint"], "each account asked once");
    assert.deepEqual(
      (await records(pool)).map((r) => (r as { key: string }).key),
      [`${OTHER}:list`, `s0:fan:${OTHER}:like`],
    );
    assert.equal(Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM fame_pending")).rows[0]!.n), 0);
  } finally {
    await db.close();
  }
});

test("a deleted account's handheld downloads are not claimed again by the next account on it", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    await seedUser(pool, "first");
    await seedUser(pool, "second");
    await addGizlet(pool, REPO, "dev", "listed");
    const bucket = { list: async () => ({ objects: [], truncated: false }), delete: async () => {} };
    const env = setUp(pool, { BUCKET: bucket });
    await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-passed-0001" });
    assert.equal(await claimDevice(env, "handheld-passed-0001", { id: "first" }, authors), 1);
    // The handheld passes to another account, then the first account is deleted.
    assert.equal(await claimDevice(env, "handheld-passed-0001", { id: "second" }, authors), 0);
    await forgetFameAccount(env, "first");
    assert.equal(await claimDevice(env, "handheld-passed-0001", { id: "second" }, authors), 0);
    await pool.query("DELETE FROM fame_devices");
    assert.equal(await claimDevice(env, "handheld-passed-0001", { id: "second" }, authors), 0);
    assert.equal(await flame(pool, REPO), 1);
    assert.equal((await seasonStats(env, await current(env), "second", null)).fame, 0);
  } finally {
    await db.close();
  }
});

test("the log keeps 30 days", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    await addGizlet(pool, REPO, "dev", "listed");
    const env = setUp(pool);
    await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-0000000002", at: Date.now() - 31 * 86_400_000 });
    await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-0000000002" });
    assert.equal((await maintainFame(env, null)).forgot, 1);
    assert.equal(Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM fame_events")).rows[0]!.n), 1);
  } finally {
    await db.close();
  }
});

test("a deleted account is forgotten: its name and handhelds in the log, its own points, totals and cards; gizlets keep what it gave them", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    await seedUser(pool, "gone");
    await seedUser(pool, "kept");
    await addGizlet(pool, REPO, "dev", "listed");
    // Pictures copied for its card go with it, though nothing in the log names them; one another account shares stays.
    const objects = new Set(["cards/gone/s0/front-card-v.png", "avatars/0123456789abcdef.png", "avatars/00000000000000aa.png", "cards/kept/s0/front-card-v.png"]);
    const bucket = {
      list: async ({ prefix }: { prefix: string }) => ({ objects: [...objects].filter((k) => k.startsWith(prefix)).map((key) => ({ key })), truncated: false }),
      delete: async (keys: string[]) => keys.forEach((k) => objects.delete(k)),
    };
    const env = setUp(pool, { BUCKET: bucket });
    await recordEvent(env, { action: "list", repo: REPO, actor: null });
    await recordEvent(env, { action: "download", repo: REPO, actor: null, deviceId: "handheld-0000000003" });
    await claimDevice(env, "handheld-0000000003", { id: "gone" }, authors);
    await recordEvent(env, { action: "like", repo: REPO, actor: { id: "gone", name: "Gone", image: "https://avatars.example/gone.png", github: "gone", handle: "gone" }, author: false });
    await db.pglite.exec(`
      INSERT INTO fame_season_users VALUES (0, 'gone', 'gone', 6, 6, 0, 0, '{}'::jsonb, 1, 0, 0);
      INSERT INTO fame_cards (user_id, season, side, frame, version, object) VALUES ('gone', 0, 'front', 'card', 'v', 'cards/gone/s0/front-card-v.png');
      INSERT INTO fame_avatars VALUES
        ('gone', 'https://avatars.example/gone.png', 'avatars/0123456789abcdef.png', to_timestamp(0)),
        ('gone', 'https://avatars.example/old.png', 'avatars/00000000000000aa.png', to_timestamp(0)),
        ('kept', 'https://avatars.example/kept.png', 'avatars/00000000000000aa.png', to_timestamp(0));
    `);
    const before = await flame(pool, REPO);
    await forgetFameAccount(env, "gone");
    const s0 = await current(env);
    assert.equal((await seasonStats(env, s0, "gone", null)).fame, 0);
    assert.equal(await flame(pool, REPO), before, "the gizlet keeps what the account gave it");
    assert.equal(Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM fame_events WHERE user_id = 'gone' OR device_id IS NOT NULL OR user_name IS NOT NULL OR user_image IS NOT NULL")).rows[0]!.n), 0);
    for (const table of ["fame_season_users", "fame_devices", "fame_cards"]) {
      assert.equal(Number((await pool.query<{ n: number }>(`SELECT count(*) AS n FROM ${table} WHERE user_id = 'gone'`)).rows[0]!.n), 0, table);
    }
    assert.equal(Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM fame_avatars WHERE user_id = 'gone'")).rows[0]!.n), 0);
    assert.deepEqual([...objects].sort(), ["avatars/00000000000000aa.png", "cards/kept/s0/front-card-v.png"]);
  } finally {
    await db.close();
  }
});

/** A gizlet published from a computer (src/hosted.ts): gizlet.io/<handle>/<slug>, owned by an account. */
let nextHostedId = 1e12;
async function host(pool: Pool, repo: string, userId: string, handle: string) {
  const slug = repo.split("/")[2]!;
  await pool.query(
    "INSERT INTO hosted_gizlets (repo, owner_user_id, owner, slug, app_id, name, repository_id, version, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, '0.1.0', to_timestamp(0))",
    [repo, userId, handle, slug, repo, slug, ++nextHostedId],
  );
}

test("an account's Fame counts the gizlets it hosts, live and settled, never another's under a handle that is a GitHub login", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    const HOSTED = "gizlet.io/dev-card/hosted-game";
    // Hosted by an account without GitHub, under the handle "team": another account's GitHub login.
    const STRAY = "gizlet.io/team/x";
    await seedUser(pool, { id: "u1", githubLogin: null });
    await seedUser(pool, { id: "dev-account", githubLogin: "dev" });
    await seedUser(pool, { id: "mail-account", githubLogin: null });
    await seedUser(pool, { id: "team-account", githubLogin: "team" });
    await addGizlet(pool, REPO, "dev", "listed");
    await addGizlet(pool, HOSTED, "dev-card", "listed");
    await addGizlet(pool, STRAY, "team", "listed");
    await host(pool, HOSTED, "dev-account", "dev-card");
    await host(pool, STRAY, "mail-account", "team");
    const env = setUp(pool);
    await maintainFame(env, pool);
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
    const live = await fameOfLogins(env, pool, ["dev", "team"], "season");
    assert.deepEqual([live.get("dev"), live.get("team")], [110, 0], "the ranking adds what the card shows");

    assert.equal(await scheduleSeason(env, 1, Date.now() + 50, null), "ok");
    await new Promise((resolve) => setTimeout(resolve, 80));
    await endedAgo(pool, 31 * 60 * 1000);
    assert.deepEqual((await maintainFame(env, pool)).settled, [0]);
    await check((await listSeasons(env))[0]!, "settled");
    const total = await fameOfLogins(env, pool, ["dev", "team"], "total");
    assert.deepEqual([total.get("dev"), total.get("team")], [110, 0], "every season's ranking, the same");
  } finally {
    await db.close();
  }
});

test("settling a season gives a deleted account no totals back for the gizlets it hosted", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    const HOSTED = "gizlet.io/gone-card/game";
    await seedUser(pool, "u1");
    await seedUser(pool, "gone");
    await addGizlet(pool, HOSTED, "gone-card", "listed");
    await host(pool, HOSTED, "gone", "gone-card");
    const bucket = { list: async () => ({ objects: [], truncated: false }), delete: async () => {} };
    const env = setUp(pool, { BUCKET: bucket });
    await maintainFame(env, pool);
    await recordEvent(env, { action: "list", repo: HOSTED, actor: null });
    await recordEvent(env, { action: "like", repo: HOSTED, actor: actor("u1"), author: false });
    // The account is deleted: its Fame is forgotten and its user row removed (hosted_gizlets.owner_user_id -> NULL).
    await forgetFameAccount(env, "gone");
    await pool.query(`DELETE FROM "user" WHERE id = 'gone'`);
    assert.equal(await scheduleSeason(env, 1, Date.now() + 50, null), "ok");
    await new Promise((resolve) => setTimeout(resolve, 80));
    await endedAgo(pool, 31 * 60 * 1000);
    assert.deepEqual((await maintainFame(env, pool)).settled, [0]);
    assert.equal(Number((await pool.query<{ n: number }>("SELECT count(*) AS n FROM fame_season_users WHERE user_id = 'gone'")).rows[0]!.n), 0);
    assert.equal((await pool.query<{ fame: number }>("SELECT fame FROM fame_season_gizlets WHERE repo = $1", [HOSTED])).rows[0]!.fame, 55, "the gizlet keeps its own");
    assert.equal((await seasonStats(env, (await listSeasons(env))[0]!, "u1", null)).fame, 1);
  } finally {
    await db.close();
  }
});

test("fameCandidatePage finds players, hosted owners and GitHub owners across live and settled seasons, excluding hidden gizlets", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    const HOSTED = "gizlet.io/mochi/hosted-game";
    const HIDDEN = "github.com/hidden-dev/taken-down";
    await seedUser(pool, { id: "u-player", githubLogin: null });
    await seedUser(pool, { id: "u-host", githubLogin: null });
    await seedUser(pool, { id: "u-dev", githubLogin: "dev" });
    await seedUser(pool, { id: "u-hidden", githubLogin: "hidden-dev" });
    await addGizlet(pool, REPO, "dev", "listed");
    await addGizlet(pool, HOSTED, "mochi", "listed");
    await addGizlet(pool, HIDDEN, "hidden-dev", "listed");
    await host(pool, HOSTED, "u-host", "mochi");
    const env = setUp(pool);
    await maintainFame(env, pool);
    for (const repo of [REPO, HOSTED, HIDDEN]) {
      await recordEvent(env, { action: "list", repo, actor: null });
      await recordEvent(env, { action: "like", repo, actor: actor("u-player"), author: false });
    }
    // Hide HIDDEN: its owner stops appearing in GitHub candidates.
    await pool.query("UPDATE gizlets SET visibility = 'unpublished' WHERE repo = $1", [HIDDEN]);

    const live = await fameCandidatePage(env, "season", { own: 0, hosted: 0, github: 0 }, 200);
    assert.equal(live.current.number, 0);
    assert.deepEqual(live.pages.own, [{ k: "u-player", p: 3 }]);
    assert.deepEqual(live.pages.hosted, [{ k: "u-host", p: 55 }]);
    assert.deepEqual(live.pages.github, [{ k: "dev", p: 55 }]);

    // Settle season 0 and move into season 1 with no new events yet: season 1 is empty, total still sees everyone from season 0.
    assert.equal(await scheduleSeason(env, 1, Date.now() + 50, null), "ok");
    await new Promise((resolve) => setTimeout(resolve, 80));
    await endedAgo(pool, 31 * 60 * 1000);
    assert.deepEqual((await maintainFame(env, pool)).settled, [0]);

    const s1 = await fameCandidatePage(env, "season", { own: 0, hosted: 0, github: 0 }, 200);
    assert.equal(s1.current.number, 1);
    assert.deepEqual(s1.pages, { own: [], hosted: [], github: [] });

    const total = await fameCandidatePage(env, "total", { own: 0, hosted: 0, github: 0 }, 200);
    assert.equal(total.current.number, 1);
    assert.deepEqual(total.pages.own, [{ k: "u-player", p: 3 }]);
    assert.deepEqual(total.pages.hosted, [{ k: "u-host", p: 55 }]);
    assert.deepEqual(total.pages.github, [{ k: "dev", p: 55 }]);
  } finally {
    await db.close();
  }
});

test("fameLeaderboard pages past ineligible accounts (no handle, unregistered GitHub) and discovers combined-score leaders", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    const env = setUp(pool);
    const seedRecord = async (key: string, repo: string, owner: string, userId: string | null, userPoints: number, gizletPoints: number) => {
      await pool.query(
        "INSERT INTO fame_records (key, season, kind, repo, owner, user_id, user_points, gizlet_points, event_id, day, created_at) VALUES ($1, 0, 'like', $2, $3, $4, $5, $6, NULL, '2026-12-14', to_timestamp(1))",
        [key, repo, owner, userId, userPoints, gizletPoints],
      );
    };

    // Seed users first (for FKs on fame_records and hosted_gizlets).
    for (let i = 1; i <= 5; i++) {
      await seedUser(pool, { id: `nohandle-${i}`, name: `Hidden ${i}`, handle: null });
    }
    await seedUser(pool, { id: "u-player", name: "Eligible Player", handle: "eligible-player", createdAt: 10 });
    await seedUser(pool, { id: "u-reg-dev", name: "Reg Dev", handle: "reg-dev", githubLogin: "reg-dev", githubId: "500", createdAt: 20 });
    for (let i = 1; i <= 20; i++) {
      const id = `u-ten-${String(i).padStart(2, "0")}`;
      await seedUser(pool, { id, name: `Ten ${i}`, handle: `ten-${String(i).padStart(2, "0")}`, createdAt: 100 + i });
    }
    await seedUser(pool, { id: "u-combo", name: "Combo User", handle: "combo", githubLogin: "combo-gh", githubId: "700", createdAt: 30 });

    // Seed gizlets: 4 unregistered GitHub owners (high Fame), 1 registered GitHub dev, and 1 combined-score account's repos.
    for (let i = 1; i <= 4; i++) {
      const repo = `github.com/unreg-${i}/g`;
      await addGizlet(pool, repo, `unreg-${i}`, "listed");
      await seedRecord(`unreg-${i}`, repo, `unreg-${i}`, null, 0, 100 + i);
    }
    await addGizlet(pool, REPO, "reg-dev", "listed");
    await seedRecord("reg-dev-gh", REPO, "reg-dev", null, 0, 50);

    // 5 handle-less players ahead of 1 eligible player (1 Fame).
    for (let i = 1; i <= 5; i++) await seedRecord(`nohandle-${i}`, REPO, "reg-dev", `nohandle-${i}`, 20 + i, 0);
    await seedRecord("eligible-player", REPO, "reg-dev", "u-player", 1, 0);

    // 20 single-source eligible players with 10 Fame each, plus `u-combo` who earns 5+5+5 = 15 across
    // own, hosted and github (below the first pages of all three streams, yet #2 overall behind reg-dev).
    for (let i = 1; i <= 20; i++) {
      const id = `u-ten-${String(i).padStart(2, "0")}`;
      await seedRecord(`ten-${i}`, REPO, "reg-dev", id, 10, 0);
    }
    const COMBO_GH = "github.com/combo-gh/g";
    const COMBO_HOSTED = "gizlet.io/combo/g";
    await addGizlet(pool, COMBO_GH, "combo-gh", "listed");
    await addGizlet(pool, COMBO_HOSTED, "combo", "listed");
    await host(pool, COMBO_HOSTED, "u-combo", "combo");
    // Add 3 higher-scoring hosted owners without handles so u-combo's hosted=5 sits on page 2+ as well.
    for (let i = 1; i <= 3; i++) {
      const r = `gizlet.io/h-hidden-${i}/g`;
      await addGizlet(pool, r, `h-hidden-${i}`, "listed");
      await host(pool, r, `nohandle-${i}`, `h-hidden-${i}`);
      await seedRecord(`h-hidden-${i}`, r, `h-hidden-${i}`, null, 0, 30 + i);
    }
    await seedRecord("combo-own", REPO, "reg-dev", "u-combo", 5, 0);
    await seedRecord("combo-hosted", COMBO_HOSTED, "combo", null, 0, 5);
    await seedRecord("combo-gh", COMBO_GH, "combo-gh", null, 0, 5);

    // Small pageSize=4 forces multi-page threshold traversal across all three sources.
    const result = await fameLeaderboard(env, pool, "season", { pageSize: 4, maxPages: 20 });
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
    await pool.query(`UPDATE "user" SET handle = NULL WHERE id <> 'u-player'`);
    const onlyOne = await fameLeaderboard(env, pool, "season", { pageSize: 2, maxPages: 20 });
    assert.deepEqual(onlyOne.users.map(({ rank, handle, fame }) => ({ rank, handle, fame })), [{ rank: 1, handle: "eligible-player", fame: 1 }]);
  } finally {
    await db.close();
  }
});
