import type { Pool } from "pg";
import { fame, webListed } from "./db";
import { contributorRanking, officialProfile, type Contribution, type LinkedSocialAccount, type SocialPlatform } from "./contributor-ranking";
import type { Env } from "./env";

export async function contributions(env: Env, owner?: string): Promise<Contribution[]> {
  const statement = env.DB.prepare(
    `SELECT lower(g.owner) AS login, d.name, d.github_id, count(*) AS gizlets,
       sum(g.downloads) AS downloads, sum(g.like_count) AS like_count, sum(g.comment_count) AS comment_count
     FROM gizlets g LEFT JOIN developers d ON d.login = g.owner COLLATE NOCASE
     WHERE g.private = 0 AND ${webListed("g")}${owner ? " AND lower(g.owner) = ?" : ""}
     GROUP BY lower(g.owner)`,
  );
  const { results } = await (owner ? statement.bind(owner.toLowerCase()) : statement)
    .all<Omit<Contribution, "fame"> & { downloads: number; like_count: number; comment_count: number }>();
  return results.map((row) => ({ login: row.login, name: row.name, github_id: row.github_id, gizlets: row.gizlets, fame: fame(row) }));
}

export async function myContributions(env: Env, login: string | null | undefined) {
  const row = login ? (await contributions(env, login))[0] : undefined;
  return { gizlets: row?.gizlets ?? 0, fame: row?.fame ?? 0 };
}

export async function socialContributors(env: Env, platform: SocialPlatform, pool?: Pool) {
  const totals = await contributions(env);
  const official = officialProfile(platform, env.GIZLET_X_URL);
  const excluded = official ? [official.url] : [];
  if (platform === "github") return { official, contributors: contributorRanking(totals, platform, [], excluded) };
  if (!pool) throw new Error("Social contributions require linked accounts");
  if (!totals.length) return { official, contributors: [] };
  const provider = platform === "x" ? "twitter" : "discord";
  const field = platform === "x" ? "xLogin" : "discordUsername";
  const { rows } = await pool.query<LinkedSocialAccount>(
    `SELECT DISTINCT ON (u.id) u."githubLogin" AS github_login, github."accountId" AS github_id,
       u."${field}" AS social_login, social."accountId" AS social_id
     FROM "user" u
     JOIN account github ON github."userId" = u.id AND github."providerId" = 'github'
     JOIN account social ON social."userId" = u.id AND social."providerId" = $1
     WHERE u."${field}" IS NOT NULL AND lower(u."githubLogin") = ANY($2::text[])
     ORDER BY u.id, github."updatedAt" DESC, social."updatedAt" DESC`,
    [provider, totals.map((row) => row.login)],
  );
  return { official, contributors: contributorRanking(totals, platform, rows, excluded) };
}
