import type { Pool } from "pg";
import { webListed } from "./db";
import { contributorRanking, officialProfile, type Contribution, type LinkedHandle, type LinkedSocialAccount, type SocialPlatform } from "./contributor-ranking";
import type { Env } from "./env";
import { currentSeason, fameOfLogins, seasonStats, type RankingScope } from "./fame";

export type { RankingScope };

/**
 * Contributors: the GitHub accounts that own public gizlets eligible for Explore, with their Fame
 * (src/fame.ts) this season or over every season, the same numbers their cards and flames add up.
 */
export async function contributions(env: Env, pool: Pool | null, scope: RankingScope, owner?: string): Promise<Contribution[]> {
  const statement = env.DB.prepare(
    `SELECT lower(g.owner) AS login, d.name, d.github_id, count(*) AS gizlets
     FROM gizlets g LEFT JOIN developers d ON d.login = g.owner COLLATE NOCASE
     WHERE g.private = 0 AND ${webListed("g")}${owner ? " AND lower(g.owner) = ?" : ""}
     GROUP BY lower(g.owner)`,
  );
  const { results } = await (owner ? statement.bind(owner.toLowerCase()) : statement).all<Omit<Contribution, "fame">>();
  const fame = await fameOfLogins(env, pool, results.map((row) => row.login), scope);
  return results.map((row) => ({ login: row.login, name: row.name, github_id: row.github_id, gizlets: row.gizlets, fame: fame.get(row.login) ?? 0 }));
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
  if (platform === "github") return { official, contributors: contributorRanking(totals, platform, [], excluded, await linkedHandles(pool, totals.map((row) => row.login))) };
  if (!pool) throw new Error("Social contributions require linked accounts");
  if (!totals.length) return { official, contributors: [] };
  const provider = platform === "x" ? "twitter" : "discord";
  const field = platform === "x" ? "xLogin" : "discordUsername";
  const { rows } = await pool.query<LinkedSocialAccount>(
    `SELECT DISTINCT ON (u.id) u."githubLogin" AS github_login, github."accountId" AS github_id,
       u."${field}" AS social_login, social."accountId" AS social_id, u.handle
     FROM "user" u
     JOIN account github ON github."userId" = u.id AND github."providerId" = 'github'
     JOIN account social ON social."userId" = u.id AND social."providerId" = $1
     WHERE u."${field}" IS NOT NULL AND lower(u."githubLogin") = ANY($2::text[])
     ORDER BY u.id, github."updatedAt" DESC, social."updatedAt" DESC`,
    [provider, totals.map((row) => row.login)],
  );
  return { official, contributors: contributorRanking(totals, platform, rows, excluded) };
}
