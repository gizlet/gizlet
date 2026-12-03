/**
 * The rules of Fame, without any storage, so they are tested on their own (tests/unit/fame-rules.test.ts).
 *
 * Each action on a gizlet is judged once, when it happens: it earns points only when the gizlet is
 * listed, the action is by an account (a handheld's download counts once the handheld signs in) and
 * that account does not develop the gizlet. Points go to whoever did it and to the gizlet, whose
 * points are its developer's. A key decides what counts once: per season, account, gizlet and kind
 * for what people do; per gizlet for its first listing and its awesome mark. Taking a like back or
 * deleting a comment takes nothing away, and changing FAME_POINTS changes only what is scored after.
 */

/** What the log records. */
export const FAME_ACTIONS = ["download", "like", "unlike", "comment", "uncomment", "rate", "rerate", "list", "unlist", "awesome", "unawesome"] as const;
export type FameAction = (typeof FAME_ACTIONS)[number];

/** The actions that earn points. */
export type ScoredKind = "download" | "like" | "comment" | "rate" | "list" | "awesome";
export const SCORED_KINDS: readonly ScoredKind[] = ["download", "like", "comment", "rate", "list", "awesome"];

/** Points to whoever does it, and to the gizlet (its developer). */
export const FAME_POINTS: Record<ScoredKind, { user: number; gizlet: number }> = {
  download: { user: 1, gizlet: 1 },
  like: { user: 1, gizlet: 5 },
  comment: { user: 2, gizlet: 10 },
  rate: { user: 1, gizlet: 0 },
  list: { user: 0, gizlet: 50 },
  awesome: { user: 0, gizlet: 100 },
};

/** Kinds a gizlet earns once ever, whoever does them. */
export const ONCE_PER_GIZLET: readonly ScoredKind[] = ["list", "awesome"];

/**
 * How an event was judged. `scored` earned points; `repeat` would have, but its key already had
 * them; `not_listed`, `author` and `unclaimed` (a handheld that has not signed in) earn nothing yet
 * and are judged again when the gizlet is listed or the handheld signs in; `reply` and `no_points`
 * never earn anything; `withdrawn` is a like, comment or rating taken back before it was judged again.
 */
export type Outcome = "scored" | "repeat" | "not_listed" | "author" | "unclaimed" | "reply" | "no_points" | "withdrawn";
export const OUTCOMES: readonly Outcome[] = ["scored", "repeat", "not_listed", "author", "unclaimed", "reply", "no_points", "withdrawn"];

/** Outcomes a later listing or sign-in can change. */
export const PENDING_OUTCOMES: readonly Outcome[] = ["not_listed", "unclaimed"];

export interface Judgement {
  outcome: Outcome;
  /** What it earns, when it may: the key then decides between `scored` and `repeat`. */
  kind?: ScoredKind;
}

export interface JudgeInput {
  action: FameAction;
  /** The gizlet is listed (and its developer has not opted out of the lists). */
  listed: boolean;
  /** The account it counts for; null for a handheld's download before it signs in. */
  userId: string | null;
  /** The account develops the gizlet; null when not known. */
  author: boolean | null;
  /** A comment that answers another. */
  reply?: boolean;
}

export function judge({ action, listed, userId, author, reply = false }: JudgeInput): Judgement {
  if (!(SCORED_KINDS as readonly string[]).includes(action)) return { outcome: "no_points" };
  const kind = action as ScoredKind;
  if (kind === "comment" && reply) return { outcome: "reply" };
  if (!listed) return { outcome: "not_listed" };
  if (ONCE_PER_GIZLET.includes(kind)) return { outcome: "scored", kind };
  if (!userId) return { outcome: "unclaimed" };
  if (author) return { outcome: "author" };
  return { outcome: "scored", kind };
}

export function recordKey(season: number, kind: ScoredKind, repo: string, userId: string | null): string {
  return ONCE_PER_GIZLET.includes(kind) ? `${repo}:${kind}` : `s${season}:${userId}:${repo}:${kind}`;
}

export const TIERS = [
  { key: "graphite", name: "GRAPHITE" },
  { key: "bronze", name: "BRONZE" },
  { key: "silver", name: "SILVER" },
  { key: "gold", name: "GOLD" },
  { key: "platinum", name: "PLATINUM" },
  { key: "blackgold", name: "BLACK GOLD" },
  { key: "prism", name: "PRISM" },
] as const;
export type TierKey = (typeof TIERS)[number]["key"];

/** The thresholds season 0 starts with; each season keeps its own (the `seasons` table). */
export const DEFAULT_THRESHOLDS = [0, 100, 300, 800, 2000, 5000, 10000];

/** A season's thresholds from its row: seven rising numbers from 0, or the defaults. */
export function parseThresholds(json: string | null | undefined): number[] {
  try {
    const v = JSON.parse(json ?? "") as unknown;
    if (Array.isArray(v) && v.length === TIERS.length && v.every((n, i) => Number.isSafeInteger(n) && (i === 0 ? n === 0 : n > (v[i - 1] as number)))) return v as number[];
  } catch {}
  return DEFAULT_THRESHOLDS;
}

/** The tier a Fame reaches: the highest threshold it meets. */
export function tierIndex(fame: number, thresholds: number[]): number {
  let index = 0;
  thresholds.forEach((minimum, i) => {
    if (fame >= minimum) index = i;
  });
  return index;
}

export const DAY_MS = 24 * 60 * 60 * 1000;
/** How long the log keeps events, and how far back a listing or a sign-in judges them again. */
export const LOG_DAYS = 30;
/** How long a settled season keeps its score records. */
export const GRACE_DAYS = 30;
/**
 * How long after a season ends its totals are settled: a request or cron run that scored in it just
 * before it ended has written its records by then (Workers stop requests and cron runs well before).
 */
export const SETTLE_AFTER_MS = 30 * 60 * 1000;
/** Days the ring of a season without an end shows: season 0's last 30 days. */
export const RING_DAYS = 30;

/** A UTC day, YYYY-MM-DD. */
export const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const dayStart = (ms: number) => Math.floor(ms / DAY_MS) * DAY_MS;

export interface SeasonSpan {
  number: number;
  started_at: number;
  ends_at: number | null;
}

/**
 * The days a season's ring shows, oldest first, and how many of them have passed. A season with an
 * end shows every day from its start to its end. Season 0, which counts what came before seasons and
 * has no set length, shows the last RING_DAYS days up to today (or its end); a later season without an
 * end yet shows its days so far, at least RING_DAYS.
 */
export function ringDays(season: SeasonSpan, now: number): { days: string[]; elapsed: number } {
  const first = dayStart(season.started_at);
  const ended = season.ends_at !== null && season.ends_at <= now;
  const last = dayStart(ended ? season.ends_at! - 1 : now);
  if (season.number === 0) {
    // Its points include the likes, comments and ratings from before seasons began, on their days.
    const from = last - (RING_DAYS - 1) * DAY_MS;
    return { days: Array.from({ length: RING_DAYS }, (_, i) => dayOf(from + i * DAY_MS)), elapsed: RING_DAYS };
  }
  const end = season.ends_at !== null ? dayStart(season.ends_at - 1) : Math.max(last, first + (RING_DAYS - 1) * DAY_MS);
  const total = Math.round((end - first) / DAY_MS) + 1;
  const days = Array.from({ length: total }, (_, i) => dayOf(first + i * DAY_MS));
  return { days, elapsed: Math.min(total, Math.round((last - first) / DAY_MS) + 1) };
}
