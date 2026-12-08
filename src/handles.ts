/**
 * Handles: the name an account's page and card go by, gizlet.io/@<handle>.
 *
 * A handle follows GitHub's rules for user names (letters, digits and single hyphens, not at either
 * end, at most 39 characters; any case, matched without it), so a GitHub login always fits, and
 * cannot be a word short links reserve (src/links.ts). An account with GitHub linked gets its login
 * when nobody has it. The login of a GitHub account with gizlets on Gizlet is only for the account
 * linked to it, so nobody can pose as a developer. A handle can change once every 30 days; the old one
 * then leads to the new one for 90 days, and nobody else can take it meanwhile.
 *
 * Handles are in Postgres with the accounts ("user".handle, migration 0009_handles.sql); held ones
 * in "handleHold".
 */
import type { Pool, PoolClient } from "pg";
import type { Env } from "./env";
// With its extension: the unit tests run this file in Node (tests/unit/handles.test.ts).
import { RESERVED } from "./links.ts";

export const HANDLE_MAX = 39;
export const HANDLE_CHANGE_MS = 30 * 24 * 60 * 60 * 1000;
export const HANDLE_HOLD_MS = 90 * 24 * 60 * 60 * 1000;

const HANDLE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

export type HandleProblem = "format" | "reserved" | "taken" | "protected" | "too_soon";

/** What is wrong with a handle's spelling, before asking who has it. */
export function handleFormatProblem(handle: string): "format" | "reserved" | null {
  if (!HANDLE.test(handle)) return "format";
  if (RESERVED.has(handle.toLowerCase())) return "reserved";
  return null;
}

export interface HandleUser {
  id: string;
  name: string;
  image: string | null;
  githubLogin: string | null;
  handle: string | null;
  handleChangedAt: Date | null;
}

const COLUMNS = `id, name, image, "githubLogin", handle, "handleChangedAt"`;

/** Whether a GitHub account with that login has gizlets on Gizlet that are not taken down. */
async function isDeveloperLogin(env: Env, login: string): Promise<boolean> {
  return Boolean(await env.DB.prepare("SELECT 1 FROM gizlets WHERE owner = ? COLLATE NOCASE AND visibility NOT IN ('unpublished', 'blocked') LIMIT 1").bind(login).first());
}

/** A pool, or a client in a transaction. */
type Db = { query: PoolClient["query"] };

/** Whether `userId` may take `handle` now, regardless of when it last changed its own. */
async function availableTo(env: Env, db: Db, handle: string, user: Pick<HandleUser, "id" | "githubLogin">): Promise<HandleProblem | null> {
  const format = handleFormatProblem(handle);
  if (format) return format;
  const { rows } = await db.query<{ taken: boolean; held: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM "user" WHERE lower(handle) = lower($1) AND id <> $2) AS taken,
            EXISTS (SELECT 1 FROM "handleHold" WHERE handle = lower($1) AND "userId" <> $2 AND "expiresAt" > now()) AS held`,
    [handle, user.id],
  );
  if (rows[0]?.taken || rows[0]?.held) return "taken";
  // A handle that owns hosted gizlets (gizlet.io/<owner>/<slug>) stays its account's for good.
  const owner = await env.DB.prepare("SELECT 1 FROM hosted_gizlets WHERE owner = ? COLLATE NOCASE AND owner_user_id != ? LIMIT 1").bind(handle, user.id).first();
  if (owner) return "taken";
  if (handle.toLowerCase() !== user.githubLogin?.toLowerCase() && (await isDeveloperLogin(env, handle))) return "protected";
  return null;
}

export async function userById(pool: Pool, id: string): Promise<HandleUser | null> {
  const { rows } = await pool.query<HandleUser>(`SELECT ${COLUMNS} FROM "user" WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

/**
 * The account's handle, giving it its GitHub login first if it has none and nobody else has that.
 * Null for an account that has neither.
 */
export async function ensureHandle(env: Env, pool: Pool, user: Pick<HandleUser, "id" | "githubLogin" | "handle">): Promise<string | null> {
  if (user.handle) return user.handle;
  const login = user.githubLogin;
  if (!login || (await availableTo(env, pool, login, user))) return null;
  try {
    const { rows } = await pool.query<{ handle: string }>(`UPDATE "user" SET handle = $1 WHERE id = $2 AND handle IS NULL RETURNING handle`, [login, user.id]);
    if (rows[0]) await pool.query(`DELETE FROM "handleHold" WHERE handle = lower($1)`, [login]);
    return rows[0]?.handle ?? (await userById(pool, user.id))?.handle ?? null;
  } catch {
    // Taken at the same moment (the unique index on lower(handle)).
    return null;
  }
}

/**
 * Set or change the account's handle. Changing it holds the old one for HANDLE_HOLD_MS, leading to
 * the new one; the account may take a held one of its own back. Changing only the case is free. The
 * account's row is locked while it changes, so two changes at once take turns and the second sees
 * the first.
 */
export async function setHandle(env: Env, pool: Pool, user: HandleUser, wanted: string, now = Date.now()): Promise<{ handle: string } | { problem: HandleProblem; retry_at?: string }> {
  const handle = wanted.trim();
  const client = await pool.connect();
  let open = false;
  const answer = async (result: { handle: string } | { problem: HandleProblem; retry_at?: string }) => {
    await client.query("ROLLBACK");
    open = false;
    return result;
  };
  try {
    await client.query("BEGIN");
    open = true;
    const { rows } = await client.query<Pick<HandleUser, "handle" | "handleChangedAt">>(`SELECT handle, "handleChangedAt" FROM "user" WHERE id = $1 FOR UPDATE`, [user.id]);
    const current = rows[0] ?? user;
    if (current.handle === handle) return await answer({ handle });
    const same = current.handle?.toLowerCase() === handle.toLowerCase();
    if (!same) {
      const problem = await availableTo(env, client, handle, user);
      if (problem) return await answer({ problem });
      const changed = current.handleChangedAt ? new Date(current.handleChangedAt).getTime() : null;
      if (current.handle && changed !== null && now - changed < HANDLE_CHANGE_MS) return await answer({ problem: "too_soon", retry_at: new Date(changed + HANDLE_CHANGE_MS).toISOString() });
    } else if (handleFormatProblem(handle)) {
      return await answer({ problem: "format" });
    }
    await client.query(`DELETE FROM "handleHold" WHERE handle = lower($1)`, [handle]);
    if (current.handle && !same) {
      await client.query(
        `INSERT INTO "handleHold" (handle, "userId", "expiresAt") VALUES (lower($1), $2, $3)
         ON CONFLICT (handle) DO UPDATE SET "userId" = excluded."userId", "expiresAt" = excluded."expiresAt"`,
        [current.handle, user.id, new Date(now + HANDLE_HOLD_MS)],
      );
    }
    // The first handle, and a change of case, start no wait for the next change.
    await client.query(`UPDATE "user" SET handle = $1, "handleChangedAt" = CASE WHEN $3::boolean THEN "handleChangedAt" ELSE $4 END WHERE id = $2`, [handle, user.id, same || !current.handle, new Date(now)]);
    await client.query("COMMIT");
    open = false;
    return { handle };
  } catch (e) {
    if (open) await client.query("ROLLBACK").catch(() => {});
    if (e instanceof Error && /unique|duplicate/i.test(e.message)) return { problem: "taken" };
    throw e;
  } finally {
    client.release();
  }
}

/** The account a handle names, or the handle it changed to when it is held for it; null for neither. */
export async function resolveHandle(pool: Pool, handle: string): Promise<{ user: HandleUser } | { moved: string } | null> {
  if (handleFormatProblem(handle) === "format") return null;
  const { rows } = await pool.query<HandleUser>(`SELECT ${COLUMNS} FROM "user" WHERE lower(handle) = lower($1)`, [handle]);
  if (rows[0]) return { user: rows[0] };
  const held = await pool.query<{ handle: string }>(
    `SELECT u.handle FROM "handleHold" h JOIN "user" u ON u.id = h."userId" WHERE h.handle = lower($1) AND h."expiresAt" > now() AND u.handle IS NOT NULL`,
    [handle],
  );
  return held.rows[0] ? { moved: held.rows[0].handle } : null;
}

/**
 * The account a handle names, as resolveHandle does; when nobody has it, an account with that GitHub
 * login and no handle yet gets its login now, so every GitHub account's page is at its login before
 * anyone opened their account page.
 */
export async function findHandle(env: Env, pool: Pool, handle: string): Promise<{ user: HandleUser } | { moved: string } | null> {
  const found = await resolveHandle(pool, handle);
  if (found || handleFormatProblem(handle)) return found;
  const { rows } = await pool.query<HandleUser>(`SELECT ${COLUMNS} FROM "user" WHERE lower("githubLogin") = lower($1) AND handle IS NULL ORDER BY "createdAt" LIMIT 1`, [handle]);
  if (!rows[0] || (await ensureHandle(env, pool, rows[0]))?.toLowerCase() !== handle.toLowerCase()) return null;
  return { user: (await userById(pool, rows[0].id))! };
}

/** Whether the card says the handle is the account's GitHub login. */
export const githubVerified = (user: Pick<HandleUser, "handle" | "githubLogin">) => Boolean(user.handle && user.githubLogin && user.handle.toLowerCase() === user.githubLogin.toLowerCase());
