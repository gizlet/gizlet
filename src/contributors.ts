import type { Pool } from "pg";
import { webListed } from "./db";
import { contributorRanking, officialProfile, type Account, type GitHubOwner, type SocialPlatform } from "./contributor-ranking";
import type { Env } from "./env";
import { currentSeason, fameParts, seasonStats, type RankingScope } from "./fame";

export type { RankingScope };

/**
 * Who has publicly listed gizlets eligible for Explore: the GitHub logins whose repositories have
 * them, and the accounts that own hosted ones (gizlet.io/<handle>/<slug>), with how many each.
 */
async function listedOwners(env: Env): Promise<{ owners: GitHubOwner[]; hosted: Map<string, number> }> {
  const [owners, hosted] = await env.DB.batch<GitHubOwner & { user_id: string }>([
    env.DB.prepare(
      `SELECT lower(g.owner) AS login, d.name, d.github_id, count(*) AS gizlets
       FROM gizlets g LEFT JOIN developers d ON d.login = g.owner COLLATE NOCASE
       WHERE g.private = 0 AND g.repo LIKE 'github.com/%' AND ${webListed("g")}
       GROUP BY lower(g.owner)`,
    ),
    env.DB.prepare(
      `SELECT h.owner_user_id AS user_id, count(*) AS gizlets
       FROM gizlets g JOIN hosted_gizlets h ON h.repo = g.repo AND h.deleted_at IS NULL
       WHERE g.private = 0 AND ${webListed("g")}
       GROUP BY h.owner_user_id`,
    ),
  ]);
  return { owners: owners!.results, hosted: new Map(hosted!.results.map((r) => [r.user_id, r.gizlets])) };
}

/**
 * The accounts that may stand behind a leaderboard row: those with GitHub linked to one of these
 * logins, and those owning hosted gizlets, with their linked GitHub, X and Discord accounts.
 */
async function accountsBehind(pool: Pool, logins: string[], hosted: Map<string, number>): Promise<Account[]> {
  const ids = [...hosted.keys()];
  if (!logins.length && !ids.length) return [];
  const linked = (provider: string) =>
    `LEFT JOIN LATERAL (SELECT a."accountId" FROM account a WHERE a."userId" = u.id AND a."providerId" = '${provider}' ORDER BY a."updatedAt" DESC LIMIT 1) ${provider} ON true`;
  const { rows } = await pool.query<Omit<Account, "hosted">>(
    `SELECT u.id AS user_id, u.name, u.handle,
       CASE WHEN github."accountId" IS NOT NULL THEN u."githubLogin" END AS github_login, github."accountId" AS github_id,
       u."xLogin" AS x_login, twitter."accountId" AS x_id,
       u."discordUsername" AS discord_username, discord."accountId" AS discord_id
     FROM "user" u
     ${linked("github")}
     ${linked("twitter")}
     ${linked("discord")}
     WHERE (github."accountId" IS NOT NULL AND lower(u."githubLogin") = ANY($1::text[])) OR u.id = ANY($2::text[])`,
    [logins, ids],
  );
  return rows.map((a) => ({ ...a, hosted: hosted.get(a.user_id) ?? 0 }));
}

/** The signed-in account's public gizlets, in its GitHub login's repositories and hosted, and its Fame this season, as its card shows it. */
export async function myContributions(env: Env, user: { id: string; githubLogin?: string | null }) {
  const login = user.githubLogin ?? null;
  const [gizlets, stats] = await Promise.all([
    env.DB.prepare(
      `SELECT count(*) AS n FROM gizlets g WHERE g.private = 0 AND ${webListed("g")}
         AND ((?1 IS NOT NULL AND lower(g.owner) = ?1 AND g.repo LIKE 'github.com/%') OR g.repo IN (SELECT repo FROM hosted_gizlets WHERE owner_user_id = ?2 AND deleted_at IS NULL))`,
    ).bind(login?.toLowerCase() ?? null, user.id).first<{ n: number }>(),
    currentSeason(env).then((season) => seasonStats(env, season, user.id, login)),
  ]);
  return { gizlets: gizlets?.n ?? 0, fame: stats.fame };
}

/**
 * A network's contributor leaderboard (src/contributor-ranking.ts): its accounts, ranked by their
 * Fame this season or over every season, the numbers their cards show.
 */
export async function socialContributors(env: Env, platform: SocialPlatform, pool: Pool | null, scope: RankingScope = "season") {
  const official = officialProfile(platform, env.GIZLET_X_URL);
  const excluded = official ? [official.url] : [];
  if (platform !== "github" && !pool) throw new Error("Social contributions require linked accounts");
  const { owners, hosted } = await listedOwners(env);
  const accounts = pool ? await accountsBehind(pool, owners.map((o) => o.login), hosted) : [];
  const logins = [...new Set([...owners.map((o) => o.login), ...accounts.flatMap((a) => (a.github_login ? [a.github_login.toLowerCase()] : []))])];
  const fame = await fameParts(env, logins, accounts.map((a) => a.user_id), scope);
  return { official, contributors: contributorRanking(platform, owners, accounts, fame, excluded) };
}
