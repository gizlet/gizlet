/** DMCA takedown metadata, counter-notice restoration, and repeat-infringer strike enforcement. */
import type { GizletRow } from "./db";
import type { Env } from "./env";
import { isHostedKey } from "./repo.ts";

export const DMCA_EMAIL = "dmca@gizlet.io";
/** Number of active DMCA takedowns before an owner/account is suspended as a repeat infringer. */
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

/** Stable infringer-tracking key for a gizlet (`user:<id>` for hosted, `github:<owner>` for GitHub). */
export async function ownerKeyForGizlet(env: Env, g: Pick<GizletRow, "repo" | "owner">): Promise<string> {
  if (isHostedKey(g.repo)) {
    const hosted = await env.DB.prepare("SELECT owner_user_id FROM hosted_gizlets WHERE repo = ?").bind(g.repo).first<{ owner_user_id: string }>();
    if (hosted?.owner_user_id) return ownerKeyForUser(hosted.owner_user_id);
    return `hosted:${g.owner.toLowerCase()}`;
  }
  return ownerKeyForGithub(g.owner);
}

/** Recompute an owner's active DMCA takedown strike count and repeat-infringer suspension state. */
async function syncStrikes(env: Env, ownerKey: string, now: number): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT count(*) AS count FROM takedowns WHERE owner_key = ? AND kind = 'dmca' AND reversed_at IS NULL",
  )
    .bind(ownerKey)
    .first<{ count: number }>();
  const count = Number(row?.count ?? 0);
  await env.DB.prepare(
    `INSERT INTO infringer_strikes (owner_key, strike_count, last_takedown_at, blocked_at)
     VALUES (?1, ?2, ?3, CASE WHEN ?2 >= ?4 THEN ?3 ELSE NULL END)
     ON CONFLICT (owner_key) DO UPDATE SET
       strike_count = excluded.strike_count,
       last_takedown_at = CASE WHEN excluded.strike_count > 0 THEN excluded.last_takedown_at ELSE infringer_strikes.last_takedown_at END,
       blocked_at = CASE WHEN excluded.strike_count >= ?4 THEN coalesce(infringer_strikes.blocked_at, excluded.last_takedown_at) ELSE NULL END`,
  )
    .bind(ownerKey, count, now, REPEAT_INFRINGER_THRESHOLD)
    .run();
  return count;
}

export interface TakedownInput {
  kind: TakedownKind;
  visibility: "unpublished" | "blocked";
  claimant: string | null;
  reference: string | null;
  reason: string | null;
  actor: string | null;
}

/** Record takedown metadata on `gizlets` and `takedowns`, and update `infringer_strikes`. */
export async function recordTakedown(
  env: Env,
  g: Pick<GizletRow, "repo" | "owner">,
  input: TakedownInput,
): Promise<{ ownerKey: string; strikeCount: number; repeatInfringer: boolean; at: number }> {
  const now = Date.now();
  const ownerKey = await ownerKeyForGizlet(env, g);
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO takedowns (repo, owner_key, kind, visibility, claimant, reference, reason, actor, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(g.repo, ownerKey, input.kind, input.visibility, input.claimant, input.reference, input.reason, input.actor, now),
    env.DB.prepare(
      "UPDATE gizlets SET takedown_kind = ?, takedown_reference = ?, takedown_claimant = ?, takedown_at = ? WHERE repo = ?",
    ).bind(input.kind, input.reference, input.claimant, now, g.repo),
  ]);
  const strikeCount = await syncStrikes(env, ownerKey, now);
  return { ownerKey, strikeCount, repeatInfringer: strikeCount >= REPEAT_INFRINGER_THRESHOLD, at: now };
}

/** Mark any open takedowns on `repo` as reversed (e.g. valid counter-notice) and recompute strikes. */
export async function clearTakedown(env: Env, g: Pick<GizletRow, "repo" | "owner">, reason: string | null): Promise<number> {
  const now = Date.now();
  const ownerKey = await ownerKeyForGizlet(env, g);
  await env.DB.batch([
    env.DB.prepare("UPDATE gizlets SET takedown_kind = NULL, takedown_reference = NULL, takedown_claimant = NULL, takedown_at = NULL WHERE repo = ?")
      .bind(g.repo),
    env.DB.prepare("UPDATE takedowns SET reversed_at = ?, reversed_reason = ? WHERE repo = ? AND reversed_at IS NULL")
      .bind(now, reason, g.repo),
  ]);
  return syncStrikes(env, ownerKey, now);
}

/** Whether `ownerKey` has reached the repeat-infringer suspension threshold. */
export async function strikeStatus(env: Env, ownerKey: string): Promise<{ blocked: boolean; strikeCount: number; blockedAt: number | null }> {
  const row = await env.DB.prepare("SELECT strike_count, blocked_at FROM infringer_strikes WHERE owner_key = ?")
    .bind(ownerKey)
    .first<{ strike_count: number; blocked_at: number | null }>();
  const strikeCount = row?.strike_count ?? 0;
  return { blocked: Boolean(row?.blocked_at) || strikeCount >= REPEAT_INFRINGER_THRESHOLD, strikeCount, blockedAt: row?.blocked_at ?? null };
}

/** Recent takedowns and active repeat-infringer counts for admin reporting. */
export async function listTakedowns(
  env: Env,
  { repo, ownerKey, activeOnly = false, limit = 50 }: { repo?: string; ownerKey?: string; activeOnly?: boolean; limit?: number } = {},
) {
  const where: string[] = [];
  const binds: unknown[] = [];
  const bind = (v: unknown) => {
    binds.push(v);
    return `?${binds.length}`;
  };
  if (repo) where.push(`repo = ${bind(repo)}`);
  if (ownerKey) where.push(`owner_key = ${bind(ownerKey)}`);
  if (activeOnly) where.push("reversed_at IS NULL");
  const filter = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const { results } = await env.DB.prepare(`SELECT * FROM takedowns ${filter} ORDER BY created_at DESC, id DESC LIMIT ${bind(limit)}`)
    .bind(...binds)
    .all<TakedownRow>();
  const { results: strikes } = await env.DB.prepare(
    "SELECT * FROM infringer_strikes WHERE strike_count > 0 ORDER BY strike_count DESC, last_takedown_at DESC LIMIT 50",
  ).all<StrikeRow>();
  return { takedowns: results, strikes };
}
