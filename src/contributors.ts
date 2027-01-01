import type { Pool } from "pg";
import { webListed } from "./db.ts";
import {
  contributorRanking,
  officialProfile,
  userFameRanking,
  type Account,
  type AccountSocialEntry,
  type FameUserAccount,
  type GitHubOwner,
  type RankedFameUser,
  type SocialPlatform,
} from "./contributor-ranking.ts";
import type { Env } from "./env";
import { currentSeason, fameCandidatePage, fameParts, seasonStats, type FameCandidateSource, type RankingScope, type SeasonRow } from "./fame.ts";
import { parseThresholds, TIERS, tierIndex } from "./fame-rules.ts";
import { pgRead, pgWrite, queryAll, queryOne } from "./pg.ts";
import {
  buildPublicSocials,
  loadSocialLinksByUsers,
  safeHttpsImage,
  type EditableSocialPlatform,
} from "./social-profiles.ts";

export type { RankingScope };

/**
 * Who has publicly listed gizlets eligible for Explore: the GitHub logins whose repositories have
 * them, and the accounts that own hosted ones (gizlet.io/<handle>/<slug>), with how many each.
 */
async function listedOwners(env: Env): Promise<{ owners: GitHubOwner[]; hosted: Map<string, number> }> {
  const db = pgRead(env);
  const avatarBase = env.STORE_ART_ORIGIN ?? env.DL_ORIGIN;
  const [ownersRaw, hosted] = await Promise.all([
    queryAll<{ login: string; name: string | null; github_id: number | null; avatar: string | null; gizlets: number }>(
      db,
      `SELECT lower(g.owner) AS login, MAX(d.name) AS name, MAX(d.github_id) AS github_id, MAX(d.avatar) AS avatar, count(*) AS gizlets
       FROM gizlets g LEFT JOIN developers d ON lower(d.login) = lower(g.owner)
       WHERE g.private = false AND g.repo LIKE 'github.com/%' AND ${webListed("g")}
       GROUP BY lower(g.owner)`,
    ),
    queryAll<{ user_id: string; gizlets: number }>(
      db,
      `SELECT h.owner_user_id AS user_id, count(*) AS gizlets
       FROM gizlets g JOIN hosted_gizlets h ON h.repo = g.repo AND h.deleted_at IS NULL
       WHERE g.private = false AND ${webListed("g")} AND h.owner_user_id IS NOT NULL
       GROUP BY h.owner_user_id`,
    ),
  ]);
  const owners: GitHubOwner[] = ownersRaw.map((o) => ({
    login: o.login,
    name: o.name,
    github_id: o.github_id,
    gizlets: o.gizlets,
    avatar_url: o.avatar ? `${avatarBase}/developers/github.com/${o.login}/${o.avatar.split("/").pop()}` : null,
  }));
  return { owners, hosted: new Map(hosted.map((r) => [r.user_id, r.gizlets])) };
}

/**
 * The accounts that may stand behind a leaderboard row: those with GitHub linked to one of these
 * logins, and those owning hosted gizlets, along with their self-declared `user_social_links`.
 */
async function accountsBehind(pool: Pool, logins: string[], hosted: Map<string, number>): Promise<Account[]> {
  const ids = [...hosted.keys()];
  if (!logins.length && !ids.length) return [];
  const { rows } = await pool.query<{
    user_id: string;
    name: string | null;
    handle: string | null;
    image: string | null;
    github_login: string | null;
    github_id: string | null;
  }>(
    `SELECT u.id AS user_id, u.name, u.handle, u.image,
       CASE WHEN github."accountId" IS NOT NULL THEN u."githubLogin" END AS github_login,
       github."accountId" AS github_id
     FROM "user" u
     LEFT JOIN LATERAL (
       SELECT a."accountId" FROM account a WHERE a."userId" = u.id AND a."providerId" = 'github' ORDER BY a."updatedAt" DESC LIMIT 1
     ) github ON true
     WHERE (github."accountId" IS NOT NULL AND lower(u."githubLogin") = ANY($1::text[])) OR u.id = ANY($2::text[])`,
    [logins, ids],
  );
  const socialMap = await loadSocialLinksByUsers(pool, rows.map((r) => r.user_id));
  return rows.map((a) => {
    const socials: Partial<Record<EditableSocialPlatform, AccountSocialEntry>> = {};
    for (const s of socialMap.get(a.user_id) ?? []) {
      socials[s.platform] = { handle: s.handle, url: s.url };
    }
    return {
      user_id: a.user_id,
      name: a.name,
      handle: a.handle,
      github_login: a.github_login,
      github_id: a.github_id,
      avatar_url: safeHttpsImage(a.image),
      socials,
      hosted: hosted.get(a.user_id) ?? 0,
    };
  });
}

/** The signed-in account's public gizlets, in its GitHub login's repositories and hosted, and its Fame this season, as its card shows it. */
export async function myContributions(env: Env, user: { id: string; githubLogin?: string | null }) {
  const login = user.githubLogin ?? null;
  const [gizlets, stats] = await Promise.all([
    queryOne<{ n: number }>(
      pgWrite(env),
      `SELECT count(*) AS n FROM gizlets g WHERE g.private = false AND ${webListed("g")}
         AND (($1::text IS NOT NULL AND lower(g.owner) = $1 AND g.repo LIKE 'github.com/%')
           OR g.repo IN (SELECT repo FROM hosted_gizlets WHERE owner_user_id = $2 AND deleted_at IS NULL))`,
      [login?.toLowerCase() ?? null, user.id],
    ),
    currentSeason(env).then((season) => seasonStats(env, season, user.id, login)),
  ]);
  return { gizlets: gizlets?.n ?? 0, fame: stats.fame };
}

/**
 * A network's contributor leaderboard (src/contributor-ranking.ts): its accounts, ranked by their
 * Fame this season or over every season, the numbers their cards show.
 */
export async function socialContributors(
  env: Env,
  platform: SocialPlatform,
  pool: Pool | null,
  scope: RankingScope = "season",
  limit = 20,
) {
  const official = officialProfile(platform, env);
  const excluded = official ? [official.url] : [];
  if (platform !== "github" && !pool) throw new Error("Social contributions require linked accounts");
  const { owners, hosted } = await listedOwners(env);
  const accounts = pool ? await accountsBehind(pool, owners.map((o) => o.login), hosted) : [];
  const logins = [...new Set([...owners.map((o) => o.login), ...accounts.flatMap((a) => (a.github_login ? [a.github_login.toLowerCase()] : []))])];
  const fame = await fameParts(env, logins, accounts.map((a) => a.user_id), scope);
  return { official, contributors: contributorRanking(platform, owners, accounts, fame, excluded, limit) };
}

/**
 * GitHub developer metadata (for renamed-login guards) and public listed gizlet counts for a
 * resolved set of accounts: logins for GitHub repositories, and user ids for hosted gizlets.
 */
async function ownerDetails(env: Env, logins: string[], userIds: string[]): Promise<{ owners: GitHubOwner[]; hosted: Map<string, number> }> {
  const db = pgRead(env);
  const lowerLogins = logins.map((l) => l.toLowerCase());
  const [devs, ghCounts, hostedCounts] = await Promise.all([
    lowerLogins.length
      ? queryAll<{ login: string; name: string | null; github_id: number | null }>(
          db,
          "SELECT lower(login) AS login, name, github_id FROM developers WHERE lower(login) = ANY($1::text[])",
          [lowerLogins],
        )
      : Promise.resolve([]),
    lowerLogins.length
      ? queryAll<{ login: string; gizlets: number }>(
          db,
          `SELECT lower(g.owner) AS login, count(*) AS gizlets
           FROM gizlets g
           WHERE g.private = false AND g.repo LIKE 'github.com/%' AND ${webListed("g")} AND lower(g.owner) = ANY($1::text[])
           GROUP BY lower(g.owner)`,
          [lowerLogins],
        )
      : Promise.resolve([]),
    userIds.length
      ? queryAll<{ user_id: string; gizlets: number }>(
          db,
          `SELECT h.owner_user_id AS user_id, count(*) AS gizlets
           FROM gizlets g JOIN hosted_gizlets h ON h.repo = g.repo AND h.deleted_at IS NULL
           WHERE g.private = false AND ${webListed("g")} AND h.owner_user_id = ANY($1::text[])
           GROUP BY h.owner_user_id`,
          [userIds],
        )
      : Promise.resolve([]),
  ]);
  const countsByLogin = new Map(ghCounts.map((r) => [r.login, r.gizlets]));
  const ownersMap = new Map<string, GitHubOwner>();
  for (const d of devs) {
    ownersMap.set(d.login, { login: d.login, name: d.name, github_id: d.github_id, gizlets: countsByLogin.get(d.login) ?? 0 });
  }
  for (const [login, gizlets] of countsByLogin) {
    if (!ownersMap.has(login)) ownersMap.set(login, { login, name: null, github_id: null, gizlets });
  }
  return { owners: [...ownersMap.values()], hosted: new Map(hostedCounts.map((r) => [r.user_id, r.gizlets])) };
}

/**
 * Hydrate the top-N Fame leaderboard rows with live `socials` and `avatar_url` in one batch query.
 * Called identically from both the MV path and the live path so `mv_fame_leaderboard` parity holds
 * and social edits show up immediately without waiting for an MV refresh.
 */
async function hydrateFameUsers(
  pool: Pool,
  users: RankedFameUser[],
  userIdByHandle: Map<string, { user_id: string; github_login: string | null }>,
): Promise<RankedFameUser[]> {
  if (!users.length) return users;
  const ids = users.map((u) => userIdByHandle.get(u.handle.toLowerCase())?.user_id).filter((id): id is string => Boolean(id));
  if (!ids.length) return users.map((u) => ({ ...u, avatar_url: null, socials: [] }));
  const [socialMap, imagesRes] = await Promise.all([
    loadSocialLinksByUsers(pool, ids),
    pool.query<{ id: string; image: string | null; github_login: string | null }>(
      `SELECT u.id, u.image,
         CASE WHEN gh."accountId" IS NOT NULL THEN u."githubLogin" END AS github_login
       FROM "user" u
       LEFT JOIN LATERAL (
         SELECT a."accountId" FROM account a WHERE a."userId" = u.id AND a."providerId" = 'github' ORDER BY a."updatedAt" DESC LIMIT 1
       ) gh ON true
       WHERE u.id = ANY($1::text[])`,
      [ids],
    ),
  ]);
  const infoById = new Map(imagesRes.rows.map((r) => [r.id, r]));
  return users.map((u) => {
    const meta = userIdByHandle.get(u.handle.toLowerCase());
    const info = meta ? infoById.get(meta.user_id) : undefined;
    const rows = meta ? (socialMap.get(meta.user_id) ?? []) : [];
    // Treat an existing live user row's null github_login as authoritative so unlinking GitHub
    // immediately removes the verified GitHub badge before mv_fame_leaderboard refreshes.
    const githubLogin = info ? info.github_login : (meta?.github_login ?? null);
    const verified = info ? Boolean(githubLogin && u.handle.toLowerCase() === githubLogin.toLowerCase()) : u.verified;
    return {
      ...u,
      verified,
      avatar_url: safeHttpsImage(info?.image),
      socials: buildPublicSocials(githubLogin, rows),
    };
  });
}

const FAME_LEADERBOARD_LIMIT = 20;
const FAME_CANDIDATE_PAGE = 200;
const FAME_CANDIDATE_MAX_PAGES = 50;
const FAME_SOURCES: readonly FameCandidateSource[] = ["own", "hosted", "github"];

/**
 * The Gizlet user Fame leaderboard: top `limit` (default 20, max 100) Gizlet accounts with a
 * public handle and Fame > 0, ranked by this season's or all-time Fame, with live social badges.
 */
export async function fameLeaderboard(
  env: Env,
  pool: Pool,
  scope: RankingScope = "season",
  {
    limit = FAME_LEADERBOARD_LIMIT,
    pageSize = FAME_CANDIDATE_PAGE,
    maxPages = FAME_CANDIDATE_MAX_PAGES,
  }: { limit?: number; pageSize?: number; maxPages?: number } = {},
) {
  const cap = Math.max(1, Math.min(100, Math.floor(limit)));
  // Fast O(1) materialized view path in production (refreshed periodically by cron & cutover).
  if (env.DEV_HOST_OVERRIDE !== "1" && pageSize === FAME_CANDIDATE_PAGE && maxPages === FAME_CANDIDATE_MAX_PAGES) {
    const db = pgRead(env);
    const refreshed = await queryOne<{ ok: number }>(
      db,
      "SELECT 1 AS ok FROM system_state WHERE key = 'fame_leaderboard_refreshed' AND updated_at > to_timestamp(0)",
    );
    if (refreshed) {
      const mvScope = scope === "season" ? "season" : "all";
      const [cur, rows] = await Promise.all([
        scope === "season" ? currentSeason(env) : Promise.resolve(null),
        queryAll<{ user_id: string; handle: string; name: string | null; github_login: string | null; fame: number; gizlets: number }>(
          db,
          `SELECT user_id, handle, name, github_login, fame, gizlets
             FROM mv_fame_leaderboard
            WHERE scope = $1
            ORDER BY fame DESC, gizlets DESC, created_at ASC, user_id ASC
            LIMIT $2`,
          [mvScope, cap],
        ),
      ]);
      const thresholds = cur ? parseThresholds(cur.tiers) : null;
      const metaByHandle = new Map(rows.map((r) => [r.handle.toLowerCase(), { user_id: r.user_id, github_login: r.github_login }]));
      const baseUsers: RankedFameUser[] = rows.map((r, i) => ({
        rank: i + 1,
        handle: r.handle,
        name: r.name?.trim() || r.handle,
        page: `/@${r.handle}`,
        fame: r.fame,
        tier: thresholds ? TIERS[tierIndex(r.fame, thresholds)]!.key : null,
        gizlets: r.gizlets,
        verified: Boolean(r.github_login && r.handle.toLowerCase() === r.github_login.toLowerCase()),
      }));
      const users = await hydrateFameUsers(pool, baseUsers, metaByHandle);
      return { season: cur?.number ?? null, users };
    }
  }

  const offsets: Record<FameCandidateSource, number> = { own: 0, hosted: 0, github: 0 };
  const exhausted: Record<FameCandidateSource, boolean> = { own: false, hosted: false, github: false };
  const floor: Record<FameCandidateSource, number> = { own: 0, hosted: 0, github: 0 };
  const seenIds = new Set<string>();
  const seenLogins = new Set<string>();
  const resolved = new Map<string, Omit<FameUserAccount, "hosted"> & { created_at: number }>();
  const fame: { byLogin: Map<string, number>; byAccount: Map<string, number> } = { byLogin: new Map(), byAccount: new Map() };
  const ownersMap = new Map<string, GitHubOwner>();
  const hostedMap = new Map<string, number>();

  let currentSeasonRow: SeasonRow | null = null;
  let ranked: RankedFameUser[] = [];

  for (let page = 0; page < maxPages; page++) {
    const activeOffsets: Partial<Record<FameCandidateSource, number>> = {};
    for (const s of FAME_SOURCES) if (!exhausted[s]) activeOffsets[s] = offsets[s];
    if (!Object.keys(activeOffsets).length) break;

    const { current, pages } = await fameCandidatePage(env, scope, activeOffsets, pageSize);
    currentSeasonRow = current;

    const batchIds: string[] = [];
    const batchLogins: string[] = [];
    for (const s of FAME_SOURCES) {
      const rows = pages[s];
      if (!rows) continue;
      offsets[s] += rows.length;
      if (rows.length < pageSize) {
        exhausted[s] = true;
        floor[s] = 0;
      } else {
        floor[s] = rows[rows.length - 1]!.p;
      }
      for (const r of rows) {
        if (s === "github") {
          const login = r.k.toLowerCase();
          if (!seenLogins.has(login)) {
            seenLogins.add(login);
            batchLogins.push(login);
          }
        } else if (!seenIds.has(r.k)) {
          seenIds.add(r.k);
          batchIds.push(r.k);
        }
      }
    }

    if (batchIds.length || batchLogins.length) {
      const { rows } = await pool.query<Omit<FameUserAccount, "hosted"> & { created_at?: string | Date }>(
        `SELECT u.id AS user_id, u.name, u.handle, u."createdAt" AS created_at,
           CASE WHEN github."accountId" IS NOT NULL THEN u."githubLogin" END AS github_login,
           github."accountId" AS github_id
         FROM "user" u
         LEFT JOIN LATERAL (
           SELECT a."accountId" FROM account a WHERE a."userId" = u.id AND a."providerId" = 'github' ORDER BY a."updatedAt" DESC LIMIT 1
         ) github ON true
         WHERE (u.handle IS NOT NULL AND u.id = ANY($1::text[]))
            OR (github."accountId" IS NOT NULL AND lower(u."githubLogin") = ANY($2::text[]))
         ORDER BY u."createdAt" ASC, u.id ASC`,
        [batchIds, batchLogins],
      );
      const newlyResolvedIds: string[] = [];
      const newlyResolvedLogins: string[] = [];
      for (const r of rows) {
        if (!resolved.has(r.user_id)) {
          const createdAt = r.created_at instanceof Date ? r.created_at.getTime() : Date.parse(String(r.created_at ?? "")) || 0;
          resolved.set(r.user_id, {
            user_id: r.user_id,
            name: r.name,
            handle: r.handle,
            github_login: r.github_login,
            github_id: r.github_id,
            created_at: createdAt,
          });
        }
        if (r.handle !== null) {
          if (!fame.byAccount.has(r.user_id)) newlyResolvedIds.push(r.user_id);
          const login = r.github_login?.toLowerCase();
          if (login && !fame.byLogin.has(login)) newlyResolvedLogins.push(login);
        }
      }
      const uniqueNewIds = [...new Set(newlyResolvedIds)];
      const uniqueNewLogins = [...new Set(newlyResolvedLogins)];
      if (uniqueNewIds.length || uniqueNewLogins.length) {
        const [parts, details] = await Promise.all([
          fameParts(env, uniqueNewLogins, uniqueNewIds, scope),
          ownerDetails(env, uniqueNewLogins, uniqueNewIds),
        ]);
        for (const [k, v] of parts.byAccount) fame.byAccount.set(k, v);
        for (const [k, v] of parts.byLogin) fame.byLogin.set(k, v);
        for (const o of details.owners) ownersMap.set(o.login, o);
        for (const [k, v] of details.hosted) hostedMap.set(k, v);
      }
    }

    const orderedAccounts: FameUserAccount[] = [...resolved.values()]
      .sort((a, b) => a.created_at - b.created_at || a.user_id.localeCompare(b.user_id, "en"))
      .map(({ created_at: _, ...a }) => ({ ...a, hosted: hostedMap.get(a.user_id) ?? 0 }));
    const thresholds = scope === "season" ? parseThresholds(current.tiers) : null;
    ranked = userFameRanking([...ownersMap.values()], orderedAccounts, fame, thresholds, cap);

    const upperBound = floor.own + floor.hosted + floor.github;
    if (FAME_SOURCES.every((s) => exhausted[s]) || (ranked.length >= cap && ranked[cap - 1]!.fame > upperBound)) {
      break;
    }
  }

  const metaByHandle = new Map<string, { user_id: string; github_login: string | null }>();
  for (const r of resolved.values()) {
    if (r.handle) metaByHandle.set(r.handle.toLowerCase(), { user_id: r.user_id, github_login: r.github_login });
  }
  const users = await hydrateFameUsers(pool, ranked, metaByHandle);
  const season = scope === "season" ? (currentSeasonRow?.number ?? (await currentSeason(env)).number) : null;
  return { season, users };
}
