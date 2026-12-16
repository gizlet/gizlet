/**
 * Staff roles: what an account may do in the standalone Staff Dashboard (`dashboard.gizlet.io`),
 * combining config-level `BOOTSTRAP_ADMINS` (`id:<userId>` or verified `email:<address>`) with
 * dynamic roles stored in the accounts' Postgres (`"staffRole"`), read on every request.
 *
 * - `editor` writes and publishes the blog.
 * - `curator` curates apps, releases, moderation, and handhelds.
 * - `admin` does all of the above and manages staff roles and users.
 *
 * Role grants are managed exclusively by `gizlet/gizlet-dashboard`.
 */
import type { Pool } from "pg";

export const ROLES = ["admin", "editor", "curator"] as const;
export type Role = (typeof ROLES)[number];

export const isRole = (v: unknown): v is Role => typeof v === "string" && (ROLES as readonly string[]).includes(v);

const order = (roles: readonly Role[]) => ROLES.filter((r) => roles.includes(r));

export interface BootstrapAdminsConfig {
  ids: ReadonlySet<string>;
  emails: ReadonlySet<string>;
}

export interface BootstrapMatchUser {
  id: string;
  email?: string | null;
  emailVerified?: boolean | null;
}

/**
 * Parse comma-separated `BOOTSTRAP_ADMINS` config (`id:<userId>` or `email:<address>`).
 * Explicitly ignores empty entries, bare values, and mutable fields such as `handle:` or `github:`.
 */
export function parseBootstrapAdmins(raw?: string | null): BootstrapAdminsConfig {
  const ids = new Set<string>();
  const emails = new Set<string>();
  if (!raw) return { ids, emails };
  for (const part of raw.split(",")) {
    const entry = part.trim();
    if (!entry) continue;
    const colon = entry.indexOf(":");
    if (colon <= 0) continue;
    const kind = entry.slice(0, colon).trim().toLowerCase();
    const value = entry.slice(colon + 1).trim();
    if (!value || /\s/.test(value)) continue;
    if (kind === "id") {
      ids.add(value);
    } else if (kind === "email" && value.includes("@")) {
      emails.add(value.toLowerCase());
    }
  }
  return { ids, emails };
}

function toBootstrapConfig(rawOrConfig?: string | null | BootstrapAdminsConfig): BootstrapAdminsConfig {
  if (rawOrConfig && typeof rawOrConfig === "object") return rawOrConfig;
  return parseBootstrapAdmins(rawOrConfig);
}

/**
 * Match a user against `BOOTSTRAP_ADMINS`:
 * - `id:<userId>` matches exact Better Auth `"user".id`
 * - `email:<address>` matches case-insensitive `"user".email` ONLY when `"emailVerified" === true`
 */
export function isBootstrapAdmin(
  user: BootstrapMatchUser | null | undefined,
  rawOrConfig?: string | null | BootstrapAdminsConfig,
): boolean {
  if (!user) return false;
  const cfg = toBootstrapConfig(rawOrConfig);
  if (cfg.ids.size === 0 && cfg.emails.size === 0) return false;
  if (user.id && cfg.ids.has(user.id)) return true;
  if (user.emailVerified === true && typeof user.email === "string") {
    const normalized = user.email.trim().toLowerCase();
    if (normalized && cfg.emails.has(normalized)) return true;
  }
  return false;
}

/** Overlay config-level Bootstrap Admin onto dynamic Postgres `"staffRole"` rows. */
export function effectiveRoles(dbRoles: readonly Role[], bootstrapAdmin: boolean): Role[] {
  return order(bootstrapAdmin ? ["admin", ...dbRoles] : dbRoles);
}

/** The account's database staff roles from Postgres `"staffRole"` with FOR SHARE. */
export async function dbRolesOf(pool: Pool, userId: string): Promise<Role[]> {
  const { rows } = await pool.query<{ role: Role }>(`SELECT role FROM "staffRole" WHERE "userId" = $1 FOR SHARE`, [userId]);
  return order(rows.map((r) => r.role));
}

/** The account's effective roles, overlaying `BOOTSTRAP_ADMINS` onto live Postgres `"staffRole"`. */
export async function rolesOf(
  pool: Pool,
  user: string | BootstrapMatchUser,
  bootstrapAdmins?: string | null | BootstrapAdminsConfig,
): Promise<Role[]> {
  const userId = typeof user === "string" ? user : user.id;
  const dbRoles = await dbRolesOf(pool, userId);
  const bootstrap = typeof user === "string" ? false : isBootstrapAdmin(user, bootstrapAdmins);
  return effectiveRoles(dbRoles, bootstrap);
}

export interface StaffUser {
  user_id: string;
  name: string;
  email: string;
  roles: Role[];
}

type Row = { id: string; name: string; email: string; emailVerified: boolean; roles: Role[] | null };
const staffUser = (r: Row, bootstrapAdmins?: string | null | BootstrapAdminsConfig): StaffUser => {
  const dbRoles = order(r.roles ?? []);
  const bootstrap = isBootstrapAdmin(
    { id: r.id, email: r.email, emailVerified: r.emailVerified === true },
    bootstrapAdmins,
  );
  return { user_id: r.id, name: r.name, email: r.email, roles: effectiveRoles(dbRoles, bootstrap) };
};

const WITH_ROLES = `SELECT u.id, u.name, u.email, u."emailVerified", array_remove(array_agg(r.role), NULL) AS roles
  FROM "user" u LEFT JOIN "staffRole" r ON r."userId" = u.id`;

/** An account by its id, or by its email when `who` has an @, with its roles (used by local dev test fixtures). */
export async function findStaffUser(
  pool: Pool,
  who: string,
  bootstrapAdmins?: string | null | BootstrapAdminsConfig,
): Promise<StaffUser | null> {
  const byEmail = who.includes("@");
  const { rows } = await pool.query<Row>(
    `${WITH_ROLES} WHERE ${byEmail ? "lower(u.email) = lower($1)" : "u.id = $1"} GROUP BY u.id`,
    [who.trim()],
  );
  return rows[0] ? staffUser(rows[0], bootstrapAdmins) : null;
}

/** Give an account a role (`granted`) or take it away; null when there is no account with this id (local dev test fixtures). */
export async function setRole(
  pool: Pool,
  userId: string,
  role: Role,
  granted: boolean,
  grantedBy: string | null,
  bootstrapAdmins?: string | null | BootstrapAdminsConfig,
): Promise<StaffUser | null> {
  const user = await findStaffUser(pool, userId, bootstrapAdmins);
  if (!user || user.user_id !== userId) return null;
  if (granted) {
    await pool.query(`INSERT INTO "staffRole" ("userId", role, "grantedBy") VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [userId, role, grantedBy]);
  } else {
    await pool.query(`DELETE FROM "staffRole" WHERE "userId" = $1 AND role = $2`, [userId, role]);
  }
  return findStaffUser(pool, userId, bootstrapAdmins);
}
