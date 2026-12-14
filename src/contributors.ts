import type { Pool } from "pg";
import { webListed } from "./db";
import {
  contributorRanking,
  officialProfile,
  userFameRanking,
  type Account,
  type FameUserAccount,
  type GitHubOwner,
  type SocialPlatform,
} from "./contributor-ranking";
import type { Env } from "./env";
import { currentSeason, fameCandidates, fameParts, seasonStats, type RankingScope } from "./fame";
import { parseThresholds } from "./fame-rules";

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

/**
 * GitHub developer metadata (for renamed-login guards) and public listed gizlet counts for a
 * resolved set of accounts: logins for GitHub repositories, and user ids for hosted gizlets.
 */
async function ownerDetails(env: Env, logins: string[], userIds: string[]): Promise<{ owners: GitHubOwner[]; hosted: Map<string, number> }> {
  const loginsJson = JSON.stringify(logins);
  const usersJson = JSON.stringify(userIds);
  const [devs, ghCounts, hostedCounts] = await env.DB.batch<{ login: string; name: string | null; github_id: number | null; gizlets: number; user_id: string }>([
    env.DB.prepare("SELECT lower(login) AS login, name, github_id FROM developers WHERE login IN (SELECT value FROM json_each(?1))").bind(loginsJson),
    env.DB.prepare(
      `SELECT lower(g.owner) AS login, count(*) AS gizlets
       FROM gizlets g
       WHERE g.private = 0 AND g.repo LIKE 'github.com/%' AND ${webListed("g")} AND lower(g.owner) IN (SELECT value FROM json_each(?1))
       GROUP BY lower(g.owner)`,
    ).bind(loginsJson),
    env.DB.prepare(
      `SELECT h.owner_user_id AS user_id, count(*) AS gizlets
       FROM gizlets g JOIN hosted_gizlets h ON h.repo = g.repo AND h.deleted_at IS NULL
       WHERE g.private = 0 AND ${webListed("g")} AND h.owner_user_id IN (SELECT value FROM json_each(?1))
       GROUP BY h.owner_user_id`,
    ).bind(usersJson),
  ]);
  const countsByLogin = new Map(ghCounts!.results.map((r) => [r.login, r.gizlets]));
  const ownersMap = new Map<string, GitHubOwner>();
  for (const d of devs!.results) {
    ownersMap.set(d.login, { login: d.login, name: d.name, github_id: d.github_id, gizlets: countsByLogin.get(d.login) ?? 0 });
  }
  for (const [login, gizlets] of countsByLogin) {
    if (!ownersMap.has(login)) ownersMap.set(login, { login, name: null, github_id: null, gizlets });
  }
  return { owners: [...ownersMap.values()], hosted: new Map(hostedCounts!.results.map((r) => [r.user_id, r.gizlets])) };
}

/**
 * The Gizlet user Fame leaderboard: top 20 Gizlet accounts (with a public handle and Fame > 0),
 * ranked by this season's or all-time Fame, matching the numbers on their /@<handle> cards.
 */
export async function fameLeaderboard(env: Env, pool: Pool, scope: RankingScope = "season") {
  const { current, userIds, logins } = await fameCandidates(env, scope);
  const season = scope === "season" ? current.number : null;
  if (!userIds.length && !logins.length) return { season, users: [] };
  const { rows } = await pool.query<Omit<FameUserAccount, "hosted">>(
    `SELECT u.id AS user_id, u.name, u.handle,
       CASE WHEN github."accountId" IS NOT NULL THEN u."githubLogin" END AS github_login,
       github."accountId" AS github_id
     FROM "user" u
     LEFT JOIN LATERAL (
       SELECT a."accountId" FROM account a WHERE a."userId" = u.id AND a."providerId" = 'github' ORDER BY a."updatedAt" DESC LIMIT 1
     ) github ON true
     WHERE (u.handle IS NOT NULL AND u.id = ANY($1::text[]))
        OR (github."accountId" IS NOT NULL AND lower(u."githubLogin") = ANY($2::text[]))
     ORDER BY u."createdAt" ASC, u.id ASC`,
    [userIds, logins],
  );
  const publicRows = rows.filter((r) => r.handle !== null);
  if (!publicRows.length) return { season, users: [] };
  const resolvedIds = publicRows.map((r) => r.user_id);
  const resolvedLogins = [...new Set(publicRows.flatMap((r) => (r.github_login ? [r.github_login.toLowerCase()] : [])))];
  const [fame, details] = await Promise.all([fameParts(env, resolvedLogins, resolvedIds, scope), ownerDetails(env, resolvedLogins, resolvedIds)]);
  const accounts: FameUserAccount[] = rows.map((r) => ({ ...r, hosted: details.hosted.get(r.user_id) ?? 0 }));
  const thresholds = scope === "season" ? parseThresholds(current.tiers) : null;
  return { season, users: userFameRanking(details.owners, accounts, fame, thresholds) };
}
