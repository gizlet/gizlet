import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Pool } from "pg";
import type { AccountUser } from "./account";
import { transaction } from "./cloud.ts";

const LIMIT = 10;
const PREFIX = "gzk_";
const metadata = "id, name, prefix, scopes, created_at";

/** What a key may do: `account` (the user's own APIs and the AI gateway) and `publish` (hosted gizlets, src/hosted.ts). */
export const KEY_SCOPES = ["account", "publish"] as const;
export type KeyScope = (typeof KEY_SCOPES)[number];

/** The scopes a create request asks for: `account` alone when it names none, as before scopes. Null when invalid. */
export function apiKeyScopes(value: unknown): KeyScope[] | null {
  if (value === undefined) return ["account"];
  if (!Array.isArray(value) || !value.length || !value.every((s) => KEY_SCOPES.includes(s as KeyScope))) return null;
  return KEY_SCOPES.filter((s) => value.includes(s));
}
const digest = (key: string) => createHash("sha256").update(key).digest("hex");

export function personalBearer(headers: Headers): string | null {
  const token = /^Bearer\s+(\S+)$/i.exec(headers.get("authorization") ?? "")?.[1];
  return token?.startsWith(PREFIX) ? token : null;
}

export function apiKeyName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name && [...name].length <= 64 && !/[\u0000-\u001f\u007f]/.test(name) ? name : null;
}

export async function listApiKeys(pool: Pool, userId: string) {
  return (await pool.query(`SELECT ${metadata} FROM personal_api_key WHERE user_id=$1 ORDER BY created_at DESC, id`, [userId])).rows;
}

export async function createApiKey(pool: Pool, userId: string, name: string, scopes: KeyScope[] = ["account"]) {
  return transaction(pool, async (client) => {
    // Serialize creates for this account, including the count, across Workers.
    await client.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [userId]);
    const count = await client.query("SELECT count(*) AS n FROM personal_api_key WHERE user_id=$1", [userId]);
    if (Number(count.rows[0].n) >= LIMIT) return null;
    const key = PREFIX + randomBytes(32).toString("base64url");
    const { rows } = await client.query(
      `INSERT INTO personal_api_key (id,user_id,name,prefix,digest,scopes) VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${metadata}`,
      [randomUUID(), userId, name, key.slice(0, 12), digest(key), scopes],
    );
    return { ...rows[0], key };
  });
}

export async function revokeApiKey(pool: Pool, userId: string, id: string) {
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) return false;
  const result = await pool.query("DELETE FROM personal_api_key WHERE id=$1 AND user_id=$2", [id, userId]);
  return result.rowCount === 1;
}

export async function apiKeyUser(pool: Pool, key: string): Promise<AccountUser | null> {
  const found = await apiKeyAccount(pool, key);
  return found?.scopes.includes("account") ? found.user : null;
}

/** The account a key belongs to and what it may do; null for an unknown or revoked key. */
export async function apiKeyAccount(pool: Pool, key: string): Promise<{ user: AccountUser; scopes: KeyScope[] } | null> {
  if (!/^gzk_[A-Za-z0-9_-]{43}$/.test(key)) return null;
  // A locking read bypasses Hyperdrive's query cache, so revocation takes effect on the next request.
  const { rows } = await pool.query<AccountUser & { scopes: KeyScope[] }>(`SELECT u.id, u.name, u.email, u."emailVerified", u.image, u."createdAt", u."githubLogin",
      u."discordUsername", u."xLogin", u."linkMinLength", u.handle, k.scopes FROM personal_api_key k JOIN "user" u ON u.id=k.user_id
      WHERE k.digest=$1 FOR SHARE OF k`, [digest(key)]);
  const row = rows[0];
  if (!row) return null;
  const { scopes, ...user } = row;
  return { user, scopes };
}
