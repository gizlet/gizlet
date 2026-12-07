/**
 * Staff roles: what an account may do on the site besides its own things, in the accounts' Postgres
 * (`"staffRole"`), by user id, read on every request so a revoked role stops at once.
 *
 * - `editor` writes and publishes the blog (src/blog.ts): the account page's Blog editor tab.
 * - `curator` sets apps' visibility (listed, published, unpublished): the Apps tab.
 * - `admin` does both, and gives existing accounts the other roles or takes them away: the Users tab.
 *
 * Admins are made only with the admin token (PUT /api/v1/admin/users/{id}/roles/admin,
 * scripts/role.sh), which is also how one is recovered.
 */
import type { Pool } from "pg";

export const ROLES = ["admin", "editor", "curator"] as const;
export type Role = (typeof ROLES)[number];
/** The roles admins give on the Users tab. */
export const GRANTABLE: readonly Role[] = ["editor", "curator"];

export const isRole = (v: unknown): v is Role => typeof v === "string" && (ROLES as readonly string[]).includes(v);

/** What a role lets its holder do; admins may do everything. */
export type Ability = "blog" | "apps" | "users";
const ABILITY: Record<Ability, Role | null> = { blog: "editor", apps: "curator", users: null };
export const can = (roles: readonly Role[], what: Ability) => roles.includes("admin") || (ABILITY[what] !== null && roles.includes(ABILITY[what]!));

const order = (roles: Role[]) => ROLES.filter((r) => roles.includes(r));

/** The account's roles. */
export async function rolesOf(pool: Pool, userId: string): Promise<Role[]> {
  const { rows } = await pool.query<{ role: Role }>(`SELECT role FROM "staffRole" WHERE "userId" = $1 FOR SHARE`, [userId]);
  return order(rows.map((r) => r.role));
}

export interface StaffUser {
  user_id: string;
  name: string;
  email: string;
  roles: Role[];
}

type Row = { id: string; name: string; email: string; roles: Role[] | null };
const staffUser = (r: Row): StaffUser => ({ user_id: r.id, name: r.name, email: r.email, roles: order(r.roles ?? []) });

const WITH_ROLES = `SELECT u.id, u.name, u.email, array_remove(array_agg(r.role), NULL) AS roles
  FROM "user" u LEFT JOIN "staffRole" r ON r."userId" = u.id`;

/** Everyone with a role, admins first. */
export async function staffMembers(pool: Pool): Promise<StaffUser[]> {
  const { rows } = await pool.query<Row>(
    `${WITH_ROLES} WHERE u.id IN (SELECT "userId" FROM "staffRole") GROUP BY u.id
      ORDER BY bool_or(r.role = 'admin') DESC, min(r."createdAt")`,
  );
  return rows.map(staffUser);
}

/** An account by its id, or by its email when `who` has an @, with its roles. */
export async function findStaffUser(pool: Pool, who: string): Promise<StaffUser | null> {
  const byEmail = who.includes("@");
  const { rows } = await pool.query<Row>(`${WITH_ROLES} WHERE ${byEmail ? "lower(u.email) = lower($1)" : "u.id = $1"} GROUP BY u.id`, [who.trim()]);
  return rows[0] ? staffUser(rows[0]) : null;
}

/** Give an account a role (`granted`) or take it away; null when there is no account with this id. */
export async function setRole(pool: Pool, userId: string, role: Role, granted: boolean, grantedBy: string | null): Promise<StaffUser | null> {
  const user = await findStaffUser(pool, userId);
  if (!user || user.user_id !== userId) return null;
  if (granted) {
    await pool.query(`INSERT INTO "staffRole" ("userId", role, "grantedBy") VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [userId, role, grantedBy]);
  } else {
    await pool.query(`DELETE FROM "staffRole" WHERE "userId" = $1 AND role = $2`, [userId, role]);
  }
  return { ...user, roles: order(granted ? [...user.roles, role] : user.roles.filter((r) => r !== role)) };
}
