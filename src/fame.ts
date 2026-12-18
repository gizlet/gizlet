/**
 * Fame by season: the log of what people do on gizlets, the points it earns, and each season's
 * totals (D1 migration 0029_fame_seasons.sql). The rules themselves are in src/fame-rules.ts.
 *
 * Every like, comment, rating, download and listing is written to `fame_events` as it
 * happens, with who did it as they were then and how it was judged, and kept for LOG_DAYS. One that
 * earns points writes a `fame_records` row under its key in the same batch, so whatever arrives at the
 * same moment, a key scores once. When a gizlet is listed, or a handheld signs in, the events of the
 * last LOG_DAYS that were waiting for it are judged again into `fame_verdicts`, scoring in the current
 * season; the events stay as they were.
 *
 * An account's Fame in a season is the points of what it did plus the points of the gizlets in the
 * repositories of its linked GitHub account (not its organizations'). A gizlet's flame counts every
 * season, from `fame_records` while a season runs and from `fame_season_gizlets` once it is settled,
 * plus the downloads counted before seasons (`gizlets.fame_base`). The contributor ranking, the cards
 * and the flames all add up the same records.
 */
import type { Pool, PoolClient } from "pg";
import type { GizletRow } from "./db";
import type { Env } from "./env";
import {
  asJson,
  fromMs,
  pgRead,
  pgWrite,
  queryAll,
  queryExec,
  queryOne,
  toMs,
  toMsOrNull,
  withTransaction,
  type PgEnv,
  type PgExecutor,
} from "./pg.ts";
import {
  DAY_MS,
  dayOf,
  FAME_POINTS,
  GRACE_DAYS,
  SETTLE_AFTER_MS,
  judge,
  LOG_DAYS,
  parseThresholds,
  PENDING_OUTCOMES,
  recordKey,
  tierIndex,
  type FameAction,
  type Outcome,
  type ScoredKind,
  // With its extension: the unit tests run this file in Node (tests/unit/fame.test.ts).
} from "./fame-rules.ts";

export interface SeasonRow {
  number: number;
  started_at: number;
  ends_at: number | null;
  tiers: string;
  backfilled_at: number | null;
  settled_at: number | null;
  purged_at: number | null;
}

function normalizeSeasonRow(raw: Record<string, unknown>): SeasonRow {
  return {
    number: Number(raw.number),
    started_at: toMs(raw.started_at as Date | string | number),
    ends_at: toMsOrNull(raw.ends_at as Date | string | number | null),
    tiers: typeof raw.tiers === "string" ? raw.tiers : JSON.stringify(raw.tiers ?? []),
    backfilled_at: toMsOrNull(raw.backfilled_at as Date | string | number | null),
    settled_at: toMsOrNull(raw.settled_at as Date | string | number | null),
    purged_at: toMsOrNull(raw.purged_at as Date | string | number | null),
  };
}

export async function listSeasons(env: Env): Promise<SeasonRow[]> {
  const rows = await queryAll<Record<string, unknown>>(pgWrite(env), "SELECT * FROM seasons ORDER BY number");
  return rows.map(normalizeSeasonRow);
}

/** The season running at `now`: the newest one that has started. */
export function seasonAt(seasons: SeasonRow[], now: number): SeasonRow {
  let found = seasons[0]!;
  for (const s of seasons) if (s.started_at <= now) found = s;
  return found;
}

export async function currentSeason(env: Env, now = Date.now()): Promise<SeasonRow> {
  return seasonAt(await listSeasons(env), now);
}

export const seasonJson = (s: SeasonRow, now = Date.now()) => ({
  number: s.number,
  started_at: new Date(s.started_at).toISOString(),
  ends_at: s.ends_at === null ? null : new Date(s.ends_at).toISOString(),
  current: s.started_at <= now && (s.ends_at === null || s.ends_at > now),
  settled: s.settled_at !== null,
  tiers: parseThresholds(s.tiers),
});

/** Listed, not kept out of the lists by its developer, and not a runtime: only then does anything on it earn points. */
export const isListed = (g: Pick<GizletRow, "visibility" | "publish"> & { kind?: GizletRow["kind"] }) =>
  g.visibility === "listed" && Boolean(g.publish) && g.kind !== "runtime";

/** Who did something, as they were then. */
export interface Actor {
  id: string;
  name: string | null;
  image: string | null;
  github: string | null;
  handle: string | null;
}

export interface NewEvent {
  action: FameAction;
  repo: string;
  /** Null for a handheld's download before it signs in, or a change made with the admin token. */
  actor: Actor | null;
  deviceId?: string | null;
  detail?: Record<string, unknown>;
  /** Whether the actor develops the gizlet; null when nobody is known. */
  author?: boolean | null;
  /** A comment that answers another. */
  reply?: boolean;
  at?: number;
}

/**
 * A gizlet's flame, in SQL, for the row being updated: what it had before seasons, its settled
 * seasons' totals and its points in the seasons not yet settled.
 */
const FLAME = `fame_base
  + COALESCE((SELECT sum(sg.fame)::bigint FROM fame_season_gizlets sg JOIN seasons s ON s.number = sg.season WHERE sg.repo = gizlets.repo AND s.settled_at IS NOT NULL), 0)
  + COALESCE((SELECT sum(r.gizlet_points)::bigint FROM fame_records r JOIN seasons s ON s.number = r.season WHERE r.repo = gizlets.repo AND s.settled_at IS NULL), 0)`;

/**
 * SQL: the record's gizlet is still on Gizlet. A gizlet taken down or blocked, or deleted, stops adding
 * to its developer's Fame (cards and the ranking alike); its own flame no longer shows anywhere.
 */
const STILL_SHOWN = "EXISTS (SELECT 1 FROM gizlets shown WHERE shown.repo = fame_records.repo AND shown.visibility NOT IN ('unpublished', 'blocked') AND shown.kind <> 'runtime')";

/** The gizlets `g` a developer's page shows (developerListed in src/db.ts): public, not opted out, runtime or taken down, with a ready release. */
const ON_PAGES = (g: string) =>
  `${g}.visibility NOT IN ('unpublished', 'blocked') AND ${g}.publish = true AND ${g}.kind <> 'runtime' AND ${g}.private = false AND ${g}.latest_tag IS NOT NULL
   AND EXISTS (SELECT 1 FROM releases lr WHERE lr.repo = ${g}.repo AND lr.tag = ${g}.latest_tag AND lr.status = 'ready')`;

const lockFameRepo = (exec: PgExecutor, repo: string) =>
  exec.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`fame:${repo}`]);

const recountFlame = (exec: PgExecutor, repo: string) =>
  exec.query(`UPDATE gizlets SET flame = ${FLAME} WHERE repo = $1`, [repo]);

type GizletState = Pick<GizletRow, "repo" | "owner" | "visibility" | "publish" | "kind">;
const gizletState = (env: Env, repo: string) =>
  queryOne<GizletState>(pgWrite(env), "SELECT repo, owner, visibility, publish, kind FROM gizlets WHERE repo = $1", [repo]);

/** The day a record counts on: the event's, unless it happened before the season it is scored in. */
const creditDay = (season: SeasonRow, at: number, now: number) => dayOf(at >= season.started_at ? at : now);

interface FameRecordInput {
  key: string;
  season: number;
  kind: ScoredKind;
  repo: string;
  owner: string;
  user_id: string | null;
  user_points: number;
  gizlet_points: number;
  event_id: number | null;
  day: string;
  created_at: string;
}

function recordRow(season: SeasonRow, kind: ScoredKind, g: Pick<GizletState, "repo" | "owner">, userId: string | null, eventId: number | null, day: string, now: number): FameRecordInput {
  const points = FAME_POINTS[kind];
  const once = kind === "list";
  return {
    key: recordKey(season.number, kind, g.repo, userId),
    season: season.number,
    kind,
    repo: g.repo,
    owner: g.owner.toLowerCase(),
    user_id: once ? null : userId,
    user_points: once ? 0 : points.user,
    gizlet_points: points.gizlet,
    event_id: eventId,
    day,
    created_at: new Date(now).toISOString(),
  };
}

/** Rows written in bulk batches via jsonb_to_recordset. */
const ROWS_PER_STATEMENT = 400;

async function insertRecord(
  exec: PgExecutor,
  season: SeasonRow,
  kind: ScoredKind,
  g: GizletState,
  userId: string | null,
  eventId: number,
  day: string,
  now: number,
  judgedFor: number | null = null,
) {
  const r = recordRow(season, kind, g, userId, eventId, day, now);
  await exec.query(
    `INSERT INTO fame_records (key, season, kind, repo, owner, user_id, user_points, gizlet_points, event_id, day, created_at)
     SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11
      WHERE $12::bigint IS NULL OR EXISTS (SELECT 1 FROM fame_verdicts WHERE event_id = $12 AND user_id IS NOT DISTINCT FROM $13::text)
     ON CONFLICT (key) DO NOTHING`,
    [r.key, r.season, r.kind, r.repo, r.owner, r.user_id, r.user_points, r.gizlet_points, r.event_id, r.day, fromMs(now), judgedFor, userId],
  );
}

/**
 * Log an event and score it. Its outcome is decided in the statement that writes it, so two at
 * once cannot both score one key. Null when the gizlet is not indexed.
 */
export async function recordEvent(env: Env, e: NewEvent): Promise<Outcome | null> {
  const g = await gizletState(env, e.repo);
  if (!g) return null;
  const now = e.at ?? Date.now();
  const season = await currentSeason(env, now);
  const actor = e.actor;
  const author = e.author ?? null;
  const verdict = judge({ action: e.action, listed: isListed(g), userId: actor?.id ?? null, author, reply: e.reply });
  const key = verdict.kind ? recordKey(season.number, verdict.kind, g.repo, actor?.id ?? null) : "";
  const insertSql = `INSERT INTO fame_events (created_at, user_id, device_id, repo, action, detail, author, outcome, user_name, user_image, user_github, user_handle)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, CASE WHEN $8::text = 'scored' AND EXISTS (SELECT 1 FROM fame_records WHERE key = $13) THEN 'repeat' ELSE $8::text END, $9, $10, $11, $12)
     RETURNING id, outcome`;
  const insertParams = [
    fromMs(now),
    actor?.id ?? null,
    e.deviceId ?? null,
    g.repo,
    e.action,
    JSON.stringify(e.detail ?? {}),
    author,
    verdict.outcome,
    actor?.name?.slice(0, 80) ?? null,
    actor?.image ?? null,
    actor?.github ?? null,
    actor?.handle ?? null,
    key,
  ];
  if (!verdict.kind) {
    // A handheld's download without its session, from a handheld that signed in already (logged as
    // it signed in, say): the cron claims it for that account, as signing in claims those before.
    if (e.action === "download" && !actor && e.deviceId) {
      return withTransaction(env, async (client) => {
        const written = await queryOne<{ id: number; outcome: Outcome }>(client, insertSql, insertParams);
        await queueClaim(client, e.deviceId!, now);
        return written?.outcome ?? verdict.outcome;
      });
    }
    const row = await queryOne<{ id: number; outcome: Outcome }>(pgWrite(env), insertSql, insertParams);
    return row?.outcome ?? verdict.outcome;
  }
  return withTransaction(env, async (client) => {
    await lockFameRepo(client, g.repo);
    const written = await queryOne<{ id: number; outcome: Outcome }>(client, insertSql, insertParams);
    if (written) {
      await insertRecord(client, season, verdict.kind!, g, actor?.id ?? null, written.id, dayOf(now), now);
      await recountFlame(client, g.repo);
    }
    return written?.outcome ?? verdict.outcome;
  });
}

/** Ask the cron to claim a handheld's unclaimed downloads for the account it signed in to, if it did. */
const queueClaim = (exec: PgExecutor, deviceId: string, now: number) =>
  exec.query(
    `INSERT INTO fame_pending (kind, target, user_id, after_id, created_at)
     SELECT 'device', device_id, user_id, 0, $2 FROM fame_devices WHERE device_id = $1
     ON CONFLICT (kind, target, user_id) DO UPDATE SET created_at = GREATEST(fame_pending.created_at, EXCLUDED.created_at)`,
    [deviceId, fromMs(now)],
  );

/** Log an event without holding up the answer to the request. */
export function logEvent(env: Env, ctx: { waitUntil(p: Promise<unknown>): void }, e: NewEvent): void {
  ctx.waitUntil(recordEvent(env, e).catch((error: unknown) => console.error("fame event failed", e.action, e.repo, error)));
}

/** An account that may develop a gizlet, as the log knows it. */
export interface Someone {
  id: string;
  githubLogin?: string | null;
}

/** Whether an account develops a gizlet (src/fame-authors.ts asks GitHub). */
export type AuthorCheck = (user: Someone, repo: string) => Promise<boolean>;

// --- Judging again ------------------------------------------------------------------------------

interface EventRow {
  id: number;
  created_at: Date | string | number;
  user_id: string | null;
  device_id: string | null;
  repo: string;
  action: FameAction;
  detail: Record<string, unknown> | string;
  author: boolean | number | null;
  outcome: Outcome;
  user_github: string | null;
  v_user_id: string | null;
  v_author: boolean | number | null;
  v_outcome: Outcome | null;
}

const EVENT_COLUMNS = "e.*, v.user_id AS v_user_id, v.author AS v_author, v.outcome AS v_outcome";

const parseDetail = (s: unknown): Record<string, unknown> => asJson<Record<string, unknown>>(s, {});

/** Whether the like, comment or rating an event made is still there. */
async function stillThere(env: Env, e: EventRow, userId: string | null): Promise<boolean> {
  if (userId === null) return true;
  const db = pgWrite(env);
  if (e.action === "like") return Boolean(await queryOne(db, "SELECT 1 FROM likes WHERE repo = $1 AND user_id = $2", [e.repo, userId]));
  if (e.action === "rate") return Boolean(await queryOne(db, "SELECT 1 FROM ratings WHERE repo = $1 AND user_id = $2", [e.repo, userId]));
  if (e.action === "comment") {
    const id = parseDetail(e.detail).comment_id;
    return typeof id === "number" && Boolean(await queryOne(db, "SELECT 1 FROM comments WHERE id = $1 AND deleted_at IS NULL", [id]));
  }
  return true;
}

/**
 * Judge events again, as they stand now: `userFor` and `authorFor` settle who an event counts for
 * where the event did not know. Each new verdict, and the record it earns in the current season,
 * is one transaction.
 */
async function rejudge(env: Env, rows: EventRow[], userFor: (e: EventRow) => string | null, authorFor: (e: EventRow, userId: string) => Promise<boolean>): Promise<number> {
  if (!rows.length) return 0;
  const now = Date.now();
  const season = await currentSeason(env, now);
  const states = new Map<string, GizletState | null>();
  let scored = 0;
  for (const e of rows) {
    if (!states.has(e.repo)) states.set(e.repo, await gizletState(env, e.repo));
    const g = states.get(e.repo);
    if (!g) continue;
    const userId = e.user_id ?? e.v_user_id ?? userFor(e);
    const known = e.author ?? e.v_author;
    const author = userId === null ? null : known !== null ? Boolean(known) : await authorFor(e, userId);
    const detail = parseDetail(e.detail);
    let verdict = judge({ action: e.action, listed: isListed(g), userId, author, reply: e.action === "comment" && detail.parent_id != null });
    if (verdict.kind && !(await stillThere(env, e, userId))) verdict = { outcome: "withdrawn" };
    const before = e.v_outcome ?? e.outcome;
    if (!verdict.kind && verdict.outcome === before && (e.v_user_id ?? e.user_id) === userId) continue;
    const key = verdict.kind ? recordKey(season.number, verdict.kind, g.repo, userId) : "";
    const verdictSql = `INSERT INTO fame_verdicts (event_id, user_id, author, outcome, judged_at)
       VALUES ($1, $2, $3, CASE WHEN $4::text = 'scored' AND EXISTS (SELECT 1 FROM fame_records WHERE key = $5) THEN 'repeat' ELSE $4::text END, $6)
       ON CONFLICT (event_id) DO UPDATE SET user_id = EXCLUDED.user_id, author = EXCLUDED.author, outcome = EXCLUDED.outcome, judged_at = EXCLUDED.judged_at
         WHERE fame_verdicts.user_id IS NULL OR fame_verdicts.user_id = EXCLUDED.user_id
       RETURNING outcome`;
    const verdictParams = [e.id, userId, author, verdict.outcome, key, fromMs(now)];
    if (!verdict.kind) {
      await pgWrite(env).query(verdictSql, verdictParams);
      continue;
    }
    const outcome = await withTransaction(env, async (client) => {
      await lockFameRepo(client, g.repo);
      const written = await queryOne<{ outcome: Outcome }>(client, verdictSql, verdictParams);
      await insertRecord(client, season, verdict.kind!, g, userId, e.id, creditDay(season, toMs(e.created_at), now), now, e.id);
      await recountFlame(client, g.repo);
      return written?.outcome;
    });
    if (outcome === "scored") scored++;
  }
  return scored;
}

const windowStart = (now = Date.now()) => now - LOG_DAYS * DAY_MS;
const PENDING = PENDING_OUTCOMES.map((o) => `'${o}'`).join(", ");
/**
 * Events judged again in one request, and in one cron run. What is left waits in `fame_pending` for the cron.
 */
export const JUDGE_BUDGET = 100;
export const CRON_JUDGE_BUDGET = 150;

/** Judging again left to do: a gizlet listed, or a handheld signed in to an account. */
type Work = { kind: "gizlet"; repo: string } | { kind: "device"; deviceId: string; userId: string };

const workKey = (w: Work) => (w.kind === "gizlet" ? [w.kind, w.repo, ""] : [w.kind, w.deviceId, w.userId]);

/**
 * Judge again what `work` finds after event `from`, up to `budget` events, a page at a time by id.
 * When it stops short, the cron carries on from where it stopped (`fame_pending`); when it is done,
 * nothing waits. The events judged, and how many scored.
 */
async function judgeWork(env: Env, work: Work, from: number, budget: number, authorFor: AuthorCheck): Promise<{ judged: number; scored: number }> {
  const db = pgWrite(env);
  const now = Date.now();
  const sql =
    work.kind === "gizlet"
      ? `SELECT ${EVENT_COLUMNS} FROM fame_events e LEFT JOIN fame_verdicts v ON v.event_id = e.id
          WHERE e.repo = $1 AND e.created_at > $2 AND e.id > $3 AND COALESCE(v.outcome, e.outcome) IN (${PENDING})
            AND NOT (e.user_id IS NULL AND v.user_id IS NULL AND e.action = 'download')
          ORDER BY e.id LIMIT $4`
      : `SELECT ${EVENT_COLUMNS} FROM fame_events e LEFT JOIN fame_verdicts v ON v.event_id = e.id
          WHERE e.device_id = $1 AND e.user_id IS NULL AND v.user_id IS NULL AND e.created_at > $2 AND e.id > $3 ORDER BY e.id LIMIT $4`;
  const target = work.kind === "gizlet" ? work.repo : work.deviceId;
  const judgeAgain = (rows: EventRow[]) =>
    work.kind === "gizlet"
      ? rejudge(env, rows, () => null, (e, userId) => authorFor({ id: userId, githubLogin: e.user_id === userId ? e.user_github : null }, e.repo))
      : rejudge(env, rows, () => work.userId, (e) => authorFor({ id: work.userId }, e.repo));
  const [kind, key, userId] = workKey(work);
  const save = (after: number) =>
    db.query(
      `INSERT INTO fame_pending (kind, target, user_id, after_id, created_at) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (kind, target, user_id) DO UPDATE SET after_id = EXCLUDED.after_id`,
      [kind, key, userId, after, fromMs(now)],
    );
  // Kept before anything is judged, and moved on after each page: work cut short by a failure is
  // carried on by the cron from the last page done. Judging an event twice changes nothing.
  await save(from);
  let after = from;
  let judged = 0;
  let scored = 0;
  let done = false;
  while (!done && judged < budget) {
    const size = Math.min(PAGE, budget - judged);
    const results = await queryAll<EventRow>(db, sql, [target, fromMs(windowStart(now)), after, size]);
    scored += await judgeAgain(results);
    judged += results.length;
    if (results.length) after = results[results.length - 1]!.id;
    done = results.length < size;
    if (!done) await save(after);
  }
  // Done, unless a download asked for this claim again meanwhile (queueClaim): the cron carries on then.
  if (done) {
    await db.query("DELETE FROM fame_pending WHERE kind = $1 AND target = $2 AND user_id = $3 AND created_at <= $4", [kind, key, userId, fromMs(now)]);
  }
  return { judged, scored };
}

/** Events judged again a page at a time, by id. */
const PAGE = 500;

/**
 * A gizlet was listed: what was done on it in the last LOG_DAYS while it waited counts now, the
 * first JUDGE_BUDGET events at once and the rest by the cron. A handheld's downloads before it
 * signed in are judged when it signs in, not at the listing. How many scored now.
 */
export async function rejudgeGizlet(env: Env, repo: string, authorFor: AuthorCheck): Promise<number> {
  return (await judgeWork(env, { kind: "gizlet", repo }, 0, JUDGE_BUDGET, authorFor)).scored;
}

/**
 * A handheld signed in to an account: its downloads of the last LOG_DAYS that nobody was credited
 * for are the account's now, the first JUDGE_BUDGET at once and the rest by the cron. How many
 * scored now.
 */
export async function claimDevice(env: Env, deviceId: string, user: Someone, authorFor: AuthorCheck): Promise<number> {
  await pgWrite(env).query(
    `INSERT INTO fame_devices (device_id, user_id, linked_at) VALUES ($1, $2, $3)
     ON CONFLICT (device_id) DO UPDATE SET user_id = EXCLUDED.user_id, linked_at = EXCLUDED.linked_at`,
    [deviceId, user.id, new Date()],
  );
  return (await judgeWork(env, { kind: "device", deviceId, userId: user.id }, 0, JUDGE_BUDGET, (who, repo) => authorFor(who.id === user.id ? user : who, repo))).scored;
}

/** Carry on with judging again that requests left, up to CRON_JUDGE_BUDGET events, oldest first. */
async function judgePending(env: Env, authorFor: AuthorCheck): Promise<number> {
  const results = await queryAll<{ kind: string; target: string; user_id: string; after_id: number }>(
    pgWrite(env),
    "SELECT kind, target, user_id, after_id FROM fame_pending WHERE kind IN ('gizlet', 'device') ORDER BY created_at LIMIT 20",
  );
  let left = CRON_JUDGE_BUDGET;
  for (const row of results) {
    if (left <= 0) break;
    const work: Work = row.kind === "gizlet" ? { kind: "gizlet", repo: row.target } : { kind: "device", deviceId: row.target, userId: row.user_id };
    left -= (await judgeWork(env, work, row.after_id, left, authorFor)).judged;
  }
  return CRON_JUDGE_BUDGET - left;
}

/** The handheld's download, signed in: link it to the account first if it was not, which claims what it did before. */
export async function linkDevice(env: Env, deviceId: string, user: Someone, authorFor: AuthorCheck): Promise<void> {
  const linked = await queryOne<{ user_id: string }>(pgWrite(env), "SELECT user_id FROM fame_devices WHERE device_id = $1", [deviceId]);
  if (linked?.user_id !== user.id) await claimDevice(env, deviceId, user, authorFor);
}

/** Whether a gizlet is listed, before a change that may list or unlist it. */
export const listingState = (env: Env, repo: string) => gizletState(env, repo);

/**
 * After a change of visibility (or of `publish`): log the gizlet's listing or unlisting, and judge
 * again what was done on it while it waited when it was listed.
 */
export async function noteListing(env: Env, repo: string, before: GizletState | null, actor: Actor | null, authorFor: AuthorCheck): Promise<void> {
  const after = await gizletState(env, repo);
  if (!before || !after || isListed(before) === isListed(after)) return;
  const listed = isListed(after);
  await recordEvent(env, { action: listed ? "list" : "unlist", repo, actor, detail: { from: before.visibility, to: after.visibility } });
  if (listed) await rejudgeGizlet(env, repo, authorFor);
}

/** A handheld's id, as it sends it in X-Gizlet-Device: a random id it made, 16 to 64 characters. */
export function deviceIdOf(value: string | null | undefined): string | null {
  const v = value?.trim() ?? "";
  return /^[A-Za-z0-9_-]{16,64}$/.test(v) ? v : null;
}

// --- Fame of accounts -----------------------------------------------------------------------------

export interface SeasonStats {
  fame: number;
  /** Points of what the account did. */
  own: number;
  /** Points of its gizlets. */
  crafted: number;
  /** Fame per UTC day. */
  daily: Record<string, number>;
  /** Gizlets it downloaded, counted once each. */
  collected: number;
  /** Its gizlets' downloads and likes that counted. */
  crafted_downloads: number;
  crafted_likes: number;
  tier: number;
}

const zero = (): Omit<SeasonStats, "tier"> => ({ fame: 0, own: 0, crafted: 0, daily: {}, collected: 0, crafted_downloads: 0, crafted_likes: 0 });

/**
 * An account's own gizlets among the records: those in its GitHub login's repositories (?3, lowercase)
 * and those it hosts (?2, its user id). A hosted gizlet's owner is a handle, never taken for a login.
 */
const WORKS_OF = "((fame_records.repo LIKE 'github.com/%' AND fame_records.owner = $3) OR fame_records.repo IN (SELECT repo FROM hosted_gizlets WHERE owner_user_id = $2))";

/** An account's season while it runs, from the records: by its user id, and its gizlets (WORKS_OF). */
async function liveStats(env: Env, season: number, userId: string, login: string | null): Promise<Omit<SeasonStats, "tier">> {
  const db = pgWrite(env);
  const owner = login?.toLowerCase() ?? "";
  const [own, crafted, counts] = await Promise.all([
    queryAll<{ day: string; p: number }>(
      db,
      "SELECT day, sum(user_points)::bigint AS p FROM fame_records WHERE season = $1 AND user_id = $2 GROUP BY day",
      [season, userId],
    ),
    queryAll<{ day: string; p: number }>(
      db,
      `SELECT day, sum(gizlet_points)::bigint AS p FROM fame_records WHERE season = $1 AND ${WORKS_OF} AND ${STILL_SHOWN} GROUP BY day`,
      [season, userId, owner],
    ),
    queryOne<{ collected: number; downloads: number; likes: number }>(
      db,
      `SELECT (SELECT count(*) FROM fame_records WHERE season = $1 AND user_id = $2 AND kind = 'download') AS collected,
              (SELECT count(*) FROM fame_records WHERE season = $1 AND ${WORKS_OF} AND kind = 'download' AND ${STILL_SHOWN}) AS downloads,
              (SELECT count(*) FROM fame_records WHERE season = $1 AND ${WORKS_OF} AND kind = 'like' AND ${STILL_SHOWN}) AS likes`,
      [season, userId, owner],
    ),
  ]);
  const stats = zero();
  for (const r of own) {
    stats.daily[r.day] = (stats.daily[r.day] ?? 0) + r.p;
    stats.own += r.p;
  }
  for (const r of crafted) {
    stats.daily[r.day] = (stats.daily[r.day] ?? 0) + r.p;
    stats.crafted += r.p;
  }
  const c = counts!;
  stats.fame = stats.own + stats.crafted;
  stats.collected = c.collected;
  stats.crafted_downloads = c.downloads;
  stats.crafted_likes = c.likes;
  return stats;
}

interface SeasonUserRow {
  fame: number;
  own: number;
  crafted: number;
  tier: number;
  daily: Record<string, number> | string;
  collected: number;
  crafted_downloads: number;
  crafted_likes: number;
}

/** An account's Fame in a season: from its settled totals, or from the records while it runs. */
export async function seasonStats(env: Env, season: SeasonRow, userId: string, login: string | null): Promise<SeasonStats> {
  if (season.settled_at !== null) {
    const row = await queryOne<SeasonUserRow>(
      pgWrite(env),
      "SELECT * FROM fame_season_users WHERE season = $1 AND user_id = $2",
      [season.number, userId],
    );
    if (!row) return { ...zero(), tier: 0 };
    return {
      fame: row.fame,
      own: row.own,
      crafted: row.crafted,
      daily: asJson<Record<string, number>>(row.daily, {}),
      collected: row.collected,
      crafted_downloads: row.crafted_downloads,
      crafted_likes: row.crafted_likes,
      tier: row.tier,
    };
  }
  const stats = await liveStats(env, season.number, userId, login);
  return { ...stats, tier: tierIndex(stats.fame, parseThresholds(season.tiers)) };
}

/** Logins (lowercase) of accounts' linked GitHub accounts, to their user ids. */
export async function accountsByLogin(pool: Pool, logins: string[]): Promise<Map<string, string>> {
  if (!logins.length) return new Map();
  const { rows } = await pool.query<{ id: string; login: string }>(`SELECT id, lower("githubLogin") AS login FROM "user" WHERE lower("githubLogin") = ANY($1::text[])`, [logins.map((l) => l.toLowerCase())]);
  return new Map(rows.map((r) => [r.login, r.id]));
}

/** Which of these user ids are accounts now. */
async function existingAccounts(pool: Pool, ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const { rows } = await pool.query<{ id: string }>(`SELECT id FROM "user" WHERE id = ANY($1::text[])`, [ids]);
  return new Set(rows.map((r) => r.id));
}

export type RankingScope = "season" | "total";

/**
 * The Fame of GitHub logins (lowercase): the current season's, as its accounts' cards show it, or
 * every season's. A login with an account adds what that account did and the gizlets it hosts; an
 * organization has only its gizlets'.
 */
export async function fameOfLogins(env: Env, pool: Pool | null, logins: string[], scope: RankingScope): Promise<Map<string, number>> {
  const accounts = pool ? await accountsByLogin(pool, logins) : new Map<string, string>();
  const { byLogin, byAccount } = await fameParts(env, logins, [...accounts.values()], scope);
  return new Map([...byLogin].map(([login, p]) => [login, p + (byAccount.get(accounts.get(login) ?? "") ?? 0)]));
}

/** SQL: a settled season's gizlet row whose gizlet is still shown on Gizlet. */
const SHOWN_SG = "EXISTS (SELECT 1 FROM gizlets shown WHERE shown.repo = sg.repo AND shown.visibility NOT IN ('unpublished', 'blocked') AND shown.kind <> 'runtime')";

export type FameCandidateSource = "own" | "hosted" | "github";

export interface FameCandidateRow {
  k: string;
  p: number;
}

/**
 * One deterministically ordered page (`p DESC, k ASC`) of candidate keys and scores for each
 * requested source (`own`, `hosted`, `github`). Callers page forward until the eligible top 20
 * strictly exceeds the sum of remaining per-source floors (or all sources exhaust), so ineligible
 * accounts (no public handle, unregistered GitHub owners) can never crowd out eligible users.
 */
export async function fameCandidatePage(
  env: Env,
  scope: RankingScope,
  offsets: Partial<Record<FameCandidateSource, number>>,
  limit = 200,
): Promise<{ current: SeasonRow; pages: Partial<Record<FameCandidateSource, FameCandidateRow[]>> }> {
  const db = pgRead(env);
  const seasons = await listSeasons(env);
  const current = seasonAt(seasons, Date.now());
  const live = scope === "season" ? [current.number] : seasons.filter((s) => s.settled_at === null).map((s) => s.number);
  const queries: [FameCandidateSource, Promise<FameCandidateRow[]>][] = [];
  if (offsets.own !== undefined) {
    queries.push([
      "own",
      scope === "season"
        ? queryAll<FameCandidateRow>(
            db,
            `SELECT user_id AS k, sum(user_points)::bigint AS p FROM fame_records WHERE season = ANY($1::integer[]) AND user_id IS NOT NULL
              GROUP BY user_id HAVING sum(user_points) > 0 ORDER BY p DESC, k ASC LIMIT $2 OFFSET $3`,
            [live, limit, offsets.own],
          )
        : queryAll<FameCandidateRow>(
            db,
            `SELECT k, sum(p)::bigint AS p FROM (
               SELECT user_id AS k, sum(user_points)::bigint AS p FROM fame_records WHERE season = ANY($1::integer[]) AND user_id IS NOT NULL GROUP BY user_id
               UNION ALL
               SELECT user_id AS k, sum(own)::bigint AS p FROM fame_season_users GROUP BY user_id
             ) AS sub GROUP BY k HAVING sum(p) > 0 ORDER BY p DESC, k ASC LIMIT $2 OFFSET $3`,
            [live, limit, offsets.own],
          ),
    ]);
  }
  if (offsets.hosted !== undefined) {
    queries.push([
      "hosted",
      scope === "season"
        ? queryAll<FameCandidateRow>(
            db,
            `SELECT h.owner_user_id AS k, sum(fame_records.gizlet_points)::bigint AS p
               FROM fame_records JOIN hosted_gizlets h ON h.repo = fame_records.repo
              WHERE fame_records.season = ANY($1::integer[]) AND h.owner_user_id IS NOT NULL AND ${STILL_SHOWN}
              GROUP BY h.owner_user_id HAVING sum(fame_records.gizlet_points) > 0 ORDER BY p DESC, k ASC LIMIT $2 OFFSET $3`,
            [live, limit, offsets.hosted],
          )
        : queryAll<FameCandidateRow>(
            db,
            `SELECT k, sum(p)::bigint AS p FROM (
               SELECT h.owner_user_id AS k, sum(fame_records.gizlet_points)::bigint AS p
                 FROM fame_records JOIN hosted_gizlets h ON h.repo = fame_records.repo
                WHERE fame_records.season = ANY($1::integer[]) AND h.owner_user_id IS NOT NULL AND ${STILL_SHOWN} GROUP BY h.owner_user_id
               UNION ALL
               SELECT h.owner_user_id AS k, sum(sg.fame)::bigint AS p
                 FROM fame_season_gizlets sg JOIN seasons s ON s.number = sg.season JOIN hosted_gizlets h ON h.repo = sg.repo
                WHERE s.settled_at IS NOT NULL AND h.owner_user_id IS NOT NULL AND ${SHOWN_SG} GROUP BY h.owner_user_id
             ) AS sub GROUP BY k HAVING sum(p) > 0 ORDER BY p DESC, k ASC LIMIT $2 OFFSET $3`,
            [live, limit, offsets.hosted],
          ),
    ]);
  }
  if (offsets.github !== undefined) {
    queries.push([
      "github",
      scope === "season"
        ? queryAll<FameCandidateRow>(
            db,
            `SELECT owner AS k, sum(gizlet_points)::bigint AS p FROM fame_records WHERE season = ANY($1::integer[]) AND repo LIKE 'github.com/%' AND ${STILL_SHOWN}
              GROUP BY owner HAVING sum(gizlet_points) > 0 ORDER BY p DESC, k ASC LIMIT $2 OFFSET $3`,
            [live, limit, offsets.github],
          )
        : queryAll<FameCandidateRow>(
            db,
            `SELECT k, sum(p)::bigint AS p FROM (
               SELECT owner AS k, sum(gizlet_points)::bigint AS p FROM fame_records
                WHERE season = ANY($1::integer[]) AND repo LIKE 'github.com/%' AND ${STILL_SHOWN} GROUP BY owner
               UNION ALL
               SELECT sg.owner AS k, sum(sg.fame)::bigint AS p FROM fame_season_gizlets sg JOIN seasons s ON s.number = sg.season
                WHERE s.settled_at IS NOT NULL AND sg.repo LIKE 'github.com/%' AND ${SHOWN_SG} GROUP BY sg.owner
             ) AS sub GROUP BY k HAVING sum(p) > 0 ORDER BY p DESC, k ASC LIMIT $2 OFFSET $3`,
            [live, limit, offsets.github],
          ),
    ]);
  }
  const pages: Partial<Record<FameCandidateSource, FameCandidateRow[]>> = {};
  if (!queries.length) return { current, pages };
  const results = await Promise.all(queries.map(([, q]) => q));
  queries.forEach(([source], i) => {
    const rows = results[i]!;
    pages[source] = source === "github" ? rows.map((r) => ({ k: r.k.toLowerCase(), p: r.p })) : rows;
  });
  return { current, pages };
}

/**
 * Fame in its two parts, this season or every season: what people did on the gizlets in GitHub
 * logins' repositories (`byLogin`, lowercase), and by account (`byAccount`, by user id) what the
 * account did itself and what people did on the gizlets it hosts. An account's card adds its part
 * to its GitHub login's.
 */
export async function fameParts(env: Env, logins: string[], userIds: string[], scope: RankingScope): Promise<{ byLogin: Map<string, number>; byAccount: Map<string, number> }> {
  const byLogin = new Map<string, number>(logins.map((l) => [l.toLowerCase(), 0]));
  const byAccount = new Map<string, number>(userIds.map((id) => [id, 0]));
  if (!byLogin.size && !byAccount.size) return { byLogin, byAccount };
  const db = pgRead(env);
  const seasons = await listSeasons(env);
  const current = seasonAt(seasons, Date.now());
  const live = scope === "season" ? [current.number] : seasons.filter((s) => s.settled_at === null).map((s) => s.number);
  const userList = [...byAccount.keys()];
  const loginList = [...byLogin.keys()];
  const parts: [Map<string, number>, Promise<{ k: string; p: number }[]>][] = [];
  if (loginList.length) {
    parts.push([
      byLogin,
      queryAll<{ k: string; p: number }>(
        db,
        `SELECT owner AS k, sum(gizlet_points)::bigint AS p FROM fame_records WHERE season = ANY($1::integer[]) AND repo LIKE 'github.com/%'
           AND owner = ANY($2::text[]) AND ${STILL_SHOWN} GROUP BY owner`,
        [live, loginList],
      ),
    ]);
  }
  if (userList.length) {
    parts.push(
      [
        byAccount,
        queryAll<{ k: string; p: number }>(
          db,
          "SELECT user_id AS k, sum(user_points)::bigint AS p FROM fame_records WHERE season = ANY($1::integer[]) AND user_id = ANY($2::text[]) GROUP BY user_id",
          [live, userList],
        ),
      ],
      [
        byAccount,
        queryAll<{ k: string; p: number }>(
          db,
          `SELECT h.owner_user_id AS k, sum(fame_records.gizlet_points)::bigint AS p FROM fame_records JOIN hosted_gizlets h ON h.repo = fame_records.repo
            WHERE fame_records.season = ANY($1::integer[]) AND h.owner_user_id = ANY($2::text[]) AND ${STILL_SHOWN}
            GROUP BY h.owner_user_id`,
          [live, userList],
        ),
      ],
    );
  }
  if (scope === "total") {
    if (loginList.length) {
      parts.push([
        byLogin,
        queryAll<{ k: string; p: number }>(
          db,
          `SELECT sg.owner AS k, sum(sg.fame)::bigint AS p FROM fame_season_gizlets sg JOIN seasons s ON s.number = sg.season
            WHERE s.settled_at IS NOT NULL AND sg.repo LIKE 'github.com/%' AND sg.owner = ANY($1::text[]) AND ${SHOWN_SG}
            GROUP BY sg.owner`,
          [loginList],
        ),
      ]);
    }
    if (userList.length) {
      parts.push(
        [
          byAccount,
          queryAll<{ k: string; p: number }>(
            db,
            "SELECT user_id AS k, sum(own)::bigint AS p FROM fame_season_users WHERE user_id = ANY($1::text[]) GROUP BY user_id",
            [userList],
          ),
        ],
        [
          byAccount,
          queryAll<{ k: string; p: number }>(
            db,
            `SELECT h.owner_user_id AS k, sum(sg.fame)::bigint AS p FROM fame_season_gizlets sg JOIN seasons s ON s.number = sg.season JOIN hosted_gizlets h ON h.repo = sg.repo
              WHERE s.settled_at IS NOT NULL AND h.owner_user_id = ANY($1::text[]) AND ${SHOWN_SG}
              GROUP BY h.owner_user_id`,
            [userList],
          ),
        ],
      );
    }
  }
  const results = await Promise.all(parts.map(([, q]) => q));
  results.forEach((rows, i) => {
    const into = parts[i]![0];
    for (const row of rows) if (into.has(row.k)) into.set(row.k, into.get(row.k)! + row.p);
  });
  return { byLogin, byAccount };
}

// --- Seasons: settling, purging, the log's retention, and season 0's start ---------------------------

interface SettleUserRow {
  user_id: string;
  day: string;
  p: number;
  dl: number;
}
interface SettleOwnerRow {
  hosted_by: string | null;
  owner: string;
  day: string;
  p: number;
  dl: number;
  lk: number;
}
interface SettleGizletRow {
  repo: string;
  owner: string;
  day: string;
  p: number;
  dl: number;
  lk: number;
  cm: number;
  rt: number;
}

/** Write a settled season's totals for every account and gizlet with points in it. */
async function settleSeason(env: Env, pool: Pool, season: SeasonRow): Promise<void> {
  const db = pgWrite(env);
  const thresholds = parseThresholds(season.tiers);
  const [users, owners, gizlets] = await Promise.all([
    queryAll<SettleUserRow>(
      db,
      `SELECT user_id, day, sum(user_points)::bigint AS p, count(*) FILTER (WHERE kind = 'download') AS dl
         FROM fame_records WHERE season = $1 AND user_id IS NOT NULL GROUP BY user_id, day`,
      [season.number],
    ),
    queryAll<SettleOwnerRow>(
      db,
      `SELECT h.owner_user_id AS hosted_by, fame_records.owner, day, sum(gizlet_points)::bigint AS p,
              count(*) FILTER (WHERE kind = 'download') AS dl, count(*) FILTER (WHERE kind = 'like') AS lk
         FROM fame_records LEFT JOIN hosted_gizlets h ON h.repo = fame_records.repo
        WHERE season = $1 AND ${STILL_SHOWN} GROUP BY h.owner_user_id, fame_records.owner, day`,
      [season.number],
    ),
    queryAll<SettleGizletRow>(
      db,
      `SELECT repo, owner, day, sum(gizlet_points)::bigint AS p,
              count(*) FILTER (WHERE kind = 'download') AS dl, count(*) FILTER (WHERE kind = 'like') AS lk,
              count(*) FILTER (WHERE kind = 'comment') AS cm, count(*) FILTER (WHERE kind = 'rate') AS rt
         FROM fame_records WHERE season = $1 GROUP BY repo, owner, day`,
      [season.number],
    ),
  ]);
  const people = new Map<string, Omit<SeasonStats, "tier"> & { login: string | null }>();
  const person = (id: string) => {
    let p = people.get(id);
    if (!p) people.set(id, (p = { ...zero(), login: null }));
    return p;
  };
  for (const r of users) {
    const p = person(r.user_id);
    p.own += r.p;
    p.fame += r.p;
    p.collected += r.dl;
    p.daily[r.day] = (p.daily[r.day] ?? 0) + r.p;
  }
  // A gizlet in a GitHub repository is its owner login's account's; a hosted one, the account hosting
  // it, while that account exists: a deleted account's hosted gizlets stay, its totals do not come back.
  const [accounts, hosts] = await Promise.all([
    accountsByLogin(pool, [...new Set(owners.flatMap((r) => (r.hosted_by ? [] : [r.owner])))]),
    existingAccounts(pool, [...new Set(owners.flatMap((r) => (r.hosted_by ? [r.hosted_by] : [])))]),
  ]);
  for (const r of owners) {
    const id = r.hosted_by ? (hosts.has(r.hosted_by) ? r.hosted_by : null) : accounts.get(r.owner);
    if (!id) continue;
    const p = person(id);
    if (!r.hosted_by) p.login = r.owner;
    p.crafted += r.p;
    p.fame += r.p;
    p.crafted_downloads += r.dl;
    p.crafted_likes += r.lk;
    p.daily[r.day] = (p.daily[r.day] ?? 0) + r.p;
  }
  const works = new Map<string, { owner: string; fame: number; downloads: number; likes: number; comments: number; ratings: number; daily: Record<string, number> }>();
  for (const r of gizlets) {
    let w = works.get(r.repo);
    if (!w) works.set(r.repo, (w = { owner: r.owner, fame: 0, downloads: 0, likes: 0, comments: 0, ratings: 0, daily: {} }));
    w.fame += r.p;
    w.downloads += r.dl;
    w.likes += r.lk;
    w.comments += r.cm;
    w.ratings += r.rt;
    w.daily[r.day] = (w.daily[r.day] ?? 0) + r.p;
  }
  const userRows = [...people].map(([id, p]) => ({
    season: season.number,
    user_id: id,
    github_login: p.login,
    fame: p.fame,
    own: p.own,
    crafted: p.crafted,
    tier: tierIndex(p.fame, thresholds),
    daily: p.daily,
    collected: p.collected,
    crafted_downloads: p.crafted_downloads,
    crafted_likes: p.crafted_likes,
  }));
  const workRows = [...works].map(([repo, w]) => ({
    season: season.number,
    repo,
    owner: w.owner,
    fame: w.fame,
    downloads: w.downloads,
    likes: w.likes,
    comments: w.comments,
    ratings: w.ratings,
    daily: w.daily,
  }));
  // The totals, the flames moving from the records to them, and the season marked settled: one transaction.
  await withTransaction(env, async (client) => {
    for (let i = 0; i < userRows.length; i += ROWS_PER_STATEMENT) {
      await client.query(
        `INSERT INTO fame_season_users (season, user_id, github_login, fame, own, crafted, tier, daily, collected, crafted_downloads, crafted_likes)
         SELECT x.season, x.user_id, x.github_login, x.fame, x.own, x.crafted, x.tier, x.daily, x.collected, x.crafted_downloads, x.crafted_likes
           FROM jsonb_to_recordset($1::jsonb) AS x(
             season integer, user_id text, github_login text, fame integer, own integer, crafted integer,
             tier integer, daily jsonb, collected integer, crafted_downloads integer, crafted_likes integer
           )
         ON CONFLICT (season, user_id) DO UPDATE SET
           github_login = EXCLUDED.github_login, fame = EXCLUDED.fame, own = EXCLUDED.own, crafted = EXCLUDED.crafted,
           tier = EXCLUDED.tier, daily = EXCLUDED.daily, collected = EXCLUDED.collected,
           crafted_downloads = EXCLUDED.crafted_downloads, crafted_likes = EXCLUDED.crafted_likes`,
        [JSON.stringify(userRows.slice(i, i + ROWS_PER_STATEMENT))],
      );
    }
    for (let i = 0; i < workRows.length; i += ROWS_PER_STATEMENT) {
      await client.query(
        `INSERT INTO fame_season_gizlets (season, repo, owner, fame, downloads, likes, comments, ratings, daily)
         SELECT x.season, x.repo, x.owner, x.fame, x.downloads, x.likes, x.comments, x.ratings, x.daily
           FROM jsonb_to_recordset($1::jsonb) AS x(
             season integer, repo text, owner text, fame integer, downloads integer, likes integer,
             comments integer, ratings integer, daily jsonb
           )
         ON CONFLICT (season, repo) DO UPDATE SET
           owner = EXCLUDED.owner, fame = EXCLUDED.fame, downloads = EXCLUDED.downloads, likes = EXCLUDED.likes,
           comments = EXCLUDED.comments, ratings = EXCLUDED.ratings, daily = EXCLUDED.daily`,
        [JSON.stringify(workRows.slice(i, i + ROWS_PER_STATEMENT))],
      );
    }
    await client.query("UPDATE seasons SET settled_at = $1 WHERE number = $2 AND settled_at IS NULL", [new Date(), season.number]);
    await client.query(
      `SELECT pg_advisory_xact_lock(hashtextextended('fame:' || repo, 0))
         FROM (SELECT DISTINCT repo FROM fame_records WHERE season = $1 ORDER BY repo) r`,
      [season.number],
    );
    await client.query(`UPDATE gizlets SET flame = ${FLAME} WHERE repo IN (SELECT DISTINCT repo FROM fame_records WHERE season = $1)`, [season.number]);
  });
}

interface BackfillRow {
  repo: string;
  owner: string;
  user_id?: string;
  at: Date | string | number;
}

/** Accounts asked whether they develop a gizlet in one run of season 0's start: a few queries each. */
const BACKFILL_AUTHOR_CHECKS = 40;

export async function backfillSeasonZero(env: Env, pool: Pool | null, authorFor: AuthorCheck | null = null): Promise<boolean> {
  const db = pgWrite(env);
  const s0Raw = await queryOne<Record<string, unknown>>(db, "SELECT * FROM seasons WHERE number = 0");
  const s0 = s0Raw ? normalizeSeasonRow(s0Raw) : null;
  if (!s0 || s0.backfilled_at !== null || !pool) return false;
  const listed = "g.visibility = 'listed' AND g.publish = true";
  // What came after season 0 began is in the log, judged as it happened.
  const beforeDate = fromMs(s0.started_at);
  const [list, likes, comments, ratings] = await Promise.all([
    queryAll<BackfillRow>(db, `SELECT g.repo, g.owner, g.updated_at AS at FROM gizlets g WHERE ${listed}`),
    queryAll<BackfillRow>(
      db,
      `SELECT g.repo, g.owner, l.user_id, l.created_at AS at FROM likes l JOIN gizlets g ON g.repo = l.repo WHERE l.created_at < $1 AND ${listed}`,
      [beforeDate],
    ),
    queryAll<BackfillRow>(
      db,
      `SELECT g.repo, g.owner, c.user_id, min(c.created_at) AS at FROM comments c JOIN gizlets g ON g.repo = c.repo
        WHERE ${listed} AND c.created_at < $1 AND c.parent_id IS NULL AND c.deleted_at IS NULL AND c.developer = false AND c.user_id IS NOT NULL
        GROUP BY g.repo, g.owner, c.user_id`,
      [beforeDate],
    ),
    queryAll<BackfillRow>(
      db,
      `SELECT g.repo, g.owner, r.user_id, r.created_at AS at FROM ratings r JOIN gizlets g ON g.repo = r.repo WHERE r.created_at < $1 AND ${listed}`,
      [beforeDate],
    ),
  ]);
  const userIds = [...new Set([...likes, ...comments, ...ratings].map((r) => r.user_id!))];
  const logins = new Map<string, string>();
  for (let i = 0; i < userIds.length; i += 500) {
    const { rows } = await pool.query<{ id: string; login: string | null }>(`SELECT id, lower("githubLogin") AS login FROM "user" WHERE id = ANY($1::text[])`, [userIds.slice(i, i + 500)]);
    for (const r of rows) if (r.login) logins.set(r.id, r.login);
  }
  const pair = (repo: string, userId: string) => `${repo}\n${userId}`;
  const suspects = new Map<string, { repo: string; userId: string; login: string }>();
  for (const r of [...likes, ...comments, ...ratings]) {
    const login = r.user_id ? logins.get(r.user_id) : undefined;
    if (login && login !== r.owner.toLowerCase()) suspects.set(pair(r.repo, r.user_id!), { repo: r.repo, userId: r.user_id!, login });
  }
  const asked = await queryAll<{ target: string; user_id: string; after_id: number }>(
    db,
    "SELECT target, user_id, after_id FROM fame_pending WHERE kind = 'author'",
  );
  const developers = new Set(asked.filter((a) => a.after_id === 1).map((a) => pair(a.target, a.user_id)));
  const answered = new Set(asked.map((a) => pair(a.target, a.user_id)));
  const unasked = [...suspects].filter(([key]) => !answered.has(key));
  if (unasked.length) {
    if (!authorFor) return false;
    for (const [key, s] of unasked.slice(0, BACKFILL_AUTHOR_CHECKS)) {
      const developer = await authorFor({ id: s.userId, githubLogin: s.login }, s.repo);
      await db.query(
        `INSERT INTO fame_pending (kind, target, user_id, after_id, created_at) VALUES ('author', $1, $2, $3, $4)
         ON CONFLICT (kind, target, user_id) DO UPDATE SET after_id = EXCLUDED.after_id`,
        [s.repo, s.userId, developer ? 1 : 0, new Date()],
      );
      if (developer) developers.add(key);
    }
    if (unasked.length > BACKFILL_AUTHOR_CHECKS) return false;
  }
  const now = Date.now();
  const rows: FameRecordInput[] = [];
  const add = (kind: ScoredKind, found: BackfillRow[]) => {
    for (const r of found) {
      if (r.user_id && (logins.get(r.user_id) === r.owner.toLowerCase() || developers.has(pair(r.repo, r.user_id)))) continue;
      rows.push(recordRow(s0, kind, r, r.user_id ?? null, null, dayOf(Math.min(toMs(r.at), now)), now));
    }
  };
  add("list", list);
  add("like", likes);
  add("comment", comments);
  add("rate", ratings);
  await withTransaction(env, async (client) => {
    for (let i = 0; i < rows.length; i += ROWS_PER_STATEMENT) {
      await client.query(
        `INSERT INTO fame_records (key, season, kind, repo, owner, user_id, user_points, gizlet_points, event_id, day, created_at)
         SELECT x.key, x.season, x.kind, x.repo, x.owner, x.user_id, x.user_points, x.gizlet_points, x.event_id, x.day, x.created_at
           FROM jsonb_to_recordset($1::jsonb) AS x(
             key text, season integer, kind text, repo text, owner text, user_id text,
             user_points integer, gizlet_points integer, event_id bigint, day text, created_at timestamptz
           )
         ON CONFLICT (key) DO NOTHING`,
        [JSON.stringify(rows.slice(i, i + ROWS_PER_STATEMENT))],
      );
    }
    await client.query(`UPDATE gizlets SET flame = ${FLAME}`);
    await client.query("UPDATE seasons SET backfilled_at = $1 WHERE number = 0", [fromMs(now)]);
    await client.query("DELETE FROM fame_pending WHERE kind = 'author'");
  });
  return true;
}

const readyToSettle = (s: SeasonRow, now: number, backfilled = false) =>
  s.settled_at === null && s.ends_at !== null && s.ends_at <= now - SETTLE_AFTER_MS && (s.number !== 0 || s.backfilled_at !== null || backfilled);

/** Only these jobs need access to accounts. Pending 'author' rows belong to backfill. */
export async function fameWork(env: Env): Promise<"backfill" | "settle" | "judge" | null> {
  const seasons = await listSeasons(env);
  if (seasons.some((s) => s.number === 0 && s.backfilled_at === null)) return "backfill";
  const now = Date.now();
  if (seasons.some((s) => readyToSettle(s, now))) return "settle";
  return (await queryOne(pgWrite(env), "SELECT 1 FROM fame_pending WHERE kind IN ('gizlet', 'device') LIMIT 1")) ? "judge" : null;
}

/**
 * The cron's part: start season 0, carry on judging again what requests left
 * (with `authorFor`, which asks who develops a gizlet), settle seasons that ended, delete the records
 * of seasons settled GRACE_DAYS ago (but listings and awesome marks, which count once ever), and
 * forget events after LOG_DAYS.
 */
export async function maintainFame(env: Env, pool: Pool | null, authorFor: AuthorCheck | null = null): Promise<{ backfilled: boolean; judged: number; settled: number[]; purged: number[]; forgot: number }> {
  const now = Date.now();
  const backfilled = pool ? await backfillSeasonZero(env, pool, authorFor) : false;
  const judged = authorFor ? await judgePending(env, authorFor) : 0;
  const seasons = await listSeasons(env);
  const settled: number[] = [];
  for (const s of pool ? seasons : []) {
    if (readyToSettle(s, now, backfilled)) {
      await settleSeason(env, pool!, s);
      settled.push(s.number);
    }
  }
  const purged: number[] = [];
  for (const s of settled.length ? await listSeasons(env) : seasons) {
    if (s.settled_at !== null && s.purged_at === null && s.settled_at <= now - GRACE_DAYS * DAY_MS) {
      await withTransaction(env, async (client) => {
        await client.query("DELETE FROM fame_records WHERE season = $1 AND kind NOT IN ('list', 'awesome')", [s.number]);
        await client.query("UPDATE seasons SET purged_at = $1 WHERE number = $2", [fromMs(now), s.number]);
      });
      purged.push(s.number);
    }
  }
  const forgot = await withTransaction(env, async (client) => {
    const n = await queryExec(client, "DELETE FROM fame_events WHERE created_at <= $1", [fromMs(windowStart(now))]);
    await client.query("DELETE FROM fame_verdicts WHERE NOT EXISTS (SELECT 1 FROM fame_events e WHERE e.id = fame_verdicts.event_id)");
    await client.query("DELETE FROM fame_authors WHERE checked_at <= $1", [fromMs(now - 7 * DAY_MS)]);
    await client.query("UPDATE fame_cards SET rendering_at = NULL WHERE rendering_at <= $1", [fromMs(now - 5 * 60 * 1000)]);
    return n;
  });
  return { backfilled, judged, settled, purged, forgot };
}

/**
 * Schedule season `number` to start at `startsAt`, ending the one before then: the season after the
 * newest, or one that has not started yet, still before the one after it. Its tiers are the one
 * before's unless given.
 */
export async function scheduleSeason(env: Env, number: number, startsAt: number, tiers: number[] | null): Promise<"ok" | "not_next" | "started" | "too_early" | "too_late"> {
  const seasons = await listSeasons(env);
  const newest = seasons[seasons.length - 1]!;
  const existing = seasons.find((s) => s.number === number);
  const now = Date.now();
  if (existing && existing.started_at <= now) return "started";
  if (!existing && number !== newest.number + 1) return "not_next";
  const previous = seasons.find((s) => s.number === number - 1);
  if (!previous || startsAt <= Math.max(previous.started_at, now)) return "too_early";
  // A season scheduled already after this one keeps it before itself.
  const following = seasons.find((s) => s.number === number + 1);
  if (following && startsAt >= following.started_at) return "too_late";
  const json = JSON.stringify(tiers ?? parseThresholds(existing?.tiers ?? previous.tiers));
  const startsDate = fromMs(startsAt);
  await withTransaction(env, async (client) => {
    await client.query(
      `INSERT INTO seasons (number, started_at, tiers) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (number) DO UPDATE SET started_at = EXCLUDED.started_at, tiers = EXCLUDED.tiers`,
      [number, startsDate, json],
    );
    await client.query("UPDATE seasons SET ends_at = $1 WHERE number = $2", [startsDate, number - 1]);
  });
  return "ok";
}

// --- Deleted accounts (src/account-deletion.ts) ------------------------------------------------

/**
 * Transactional Fame anonymization for a deleted account: returns candidate avatar R2 keys to purge
 * after commit via `purgeFameR2Objects`. What its likes, comments and downloads earned gizlets stays
 * theirs, so flames and developers' Fame do not change.
 */
export async function forgetFameAccountTx(client: PoolClient, userId: string): Promise<string[]> {
  const pictures = await queryAll<{ object: string }>(
    client,
    "SELECT DISTINCT object FROM fame_avatars WHERE user_id = $1 AND object IS NOT NULL",
    [userId],
  );
  await client.query(
    `UPDATE fame_events SET user_id = NULL, device_id = NULL, user_name = NULL, user_image = NULL, user_github = NULL, user_handle = NULL
      WHERE user_id = $1`,
    [userId],
  );
  // Its handhelds' downloads before they signed in, unless another account was credited with them.
  await client.query(
    `UPDATE fame_events SET device_id = NULL
      WHERE user_id IS NULL AND device_id IN (SELECT device_id FROM fame_devices WHERE user_id = $1)
        AND NOT EXISTS (SELECT 1 FROM fame_verdicts v WHERE v.event_id = fame_events.id AND v.user_id IS NOT NULL AND v.user_id <> $1)`,
    [userId],
  );
  // Downloads it was credited with leave their handheld first, so nobody claims them again.
  await client.query("UPDATE fame_events SET device_id = NULL WHERE id IN (SELECT event_id FROM fame_verdicts WHERE user_id = $1)", [userId]);
  await client.query("UPDATE fame_verdicts SET user_id = NULL WHERE user_id = $1", [userId]);
  await client.query("UPDATE fame_records SET user_id = NULL, user_points = 0 WHERE user_id = $1", [userId]);
  await client.query("DELETE FROM fame_season_users WHERE user_id = $1", [userId]);
  await client.query("DELETE FROM fame_devices WHERE user_id = $1", [userId]);
  await client.query("DELETE FROM fame_pending WHERE kind = 'device' AND user_id = $1", [userId]);
  await client.query("DELETE FROM fame_authors WHERE user_id = $1", [userId]);
  await client.query("DELETE FROM fame_cards WHERE user_id = $1", [userId]);
  await client.query("DELETE FROM fame_avatars WHERE user_id = $1", [userId]);
  return pictures.map((p) => p.object);
}

/** Asynchronous external R2 cleanup of cards and unshared avatar copies after account deletion. */
export async function purgeFameR2Objects(
  env: Pick<Env, "BUCKET">,
  pool: Pool,
  userId: string,
  avatarObjects: readonly string[],
): Promise<void> {
  for (;;) {
    const list = await env.BUCKET.list({ prefix: `cards/${userId}/` });
    if (!list.objects.length) break;
    await env.BUCKET.delete(list.objects.map((o) => o.key));
    if (!list.truncated) break;
  }
  if (avatarObjects.length) {
    // A copy is named by its bytes, so another account with the same picture may share it.
    const shared = await queryAll<{ object: string }>(
      pool,
      "SELECT DISTINCT object FROM fame_avatars WHERE object = ANY($1::text[])",
      [[...avatarObjects]],
    );
    const sharedSet = new Set(shared.map((s) => s.object));
    const gone = avatarObjects.filter((o) => !sharedSet.has(o));
    if (gone.length) await env.BUCKET.delete(gone);
  }
}

/** Convenience wrapper performing transactional Fame anonymization followed by R2 card/avatar cleanup. */
export async function forgetFameAccount(env: PgEnv & Pick<Env, "BUCKET">, userId: string): Promise<void> {
  const avatarObjects = await withTransaction(env, (client) => forgetFameAccountTx(client, userId));
  await purgeFameR2Objects(env, pgWrite(env), userId, avatarObjects);
}

// --- History ----------------------------------------------------------------------------------

interface HistoryRow {
  id: number;
  created_at: Date | string | number;
  device_id: string | null;
  repo: string;
  action: FameAction;
  detail: Record<string, unknown> | string;
  outcome: Outcome;
  user_name: string | null;
  user_image: string | null;
  user_github: string | null;
  user_handle: string | null;
  user_points: number | null;
  gizlet_points: number | null;
  name: string | null;
}

/** What a gizlet's public history shows besides downloads, which it counts by day. */
const PUBLIC_ACTIONS = ["like", "comment", "rate", "rerate", "list", "unlist", "awesome", "unawesome"];
/** Done by staff: shown without who. */
const STAFF_ACTIONS: string[] = ["list", "unlist", "awesome", "unawesome"];

/**
 * A gizlet's public history of the last LOG_DAYS, newest day first: its downloads counted by day,
 * and its likes, top-level comments, ratings, listings and awesome marks, with who did them as they
 * showed themselves then. No account ids, devices or stars; nothing taken back.
 */
export async function gizletHistory(env: Env, repo: string) {
  const db = pgRead(env);
  const sinceDate = fromMs(windowStart());
  const [downloads, events] = await Promise.all([
    queryAll<{ day: string; n: number }>(
      db,
      `SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*) AS n
         FROM fame_events
        WHERE repo = $1 AND action = 'download' AND created_at > $2
        GROUP BY day`,
      [repo, sinceDate],
    ),
    queryAll<HistoryRow>(
      db,
      `SELECT e.id, e.created_at, e.action, e.detail, e.user_name, e.user_image, e.user_github, e.user_handle, r.gizlet_points
         FROM fame_events e LEFT JOIN fame_records r ON r.event_id = e.id
        WHERE e.repo = $1 AND e.created_at > $2 AND e.action = ANY($3::text[])
        ORDER BY e.id DESC LIMIT 200`,
      [repo, sinceDate, PUBLIC_ACTIONS],
    ),
  ]);
  type Entry = { at: string; action: string; user: { name: string | null; image: string | null; github_login: string | null; handle: string | null } | null; points: number };
  const days = new Map<string, { day: string; downloads: number; events: Entry[] }>();
  const dayEntry = (day: string) => {
    let d = days.get(day);
    if (!d) days.set(day, (d = { day, downloads: 0, events: [] }));
    return d;
  };
  for (const r of downloads) dayEntry(r.day).downloads = r.n;
  for (const r of events) {
    if (r.action === "comment" && parseDetail(r.detail).parent_id != null) continue;
    const staff = STAFF_ACTIONS.includes(r.action);
    const createdAt = toMs(r.created_at);
    dayEntry(dayOf(createdAt)).events.push({
      at: new Date(createdAt).toISOString(),
      action: r.action === "rerate" ? "rate" : r.action,
      user: staff ? null : { name: r.user_name, image: r.user_image, github_login: r.user_github, handle: r.user_handle },
      points: r.gizlet_points ?? 0,
    });
  }
  return { repo, days: [...days.values()].sort((a, b) => b.day.localeCompare(a.day)) };
}

/** The handhelds' ids as the account's history shows them: enough to tell them apart. */
const deviceLabel = (id: string | null) => (id ? `…${id.slice(-6)}` : null);

/**
 * An account's own history of the last LOG_DAYS, newest first: everything it did, and the downloads
 * of its handhelds credited to it or waiting for them to sign in, each with how it was judged and the
 * points it earned. `before` is the id the previous page ended at.
 */
export async function accountHistory(env: Env, userId: string, before: number | null, limit = 50) {
  const results = await queryAll<HistoryRow>(
    pgWrite(env),
    `SELECT e.id, e.created_at, e.device_id, e.repo, e.action, e.detail, COALESCE(v.outcome, e.outcome) AS outcome, r.user_points, r.gizlet_points, g.name
       FROM fame_events e
       LEFT JOIN fame_verdicts v ON v.event_id = e.id
       LEFT JOIN fame_records r ON r.event_id = e.id
       LEFT JOIN gizlets g ON g.repo = e.repo
      WHERE e.created_at > $2 AND ($3::bigint IS NULL OR e.id < $3)
        AND (e.user_id = $1 OR (e.user_id IS NULL AND (v.user_id = $1 OR (v.user_id IS NULL AND e.device_id IN (SELECT device_id FROM fame_devices WHERE user_id = $1)))))
      ORDER BY e.id DESC LIMIT $4`,
    [userId, fromMs(windowStart()), before, limit + 1],
  );
  const page = results.slice(0, limit);
  return {
    events: page.map((r) => {
      const detail = parseDetail(r.detail);
      return {
        id: r.id,
        at: new Date(toMs(r.created_at)).toISOString(),
        action: r.action,
        repo: r.repo,
        name: r.name,
        device: deviceLabel(r.device_id),
        stars: typeof detail.stars === "number" ? detail.stars : null,
        reply: r.action === "comment" && detail.parent_id != null,
        outcome: r.outcome,
        points: r.user_points ?? 0,
        gizlet_points: r.gizlet_points ?? 0,
      };
    }),
    next_cursor: results.length > limit ? String(page[page.length - 1]!.id) : null,
  };
}

/**
 * What a card's page shows of the account's recent activity: its likes, top-level comments and
 * ratings (without stars), and its gizlets' listings and awesome marks, newest first. Only on gizlets
 * a developer's page shows (public, not opted out or taken down), so the page names no other.
 */
export async function publicActivity(env: Env, userId: string, login: string | null, limit = 20) {
  const results = await queryAll<HistoryRow>(
    pgRead(env),
    `SELECT e.id, e.created_at, e.repo, e.action, e.detail, g.name, r.user_points, r.gizlet_points
       FROM fame_events e
       LEFT JOIN fame_records r ON r.event_id = e.id
       JOIN gizlets g ON g.repo = e.repo
      WHERE e.created_at > $1 AND ${ON_PAGES("g")}
        AND ((e.user_id = $2 AND e.action IN ('like', 'comment', 'rate'))
          OR (e.action IN ('list', 'awesome') AND (($3::text IS NOT NULL AND lower(g.owner) = $3 AND g.repo LIKE 'github.com/%')
            OR g.repo IN (SELECT repo FROM hosted_gizlets WHERE owner_user_id = $2))))
      ORDER BY e.id DESC LIMIT $4`,
    [fromMs(windowStart()), userId, login?.toLowerCase() ?? null, limit * 2],
  );
  return results
    .filter((r) => !(r.action === "comment" && parseDetail(r.detail).parent_id != null))
    .slice(0, limit)
    .map((r) => ({
      at: new Date(toMs(r.created_at)).toISOString(),
      action: r.action,
      repo: r.repo,
      name: r.name,
      points: STAFF_ACTIONS.includes(r.action) ? r.gizlet_points ?? 0 : r.user_points ?? 0,
    }));
}
