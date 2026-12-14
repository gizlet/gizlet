/**
 * Fame by season: the log of what people do on gizlets, the points it earns, and each season's
 * totals (D1 migration 0029_fame_seasons.sql). The rules themselves are in src/fame-rules.ts.
 *
 * Every like, comment, rating, download, listing and awesome mark is written to `fame_events` as it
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
import type { Pool } from "pg";
import type { GizletRow } from "./db";
import type { Env } from "./env";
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

export const listSeasons = async (env: Env) => (await env.DB.prepare("SELECT * FROM seasons ORDER BY number").all<SeasonRow>()).results;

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
  g.visibility === "listed" && g.publish !== 0 && g.kind !== "runtime";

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
  + coalesce((SELECT sum(sg.fame) FROM fame_season_gizlets sg JOIN seasons s ON s.number = sg.season WHERE sg.repo = gizlets.repo AND s.settled_at IS NOT NULL), 0)
  + coalesce((SELECT sum(r.gizlet_points) FROM fame_records r JOIN seasons s ON s.number = r.season WHERE r.repo = gizlets.repo AND s.settled_at IS NULL), 0)`;

/**
 * SQL: the record's gizlet is still on Gizlet. A gizlet taken down or blocked, or deleted, stops adding
 * to its developer's Fame (cards and the ranking alike); its own flame no longer shows anywhere.
 */
const STILL_SHOWN = "EXISTS (SELECT 1 FROM gizlets shown WHERE shown.repo = fame_records.repo AND shown.visibility NOT IN ('unpublished', 'blocked') AND shown.kind != 'runtime')";

/** The gizlets `g` a developer's page shows (developerListed in src/db.ts): public, not opted out, runtime or taken down, with a ready release. */
const ON_PAGES = (g: string) =>
  `${g}.visibility NOT IN ('unpublished', 'blocked') AND ${g}.publish = 1 AND ${g}.kind != 'runtime' AND ${g}.private = 0 AND ${g}.latest_tag IS NOT NULL
   AND EXISTS (SELECT 1 FROM releases lr WHERE lr.repo = ${g}.repo AND lr.tag = ${g}.latest_tag AND lr.status = 'ready')`;

const recountFlame = (env: Env, repo: string) => env.DB.prepare(`UPDATE gizlets SET flame = ${FLAME} WHERE repo = ?`).bind(repo);

type GizletState = Pick<GizletRow, "repo" | "owner" | "visibility" | "publish" | "kind">;
const gizletState = (env: Env, repo: string) => env.DB.prepare("SELECT repo, owner, visibility, publish, kind FROM gizlets WHERE repo = ?").bind(repo).first<GizletState>();

/** The day a record counts on: the event's, unless it happened before the season it is scored in. */
const creditDay = (season: SeasonRow, at: number, now: number) => dayOf(at >= season.started_at ? at : now);

/** The statement writing a record for `kind`, for the event inserted just before it (or `eventId`), unless its key has one. */
/**
 * The record an event earns. `judgedFor` (an event judged again) writes it only while the event's
 * verdict is still for `userId`, in the same batch: two judging it at once cannot both score it.
 */
/** A record's columns, as fame_records orders them: key, season, kind, repo, owner, user_id, points, event_id, day, created_at. */
function recordValues(season: SeasonRow, kind: ScoredKind, g: Pick<GizletState, "repo" | "owner">, userId: string | null, eventId: number | null, day: string, now: number) {
  const points = FAME_POINTS[kind];
  const once = kind === "list" || kind === "awesome";
  return [recordKey(season.number, kind, g.repo, userId), season.number, kind, g.repo, g.owner.toLowerCase(), once ? null : userId, once ? 0 : points.user, points.gizlet, eventId, day, now];
}

/** Rows written a few hundred to a statement, from one JSON parameter: a handful of D1 queries, however many rows. */
const ROWS_PER_STATEMENT = 400;

/** `insert` (an INSERT INTO with its columns) for each row of `rows`, as few statements; `tail` follows each (ON CONFLICT ...). */
function insertRows(env: Env, insert: string, rows: unknown[][], tail = ""): D1PreparedStatement[] {
  if (!rows.length) return [];
  const values = rows[0]!.map((_, i) => `json_extract(value, '$[${i}]')`).join(", ");
  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < rows.length; i += ROWS_PER_STATEMENT) {
    statements.push(env.DB.prepare(`${insert} SELECT ${values} FROM json_each(?) WHERE true ${tail}`).bind(JSON.stringify(rows.slice(i, i + ROWS_PER_STATEMENT))));
  }
  return statements;
}

function recordStatement(env: Env, season: SeasonRow, kind: ScoredKind, g: GizletState, userId: string | null, eventId: number | null, day: string, now: number, judgedFor: number | null = null) {
  return env.DB.prepare(
    `INSERT INTO fame_records (key, season, kind, repo, owner, user_id, user_points, gizlet_points, event_id, day, created_at)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, coalesce(?9, last_insert_rowid()), ?10, ?11
      WHERE ?12 IS NULL OR EXISTS (SELECT 1 FROM fame_verdicts WHERE event_id = ?12 AND user_id IS ?13)
     ON CONFLICT (key) DO NOTHING`,
  ).bind(...recordValues(season, kind, g, userId, eventId, day, now), judgedFor, userId);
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
  const insert = env.DB.prepare(
    `INSERT INTO fame_events (created_at, user_id, device_id, repo, action, detail, author, outcome, user_name, user_image, user_github, user_handle)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, CASE WHEN ?8 = 'scored' AND EXISTS (SELECT 1 FROM fame_records WHERE key = ?13) THEN 'repeat' ELSE ?8 END, ?9, ?10, ?11, ?12)
     RETURNING outcome`,
  ).bind(
    now,
    actor?.id ?? null,
    e.deviceId ?? null,
    g.repo,
    e.action,
    JSON.stringify(e.detail ?? {}),
    author === null ? null : author ? 1 : 0,
    verdict.outcome,
    actor?.name?.slice(0, 80) ?? null,
    actor?.image ?? null,
    actor?.github ?? null,
    actor?.handle ?? null,
    key,
  );
  if (!verdict.kind) {
    // A handheld's download without its session, from a handheld that signed in already (logged as
    // it signed in, say): the cron claims it for that account, as signing in claims those before.
    if (e.action === "download" && !actor && e.deviceId) {
      const [written] = await env.DB.batch<{ outcome: Outcome }>([insert, queueClaim(env, e.deviceId, now)]);
      return written?.results[0]?.outcome ?? verdict.outcome;
    }
    const row = await insert.first<{ outcome: Outcome }>();
    return row?.outcome ?? verdict.outcome;
  }
  const [written] = await env.DB.batch<{ outcome: Outcome }>([
    insert,
    recordStatement(env, season, verdict.kind, g, actor?.id ?? null, null, dayOf(now), now),
    recountFlame(env, g.repo),
  ]);
  return written?.results[0]?.outcome ?? verdict.outcome;
}

/** Ask the cron to claim a handheld's unclaimed downloads for the account it signed in to, if it did. */
const queueClaim = (env: Env, deviceId: string, now: number) =>
  env.DB.prepare(
    `INSERT INTO fame_pending (kind, target, user_id, after_id, created_at)
     SELECT 'device', device_id, user_id, 0, ?2 FROM fame_devices WHERE device_id = ?1
     ON CONFLICT (kind, target, user_id) DO UPDATE SET created_at = max(fame_pending.created_at, excluded.created_at)`,
  ).bind(deviceId, now);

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
  created_at: number;
  user_id: string | null;
  device_id: string | null;
  repo: string;
  action: FameAction;
  detail: string;
  author: number | null;
  outcome: Outcome;
  user_github: string | null;
  v_user_id: string | null;
  v_author: number | null;
  v_outcome: Outcome | null;
}

const EVENT_COLUMNS = "e.*, v.user_id AS v_user_id, v.author AS v_author, v.outcome AS v_outcome";

const parseDetail = (s: string): Record<string, unknown> => {
  try {
    const v = JSON.parse(s) as unknown;
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

/** Whether the like, comment, rating or awesome mark an event made is still there. */
async function stillThere(env: Env, e: EventRow, userId: string | null): Promise<boolean> {
  // Staff mark a gizlet, whoever did: the mark itself must still be on it.
  if (e.action === "awesome") return Boolean(await env.DB.prepare("SELECT 1 FROM marks WHERE repo = ? AND mark = 'awesome'").bind(e.repo).first());
  if (userId === null) return true;
  if (e.action === "like") return Boolean(await env.DB.prepare("SELECT 1 FROM likes WHERE repo = ? AND user_id = ?").bind(e.repo, userId).first());
  if (e.action === "rate") return Boolean(await env.DB.prepare("SELECT 1 FROM ratings WHERE repo = ? AND user_id = ?").bind(e.repo, userId).first());
  if (e.action === "comment") {
    const id = parseDetail(e.detail).comment_id;
    return typeof id === "number" && Boolean(await env.DB.prepare("SELECT 1 FROM comments WHERE id = ? AND deleted_at IS NULL").bind(id).first());
  }
  return true;
}

/**
 * Judge events again, as they stand now: `userFor` and `authorFor` settle who an event counts for
 * where the event did not know. Each new verdict, and the record it earns in the current season,
 * is one batch.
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
    const author = userId === null ? null : known !== null ? known === 1 : await authorFor(e, userId);
    const detail = parseDetail(e.detail);
    let verdict = judge({ action: e.action, listed: isListed(g), userId, author, reply: e.action === "comment" && detail.parent_id != null });
    if (verdict.kind && !(await stillThere(env, e, userId))) verdict = { outcome: "withdrawn" };
    const before = e.v_outcome ?? e.outcome;
    if (!verdict.kind && verdict.outcome === before && (e.v_user_id ?? e.user_id) === userId) continue;
    const key = verdict.kind ? recordKey(season.number, verdict.kind, g.repo, userId) : "";
    const writeVerdict = env.DB.prepare(
      `INSERT INTO fame_verdicts (event_id, user_id, author, outcome, judged_at)
       VALUES (?1, ?2, ?3, CASE WHEN ?4 = 'scored' AND EXISTS (SELECT 1 FROM fame_records WHERE key = ?5) THEN 'repeat' ELSE ?4 END, ?6)
       ON CONFLICT (event_id) DO UPDATE SET user_id = excluded.user_id, author = excluded.author, outcome = excluded.outcome, judged_at = excluded.judged_at
         WHERE fame_verdicts.user_id IS NULL OR fame_verdicts.user_id = excluded.user_id
       RETURNING outcome`,
    ).bind(e.id, userId, author === null ? null : author ? 1 : 0, verdict.outcome, key, now);
    if (!verdict.kind) {
      await writeVerdict.run();
      continue;
    }
    const [written] = await env.DB.batch<{ outcome: Outcome }>([writeVerdict, recordStatement(env, season, verdict.kind, g, userId, e.id, creditDay(season, e.created_at, now), now, e.id), recountFlame(env, g.repo)]);
    if (written?.results[0]?.outcome === "scored") scored++;
  }
  return scored;
}

const windowStart = (now = Date.now()) => now - LOG_DAYS * DAY_MS;
const PENDING = PENDING_OUTCOMES.map((o) => `'${o}'`).join(", ");
/**
 * Events judged again in one request, and in one cron run: each takes a few D1 queries, and a
 * Worker invocation may make only so many. What is left waits in `fame_pending` for the cron.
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
  const now = Date.now();
  const query =
    work.kind === "gizlet"
      ? env.DB.prepare(
          `SELECT ${EVENT_COLUMNS} FROM fame_events e LEFT JOIN fame_verdicts v ON v.event_id = e.id
            WHERE e.repo = ?1 AND e.created_at > ?2 AND e.id > ?3 AND coalesce(v.outcome, e.outcome) IN (${PENDING})
              AND NOT (e.user_id IS NULL AND v.user_id IS NULL AND e.action = 'download')
            ORDER BY e.id LIMIT ?4`,
        )
      : env.DB.prepare(
          `SELECT ${EVENT_COLUMNS} FROM fame_events e LEFT JOIN fame_verdicts v ON v.event_id = e.id
            WHERE e.device_id = ?1 AND e.user_id IS NULL AND v.user_id IS NULL AND e.created_at > ?2 AND e.id > ?3 ORDER BY e.id LIMIT ?4`,
        );
  const target = work.kind === "gizlet" ? work.repo : work.deviceId;
  const judgeAgain = (rows: EventRow[]) =>
    work.kind === "gizlet"
      ? rejudge(env, rows, () => null, (e, userId) => authorFor({ id: userId, githubLogin: e.user_id === userId ? e.user_github : null }, e.repo))
      : rejudge(env, rows, () => work.userId, (e) => authorFor({ id: work.userId }, e.repo));
  const [kind, key, userId] = workKey(work);
  const save = (after: number) =>
    env.DB.prepare(
      `INSERT INTO fame_pending (kind, target, user_id, after_id, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (kind, target, user_id) DO UPDATE SET after_id = excluded.after_id`,
    )
      .bind(kind, key, userId, after, now)
      .run();
  // Kept before anything is judged, and moved on after each page: work cut short by a failure is
  // carried on by the cron from the last page done. Judging an event twice changes nothing.
  await save(from);
  let after = from;
  let judged = 0;
  let scored = 0;
  let done = false;
  while (!done && judged < budget) {
    const size = Math.min(PAGE, budget - judged);
    const { results } = await query.bind(target, windowStart(now), after, size).all<EventRow>();
    scored += await judgeAgain(results);
    judged += results.length;
    if (results.length) after = results[results.length - 1]!.id;
    done = results.length < size;
    if (!done) await save(after);
  }
  // Done, unless a download asked for this claim again meanwhile (queueClaim): the cron carries on then.
  if (done) await env.DB.prepare("DELETE FROM fame_pending WHERE kind = ? AND target = ? AND user_id = ? AND created_at <= ?").bind(kind, key, userId, now).run();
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
  await env.DB.prepare("INSERT INTO fame_devices (device_id, user_id, linked_at) VALUES (?, ?, ?) ON CONFLICT (device_id) DO UPDATE SET user_id = excluded.user_id, linked_at = excluded.linked_at")
    .bind(deviceId, user.id, Date.now())
    .run();
  return (await judgeWork(env, { kind: "device", deviceId, userId: user.id }, 0, JUDGE_BUDGET, (who, repo) => authorFor(who.id === user.id ? user : who, repo))).scored;
}

/** Carry on with judging again that requests left, up to CRON_JUDGE_BUDGET events, oldest first. */
async function judgePending(env: Env, authorFor: AuthorCheck): Promise<number> {
  const { results } = await env.DB.prepare("SELECT kind, target, user_id, after_id FROM fame_pending WHERE kind IN ('gizlet', 'device') ORDER BY created_at LIMIT 20").all<{ kind: string; target: string; user_id: string; after_id: number }>();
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
  const linked = await env.DB.prepare("SELECT user_id FROM fame_devices WHERE device_id = ?").bind(deviceId).first<{ user_id: string }>();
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
const WORKS_OF = "((fame_records.repo LIKE 'github.com/%' AND fame_records.owner = ?3) OR fame_records.repo IN (SELECT repo FROM hosted_gizlets WHERE owner_user_id = ?2))";

/** An account's season while it runs, from the records: by its user id, and its gizlets (WORKS_OF). */
async function liveStats(env: Env, season: number, userId: string, login: string | null): Promise<Omit<SeasonStats, "tier">> {
  const owner = login?.toLowerCase() ?? "";
  const [own, crafted, counts] = await env.DB.batch<{ day: string; p: number; collected: number; downloads: number; likes: number }>([
    env.DB.prepare("SELECT day, sum(user_points) AS p FROM fame_records WHERE season = ? AND user_id = ? GROUP BY day").bind(season, userId),
    env.DB.prepare(`SELECT day, sum(gizlet_points) AS p FROM fame_records WHERE season = ?1 AND ${WORKS_OF} AND ${STILL_SHOWN} GROUP BY day`).bind(season, userId, owner),
    env.DB.prepare(
      `SELECT (SELECT count(*) FROM fame_records WHERE season = ?1 AND user_id = ?2 AND kind = 'download') AS collected,
              (SELECT count(*) FROM fame_records WHERE season = ?1 AND ${WORKS_OF} AND kind = 'download' AND ${STILL_SHOWN}) AS downloads,
              (SELECT count(*) FROM fame_records WHERE season = ?1 AND ${WORKS_OF} AND kind = 'like' AND ${STILL_SHOWN}) AS likes`,
    ).bind(season, userId, owner),
  ]);
  const stats = zero();
  for (const r of own!.results) {
    stats.daily[r.day] = (stats.daily[r.day] ?? 0) + r.p;
    stats.own += r.p;
  }
  for (const r of crafted!.results) {
    stats.daily[r.day] = (stats.daily[r.day] ?? 0) + r.p;
    stats.crafted += r.p;
  }
  const c = counts!.results[0]!;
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
  daily: string;
  collected: number;
  crafted_downloads: number;
  crafted_likes: number;
}

/** An account's Fame in a season: from its settled totals, or from the records while it runs. */
export async function seasonStats(env: Env, season: SeasonRow, userId: string, login: string | null): Promise<SeasonStats> {
  if (season.settled_at !== null) {
    const row = await env.DB.prepare("SELECT * FROM fame_season_users WHERE season = ? AND user_id = ?").bind(season.number, userId).first<SeasonUserRow>();
    if (!row) return { ...zero(), tier: 0 };
    return { fame: row.fame, own: row.own, crafted: row.crafted, daily: JSON.parse(row.daily) as Record<string, number>, collected: row.collected, crafted_downloads: row.crafted_downloads, crafted_likes: row.crafted_likes, tier: row.tier };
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
const SHOWN_SG = "EXISTS (SELECT 1 FROM gizlets shown WHERE shown.repo = sg.repo AND shown.visibility NOT IN ('unpublished', 'blocked') AND shown.kind != 'runtime')";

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
  const seasons = await listSeasons(env);
  const current = seasonAt(seasons, Date.now());
  const live = scope === "season" ? [current.number] : seasons.filter((s) => s.settled_at === null).map((s) => s.number);
  const seasonsJson = JSON.stringify(live);
  const queries: [FameCandidateSource, D1PreparedStatement][] = [];
  if (offsets.own !== undefined) {
    queries.push([
      "own",
      scope === "season"
        ? env.DB.prepare(
            `SELECT user_id AS k, sum(user_points) AS p FROM fame_records WHERE season IN (SELECT value FROM json_each(?1)) AND user_id IS NOT NULL
              GROUP BY user_id HAVING p > 0 ORDER BY p DESC, k ASC LIMIT ?2 OFFSET ?3`,
          ).bind(seasonsJson, limit, offsets.own)
        : env.DB.prepare(
            `SELECT k, sum(p) AS p FROM (
               SELECT user_id AS k, sum(user_points) AS p FROM fame_records WHERE season IN (SELECT value FROM json_each(?1)) AND user_id IS NOT NULL GROUP BY user_id
               UNION ALL
               SELECT user_id AS k, sum(own) AS p FROM fame_season_users GROUP BY user_id
             ) GROUP BY k HAVING sum(p) > 0 ORDER BY p DESC, k ASC LIMIT ?2 OFFSET ?3`,
          ).bind(seasonsJson, limit, offsets.own),
    ]);
  }
  if (offsets.hosted !== undefined) {
    queries.push([
      "hosted",
      scope === "season"
        ? env.DB.prepare(
            `SELECT h.owner_user_id AS k, sum(fame_records.gizlet_points) AS p FROM fame_records JOIN hosted_gizlets h ON h.repo = fame_records.repo
              WHERE fame_records.season IN (SELECT value FROM json_each(?1)) AND ${STILL_SHOWN}
              GROUP BY h.owner_user_id HAVING p > 0 ORDER BY p DESC, k ASC LIMIT ?2 OFFSET ?3`,
          ).bind(seasonsJson, limit, offsets.hosted)
        : env.DB.prepare(
            `SELECT k, sum(p) AS p FROM (
               SELECT h.owner_user_id AS k, sum(fame_records.gizlet_points) AS p FROM fame_records JOIN hosted_gizlets h ON h.repo = fame_records.repo
                WHERE fame_records.season IN (SELECT value FROM json_each(?1)) AND ${STILL_SHOWN} GROUP BY h.owner_user_id
               UNION ALL
               SELECT h.owner_user_id AS k, sum(sg.fame) AS p FROM fame_season_gizlets sg JOIN seasons s ON s.number = sg.season JOIN hosted_gizlets h ON h.repo = sg.repo
                WHERE s.settled_at IS NOT NULL AND ${SHOWN_SG} GROUP BY h.owner_user_id
             ) GROUP BY k HAVING sum(p) > 0 ORDER BY p DESC, k ASC LIMIT ?2 OFFSET ?3`,
          ).bind(seasonsJson, limit, offsets.hosted),
    ]);
  }
  if (offsets.github !== undefined) {
    queries.push([
      "github",
      scope === "season"
        ? env.DB.prepare(
            `SELECT owner AS k, sum(gizlet_points) AS p FROM fame_records WHERE season IN (SELECT value FROM json_each(?1)) AND repo LIKE 'github.com/%' AND ${STILL_SHOWN}
              GROUP BY owner HAVING p > 0 ORDER BY p DESC, k ASC LIMIT ?2 OFFSET ?3`,
          ).bind(seasonsJson, limit, offsets.github)
        : env.DB.prepare(
            `SELECT k, sum(p) AS p FROM (
               SELECT owner AS k, sum(gizlet_points) AS p FROM fame_records
                WHERE season IN (SELECT value FROM json_each(?1)) AND repo LIKE 'github.com/%' AND ${STILL_SHOWN} GROUP BY owner
               UNION ALL
               SELECT sg.owner AS k, sum(sg.fame) AS p FROM fame_season_gizlets sg JOIN seasons s ON s.number = sg.season
                WHERE s.settled_at IS NOT NULL AND sg.repo LIKE 'github.com/%' AND ${SHOWN_SG} GROUP BY sg.owner
             ) GROUP BY k HAVING sum(p) > 0 ORDER BY p DESC, k ASC LIMIT ?2 OFFSET ?3`,
          ).bind(seasonsJson, limit, offsets.github),
    ]);
  }
  const pages: Partial<Record<FameCandidateSource, FameCandidateRow[]>> = {};
  if (!queries.length) return { current, pages };
  const results = await env.DB.batch<FameCandidateRow>(queries.map(([, s]) => s));
  queries.forEach(([source], i) => {
    const rows = results[i]!.results;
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
  const seasons = await listSeasons(env);
  const current = seasonAt(seasons, Date.now());
  const live = scope === "season" ? [current.number] : seasons.filter((s) => s.settled_at === null).map((s) => s.number);
  const usersJson = JSON.stringify([...byAccount.keys()]);
  const seasonsJson = JSON.stringify(live);
  const loginsJson = JSON.stringify([...byLogin.keys()]);
  const parts: [Map<string, number>, D1PreparedStatement][] = [
    [byLogin, env.DB.prepare(
      `SELECT owner AS k, sum(gizlet_points) AS p FROM fame_records WHERE season IN (SELECT value FROM json_each(?1)) AND repo LIKE 'github.com/%'
         AND owner IN (SELECT value FROM json_each(?2)) AND ${STILL_SHOWN} GROUP BY owner`,
    ).bind(seasonsJson, loginsJson)],
    [byAccount, env.DB.prepare("SELECT user_id AS k, sum(user_points) AS p FROM fame_records WHERE season IN (SELECT value FROM json_each(?1)) AND user_id IN (SELECT value FROM json_each(?2)) GROUP BY user_id").bind(seasonsJson, usersJson)],
    [byAccount, env.DB.prepare(
      `SELECT h.owner_user_id AS k, sum(fame_records.gizlet_points) AS p FROM fame_records JOIN hosted_gizlets h ON h.repo = fame_records.repo
        WHERE fame_records.season IN (SELECT value FROM json_each(?1)) AND h.owner_user_id IN (SELECT value FROM json_each(?2)) AND ${STILL_SHOWN}
        GROUP BY h.owner_user_id`,
    ).bind(seasonsJson, usersJson)],
  ];
  if (scope === "total") {
    parts.push(
      [byLogin, env.DB.prepare(
        `SELECT sg.owner AS k, sum(sg.fame) AS p FROM fame_season_gizlets sg JOIN seasons s ON s.number = sg.season
          WHERE s.settled_at IS NOT NULL AND sg.repo LIKE 'github.com/%' AND sg.owner IN (SELECT value FROM json_each(?1)) AND ${SHOWN_SG}
          GROUP BY sg.owner`,
      ).bind(loginsJson)],
      [byAccount, env.DB.prepare("SELECT user_id AS k, sum(own) AS p FROM fame_season_users WHERE user_id IN (SELECT value FROM json_each(?1)) GROUP BY user_id").bind(usersJson)],
      [byAccount, env.DB.prepare(
        `SELECT h.owner_user_id AS k, sum(sg.fame) AS p FROM fame_season_gizlets sg JOIN seasons s ON s.number = sg.season JOIN hosted_gizlets h ON h.repo = sg.repo
          WHERE s.settled_at IS NOT NULL AND h.owner_user_id IN (SELECT value FROM json_each(?1)) AND ${SHOWN_SG}
          GROUP BY h.owner_user_id`,
      ).bind(usersJson)],
    );
  }
  const results = await env.DB.batch<{ k: string; p: number }>(parts.map(([, statement]) => statement));
  results.forEach((res, i) => {
    const into = parts[i]![0];
    for (const row of res.results) if (into.has(row.k)) into.set(row.k, into.get(row.k)! + row.p);
  });
  return { byLogin, byAccount };
}

// --- Seasons: settling, purging, the log's retention, and season 0's start ---------------------------

interface SettleRow {
  user_id: string;
  /** The account that hosts the gizlet; null for one in a GitHub repository. */
  hosted_by: string | null;
  owner: string;
  repo: string;
  day: string;
  p: number;
  dl: number;
  lk: number;
  cm: number;
  rt: number;
}

/** Write a settled season's totals for every account and gizlet with points in it. */
async function settleSeason(env: Env, pool: Pool, season: SeasonRow): Promise<void> {
  const thresholds = parseThresholds(season.tiers);
  const [users, owners, gizlets] = await env.DB.batch<SettleRow>([
    env.DB.prepare("SELECT user_id, day, sum(user_points) AS p, sum(kind = 'download') AS dl FROM fame_records WHERE season = ? AND user_id IS NOT NULL GROUP BY user_id, day").bind(season.number),
    env.DB.prepare(
      `SELECT h.owner_user_id AS hosted_by, fame_records.owner, day, sum(gizlet_points) AS p, sum(kind = 'download') AS dl, sum(kind = 'like') AS lk
         FROM fame_records LEFT JOIN hosted_gizlets h ON h.repo = fame_records.repo
        WHERE season = ? AND ${STILL_SHOWN} GROUP BY h.owner_user_id, fame_records.owner, day`,
    ).bind(season.number),
    env.DB.prepare(
      `SELECT repo, owner, day, sum(gizlet_points) AS p, sum(kind = 'download') AS dl, sum(kind = 'like') AS lk, sum(kind = 'comment') AS cm, sum(kind = 'rate') AS rt
         FROM fame_records WHERE season = ? GROUP BY repo, owner, day`,
    ).bind(season.number),
  ]);
  const people = new Map<string, Omit<SeasonStats, "tier"> & { login: string | null }>();
  const person = (id: string) => {
    let p = people.get(id);
    if (!p) people.set(id, (p = { ...zero(), login: null }));
    return p;
  };
  for (const r of users!.results) {
    const p = person(r.user_id);
    p.own += r.p;
    p.fame += r.p;
    p.collected += r.dl;
    p.daily[r.day] = (p.daily[r.day] ?? 0) + r.p;
  }
  // A gizlet in a GitHub repository is its owner login's account's; a hosted one, the account hosting
  // it, while that account exists: a deleted account's hosted gizlets stay, its totals do not come back.
  const [accounts, hosts] = await Promise.all([
    accountsByLogin(pool, [...new Set(owners!.results.flatMap((r) => (r.hosted_by ? [] : [r.owner])))]),
    existingAccounts(pool, [...new Set(owners!.results.flatMap((r) => (r.hosted_by ? [r.hosted_by] : [])))]),
  ]);
  for (const r of owners!.results) {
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
  for (const r of gizlets!.results) {
    let w = works.get(r.repo);
    if (!w) works.set(r.repo, (w = { owner: r.owner, fame: 0, downloads: 0, likes: 0, comments: 0, ratings: 0, daily: {} }));
    w.fame += r.p;
    w.downloads += r.dl;
    w.likes += r.lk;
    w.comments += r.cm;
    w.ratings += r.rt;
    w.daily[r.day] = (w.daily[r.day] ?? 0) + r.p;
  }
  // The totals, the flames moving from the records to them, and the season marked settled: one batch.
  await env.DB.batch([
    ...insertRows(
      env,
      "INSERT OR REPLACE INTO fame_season_users (season, user_id, github_login, fame, own, crafted, tier, daily, collected, crafted_downloads, crafted_likes)",
      [...people].map(([id, p]) => [season.number, id, p.login, p.fame, p.own, p.crafted, tierIndex(p.fame, thresholds), JSON.stringify(p.daily), p.collected, p.crafted_downloads, p.crafted_likes]),
    ),
    ...insertRows(
      env,
      "INSERT OR REPLACE INTO fame_season_gizlets (season, repo, owner, fame, downloads, likes, comments, ratings, daily)",
      [...works].map(([repo, w]) => [season.number, repo, w.owner, w.fame, w.downloads, w.likes, w.comments, w.ratings, JSON.stringify(w.daily)]),
    ),
    env.DB.prepare("UPDATE seasons SET settled_at = ? WHERE number = ? AND settled_at IS NULL").bind(Date.now(), season.number),
    env.DB.prepare(`UPDATE gizlets SET flame = ${FLAME} WHERE repo IN (SELECT DISTINCT repo FROM fame_records WHERE season = ?)`).bind(season.number),
  ]);
}

interface BackfillRow {
  repo: string;
  owner: string;
  user_id?: string;
  at: number;
}

/**
 * Season 0's start: the likes, top-level comments, ratings, listings and awesome marks that were
 * there before seasons, scored as the rules score them now, on listed gizlets, never for their
 * developers (by their linked GitHub login, and comments by their developer mark). Downloads from
 * before have nobody to credit; they stay in the flames only (`fame_base`).
 */
/** Accounts asked whether they develop a gizlet in one run of season 0's start: a few queries each. */
const BACKFILL_AUTHOR_CHECKS = 40;

export async function backfillSeasonZero(env: Env, pool: Pool | null, authorFor: AuthorCheck | null = null): Promise<boolean> {
  const s0 = await env.DB.prepare("SELECT * FROM seasons WHERE number = 0").first<SeasonRow>();
  // Accounts are in Postgres: without it, wait for a run that has it.
  if (!s0 || s0.backfilled_at !== null || !pool) return false;
  const listed = "g.visibility = 'listed' AND g.publish != 0";
  // What came after season 0 began is in the log, judged as it happened.
  const before = s0.started_at;
  const [list, awesome, likes, comments, ratings] = await env.DB.batch<BackfillRow>([
    env.DB.prepare(`SELECT g.repo, g.owner, g.updated_at AS at FROM gizlets g WHERE ${listed}`),
    env.DB.prepare(`SELECT g.repo, g.owner, m.created_at AS at FROM marks m JOIN gizlets g ON g.repo = m.repo WHERE m.mark = 'awesome' AND m.created_at < ? AND ${listed}`).bind(before),
    env.DB.prepare(`SELECT g.repo, g.owner, l.user_id, l.created_at AS at FROM likes l JOIN gizlets g ON g.repo = l.repo WHERE l.created_at < ? AND ${listed}`).bind(before),
    env.DB.prepare(
      `SELECT g.repo, g.owner, c.user_id, min(c.created_at) AS at FROM comments c JOIN gizlets g ON g.repo = c.repo
        WHERE ${listed} AND c.created_at < ? AND c.parent_id IS NULL AND c.deleted_at IS NULL AND c.developer = 0 GROUP BY g.repo, g.owner, c.user_id`,
    ).bind(before),
    env.DB.prepare(`SELECT g.repo, g.owner, r.user_id, r.created_at AS at FROM ratings r JOIN gizlets g ON g.repo = r.repo WHERE r.created_at < ? AND ${listed}`).bind(before),
  ]);
  const userIds = [...new Set([...likes!.results, ...comments!.results, ...ratings!.results].map((r) => r.user_id!))];
  const logins = new Map<string, string>();
  for (let i = 0; i < userIds.length; i += 500) {
    const { rows } = await pool.query<{ id: string; login: string | null }>(`SELECT id, lower("githubLogin") AS login FROM "user" WHERE id = ANY($1::text[])`, [userIds.slice(i, i + 500)]);
    for (const r of rows) if (r.login) logins.set(r.id, r.login);
  }
  // Who develops a gizlet scores nothing on it, as live: its owner by the linked login, and its
  // repository's admins and maintainers as GitHub answers (authorFor), asked a few each run and kept
  // in fame_pending ('author') until the start is done, so a run cut short carries on.
  const pair = (repo: string, userId: string) => `${repo}\n${userId}`;
  const suspects = new Map<string, { repo: string; userId: string; login: string }>();
  for (const r of [...likes!.results, ...comments!.results, ...ratings!.results]) {
    const login = r.user_id ? logins.get(r.user_id) : undefined;
    if (login && login !== r.owner.toLowerCase()) suspects.set(pair(r.repo, r.user_id!), { repo: r.repo, userId: r.user_id!, login });
  }
  const { results: asked } = await env.DB.prepare("SELECT target, user_id, after_id FROM fame_pending WHERE kind = 'author'").all<{ target: string; user_id: string; after_id: number }>();
  const developers = new Set(asked.filter((a) => a.after_id === 1).map((a) => pair(a.target, a.user_id)));
  const answered = new Set(asked.map((a) => pair(a.target, a.user_id)));
  const unasked = [...suspects].filter(([key]) => !answered.has(key));
  if (unasked.length) {
    if (!authorFor) return false;
    for (const [key, s] of unasked.slice(0, BACKFILL_AUTHOR_CHECKS)) {
      const developer = await authorFor({ id: s.userId, githubLogin: s.login }, s.repo);
      await env.DB.prepare(
        `INSERT INTO fame_pending (kind, target, user_id, after_id, created_at) VALUES ('author', ?, ?, ?, ?)
         ON CONFLICT (kind, target, user_id) DO UPDATE SET after_id = excluded.after_id`,
      )
        .bind(s.repo, s.userId, developer ? 1 : 0, Date.now())
        .run();
      if (developer) developers.add(key);
    }
    if (unasked.length > BACKFILL_AUTHOR_CHECKS) return false;
  }
  const now = Date.now();
  const rows: unknown[][] = [];
  const add = (kind: ScoredKind, found: BackfillRow[]) => {
    for (const r of found) {
      if (r.user_id && (logins.get(r.user_id) === r.owner.toLowerCase() || developers.has(pair(r.repo, r.user_id)))) continue;
      rows.push(recordValues(s0, kind, r, r.user_id ?? null, null, dayOf(Math.min(r.at, now)), now));
    }
  };
  add("list", list!.results);
  add("awesome", awesome!.results);
  add("like", likes!.results);
  add("comment", comments!.results);
  add("rate", ratings!.results);
  // A few hundred records a statement, and all of it in one batch: done whole, or tried again whole.
  await env.DB.batch([
    ...insertRows(env, "INSERT INTO fame_records (key, season, kind, repo, owner, user_id, user_points, gizlet_points, event_id, day, created_at)", rows, "ON CONFLICT (key) DO NOTHING"),
    env.DB.prepare(`UPDATE gizlets SET flame = ${FLAME}`),
    env.DB.prepare("UPDATE seasons SET backfilled_at = ? WHERE number = 0").bind(now),
    env.DB.prepare("DELETE FROM fame_pending WHERE kind = 'author'"),
  ]);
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
  return await env.DB.prepare("SELECT 1 FROM fame_pending WHERE kind IN ('gizlet', 'device') LIMIT 1").first() ? "judge" : null;
}

/**
 * The cron's part (every 10 minutes): start season 0, carry on judging again what requests left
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
  // Accounts are in Postgres: settling needs it to credit gizlets' points to their developers.
  for (const s of pool ? seasons : []) {
    if (readyToSettle(s, now, backfilled)) {
      await settleSeason(env, pool!, s);
      settled.push(s.number);
    }
  }
  const purged: number[] = [];
  for (const s of settled.length ? await listSeasons(env) : seasons) {
    if (s.settled_at !== null && s.purged_at === null && s.settled_at <= now - GRACE_DAYS * DAY_MS) {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM fame_records WHERE season = ? AND kind NOT IN ('list', 'awesome')").bind(s.number),
        env.DB.prepare("UPDATE seasons SET purged_at = ? WHERE number = ?").bind(now, s.number),
      ]);
      purged.push(s.number);
    }
  }
  const [forgot] = await env.DB.batch([
    env.DB.prepare("DELETE FROM fame_events WHERE created_at <= ?").bind(windowStart(now)),
    env.DB.prepare("DELETE FROM fame_verdicts WHERE NOT EXISTS (SELECT 1 FROM fame_events e WHERE e.id = fame_verdicts.event_id)"),
    env.DB.prepare("DELETE FROM fame_authors WHERE checked_at <= ?").bind(now - 7 * DAY_MS),
    env.DB.prepare("UPDATE fame_cards SET rendering_at = NULL WHERE rendering_at <= ?").bind(now - 5 * 60 * 1000),
  ]);
  return { backfilled, judged, settled, purged, forgot: forgot?.meta.changes ?? 0 };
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
  await env.DB.batch([
    env.DB.prepare("INSERT INTO seasons (number, started_at, tiers) VALUES (?1, ?2, ?3) ON CONFLICT (number) DO UPDATE SET started_at = excluded.started_at, tiers = excluded.tiers").bind(number, startsAt, json),
    env.DB.prepare("UPDATE seasons SET ends_at = ? WHERE number = ?").bind(startsAt, number - 1),
  ]);
  return "ok";
}

// --- Deleted accounts (src/account-deletion.ts) ------------------------------------------------

/**
 * Forget a deleted account in Fame: its name, picture and handles in the log, its own points and
 * season totals, its handhelds, and its cards' PNGs. What its likes, comments and downloads earned
 * gizlets stays theirs, so flames and developers' Fame do not change.
 */
export async function forgetFameAccount(env: Pick<Env, "DB" | "BUCKET">, userId: string): Promise<void> {
  const { results: pictures } = await env.DB.prepare("SELECT DISTINCT object FROM fame_avatars WHERE user_id = ? AND object IS NOT NULL").bind(userId).all<{ object: string }>();
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE fame_events SET user_id = NULL, device_id = NULL, user_name = NULL, user_image = NULL, user_github = NULL, user_handle = NULL
        WHERE user_id = ?1`,
    ).bind(userId),
    // Its handhelds' downloads before they signed in, unless another account was credited with them: a
    // handheld another account used keeps that account's own events as they were.
    env.DB.prepare(
      `UPDATE fame_events SET device_id = NULL
        WHERE user_id IS NULL AND device_id IN (SELECT device_id FROM fame_devices WHERE user_id = ?1)
          AND NOT EXISTS (SELECT 1 FROM fame_verdicts v WHERE v.event_id = fame_events.id AND v.user_id IS NOT NULL AND v.user_id <> ?1)`,
    ).bind(userId),
    // Downloads it was credited with leave their handheld first, so nobody claims them again.
    env.DB.prepare("UPDATE fame_events SET device_id = NULL WHERE id IN (SELECT event_id FROM fame_verdicts WHERE user_id = ?)").bind(userId),
    env.DB.prepare("UPDATE fame_verdicts SET user_id = NULL WHERE user_id = ?").bind(userId),
    env.DB.prepare("UPDATE fame_records SET user_id = NULL, user_points = 0 WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM fame_season_users WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM fame_devices WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM fame_pending WHERE kind = 'device' AND user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM fame_authors WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM fame_cards WHERE user_id = ?").bind(userId),
    env.DB.prepare("DELETE FROM fame_avatars WHERE user_id = ?").bind(userId),
  ]);
  for (;;) {
    const list = await env.BUCKET.list({ prefix: `cards/${userId}/` });
    if (!list.objects.length) break;
    await env.BUCKET.delete(list.objects.map((o) => o.key));
    if (!list.truncated) break;
  }
  // A copy is named by its bytes, so another account with the same picture may share it.
  const { results: shared } = await env.DB.prepare("SELECT DISTINCT object FROM fame_avatars WHERE object IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(pictures.map((p) => p.object)))
    .all<{ object: string }>();
  const gone = pictures.map((p) => p.object).filter((o) => !shared.some((s) => s.object === o));
  if (gone.length) await env.BUCKET.delete(gone);
}

// --- History ----------------------------------------------------------------------------------

interface HistoryRow {
  id: number;
  created_at: number;
  device_id: string | null;
  repo: string;
  action: FameAction;
  detail: string;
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
  const since = windowStart();
  const [downloads, events] = await env.DB.batch<HistoryRow & { day: string; n: number }>([
    env.DB.prepare("SELECT strftime('%Y-%m-%d', created_at / 1000, 'unixepoch') AS day, count(*) AS n FROM fame_events WHERE repo = ? AND action = 'download' AND created_at > ? GROUP BY day").bind(repo, since),
    env.DB.prepare(
      `SELECT e.id, e.created_at, e.action, e.detail, e.user_name, e.user_image, e.user_github, e.user_handle, r.gizlet_points
         FROM fame_events e LEFT JOIN fame_records r ON r.event_id = e.id
        WHERE e.repo = ? AND e.created_at > ? AND e.action IN (SELECT value FROM json_each(?)) ORDER BY e.id DESC LIMIT 200`,
    ).bind(repo, since, JSON.stringify(PUBLIC_ACTIONS)),
  ]);
  type Entry = { at: string; action: string; user: { name: string | null; image: string | null; github_login: string | null; handle: string | null } | null; points: number };
  const days = new Map<string, { day: string; downloads: number; events: Entry[] }>();
  const dayEntry = (day: string) => {
    let d = days.get(day);
    if (!d) days.set(day, (d = { day, downloads: 0, events: [] }));
    return d;
  };
  for (const r of downloads!.results) dayEntry(r.day).downloads = r.n;
  for (const r of events!.results) {
    if (r.action === "comment" && parseDetail(r.detail).parent_id != null) continue;
    const staff = STAFF_ACTIONS.includes(r.action);
    dayEntry(dayOf(r.created_at)).events.push({
      at: new Date(r.created_at).toISOString(),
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
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.created_at, e.device_id, e.repo, e.action, e.detail, coalesce(v.outcome, e.outcome) AS outcome, r.user_points, r.gizlet_points, g.name
       FROM fame_events e
       LEFT JOIN fame_verdicts v ON v.event_id = e.id
       LEFT JOIN fame_records r ON r.event_id = e.id
       LEFT JOIN gizlets g ON g.repo = e.repo
      WHERE e.created_at > ?2 AND (?3 IS NULL OR e.id < ?3)
        AND (e.user_id = ?1 OR (e.user_id IS NULL AND (v.user_id = ?1 OR (v.user_id IS NULL AND e.device_id IN (SELECT device_id FROM fame_devices WHERE user_id = ?1)))))
      ORDER BY e.id DESC LIMIT ?4`,
  )
    .bind(userId, windowStart(), before, limit + 1)
    .all<HistoryRow>();
  const page = results.slice(0, limit);
  return {
    events: page.map((r) => {
      const detail = parseDetail(r.detail);
      return {
        id: r.id,
        at: new Date(r.created_at).toISOString(),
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
  const { results } = await env.DB.prepare(
    `SELECT e.id, e.created_at, e.repo, e.action, e.detail, g.name, r.user_points, r.gizlet_points
       FROM fame_events e
       LEFT JOIN fame_records r ON r.event_id = e.id
       JOIN gizlets g ON g.repo = e.repo
      WHERE e.created_at > ?1 AND ${ON_PAGES("g")}
        AND ((e.user_id = ?2 AND e.action IN ('like', 'comment', 'rate'))
          OR (e.action IN ('list', 'awesome') AND ((?3 IS NOT NULL AND lower(g.owner) = ?3 AND g.repo LIKE 'github.com/%')
            OR g.repo IN (SELECT repo FROM hosted_gizlets WHERE owner_user_id = ?2))))
      ORDER BY e.id DESC LIMIT ?4`,
  )
    .bind(windowStart(), userId, login?.toLowerCase() ?? null, limit * 2)
    .all<HistoryRow>();
  return results
    .filter((r) => !(r.action === "comment" && parseDetail(r.detail).parent_id != null))
    .slice(0, limit)
    .map((r) => ({ at: new Date(r.created_at).toISOString(), action: r.action, repo: r.repo, name: r.name, points: STAFF_ACTIONS.includes(r.action) ? r.gizlet_points ?? 0 : r.user_points ?? 0 }));
}
