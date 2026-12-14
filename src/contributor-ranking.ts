/**
 * The contributor leaderboards of the header's social dialogs: one row per account on the network
 * (a GitHub login, an X or Discord account), ranked by its Fame. A network account linked to a
 * Gizlet account shows that account's Fame, as its card adds it up; a GitHub login linked to none,
 * the Fame of the gizlets in its repositories.
 */

/** A GitHub login with publicly listed gizlets in its repositories. */
export interface GitHubOwner {
  /** Lowercase. */
  login: string;
  /** Its GitHub profile's name. */
  name: string | null;
  /** The GitHub account's id when its gizlets were indexed. */
  github_id: number | null;
  gizlets: number;
}

/** A Gizlet account that may stand behind a row: its page, its linked GitHub, X and Discord, and its listed hosted gizlets. */
export interface Account {
  user_id: string;
  name: string | null;
  handle: string | null;
  /** Set only with GitHub linked; `github_id` is that GitHub account's id. */
  github_login: string | null;
  github_id: string | null;
  x_login: string | null;
  x_id: string | null;
  discord_username: string | null;
  discord_id: string | null;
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
  /** The account's name on the network. */
  login: string;
  name: string;
  /** Its profile on the network. */
  url: string;
  /** Its page on the site. */
  page: string;
  gizlets: number;
  fame: number;
}

export function officialProfile(platform: SocialPlatform, xUrl?: string) {
  let url = platform === "github" ? GITHUB_URL : platform === "discord" ? DISCORD_URL : "";
  if (platform === "x") {
    if (!xUrl) return null;
    try {
      const parsed = new URL(xUrl);
      if (parsed.protocol !== "https:" || !["x.com", "www.x.com", "twitter.com", "www.twitter.com"].includes(parsed.hostname) || parsed.port || parsed.username || parsed.password || parsed.search || parsed.hash || !/^\/[A-Za-z0-9_]{1,15}\/?$/.test(parsed.pathname)) return null;
      url = `https://x.com${parsed.pathname.replace(/\/$/, "")}`;
    } catch {
      return null;
    }
  }
  return { rank: 0, official: true, name: "Gizlet", login: platform === "x" ? new URL(url).pathname.slice(1) : "gizlet", url, page: GIZLET_PAGE };
}

/** An account's profile on X or Discord, when it has a valid one. */
function socialProfile(platform: "x" | "discord", a: Account) {
  if (platform === "x") return a.x_login && a.x_id && /^[A-Za-z0-9_]{1,15}$/.test(a.x_login) ? { id: a.x_id, login: a.x_login, url: `https://x.com/${a.x_login}` } : null;
  return a.discord_username && a.discord_id && /^\d{17,20}$/.test(a.discord_id) ? { id: a.discord_id, login: a.discord_username, url: `https://discord.com/users/${a.discord_id}` } : null;
}

/**
 * A network's leaderboard, the top 20. GitHub: each GitHub login with listed gizlets, its own or its
 * linked account's. X and Discord: each account linked to a Gizlet account with listed gizlets. An
 * entry with a Gizlet account opens its page, /@<handle>; a GitHub login without one, its developer page.
 */
export function contributorRanking(platform: SocialPlatform, owners: GitHubOwner[], accounts: Account[], fame: FameParts, excludedUrls: string[] = []): RankedEntry[] {
  const ownerOf = new Map(owners.map((o) => [o.login.toLowerCase(), o]));
  const linkedTo = new Map<string, Account[]>();
  for (const a of accounts) {
    if (!a.github_login || !a.github_id) continue;
    const login = a.github_login.toLowerCase();
    linkedTo.set(login, [...(linkedTo.get(login) ?? []), a]);
  }
  // The account a GitHub login stands for. A login renamed and claimed again can be linked to two
  // accounts: for a login with gizlets, it is the one whose GitHub id is that developer's.
  const accountOf = (login: string): Account | undefined => {
    const owner = ownerOf.get(login);
    const linked = linkedTo.get(login) ?? [];
    return owner ? linked.find((a) => owner.github_id === null || String(owner.github_id) === a.github_id) : (linked.find((a) => a.hosted > 0) ?? linked[0]);
  };
  // An account's GitHub login, when the account is the one it stands for.
  const loginOf = (a: Account) => {
    const login = a.github_login?.toLowerCase();
    return login && accountOf(login) === a ? login : null;
  };
  const works = (login: string | null) => (login ? (fame.byLogin.get(login) ?? 0) : 0);
  const own = (a: Account | undefined) => (a ? (fame.byAccount.get(a.user_id) ?? 0) : 0);
  const pageOf = (a: Account | undefined, login: string | null) => (a?.handle ? `/@${a.handle}` : `/github.com/${login}`);

  const entries = new Map<string, Omit<RankedEntry, "rank">>();
  if (platform === "github") {
    const logins = new Set([...ownerOf.keys(), ...accounts.flatMap((a) => (a.hosted > 0 && a.github_login ? [a.github_login.toLowerCase()] : []))]);
    for (const login of logins) {
      const owner = ownerOf.get(login);
      const account = accountOf(login);
      const gizlets = (owner?.gizlets ?? 0) + (account?.hosted ?? 0);
      if (!gizlets) continue;
      entries.set(login, { login, name: owner?.name || account?.name || login, url: `https://github.com/${login}`, page: pageOf(account, login), gizlets, fame: works(login) + own(account) });
    }
  } else {
    for (const a of accounts) {
      const profile = socialProfile(platform, a);
      if (!profile || entries.has(profile.id)) continue;
      const login = loginOf(a);
      const owner = login ? ownerOf.get(login) : undefined;
      const gizlets = (owner?.gizlets ?? 0) + a.hosted;
      if (!gizlets) continue;
      entries.set(profile.id, { login: profile.login, name: owner?.name || a.name || profile.login, url: profile.url, page: pageOf(a, login), gizlets, fame: works(login) + own(a) });
    }
  }
  const excluded = new Set(excludedUrls.map((url) => url.toLowerCase().replace(/\/$/, "")));
  return [...entries.values()]
    .filter((entry) => !excluded.has(entry.url.toLowerCase().replace(/\/$/, "")))
    .sort((left, right) => right.fame - left.fame || right.gizlets - left.gizlets || left.login.toLowerCase().localeCompare(right.login.toLowerCase(), "en"))
    .slice(0, 20)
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
}

/**
 * The Gizlet user Fame leaderboard, the top 20 accounts with a public handle and positive Fame:
 * players, hosted-only creators and GitHub-linked creators alike. Each account's Fame matches its
 * /@<handle> card (own + hosted + verified GitHub login works). `thresholds` is the current
 * season's tier thresholds when ranking a season, or null for the all-time leaderboard.
 */
export function userFameRanking(owners: GitHubOwner[], accounts: FameUserAccount[], fame: FameParts, thresholds: number[] | null): RankedFameUser[] {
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
    return owner ? linked.find((a) => owner.github_id === null || String(owner.github_id) === a.github_id) : (linked.find((a) => a.hosted > 0) ?? linked[0]);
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
    .slice(0, 20)
    .map((entry, index) => ({ rank: index + 1, ...entry }));
}

import { DISCORD_URL, GITHUB_URL, GIZLET_PAGE } from "../public/static/app/ui.js";
import { TIERS, tierIndex, type TierKey } from "./fame-rules.ts";

export type SocialPlatform = "github" | "x" | "discord";
