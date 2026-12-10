import type { Pool } from "pg";
import { webListed } from "./db";
import { contributorRanking, officialProfile, type Contribution, type HostedOwner, type LinkedHandle, type LinkedSocialAccount, type SocialPlatform } from "./contributor-ranking";
import type { Env } from "./env";
import { currentSeason, fameOfLogins, seasonStats, type RankingScope } from "./fame";

export type { RankingScope };

/**
 * Contributors: the GitHub accounts that own public gizlets eligible for Explore, with their Fame
 * (src/fame.ts) this season or over every season, the same numbers their cards and flames add up.
 * An owner whose gizlets are all hosted (gizlet.io/<owner>/<slug>) is a handle, not a GitHub login:
 * its row carries the account that owns them (`hosted`).
 */
export async function contributions(env: Env, pool: Pool | null, scope: RankingScope, owner?: string): Promise<Contribution[]> {
  const statement = env.DB.prepare(
    `SELECT lower(g.owner) AS login, d.name, d.github_id, count(*) AS gizlets,
       CASE WHEN count(h.repo) = count(*) THEN max(h.owner_user_id) END AS hosted_by
     FROM gizlets g LEFT JOIN developers d ON d.login = g.owner COLLATE NOCASE
       LEFT JOIN hosted_gizlets h ON h.repo = g.repo
     WHERE g.private = 0 AND ${webListed("g")}${owner ? " AND lower(g.owner) = ?" : ""}
     GROUP BY lower(g.owner)`,
  );
  const { results } = await (owner ? statement.bind(owner.toLowerCase()) : statement).all<Omit<Contribution, "fame" | "hosted"> & { hosted_by: string | null }>();
  const [fame, owners] = await Promise.all([
    fameOfLogins(env, pool, results.map((row) => row.login), scope),
    hostedOwners(pool, results.flatMap((row) => (row.hosted_by ? [row.hosted_by] : []))),
  ]);
  return results.map((row) => ({
    login: row.login,
    name: row.name,
    github_id: row.github_id,
    gizlets: row.gizlets,
    fame: fame.get(row.login) ?? 0,
    ...(row.hosted_by ? { hosted: owners.get(row.hosted_by) ?? { user_id: row.hosted_by, name: null, handle: null, github_login: null } } : {}),
  }));
}

/** The accounts that own hosted gizlets: their names, handles now, and linked GitHub logins. */
async function hostedOwners(pool: Pool | null, ids: string[]): Promise<Map<string, HostedOwner>> {
  if (!pool || !ids.length) return new Map();
  const { rows } = await pool.query<HostedOwner>(
    `SELECT u.id AS user_id, u.name, u.handle,
       CASE WHEN EXISTS (SELECT 1 FROM account github WHERE github."userId" = u.id AND github."providerId" = 'github') THEN u."githubLogin" END AS github_login
     FROM "user" u WHERE u.id = ANY($1::text[])`,
    [[...new Set(ids)]],
  );
  return new Map(rows.map((owner) => [owner.user_id, owner]));
}

/** The signed-in account's public gizlets and its Fame this season, as its card shows it. */
export async function myContributions(env: Env, user: { id: string; githubLogin?: string | null }) {
  const login = user.githubLogin ?? null;
  const [gizlets, stats] = await Promise.all([
    login
      ? env.DB.prepare(`SELECT count(*) AS n FROM gizlets g WHERE g.private = 0 AND ${webListed("g")} AND lower(g.owner) = ?`).bind(login.toLowerCase()).first<{ n: number }>()
      : null,
    currentSeason(env).then((season) => seasonStats(env, season, user.id, login)),
  ]);
  return { gizlets: gizlets?.n ?? 0, fame: stats.fame };
}

/** The handles of the accounts linked to these GitHub logins, for their pages (gizlet.io/@<handle>). */
async function linkedHandles(pool: Pool | null, logins: string[]): Promise<LinkedHandle[]> {
  if (!pool || !logins.length) return [];
  const { rows } = await pool.query<LinkedHandle>(
    `SELECT DISTINCT ON (u.id) u."githubLogin" AS github_login, github."accountId" AS github_id, u.handle
     FROM "user" u
     JOIN account github ON github."userId" = u.id AND github."providerId" = 'github'
     WHERE u.handle IS NOT NULL AND lower(u."githubLogin") = ANY($1::text[])
     ORDER BY u.id, github."updatedAt" DESC`,
    [logins.map((login) => login.toLowerCase())],
  );
  return rows;
}

export async function socialContributors(env: Env, platform: SocialPlatform, pool: Pool | null, scope: RankingScope = "season") {
  const totals = await contributions(env, pool, scope);
  const official = officialProfile(platform, env.GIZLET_X_URL);
  const excluded = official ? [official.url] : [];
  // A hosted owner's account is found by its id, not by its handle as a GitHub login.
  const githubLogins = totals.filter((row) => !row.hosted).map((row) => row.login);
  if (platform === "github") return { official, contributors: contributorRanking(totals, platform, [], excluded, await linkedHandles(pool, githubLogins)) };
  if (!pool) throw new Error("Social contributions require linked accounts");
  if (!totals.length) return { official, contributors: [] };
  const hostedUsers = totals.flatMap((row) => (row.hosted ? [row.hosted.user_id] : []));
  const provider = platform === "x" ? "twitter" : "discord";
  const field = platform === "x" ? "xLogin" : "discordUsername";
  // GitHub owners' accounts by their linked GitHub logins (contributorRanking checks the GitHub id);
  // hosted owners' by id, GitHub linked or not.
  const { rows } = await pool.query<LinkedSocialAccount>(
    `SELECT DISTINCT ON (u.id) u.id AS user_id, u."githubLogin" AS github_login, github."accountId" AS github_id,
       u."${field}" AS social_login, social."accountId" AS social_id, u.handle
     FROM "user" u
     LEFT JOIN account github ON github."userId" = u.id AND github."providerId" = 'github'
     JOIN account social ON social."userId" = u.id AND social."providerId" = $1
     WHERE u."${field}" IS NOT NULL AND (lower(u."githubLogin") = ANY($2::text[]) OR u.id = ANY($3::text[]))
     ORDER BY u.id, github."updatedAt" DESC NULLS LAST, social."updatedAt" DESC`,
    [provider, githubLogins, hostedUsers],
  );
  return { official, contributors: contributorRanking(totals, platform, rows, excluded) };
}
