/** DMCA takedown metadata, counter-notice restoration, and repeat-infringer strike enforcement. */
import { isBlocked, type GizletRow, type Visibility } from "./db.ts";
import type { Env } from "./env";
import {
  fromMs,
  pgWrite,
  queryAll,
  queryOne,
  sqlBinder,
  toMs,
  toMsOrNull,
  withTransaction,
  type PgExecutor,
} from "./pg.ts";
import { isHostedKey } from "./repo.ts";
import { IndexError } from "./schema.ts";

export class RepeatInfringerError extends IndexError {
  constructor(message = "this owner is suspended under Gizlet's repeat-infringer policy") {
    super(message);
  }
}

export class RemovedReleaseError extends IndexError {
  readonly visibility: Visibility;
  constructor(visibility: Visibility, message: string) {
    super(message);
    this.visibility = visibility;
  }
}

export type IndexingGizletCheck = Pick<GizletRow, "repo" | "owner" | "repository_id" | "visibility" | "visibility_reason" | "takedown_kind">;

export const DMCA_EMAIL = "dmca@gizlet.io";
export const REPEAT_INFRINGER_THRESHOLD = 3;
export const TAKEDOWN_KINDS = ["dmca", "malware", "policy"] as const;
export type TakedownKind = (typeof TAKEDOWN_KINDS)[number];

export interface TakedownRow {
  id: number;
  repo: string;
  owner_key: string;
  kind: TakedownKind;
  visibility: string;
  claimant: string | null;
  reference: string | null;
  reason: string | null;
  actor: string | null;
  created_at: number;
  reversed_at: number | null;
  reversed_reason: string | null;
}

export interface StrikeRow {
  owner_key: string;
  strike_count: number;
  last_takedown_at: number;
  blocked_at: number | null;
}

export const ownerKeyForUser = (userId: string) => `user:${userId}`;
export const ownerKeyForGithub = (owner: string) => `github:${owner.toLowerCase()}`;

export async function ownerKeyForGizlet(env: Env, g: Pick<GizletRow, "repo" | "owner">): Promise<string> {
  if (isHostedKey(g.repo)) {
    const hosted = await queryOne<{ owner_user_id: string | null }>(
      pgWrite(env),
      "SELECT owner_user_id FROM hosted_gizlets WHERE repo = $1",
      [g.repo],
    );
    if (hosted?.owner_user_id) return ownerKeyForUser(hosted.owner_user_id);
    return `hosted:${g.owner.toLowerCase()}`;
  }
  return ownerKeyForGithub(g.owner);
}

async function lockOwner(exec: PgExecutor, ownerKey: string): Promise<void> {
  await exec.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`dmca:${ownerKey}`]);
}

async function syncStrikes(exec: PgExecutor, ownerKey: string, now: number): Promise<number> {
  const row = await queryOne<{ strike_count: number }>(
    exec,
    `INSERT INTO infringer_strikes (owner_key, strike_count, last_takedown_at, blocked_at)
     SELECT $1, COUNT(*)::integer, COALESCE(MAX(created_at), $2),
            CASE WHEN COUNT(*) >= $3 THEN $2 ELSE NULL END
       FROM takedowns
      WHERE owner_key = $1 AND kind = 'dmca' AND reversed_at IS NULL
     ON CONFLICT (owner_key) DO UPDATE SET
       strike_count = excluded.strike_count,
       last_takedown_at = CASE WHEN excluded.strike_count > 0 THEN excluded.last_takedown_at ELSE infringer_strikes.last_takedown_at END,
       blocked_at = CASE WHEN excluded.strike_count >= $3 THEN COALESCE(infringer_strikes.blocked_at, $2) ELSE NULL END
     RETURNING strike_count`,
    [ownerKey, fromMs(now), REPEAT_INFRINGER_THRESHOLD],
  );
  return Number(row?.strike_count ?? 0);
}

export interface TakedownInput {
  kind: TakedownKind;
  visibility: "unpublished" | "blocked";
  claimant: string | null;
  reference: string | null;
  reason: string | null;
  actor: string | null;
}

export async function recordTakedown(
  env: Env,
  g: Pick<GizletRow, "repo" | "owner">,
  input: TakedownInput,
): Promise<{ ownerKey: string; strikeCount: number; repeatInfringer: boolean; at: number }> {
  const now = Date.now();
  const ownerKey = await ownerKeyForGizlet(env, g);
  const strikeCount = await withTransaction(env, async (client) => {
    await lockOwner(client, ownerKey);
    await client.query(
      `INSERT INTO takedowns (repo, owner_key, kind, visibility, claimant, reference, reason, actor, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [g.repo, ownerKey, input.kind, input.visibility, input.claimant, input.reference, input.reason, input.actor, fromMs(now)],
    );
    await client.query(
      "UPDATE gizlets SET takedown_kind = $1, takedown_reference = $2, takedown_claimant = $3, takedown_at = $4 WHERE repo = $5",
      [input.kind, input.reference, input.claimant, fromMs(now), g.repo],
    );
    return syncStrikes(client, ownerKey, now);
  });
  return { ownerKey, strikeCount, repeatInfringer: strikeCount >= REPEAT_INFRINGER_THRESHOLD, at: now };
}

export async function clearTakedown(env: Env, g: Pick<GizletRow, "repo" | "owner">, reason: string | null): Promise<number> {
  const now = Date.now();
  const ownerKey = await ownerKeyForGizlet(env, g);
  return withTransaction(env, async (client) => {
    await lockOwner(client, ownerKey);
    await client.query(
      "UPDATE gizlets SET takedown_kind = NULL, takedown_reference = NULL, takedown_claimant = NULL, takedown_at = NULL WHERE repo = $1",
      [g.repo],
    );
    await client.query("UPDATE takedowns SET reversed_at = $1, reversed_reason = $2 WHERE repo = $3 AND reversed_at IS NULL", [
      fromMs(now),
      reason,
      g.repo,
    ]);
    return syncStrikes(client, ownerKey, now);
  });
}

export async function strikeStatus(env: Env, ownerKey: string): Promise<{ blocked: boolean; strikeCount: number; blockedAt: number | null }> {
  const row = await queryOne<{ strike_count: number; blocked_at: Date | null }>(
    pgWrite(env),
    "SELECT strike_count, blocked_at FROM infringer_strikes WHERE owner_key = $1",
    [ownerKey],
  );
  const strikeCount = Number(row?.strike_count ?? 0);
  const blockedAt = toMsOrNull(row?.blocked_at);
  return { blocked: Boolean(blockedAt) || strikeCount >= REPEAT_INFRINGER_THRESHOLD, strikeCount, blockedAt };
}

export async function assertIndexingAllowed(
  env: Env,
  ref: { repo: string; owner: string },
  opts: { existing?: IndexingGizletCheck | null; ownerUserId?: string; accountSuspendedMessage?: string } = {},
): Promise<{ existing: IndexingGizletCheck | null; ownerKey: string }> {
  const existing =
    opts.existing !== undefined
      ? opts.existing
      : await queryOne<IndexingGizletCheck>(
          pgWrite(env),
          "SELECT repo, owner, repository_id, visibility, visibility_reason, takedown_kind FROM gizlets WHERE repo = $1",
          [ref.repo],
        );
  if (existing && isBlocked(existing.visibility)) {
    throw new RemovedReleaseError(
      existing.visibility,
      `${ref.repo} is blocked: ${existing.visibility_reason ?? "removed by Gizlet"}`,
    );
  }
  const ownerKey = opts.ownerUserId
    ? ownerKeyForUser(opts.ownerUserId)
    : await ownerKeyForGizlet(env, { repo: ref.repo, owner: ref.owner || existing?.owner || "" });
  const strikes = await strikeStatus(env, ownerKey);
  if (strikes.blocked) {
    throw new RepeatInfringerError(opts.accountSuspendedMessage);
  }
  return { existing, ownerKey };
}

export async function listTakedowns(
  env: Env,
  { repo, ownerKey, activeOnly = false, limit = 50 }: { repo?: string; ownerKey?: string; activeOnly?: boolean; limit?: number } = {},
) {
  const where: string[] = [];
  const { params, bind } = sqlBinder();
  if (repo) where.push(`repo = ${bind(repo)}`);
  if (ownerKey) where.push(`owner_key = ${bind(ownerKey)}`);
  if (activeOnly) where.push("reversed_at IS NULL");
  const filter = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const db = pgWrite(env);
  const [rawTakedowns, rawStrikes] = await Promise.all([
    queryAll(db, `SELECT * FROM takedowns ${filter} ORDER BY created_at DESC, id DESC LIMIT ${bind(limit)}`, params),
    queryAll(db, "SELECT * FROM infringer_strikes WHERE strike_count > 0 ORDER BY strike_count DESC, last_takedown_at DESC LIMIT 50"),
  ]);
  const takedowns: TakedownRow[] = rawTakedowns.map((r) => ({
    ...(r as unknown as TakedownRow),
    id: Number(r.id),
    created_at: toMs(r.created_at as Date | string | number),
    reversed_at: toMsOrNull(r.reversed_at as Date | string | number | null),
  }));
  const strikes: StrikeRow[] = rawStrikes.map((r) => ({
    owner_key: String(r.owner_key),
    strike_count: Number(r.strike_count),
    last_takedown_at: toMs(r.last_takedown_at as Date | string | number),
    blocked_at: toMsOrNull(r.blocked_at as Date | string | number | null),
  }));
  return { takedowns, strikes };
}
