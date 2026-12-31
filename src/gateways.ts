/**
 * Gizlet virtual LAN Gateways (github.com/gizlet/lan): persistent star-topology IPv4 (10.199.n.0/24)
 * network registry, mutual-consent user-level membership, single-active-host direct endpoint
 * discovery, and short-lived EdDSA admission tickets (`gizlet-gw+jwt`).
 *
 * Control plane only: gizlet.io never carries data-plane traffic and stores no device IDs or IP
 * leases. Tables `"lanGateway"` and `"lanGatewayMember"` are created in migration
 * `migrations/pg/0014_lan_gateways.sql`, and `"lanGatewayPeer"` (ephemeral member endpoints for
 * zero-relay UDP hole-punching) in `migrations/pg/0024_lan_gateway_peers.sql`.
 */
import type { Pool, PoolClient } from "pg";
import type { Env } from "./env";
import { ensureHandle, findHandle } from "./handles.ts";
import { routableAddress, signGatewayTicket, type GatewayClientKind } from "./lan.ts";

/**
 * Returned as `subnet_v4` by the endpoint upsert for compatibility only: released gizlet-lan builds
 * parse it as a required field. Each host picks its own subnet `10.199.n.0/24`; gizlet.io never
 * assigns subnets or addresses.
 */
export const SUBNET_V4 = "10.199.0.0/24";
export const MAX_GATEWAYS_PER_USER = 16;
export const DEFAULT_MAX_DEVICES = 32;
export const MIN_MAX_DEVICES = 2;
export const MAX_MAX_DEVICES = 253;
export const HOST_ONLINE_MS = 120_000;
export const PEER_ENDPOINT_TTL_MS = 120_000;
export const MAX_PEERS_PER_USER = 8;
export const MAX_GATEWAY_PEERS = 256;
export const MAX_DIRECT_ADDRS = 16;

export const ENDPOINT_ID = /^[0-9a-f]{64}$/;
export const GATEWAY_ID = /^gw_[a-z0-9]{12,40}$/;

const JOIN_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const JOIN_CODE_INPUT = /^[A-Za-z0-9-]{4,32}$/;
/** Every host's virtual subnet lies in `10.199.0.0/16`; such addresses are never direct paths. */
const VIRTUAL_V4_PREFIX = "10.199.";

export type GatewayMemberRole = "admin" | "member";
export type GatewayMemberStatus = "pending_admin" | "pending_user" | "active" | "kicked";

const MEMBER_STATUSES: readonly GatewayMemberStatus[] = ["pending_admin", "pending_user", "active", "kicked"];

/** A membership status as a request names it, or null when it names none. */
export function parseGatewayMemberStatus(value: unknown): GatewayMemberStatus | null {
  return typeof value === "string" && (MEMBER_STATUSES as readonly string[]).includes(value) ? (value as GatewayMemberStatus) : null;
}

export interface GatewaySummary {
  id: string;
  name: string;
  owner_user_id: string;
  owner_handle: string | null;
  owner_name: string;
  role: GatewayMemberRole;
  status: "active";
  join_code: string | null;
  accept_applies: boolean;
  max_devices: number;
  rev: number;
  shared: boolean;
  member_count: number;
  pending_count: number;
  online: boolean;
  host_seen_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GatewayInvite {
  gateway_id: string;
  gateway_name: string;
  owner_user_id: string;
  owner_handle: string | null;
  owner_name: string;
  invited_by_handle: string | null;
  invited_by_name: string | null;
  online: boolean;
  created_at: string;
}

export interface GatewayApplication {
  gateway_id: string;
  gateway_name: string;
  owner_user_id: string;
  owner_handle: string | null;
  owner_name: string;
  created_at: string;
}

export interface GatewayMemberView {
  user_id: string;
  handle: string | null;
  name: string;
  role: GatewayMemberRole;
  status: GatewayMemberStatus;
  invited_by: string | null;
  invited_by_handle: string | null;
  kicked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GatewayPeerEndpoint {
  user_id: string;
  handle: string | null;
  name: string;
  client: GatewayClientKind;
  endpoint_id: string;
  direct_addrs: string[];
  seen_at: string;
}

export interface GatewayPeerRegistration {
  gateway_id: string;
  endpoint_id: string;
  direct_addrs: string[];
  seen_at: string;
  expires_at: string;
  ttl_seconds: number;
}

/** Normalize and validate a Gateway display name (1..48 visible characters). */
export function parseGatewayName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const cleaned = v.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  const chars = [...cleaned];
  if (chars.length < 1 || chars.length > 48) return null;
  return cleaned;
}

/** Validate `max_devices`: integer between 2 and 253 (undefined -> default 32, invalid -> null). */
export function parseMaxDevices(v: unknown): number | null {
  if (v === undefined) return DEFAULT_MAX_DEVICES;
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < MIN_MAX_DEVICES || v > MAX_MAX_DEVICES) return null;
  return v;
}

/** Normalize a user-supplied join code, or null if malformed. */
export function parseJoinCode(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().toUpperCase();
  return JOIN_CODE_INPUT.test(s) ? s : null;
}

/** Generate a cryptographically random `GW-XXXX-XXXX` join code (~40 bits of entropy). */
export function generateJoinCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let chars = "";
  for (const b of bytes) chars += JOIN_CODE_ALPHABET[b & 31]!;
  return `GW-${chars.slice(0, 4)}-${chars.slice(4)}`;
}

/** Generate a new Gateway ID (`gw_` + 24 hex chars). */
export function generateGatewayId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `gw_${[...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** Validate an Iroh Ed25519 EndpointId (64 lowercase hex characters). */
export function parseEndpointId(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  return ENDPOINT_ID.test(s) ? s : null;
}

function parsePort(raw: string): number | null {
  if (!/^[1-9][0-9]{0,4}$/.test(raw)) return null;
  const n = Number(raw);
  return n >= 1 && n <= 65535 ? n : null;
}

/**
 * Validate and normalize one direct socket address (`ip:port` for IPv4 or `[ip]:port` for IPv6).
 * Rejects loopback, unspecified, link-local, multicast, IPv4-mapped IPv6, and the virtual LAN
 * range `10.199.0.0/16` that hosts carve their per-LAN `10.199.n.0/24` subnets from.
 */
export function parseDirectAddr(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s || s.length > 80) return null;
  if (s.startsWith("[")) {
    const close = s.indexOf("]:");
    if (close < 2) return null;
    const host = routableAddress(s.slice(1, close));
    const port = parsePort(s.slice(close + 2));
    if (!host || !host.includes(":") || port === null) return null;
    return `[${host}]:${port}`;
  }
  const sep = s.lastIndexOf(":");
  if (sep < 1 || s.indexOf(":") !== sep) return null;
  const host = routableAddress(s.slice(0, sep));
  const port = parsePort(s.slice(sep + 1));
  if (!host || host.includes(":") || host.startsWith(VIRTUAL_V4_PREFIX) || port === null) return null;
  return `${host}:${port}`;
}

/** Validate a list of up to 16 direct socket addresses, deduplicated in order. */
export function parseDirectAddrs(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length > MAX_DIRECT_ADDRS) return null;
  const out: string[] = [];
  for (const item of v) {
    const normalized = parseDirectAddr(item);
    if (!normalized) return null;
    if (!out.includes(normalized)) out.push(normalized);
  }
  return out;
}

/** Validate a non-empty list of 1..16 peer direct socket addresses for hole-punching. */
export function parsePeerDirectAddrs(v: unknown): string[] | null {
  const out = parseDirectAddrs(v);
  return out && out.length > 0 ? out : null;
}

/** Parse JSON-encoded `hostDirectAddrs` safely. */
export function storedDirectAddrs(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function isHostOnline(endpointId: string | null, seenAt: Date | string | null, now = Date.now()): boolean {
  if (!endpointId || !seenAt) return false;
  return now - new Date(seenAt).getTime() <= HOST_ONLINE_MS;
}

const iso = (d: Date | string) => new Date(d).toISOString();

async function withTransaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let open = false;
  try {
    await client.query("BEGIN");
    open = true;
    const result = await fn(client);
    await client.query("COMMIT");
    open = false;
    return result;
  } catch (e) {
    if (open) await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

type Db = Pick<PoolClient, "query">;

type GatewayListRow = {
  id: string;
  name: string;
  ownerUserId: string;
  ownerHandle: string | null;
  ownerName: string;
  joinCode: string;
  acceptApplies: boolean;
  maxDevices: number;
  rev: number;
  hostEndpointId: string | null;
  hostSeenAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  role: GatewayMemberRole;
  status: GatewayMemberStatus;
  invitedByHandle: string | null;
  invitedByName: string | null;
  memberCreatedAt: Date;
  memberCount: number;
  pendingCount: number;
  shared: boolean;
};

function toSummary(row: GatewayListRow, now: number): GatewaySummary {
  const online = isHostOnline(row.hostEndpointId, row.hostSeenAt, now);
  return {
    id: row.id,
    name: row.name,
    owner_user_id: row.ownerUserId,
    owner_handle: row.ownerHandle ?? null,
    owner_name: row.ownerName,
    role: row.role,
    status: "active",
    join_code: row.role === "admin" ? row.joinCode : null,
    accept_applies: Boolean(row.acceptApplies),
    max_devices: Number(row.maxDevices),
    rev: Number(row.rev),
    shared: Boolean(row.shared),
    member_count: Number(row.memberCount),
    pending_count: row.role === "admin" ? Number(row.pendingCount) : 0,
    online,
    host_seen_at: row.hostSeenAt ? iso(row.hostSeenAt) : null,
    created_at: iso(row.createdAt),
    updated_at: iso(row.updatedAt),
  };
}

async function fetchGatewayForUser(db: Db, gatewayId: string, userId: string, now = Date.now()): Promise<GatewaySummary | null> {
  const { rows } = await db.query<GatewayListRow>(
    `SELECT g."id", g."name", g."ownerUserId", owner.handle AS "ownerHandle", owner.name AS "ownerName",
            g."joinCode", g."acceptApplies", g."maxDevices", g."rev", g."hostEndpointId", g."hostSeenAt",
            g."createdAt", g."updatedAt", m."role", m."status",
            inv.handle AS "invitedByHandle", inv.name AS "invitedByName", m."createdAt" AS "memberCreatedAt",
            (SELECT count(*)::int FROM "lanGatewayMember" x WHERE x."gatewayId" = g."id" AND x."status" = 'active') AS "memberCount",
            (SELECT count(*)::int FROM "lanGatewayMember" x WHERE x."gatewayId" = g."id" AND x."status" = 'pending_admin') AS "pendingCount",
            EXISTS (SELECT 1 FROM "lanGatewayMember" x WHERE x."gatewayId" = g."id" AND x."status" = 'active' AND x."userId" <> g."ownerUserId") AS "shared"
       FROM "lanGateway" g
       JOIN "lanGatewayMember" m ON m."gatewayId" = g."id" AND m."userId" = $2
       JOIN "user" owner ON owner.id = g."ownerUserId"
       LEFT JOIN "user" inv ON inv.id = m."invitedBy"
      WHERE g."id" = $1 AND m."status" = 'active'`,
    [gatewayId, userId],
  );
  return rows[0] ? toSummary(rows[0], now) : null;
}

/** List all active Gateways, pending invites, and pending applications for `userId`. */
export async function listMyGateways(
  pool: Pool,
  userId: string,
  now = Date.now(),
): Promise<{ gateways: GatewaySummary[]; invites: GatewayInvite[]; applications: GatewayApplication[] }> {
  const { rows } = await pool.query<GatewayListRow>(
    `SELECT g."id", g."name", g."ownerUserId", owner.handle AS "ownerHandle", owner.name AS "ownerName",
            g."joinCode", g."acceptApplies", g."maxDevices", g."rev", g."hostEndpointId", g."hostSeenAt",
            g."createdAt", g."updatedAt", m."role", m."status",
            inv.handle AS "invitedByHandle", inv.name AS "invitedByName", m."createdAt" AS "memberCreatedAt",
            (SELECT count(*)::int FROM "lanGatewayMember" x WHERE x."gatewayId" = g."id" AND x."status" = 'active') AS "memberCount",
            (SELECT count(*)::int FROM "lanGatewayMember" x WHERE x."gatewayId" = g."id" AND x."status" = 'pending_admin') AS "pendingCount",
            EXISTS (SELECT 1 FROM "lanGatewayMember" x WHERE x."gatewayId" = g."id" AND x."status" = 'active' AND x."userId" <> g."ownerUserId") AS "shared"
       FROM "lanGatewayMember" m
       JOIN "lanGateway" g ON g."id" = m."gatewayId"
       JOIN "user" owner ON owner.id = g."ownerUserId"
       LEFT JOIN "user" inv ON inv.id = m."invitedBy"
      WHERE m."userId" = $1 AND m."status" IN ('active', 'pending_user', 'pending_admin')
      ORDER BY g."updatedAt" DESC, g."createdAt" DESC`,
    [userId],
  );

  const gateways: GatewaySummary[] = [];
  const invites: GatewayInvite[] = [];
  const applications: GatewayApplication[] = [];

  for (const row of rows) {
    if (row.status === "active") {
      gateways.push(toSummary(row, now));
    } else if (row.status === "pending_user") {
      invites.push({
        gateway_id: row.id,
        gateway_name: row.name,
        owner_user_id: row.ownerUserId,
        owner_handle: row.ownerHandle ?? null,
        owner_name: row.ownerName,
        invited_by_handle: row.invitedByHandle ?? null,
        invited_by_name: row.invitedByName ?? null,
        online: isHostOnline(row.hostEndpointId, row.hostSeenAt, now),
        created_at: iso(row.memberCreatedAt),
      });
    } else if (row.status === "pending_admin") {
      applications.push({
        gateway_id: row.id,
        gateway_name: row.name,
        owner_user_id: row.ownerUserId,
        owner_handle: row.ownerHandle ?? null,
        owner_name: row.ownerName,
        created_at: iso(row.memberCreatedAt),
      });
    }
  }

  gateways.sort((a, b) => Number(b.online) - Number(a.online) || b.updated_at.localeCompare(a.updated_at));
  invites.sort((a, b) => b.created_at.localeCompare(a.created_at));
  applications.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { gateways, invites, applications };
}

/** Create a new persistent Gateway owned by `userId`, enforcing the per-account cap of 16. */
export async function createGateway(
  pool: Pool,
  userId: string,
  input: { name: string; acceptApplies: boolean; maxDevices: number },
): Promise<{ gateway: GatewaySummary } | { problem: "too_many" }> {
  return withTransaction(pool, async (client) => {
    await client.query(`SELECT id FROM "user" WHERE id = $1 FOR UPDATE`, [userId]);
    const countRes = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM "lanGateway" WHERE "ownerUserId" = $1`, [userId]);
    if ((countRes.rows[0]?.n ?? 0) >= MAX_GATEWAYS_PER_USER) return { problem: "too_many" };

    const id = generateGatewayId();
    for (let attempt = 0; attempt < 5; attempt++) {
      const joinCode = generateJoinCode();
      try {
        await client.query("SAVEPOINT gw_insert");
        await client.query(
          `INSERT INTO "lanGateway" ("id", "ownerUserId", "name", "joinCode", "acceptApplies", "maxDevices")
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [id, userId, input.name, joinCode, input.acceptApplies, input.maxDevices],
        );
        await client.query("RELEASE SAVEPOINT gw_insert");
        break;
      } catch (e) {
        await client.query("ROLLBACK TO SAVEPOINT gw_insert");
        if (attempt === 4 || !(e instanceof Error && /unique|duplicate/i.test(e.message))) throw e;
      }
    }
    await client.query(
      `INSERT INTO "lanGatewayMember" ("gatewayId", "userId", "role", "status")
       VALUES ($1, $2, 'admin', 'active')`,
      [id, userId],
    );
    const gateway = await fetchGatewayForUser(client, id, userId);
    return { gateway: gateway! };
  });
}

async function requireAdmin(
  db: Db,
  gatewayId: string,
  userId: string,
  lock = false,
): Promise<{ gateway: { id: string; ownerUserId: string; rev: number; maxDevices: number; hostEndpointId: string | null; hostSeenAt: Date | null } } | { problem: "not_found" | "forbidden" }> {
  const gwRes = await db.query<{
    id: string;
    ownerUserId: string;
    rev: number;
    maxDevices: number;
    hostEndpointId: string | null;
    hostSeenAt: Date | null;
  }>(`SELECT "id", "ownerUserId", "rev", "maxDevices", "hostEndpointId", "hostSeenAt" FROM "lanGateway" WHERE "id" = $1${lock ? " FOR UPDATE" : ""}`, [gatewayId]);
  const gateway = gwRes.rows[0];
  if (!gateway) return { problem: "not_found" };
  const memRes = await db.query<{ role: string; status: string }>(
    `SELECT "role", "status" FROM "lanGatewayMember" WHERE "gatewayId" = $1 AND "userId" = $2`,
    [gatewayId, userId],
  );
  const mem = memRes.rows[0];
  if (!mem || mem.role !== "admin" || mem.status !== "active") return { problem: "forbidden" };
  return { gateway };
}

/** Update Gateway settings (admin only). */
export async function updateGateway(
  pool: Pool,
  userId: string,
  gatewayId: string,
  patch: { name?: string; acceptApplies?: boolean; maxDevices?: number; resetJoinCode?: boolean },
): Promise<{ gateway: GatewaySummary } | { problem: "not_found" | "forbidden" }> {
  return withTransaction(pool, async (client) => {
    const authz = await requireAdmin(client, gatewayId, userId, true);
    if ("problem" in authz) return authz;

    const sets: string[] = [`"updatedAt" = now()`];
    const params: unknown[] = [gatewayId];
    const push = (col: string, val: unknown) => {
      params.push(val);
      sets.push(`"${col}" = $${params.length}`);
    };
    if (patch.name !== undefined) push("name", patch.name);
    if (patch.acceptApplies !== undefined) push("acceptApplies", patch.acceptApplies);
    if (patch.maxDevices !== undefined) push("maxDevices", patch.maxDevices);

    if (patch.resetJoinCode) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const nextCode = generateJoinCode();
        try {
          await client.query("SAVEPOINT gw_code");
          await client.query(
            `UPDATE "lanGateway" SET ${[...sets, `"joinCode" = $${params.length + 1}`].join(", ")} WHERE "id" = $1`,
            [...params, nextCode],
          );
          await client.query("RELEASE SAVEPOINT gw_code");
          break;
        } catch (e) {
          await client.query("ROLLBACK TO SAVEPOINT gw_code");
          if (attempt === 4 || !(e instanceof Error && /unique|duplicate/i.test(e.message))) throw e;
        }
      }
    } else if (sets.length > 1) {
      await client.query(`UPDATE "lanGateway" SET ${sets.join(", ")} WHERE "id" = $1`, params);
    }

    const gateway = await fetchGatewayForUser(client, gatewayId, userId);
    return gateway ? { gateway } : { problem: "not_found" };
  });
}

/** Delete a Gateway and all its member rows (admin only). */
export async function deleteGateway(pool: Pool, userId: string, gatewayId: string): Promise<{ ok: true } | { problem: "not_found" | "forbidden" }> {
  return withTransaction(pool, async (client) => {
    const authz = await requireAdmin(client, gatewayId, userId, true);
    if ("problem" in authz) return authz;
    await client.query(`DELETE FROM "lanGateway" WHERE "id" = $1`, [gatewayId]);
    return { ok: true };
  });
}

/** List all members (active, pending_admin, pending_user, kicked) of a Gateway (admin only). */
export async function listGatewayMembers(
  pool: Pool,
  userId: string,
  gatewayId: string,
): Promise<{ gateway_id: string; rev: number; members: GatewayMemberView[] } | { problem: "not_found" | "forbidden" }> {
  const authz = await requireAdmin(pool, gatewayId, userId, false);
  if ("problem" in authz) return authz;

  const { rows } = await pool.query<{
    userId: string;
    handle: string | null;
    name: string;
    role: GatewayMemberRole;
    status: GatewayMemberStatus;
    invitedBy: string | null;
    invitedByHandle: string | null;
    kickedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  }>(
    `SELECT m."userId", u.handle, u.name, m."role", m."status", m."invitedBy",
            inv.handle AS "invitedByHandle", m."kickedAt", m."createdAt", m."updatedAt"
       FROM "lanGatewayMember" m
       JOIN "user" u ON u.id = m."userId"
       LEFT JOIN "user" inv ON inv.id = m."invitedBy"
      WHERE m."gatewayId" = $1
      ORDER BY CASE m."status"
                 WHEN 'pending_admin' THEN 0
                 WHEN 'pending_user' THEN 1
                 WHEN 'active' THEN 2
                 ELSE 3
               END,
               CASE m."role" WHEN 'admin' THEN 0 ELSE 1 END,
               m."createdAt" ASC`,
    [gatewayId],
  );

  return {
    gateway_id: authz.gateway.id,
    rev: Number(authz.gateway.rev),
    members: rows.map((r) => ({
      user_id: r.userId,
      handle: r.handle ?? null,
      name: r.name,
      role: r.role,
      status: r.status,
      invited_by: r.invitedBy ?? null,
      invited_by_handle: r.invitedByHandle ?? null,
      kicked_at: r.kickedAt ? iso(r.kickedAt) : null,
      created_at: iso(r.createdAt),
      updated_at: iso(r.updatedAt),
    })),
  };
}

/** Submit a join application using a Gateway's shareable join code. */
export async function applyToGateway(
  pool: Pool,
  userId: string,
  joinCode: string,
): Promise<
  | { gateway_id: string; gateway_name: string; status: "pending_admin" | "active" }
  | { problem: "not_found" | "kicked" | "applies_closed" | "already_member" | "already_pending" }
> {
  return withTransaction(pool, async (client) => {
    const gwRes = await client.query<{ id: string; name: string; acceptApplies: boolean }>(
      `SELECT "id", "name", "acceptApplies" FROM "lanGateway" WHERE upper("joinCode") = upper($1) FOR SHARE`,
      [joinCode],
    );
    const gw = gwRes.rows[0];
    if (!gw) return { problem: "not_found" };

    const memRes = await client.query<{ status: GatewayMemberStatus }>(
      `SELECT "status" FROM "lanGatewayMember" WHERE "gatewayId" = $1 AND "userId" = $2 FOR UPDATE`,
      [gw.id, userId],
    );
    const existing = memRes.rows[0];
    if (existing?.status === "kicked") return { problem: "kicked" };
    if (!gw.acceptApplies) return { problem: "applies_closed" };
    if (existing?.status === "active") return { problem: "already_member" };
    if (existing?.status === "pending_admin") return { problem: "already_pending" };

    if (existing?.status === "pending_user") {
      // Mutual consent: admin already invited this user and the user is now applying.
      await client.query(
        `UPDATE "lanGatewayMember" SET "status" = 'active', "kickedAt" = NULL, "updatedAt" = now()
          WHERE "gatewayId" = $1 AND "userId" = $2`,
        [gw.id, userId],
      );
      return { gateway_id: gw.id, gateway_name: gw.name, status: "active" };
    }

    await client.query(
      `INSERT INTO "lanGatewayMember" ("gatewayId", "userId", "role", "status")
       VALUES ($1, $2, 'member', 'pending_admin')`,
      [gw.id, userId],
    );
    return { gateway_id: gw.id, gateway_name: gw.name, status: "pending_admin" };
  });
}

/** Invite a user by Gizlet handle (admin only). Re-inviting a kicked user resets status to `pending_user` and bumps `rev`. */
export async function inviteToGateway(
  env: Env,
  pool: Pool,
  adminUserId: string,
  gatewayId: string,
  rawHandle: string,
): Promise<
  | { gateway_id: string; user_id: string; handle: string | null; name: string; role: GatewayMemberRole; status: "pending_user" | "active"; rev: number }
  | { problem: "not_found" | "forbidden" | "bad_handle" | "user_not_found" | "self_invite" | "already_member" | "already_invited" }
> {
  const cleaned = rawHandle.trim().replace(/^@+/, "");
  if (!cleaned || cleaned.length > 39) return { problem: "bad_handle" };

  // Check admin before disclosing whether a handle exists.
  const preAuth = await requireAdmin(pool, gatewayId, adminUserId, false);
  if ("problem" in preAuth) return preAuth;

  const resolved = await findHandle(env, pool, cleaned);
  if (!resolved || !("user" in resolved)) return { problem: "user_not_found" };
  const target = resolved.user;
  if (target.id === adminUserId) return { problem: "self_invite" };

  return withTransaction(pool, async (client) => {
    const authz = await requireAdmin(client, gatewayId, adminUserId, true);
    if ("problem" in authz) return authz;

    const memRes = await client.query<{ role: GatewayMemberRole; status: GatewayMemberStatus }>(
      `SELECT "role", "status" FROM "lanGatewayMember" WHERE "gatewayId" = $1 AND "userId" = $2 FOR UPDATE`,
      [gatewayId, target.id],
    );
    const existing = memRes.rows[0];
    let rev = Number(authz.gateway.rev);
    let status: "pending_user" | "active" = "pending_user";

    if (existing?.status === "active") return { problem: "already_member" };
    if (existing?.status === "pending_user") return { problem: "already_invited" };

    if (existing?.status === "pending_admin") {
      // Mutual consent: user already applied and admin is now inviting them.
      status = "active";
      await client.query(
        `UPDATE "lanGatewayMember" SET "status" = 'active', "invitedBy" = $3, "kickedAt" = NULL, "updatedAt" = now()
          WHERE "gatewayId" = $1 AND "userId" = $2`,
        [gatewayId, target.id, adminUserId],
      );
    } else if (existing?.status === "kicked") {
      // Re-inviting a kicked user resets to pending_user and increments rev.
      await client.query(
        `UPDATE "lanGatewayMember" SET "status" = 'pending_user', "invitedBy" = $3, "updatedAt" = now()
          WHERE "gatewayId" = $1 AND "userId" = $2`,
        [gatewayId, target.id, adminUserId],
      );
      const revRes = await client.query<{ rev: number }>(
        `UPDATE "lanGateway" SET "rev" = "rev" + 1, "updatedAt" = now() WHERE "id" = $1 RETURNING "rev"`,
        [gatewayId],
      );
      rev = Number(revRes.rows[0]!.rev);
    } else {
      await client.query(
        `INSERT INTO "lanGatewayMember" ("gatewayId", "userId", "role", "status", "invitedBy")
         VALUES ($1, $2, 'member', 'pending_user', $3)`,
        [gatewayId, target.id, adminUserId],
      );
    }

    return {
      gateway_id: gatewayId,
      user_id: target.id,
      handle: target.handle ?? null,
      name: target.name,
      role: existing?.role ?? "member",
      status,
      rev,
    };
  });
}

/**
 * Complete mutual consent:
 * - Admin approves a `pending_admin` application, OR
 * - Invited user accepts their own `pending_user` invite.
 * Transitions the member to `active` and clears any historical `kickedAt`.
 */
export async function approveGatewayMember(
  pool: Pool,
  callerUserId: string,
  gatewayId: string,
  targetUserId: string,
): Promise<
  | { gateway_id: string; user_id: string; role: GatewayMemberRole; status: "active" }
  | { problem: "not_found" | "forbidden" | "invalid_state" }
> {
  return withTransaction(pool, async (client) => {
    const gwRes = await client.query<{ id: string }>(`SELECT "id" FROM "lanGateway" WHERE "id" = $1 FOR UPDATE`, [gatewayId]);
    if (!gwRes.rows[0]) return { problem: "not_found" };

    const [callerRes, targetRes] = await Promise.all([
      client.query<{ role: GatewayMemberRole; status: GatewayMemberStatus }>(
        `SELECT "role", "status" FROM "lanGatewayMember" WHERE "gatewayId" = $1 AND "userId" = $2`,
        [gatewayId, callerUserId],
      ),
      client.query<{ role: GatewayMemberRole; status: GatewayMemberStatus }>(
        `SELECT "role", "status" FROM "lanGatewayMember" WHERE "gatewayId" = $1 AND "userId" = $2 FOR UPDATE`,
        [gatewayId, targetUserId],
      ),
    ]);

    const caller = callerRes.rows[0];
    const target = targetRes.rows[0];
    const isAdmin = caller?.role === "admin" && caller.status === "active";
    const isSelf = callerUserId === targetUserId;

    if (!isAdmin && !isSelf) return { problem: "forbidden" };
    if (!target) return { problem: "not_found" };

    if (target.status === "pending_admin") {
      if (!isAdmin) return { problem: "forbidden" };
    } else if (target.status === "pending_user") {
      if (!isSelf) return { problem: "forbidden" };
    } else {
      return { problem: "invalid_state" };
    }

    await client.query(
      `UPDATE "lanGatewayMember" SET "status" = 'active', "kickedAt" = NULL, "updatedAt" = now()
        WHERE "gatewayId" = $1 AND "userId" = $2`,
      [gatewayId, targetUserId],
    );
    await client.query(`UPDATE "lanGateway" SET "updatedAt" = now() WHERE "id" = $1`, [gatewayId]);

    return { gateway_id: gatewayId, user_id: targetUserId, role: target.role, status: "active" };
  });
}

/**
 * Remove or kick a Gateway member:
 * - Admin removing an `active` member: marks `status='kicked'`, sets `kickedAt=now()`, increments `rev`.
 * - Admin rejecting/revoking/clearing non-active member: deletes row.
 * - Member leaving / declining invite / withdrawing application (non-kicked): deletes row.
 * - Owner cannot leave (must delete Gateway); kicked user cannot self-delete to evade kick.
 */
/**
 * Removes someone from a Gateway: an admin kicks an active member (kept as kicked) or removes anyone else's row
 * (rejecting a request, cancelling an invite); a member leaves, withdraws a request or declines an invite.
 *
 * With `expectedStatus`, only while the membership still has that status, checked under the row lock in the same
 * transaction: an invite accepted or a request approved after the caller read the members is not turned into
 * kicking a member, which clients confirm first. Otherwise `status_changed` with the status it has now.
 */
export async function removeGatewayMember(
  pool: Pool,
  callerUserId: string,
  gatewayId: string,
  targetUserId: string,
  expectedStatus?: GatewayMemberStatus,
): Promise<
  | { action: "kicked" | "removed"; rev: number }
  | { problem: "not_found" | "forbidden" | "owner_cannot_leave" }
  | { problem: "status_changed"; status: GatewayMemberStatus }
> {
  return withTransaction(pool, async (client) => {
    const gwRes = await client.query<{ id: string; ownerUserId: string; rev: number }>(
      `SELECT "id", "ownerUserId", "rev" FROM "lanGateway" WHERE "id" = $1 FOR UPDATE`,
      [gatewayId],
    );
    const gw = gwRes.rows[0];
    if (!gw) return { problem: "not_found" };

    const [callerRes, targetRes] = await Promise.all([
      client.query<{ role: GatewayMemberRole; status: GatewayMemberStatus }>(
        `SELECT "role", "status" FROM "lanGatewayMember" WHERE "gatewayId" = $1 AND "userId" = $2`,
        [gatewayId, callerUserId],
      ),
      client.query<{ role: GatewayMemberRole; status: GatewayMemberStatus }>(
        `SELECT "role", "status" FROM "lanGatewayMember" WHERE "gatewayId" = $1 AND "userId" = $2 FOR UPDATE`,
        [gatewayId, targetUserId],
      ),
    ]);

    const caller = callerRes.rows[0];
    const target = targetRes.rows[0];
    const isAdmin = caller?.role === "admin" && caller.status === "active";
    const isSelf = callerUserId === targetUserId;

    if (!isAdmin && !isSelf) return { problem: "forbidden" };
    if (!target) return { problem: "not_found" };
    if (targetUserId === gw.ownerUserId) return { problem: "owner_cannot_leave" };
    if (expectedStatus !== undefined && target.status !== expectedStatus) return { problem: "status_changed", status: target.status };

    if (isAdmin && !isSelf) {
      if (target.status === "active") {
        await client.query(
          `UPDATE "lanGatewayMember" SET "status" = 'kicked', "kickedAt" = now(), "updatedAt" = now()
            WHERE "gatewayId" = $1 AND "userId" = $2`,
          [gatewayId, targetUserId],
        );
        await client.query(`DELETE FROM "lanGatewayPeer" WHERE "gatewayId" = $1 AND "userId" = $2`, [gatewayId, targetUserId]);
        const revRes = await client.query<{ rev: number }>(
          `UPDATE "lanGateway" SET "rev" = "rev" + 1, "updatedAt" = now() WHERE "id" = $1 RETURNING "rev"`,
          [gatewayId],
        );
        return { action: "kicked", rev: Number(revRes.rows[0]!.rev) };
      }
      await client.query(`DELETE FROM "lanGatewayPeer" WHERE "gatewayId" = $1 AND "userId" = $2`, [gatewayId, targetUserId]);
      await client.query(`DELETE FROM "lanGatewayMember" WHERE "gatewayId" = $1 AND "userId" = $2`, [gatewayId, targetUserId]);
      return { action: "removed", rev: Number(gw.rev) };
    }

    // Self-removal: kicked members may not erase their own kick record.
    if (target.status === "kicked") return { problem: "forbidden" };
    await client.query(`DELETE FROM "lanGatewayPeer" WHERE "gatewayId" = $1 AND "userId" = $2`, [gatewayId, targetUserId]);
    await client.query(`DELETE FROM "lanGatewayMember" WHERE "gatewayId" = $1 AND "userId" = $2`, [gatewayId, targetUserId]);
    return { action: "removed", rev: Number(gw.rev) };
  });
}

function normalizeClientKind(raw: string): GatewayClientKind {
  return raw === "gizlet-os" || raw === "gizlet-desktop" || raw === "gizlet-cli" ? raw : "gizlet-cli";
}

async function queryActivePeers(
  db: Db,
  gatewayId: string,
  excludeEndpointId: string | null,
  now: number,
): Promise<GatewayPeerEndpoint[]> {
  const cutoff = new Date(now - PEER_ENDPOINT_TTL_MS);
  const { rows } = await db.query<{
    userId: string;
    handle: string | null;
    name: string;
    client: string;
    endpointId: string;
    directAddrs: string;
    seenAt: Date;
  }>(
    `SELECT p."userId", u.handle, u.name, p."client", p."endpointId", p."directAddrs", p."seenAt"
       FROM "lanGatewayPeer" p
       JOIN "lanGatewayMember" m
         ON m."gatewayId" = p."gatewayId"
        AND m."userId" = p."userId"
        AND m."status" = 'active'
       JOIN "user" u ON u.id = p."userId"
      WHERE p."gatewayId" = $1
        AND p."seenAt" >= $2
        AND ($3::text IS NULL OR p."endpointId" <> $3)
      ORDER BY p."seenAt" DESC, p."endpointId" ASC
      LIMIT $4`,
    [gatewayId, cutoff, excludeEndpointId, MAX_GATEWAY_PEERS],
  );
  return rows.map((r) => ({
    user_id: r.userId,
    handle: r.handle ?? null,
    name: r.name,
    client: normalizeClientKind(r.client),
    endpoint_id: r.endpointId,
    direct_addrs: storedDirectAddrs(r.directAddrs),
    seen_at: iso(r.seenAt),
  }));
}

async function savePeerEndpoint(
  client: PoolClient,
  gatewayId: string,
  userId: string,
  clientKind: GatewayClientKind,
  endpointId: string,
  directAddrs: string[],
  now: number,
): Promise<GatewayPeerRegistration> {
  const seenAt = new Date(now);
  const cutoff = new Date(now - PEER_ENDPOINT_TTL_MS);
  await client.query(
    `DELETE FROM "lanGatewayPeer"
      WHERE "gatewayId" = $1 AND "userId" = $2 AND "seenAt" < $3`,
    [gatewayId, userId, cutoff],
  );
  await client.query(
    `INSERT INTO "lanGatewayPeer" ("gatewayId", "userId", "endpointId", "directAddrs", "client", "seenAt")
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT ("gatewayId", "userId", "endpointId") DO UPDATE
       SET "directAddrs" = EXCLUDED."directAddrs",
           "client" = EXCLUDED."client",
           "seenAt" = EXCLUDED."seenAt"`,
    [gatewayId, userId, endpointId, JSON.stringify(directAddrs), clientKind, seenAt],
  );
  await client.query(
    `DELETE FROM "lanGatewayPeer"
      WHERE "gatewayId" = $1
        AND "userId" = $2
        AND "endpointId" NOT IN (
          SELECT "endpointId"
            FROM "lanGatewayPeer"
           WHERE "gatewayId" = $1 AND "userId" = $2
           ORDER BY ("endpointId" = $4) DESC, "seenAt" DESC, "endpointId" DESC
           LIMIT $3
        )`,
    [gatewayId, userId, MAX_PEERS_PER_USER, endpointId],
  );
  return {
    gateway_id: gatewayId,
    endpoint_id: endpointId,
    direct_addrs: directAddrs,
    seen_at: iso(seenAt),
    expires_at: iso(new Date(now + PEER_ENDPOINT_TTL_MS)),
    ttl_seconds: Math.floor(PEER_ENDPOINT_TTL_MS / 1000),
  };
}

/** Register or refresh an active member device's ephemeral UDP direct endpoints for hole-punching. */
export async function upsertGatewayPeerEndpoint(
  pool: Pool,
  callerUserId: string,
  clientKind: GatewayClientKind,
  gatewayId: string,
  input: { endpointId: string; directAddrs: string[] },
  now = Date.now(),
): Promise<GatewayPeerRegistration | { problem: "not_found" | "forbidden" | "bad_direct_addrs" }> {
  if (input.directAddrs.length === 0) return { problem: "bad_direct_addrs" };
  return withTransaction(pool, async (client) => {
    const gwRes = await client.query<{ id: string }>(`SELECT "id" FROM "lanGateway" WHERE "id" = $1 FOR SHARE`, [gatewayId]);
    if (!gwRes.rows[0]) return { problem: "not_found" };

    const memRes = await client.query<{ status: GatewayMemberStatus }>(
      `SELECT "status" FROM "lanGatewayMember" WHERE "gatewayId" = $1 AND "userId" = $2 FOR UPDATE`,
      [gatewayId, callerUserId],
    );
    if (memRes.rows[0]?.status !== "active") return { problem: "forbidden" };

    return savePeerEndpoint(client, gatewayId, callerUserId, clientKind, input.endpointId, input.directAddrs, now);
  });
}

/** Clear one or all of the calling member's reported peer endpoints on a Gateway. */
export async function clearGatewayPeerEndpoint(
  pool: Pool,
  callerUserId: string,
  gatewayId: string,
  endpointId?: string,
): Promise<{ ok: true } | { problem: "not_found" | "forbidden" }> {
  return withTransaction(pool, async (client) => {
    const gwRes = await client.query<{ id: string }>(`SELECT "id" FROM "lanGateway" WHERE "id" = $1 FOR SHARE`, [gatewayId]);
    if (!gwRes.rows[0]) return { problem: "not_found" };

    const memRes = await client.query<{ status: GatewayMemberStatus }>(
      `SELECT "status" FROM "lanGatewayMember" WHERE "gatewayId" = $1 AND "userId" = $2 FOR UPDATE`,
      [gatewayId, callerUserId],
    );
    if (memRes.rows[0]?.status !== "active") return { problem: "forbidden" };

    if (endpointId) {
      await client.query(
        `DELETE FROM "lanGatewayPeer" WHERE "gatewayId" = $1 AND "userId" = $2 AND "endpointId" = $3`,
        [gatewayId, callerUserId, endpointId],
      );
    } else {
      await client.query(`DELETE FROM "lanGatewayPeer" WHERE "gatewayId" = $1 AND "userId" = $2`, [gatewayId, callerUserId]);
    }
    return { ok: true };
  });
}

/** List all currently fresh peer direct endpoints reported by active members (admin only). */
export async function listGatewayPeers(
  pool: Pool,
  callerUserId: string,
  gatewayId: string,
  now = Date.now(),
): Promise<
  | { gateway_id: string; rev: number; ttl_seconds: number; peers: GatewayPeerEndpoint[] }
  | { problem: "not_found" | "forbidden" }
> {
  const authz = await requireAdmin(pool, gatewayId, callerUserId, false);
  if ("problem" in authz) return authz;
  const excludeHost = isHostOnline(authz.gateway.hostEndpointId, authz.gateway.hostSeenAt, now) ? authz.gateway.hostEndpointId : null;
  const peers = await queryActivePeers(pool, gatewayId, excludeHost, now);
  return {
    gateway_id: authz.gateway.id,
    rev: Number(authz.gateway.rev),
    ttl_seconds: Math.floor(PEER_ENDPOINT_TTL_MS / 1000),
    peers,
  };
}

/** Remove expired peer endpoint announcements across all Gateways (called by scheduled cleanup). */
export async function pruneExpiredGatewayPeers(pool: Pool, now = Date.now()): Promise<number> {
  const cutoff = new Date(now - PEER_ENDPOINT_TTL_MS);
  const res = await pool.query(`DELETE FROM "lanGatewayPeer" WHERE "seenAt" < $1`, [cutoff]);
  return res.rowCount ?? 0;
}

/** Register or heartbeat the active Gateway Host's direct Iroh endpoint (single-active-host lock). */
export async function upsertGatewayEndpoint(
  pool: Pool,
  callerUserId: string,
  sessionId: string | null,
  gatewayId: string,
  input: { endpointId: string; directAddrs: string[]; takeover: boolean },
  now = Date.now(),
): Promise<
  | {
      subnet_v4: string;
      max_devices: number;
      rev: number;
      owner_user_id: string;
      shared: boolean;
      kicked: Array<{ user_id: string; kicked_at: number }>;
      peers: GatewayPeerEndpoint[];
    }
  | { problem: "not_found" | "forbidden" }
  | { problem: "host_conflict"; host_endpoint_id: string; host_seen_at: string }
> {
  return withTransaction(pool, async (client) => {
    const authz = await requireAdmin(client, gatewayId, callerUserId, true);
    if ("problem" in authz) return authz;
    const gw = authz.gateway;

    const online = isHostOnline(gw.hostEndpointId, gw.hostSeenAt, now);
    if (online && gw.hostEndpointId && gw.hostEndpointId !== input.endpointId && !input.takeover) {
      return {
        problem: "host_conflict",
        host_endpoint_id: gw.hostEndpointId,
        host_seen_at: iso(gw.hostSeenAt!),
      };
    }

    await client.query(
      `UPDATE "lanGateway"
          SET "hostSessionId" = $2,
              "hostEndpointId" = $3,
              "hostDirectAddrs" = $4,
              "hostSeenAt" = now(),
              "updatedAt" = now()
        WHERE "id" = $1`,
      [gatewayId, sessionId, input.endpointId, JSON.stringify(input.directAddrs)],
    );

    const kickedRes = await client.query<{ userId: string; kickedAt: Date }>(
      `SELECT "userId", "kickedAt" FROM "lanGatewayMember"
        WHERE "gatewayId" = $1 AND "status" = 'kicked' AND "kickedAt" IS NOT NULL
        ORDER BY "kickedAt" DESC`,
      [gatewayId],
    );
    const sharedRes = await client.query<{ shared: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM "lanGatewayMember"
          WHERE "gatewayId" = $1 AND "status" = 'active' AND "userId" <> $2
       ) AS "shared"`,
      [gatewayId, gw.ownerUserId],
    );
    const peers = await queryActivePeers(client, gatewayId, input.endpointId, now);

    return {
      subnet_v4: SUBNET_V4,
      max_devices: Number(gw.maxDevices),
      rev: Number(gw.rev),
      owner_user_id: gw.ownerUserId,
      shared: Boolean(sharedRes.rows[0]?.shared),
      kicked: kickedRes.rows.map((r) => ({
        user_id: r.userId,
        kicked_at: Math.floor(new Date(r.kickedAt).getTime() / 1000),
      })),
      peers,
    };
  });
}

/** Clear the active Gateway Host's endpoint immediately on clean stop (admin only). */
export async function clearGatewayEndpoint(
  pool: Pool,
  callerUserId: string,
  gatewayId: string,
  endpointId?: string,
): Promise<{ ok: true } | { problem: "not_found" | "forbidden" }> {
  return withTransaction(pool, async (client) => {
    const authz = await requireAdmin(client, gatewayId, callerUserId, true);
    if ("problem" in authz) return authz;
    if (endpointId) {
      await client.query(
        `UPDATE "lanGateway"
            SET "hostSessionId" = NULL, "hostEndpointId" = NULL, "hostDirectAddrs" = NULL, "hostSeenAt" = NULL, "updatedAt" = now()
          WHERE "id" = $1 AND "hostEndpointId" = $2`,
        [gatewayId, endpointId],
      );
    } else {
      await client.query(
        `UPDATE "lanGateway"
            SET "hostSessionId" = NULL, "hostEndpointId" = NULL, "hostDirectAddrs" = NULL, "hostSeenAt" = NULL, "updatedAt" = now()
          WHERE "id" = $1`,
        [gatewayId],
      );
    }
    return { ok: true };
  });
}

/**
 * Look up an online Gateway's direct addresses and issue a 5-minute EdDSA admission ticket for an
 * active member. When `peer` is provided, also records the member device's ephemeral UDP direct
 * endpoints for zero-relay hole-punching in the same request.
 */
export async function connectToGateway(
  env: Env,
  pool: Pool,
  user: { id: string; name: string; githubLogin?: string | null; handle?: string | null },
  clientKind: GatewayClientKind,
  gatewayId: string,
  opts: { now?: number; peer?: { endpointId: string; directAddrs: string[] } } = {},
): Promise<
  | {
      gateway: {
        id: string;
        name: string;
        owner_user_id: string;
        shared: boolean;
        endpoint_id: string;
        direct_addrs: string[];
      };
      ticket: string;
      peer?: GatewayPeerRegistration;
    }
  | { problem: "unavailable" | "not_found" | "forbidden" | "gateway_offline" | "bad_direct_addrs" }
> {
  if (!env.LAN_TICKET_KEY) return { problem: "unavailable" };
  if (opts.peer && opts.peer.directAddrs.length === 0) return { problem: "bad_direct_addrs" };
  const now = opts.now ?? Date.now();

  type GwRow = {
    id: string;
    name: string;
    ownerUserId: string;
    rev: number;
    hostEndpointId: string | null;
    hostDirectAddrs: string | null;
    hostSeenAt: Date | null;
    shared: boolean;
  };

  const lookupSql = `SELECT g."id", g."name", g."ownerUserId", g."rev", g."hostEndpointId", g."hostDirectAddrs", g."hostSeenAt",
            EXISTS (SELECT 1 FROM "lanGatewayMember" x WHERE x."gatewayId" = g."id" AND x."status" = 'active' AND x."userId" <> g."ownerUserId") AS "shared"
       FROM "lanGateway" g
      WHERE g."id" = $1`;

  let gw: GwRow;
  let registeredPeer: GatewayPeerRegistration | undefined;

  if (opts.peer) {
    const peerInput = opts.peer;
    type ConnectTx = { gw: GwRow; peer: GatewayPeerRegistration } | { problem: "not_found" | "forbidden" | "gateway_offline" };
    const tx = await withTransaction<ConnectTx>(pool, async (txClient) => {
      const gwRes = await txClient.query<GwRow>(`${lookupSql} FOR SHARE OF g`, [gatewayId]);
      const found = gwRes.rows[0];
      if (!found) return { problem: "not_found" };

      const memRes = await txClient.query<{ status: GatewayMemberStatus }>(
        `SELECT "status" FROM "lanGatewayMember" WHERE "gatewayId" = $1 AND "userId" = $2 FOR UPDATE`,
        [gatewayId, user.id],
      );
      if (memRes.rows[0]?.status !== "active") return { problem: "forbidden" };

      if (!isHostOnline(found.hostEndpointId, found.hostSeenAt, now) || !found.hostEndpointId) {
        return { problem: "gateway_offline" };
      }

      const peer = await savePeerEndpoint(
        txClient,
        gatewayId,
        user.id,
        clientKind,
        peerInput.endpointId,
        peerInput.directAddrs,
        now,
      );
      return { gw: found, peer };
    });
    if ("problem" in tx) return tx;
    gw = tx.gw;
    registeredPeer = tx.peer;
  } else {
    const gwRes = await pool.query<GwRow>(lookupSql, [gatewayId]);
    const found = gwRes.rows[0];
    if (!found) return { problem: "not_found" };

    const memRes = await pool.query<{ status: GatewayMemberStatus }>(
      `SELECT "status" FROM "lanGatewayMember" WHERE "gatewayId" = $1 AND "userId" = $2`,
      [gatewayId, user.id],
    );
    if (memRes.rows[0]?.status !== "active") return { problem: "forbidden" };

    if (!isHostOnline(found.hostEndpointId, found.hostSeenAt, now) || !found.hostEndpointId) {
      return { problem: "gateway_offline" };
    }
    gw = found;
  }

  const ensured = await ensureHandle(env, pool, { id: user.id, githubLogin: user.githubLogin ?? null, handle: user.handle ?? null });
  const fallbackName = user.name.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 39);
  const handle = ensured || fallbackName || user.id.slice(0, 12);

  const ticket = await signGatewayTicket(env.LAN_TICKET_KEY, {
    gatewayId: gw.id,
    sub: user.id,
    handle,
    client: clientKind,
    rev: Number(gw.rev),
  });

  return {
    gateway: {
      id: gw.id,
      name: gw.name,
      owner_user_id: gw.ownerUserId,
      shared: Boolean(gw.shared),
      endpoint_id: gw.hostEndpointId!,
      direct_addrs: storedDirectAddrs(gw.hostDirectAddrs),
    },
    ticket,
    ...(registeredPeer ? { peer: registeredPeer } : {}),
  };
}
