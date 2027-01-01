/**
 * Creator leaderboards across all 9 social platforms (GitHub OAuth + 8 profile-managed social
 * platforms) and the overall Gizlet user Fame leaderboard. Pure ranking logic with no storage,
 * unit-tested directly in `tests/unit/contributor-ranking.test.ts`.
 */
import { DISCORD_URL, GITHUB_URL, GIZLET_PAGE } from "../public/static/app/ui.js";
import { formatSocialMention } from "../public/static/app/social-platforms.js";
import { TIERS, tierIndex, type TierKey } from "./fame-rules.ts";
import {
  normalizeOfficialPlatformUrl,
  type EditableSocialPlatform,
  type PublicSocialLink,
  type SocialPlatform,
} from "./social-profiles.ts";

export type { SocialPlatform };

/** A GitHub login with publicly listed gizlets in its repositories. */
export interface GitHubOwner {
  /** Lowercase. */
  login: string;
  /** Its GitHub profile's name. */
  name: string | null;
  /** The GitHub account's id when its gizlets were indexed. */
  github_id: number | null;
  gizlets: number;
  /** Public avatar URL (R2 cached developer avatar, if available). */
  avatar_url?: string | null;
}

export interface AccountSocialEntry {
  handle: string;
  url: string;
}

/** A Gizlet account that may stand behind a leaderboard row. */
export interface Account {
  user_id: string;
  name: string | null;
  handle: string | null;
  /** Set only with GitHub linked; `github_id` is that GitHub account's id. */
  github_login: string | null;
  github_id: string | null;
  /** Public HTTPS avatar URL if available. */
  avatar_url?: string | null;
  /** Self-declared profile links from `user_social_links`, keyed by platform. */
  socials: Partial<Record<EditableSocialPlatform, AccountSocialEntry>>;
  /** Its publicly listed hosted gizlets (gizlet.io/<handle>/<slug>). */
  hosted: number;
}

/**
 * Fame in its two parts (src/fame.ts fameParts): by the GitHub login (lowercase) whose repositories
 * hold the gizlets, and by account, what it did and the gizlets it hosts.
 */
export interface FameParts {
  byLogin: Map<string, number>;
  byAccount: Map<string, number>;
}

export interface RankedEntry {
  rank: number;
  /** The creator's handle on the network (without leading `@`). */
  login: string;
  /** `@<login>` for direct social mention / promo workflows. */
  mention: string;
  name: string;
  /** Canonical HTTPS profile URL on the network. */
  url: string;
  /** Its page on Gizlet (`/@<handle>` or `/github.com/<login>`). */
  page: string;
  avatar_url: string | null;
  /** True for OAuth-verified GitHub accounts; false for self-declared profile links. */
  verified: boolean;
  gizlets: number;
  fame: number;
}

export interface OfficialUrlConfig {
  GIZLET_X_URL?: string;
  GIZLET_BILIBILI_URL?: string;
  GIZLET_XIAOHONGSHU_URL?: string;
  GIZLET_DOUYIN_URL?: string;
  GIZLET_YOUTUBE_URL?: string;
  GIZLET_TIKTOK_URL?: string;
  GIZLET_WEIBO_URL?: string;
}

const OFFICIAL_ENV_KEY: Partial<Record<EditableSocialPlatform, keyof OfficialUrlConfig>> = {
  x: "GIZLET_X_URL",
  bilibili: "GIZLET_BILIBILI_URL",
  xiaohongshu: "GIZLET_XIAOHONGSHU_URL",
  douyin: "GIZLET_DOUYIN_URL",
  youtube: "GIZLET_YOUTUBE_URL",
  tiktok: "GIZLET_TIKTOK_URL",
  weibo: "GIZLET_WEIBO_URL",
};

/**
 * The pinned official Gizlet account on a platform (rank 0), or null when none is configured.
 * Accepts either a plain URL string (legacy X call sites) or an `OfficialUrlConfig` bag.
 */
export function officialProfile(platform: SocialPlatform, config?: string | OfficialUrlConfig) {
  if (platform === "github") {
    return { rank: 0, official: true as const, name: "Gizlet", login: "gizlet", url: GITHUB_URL, page: GIZLET_PAGE };
  }
  if (platform === "discord") {
    return { rank: 0, official: true as const, name: "Gizlet", login: "gizlet", url: DISCORD_URL, page: GIZLET_PAGE };
  }
  const raw = typeof config === "string"
    ? (platform === "x" ? config : undefined)
    : (OFFICIAL_ENV_KEY[platform] ? config?.[OFFICIAL_ENV_KEY[platform]!] : undefined);
  const parsed = normalizeOfficialPlatformUrl(platform, raw);
  if (!parsed) return null;
  return {
    rank: 0,
    official: true as const,
    name: "Gizlet",
    login: parsed.handle,
    url: parsed.url,
    page: GIZLET_PAGE,
  };
}

/**
 * A network's creator leaderboard (top `limit`, default 20, max 100).
 * - `github`: every GitHub login with publicly listed gizlets (repo or linked hosted), `verified: true`.
 * - Other 8 platforms: every Gizlet account with listed gizlets that declared that platform in
 *   `user_social_links`, deduplicated by `user_id` (prevents URL squatting), `verified: false`.
 */
export function contributorRanking(
  platform: SocialPlatform,
  owners: GitHubOwner[],
  accounts: Account[],
  fame: FameParts,
  excludedUrls: string[] = [],
  limit = 20,
): RankedEntry[] {
  const cap = Math.max(1, Math.min(100, Math.floor(limit)));
  const ownerOf = new Map(owners.map((o) => [o.login.toLowerCase(), o]));
  const linkedTo = new Map<string, Account[]>();
  for (const a of accounts) {
    if (!a.github_login || !a.github_id) continue;
    const login = a.github_login.toLowerCase();
    linkedTo.set(login, [...(linkedTo.get(login) ?? []), a]);
  }
  // Rename-safe GitHub owner matching: prefer the account whose numeric GitHub id matches developers.github_id.
  const accountOf = (login: string): Account | undefined => {
    const owner = ownerOf.get(login);
    const linked = linkedTo.get(login) ?? [];
    return owner
      ? linked.find((a) => owner.github_id === null || String(owner.github_id) === a.github_id)
      : (linked.find((a) => a.hosted > 0) ?? linked[0]);
  };
  const loginOf = (a: Account) => {
    const login = a.github_login?.toLowerCase();
    return login && accountOf(login) === a ? login : null;
  };
  const works = (login: string | null) => (login ? (fame.byLogin.get(login) ?? 0) : 0);
  const own = (a: Account | undefined) => (a ? (fame.byAccount.get(a.user_id) ?? 0) : 0);
  const pageOf = (a: Account | undefined, login: string | null) => (a?.handle ? `/@${a.handle}` : `/github.com/${login}`);

  const entries = new Map<string, Omit<RankedEntry, "rank">>();
  if (platform === "github") {
    const logins = new Set([
      ...ownerOf.keys(),
      ...accounts.flatMap((a) => (a.hosted > 0 && a.github_login ? [a.github_login.toLowerCase()] : [])),
    ]);
    for (const login of logins) {
      const owner = ownerOf.get(login);
      const account = accountOf(login);
      const gizlets = (owner?.gizlets ?? 0) + (account?.hosted ?? 0);
      if (!gizlets) continue;
      entries.set(login, {
        login,
        mention: `@${login}`,
        name: owner?.name || account?.name || login,
        url: `https://github.com/${login}`,
        page: pageOf(account, login),
        avatar_url: owner?.avatar_url ?? account?.avatar_url ?? null,
        verified: true,
        gizlets,
        fame: works(login) + own(account),
      });
    }
  } else {
    for (const a of accounts) {
      const profile = a.socials?.[platform];
      if (!profile || !profile.handle) continue;
      if (profile.url && !profile.url.startsWith("https://")) continue;
      if (entries.has(a.user_id)) continue;
      const login = loginOf(a);
      const owner = login ? ownerOf.get(login) : undefined;
      const gizlets = (owner?.gizlets ?? 0) + a.hosted;
      if (!gizlets) continue;
      entries.set(a.user_id, {
        login: profile.handle,
        mention: formatSocialMention(platform, profile.handle),
        name: owner?.name || a.name || profile.handle,
        url: profile.url,
        page: pageOf(a, login),
        avatar_url: owner?.avatar_url ?? a.avatar_url ?? null,
        verified: false,
        gizlets,
        fame: works(login) + own(a),
      });
    }
  }

  const excluded = new Set(excludedUrls.map((url) => url.toLowerCase().replace(/\/$/, "")));
  return [...entries.values()]
    .filter((entry) => !entry.url || !excluded.has(entry.url.toLowerCase().replace(/\/$/, "")))
    .sort((left, right) => right.fame - left.fame || right.gizlets - left.gizlets || left.login.toLowerCase().localeCompare(right.login.toLowerCase(), "en"))
    .slice(0, cap)
    .map((entry, index) => ({ rank: index + 1, ...entry }));
}

/** A Gizlet account eligible for the Gizlet user Fame leaderboard. */
export interface FameUserAccount {
  user_id: string;
  name: string | null;
  handle: string | null;
  /** Set only with GitHub linked; `github_id` is that GitHub account's id. */
  github_login: string | null;
  github_id: string | null;
  /** Its publicly listed hosted gizlets (gizlet.io/<handle>/<slug>). */
  hosted: number;
}

export interface RankedFameUser {
  rank: number;
  handle: string;
  name: string;
  page: string;
  fame: number;
  tier: TierKey | null;
  gizlets: number;
  verified: boolean;
  avatar_url?: string | null;
  socials?: PublicSocialLink[];
}

/**
 * The Gizlet user Fame leaderboard (top `limit`, default 20, max 100) of accounts with a public
 * handle and positive Fame: players, hosted-only creators and GitHub-linked creators alike.
 */
export function userFameRanking(
  owners: GitHubOwner[],
  accounts: FameUserAccount[],
  fame: FameParts,
  thresholds: number[] | null,
  limit = 20,
): RankedFameUser[] {
  const cap = Math.max(1, Math.min(100, Math.floor(limit)));
  const ownerOf = new Map(owners.map((o) => [o.login.toLowerCase(), o]));
  const linkedTo = new Map<string, FameUserAccount[]>();
  for (const a of accounts) {
    if (!a.github_login || !a.github_id) continue;
    const login = a.github_login.toLowerCase();
    linkedTo.set(login, [...(linkedTo.get(login) ?? []), a]);
  }
  const accountOf = (login: string): FameUserAccount | undefined => {
    const owner = ownerOf.get(login);
    const linked = linkedTo.get(login) ?? [];
    return owner
      ? linked.find((a) => owner.github_id === null || String(owner.github_id) === a.github_id)
      : (linked.find((a) => a.hosted > 0) ?? linked[0]);
  };
  const loginOf = (a: FameUserAccount) => {
    const login = a.github_login?.toLowerCase();
    return login && accountOf(login) === a ? login : null;
  };
  const seen = new Set<string>();
  const rows: Omit<RankedFameUser, "rank">[] = [];
  for (const a of accounts) {
    if (!a.handle || seen.has(a.user_id)) continue;
    seen.add(a.user_id);
    const login = loginOf(a);
    const owner = login ? ownerOf.get(login) : undefined;
    const gizlets = (owner?.gizlets ?? 0) + a.hosted;
    const total = (login ? (fame.byLogin.get(login) ?? 0) : 0) + (fame.byAccount.get(a.user_id) ?? 0);
    if (total <= 0) continue;
    const name = a.name?.trim() || owner?.name?.trim() || a.handle;
    const verified = Boolean(a.github_login && a.github_id && a.handle.toLowerCase() === a.github_login.toLowerCase());
    rows.push({
      handle: a.handle,
      name,
      page: `/@${a.handle}`,
      fame: total,
      tier: thresholds ? TIERS[tierIndex(total, thresholds)]!.key : null,
      gizlets,
      verified,
    });
  }
  return rows
    .sort((left, right) => right.fame - left.fame || right.gizlets - left.gizlets || left.handle.toLowerCase().localeCompare(right.handle.toLowerCase(), "en"))
    .slice(0, cap)
    .map((entry, index) => ({ rank: index + 1, ...entry }));
}
