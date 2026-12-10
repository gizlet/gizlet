export interface Contribution {
  login: string;
  name: string | null;
  github_id: number | null;
  gizlets: number;
  fame: number;
  /** Set when all the owner's gizlets are hosted: `login` is then a handle, and this its account. */
  hosted?: HostedOwner;
}

/** The account that owns hosted gizlets (the rest null when it is gone). */
export interface HostedOwner {
  user_id: string;
  name: string | null;
  handle: string | null;
  github_login: string | null;
}

/** An account with a profile on X or Discord; GitHub owners' rows find it by its linked GitHub, hosted owners' by its id. */
export interface LinkedSocialAccount {
  user_id: string;
  github_login: string | null;
  github_id: string | null;
  social_login: string;
  social_id: string;
  handle: string | null;
}

/** The handle of the account linked to a GitHub login, whose page is gizlet.io/@<handle>. */
export interface LinkedHandle {
  github_login: string;
  github_id: string;
  handle: string;
}

/** Whether an account linked to a GitHub login is that login's developer, not a later owner of a renamed login. */
const sameGitHub = (row: Contribution, githubId: string) => row.github_id === null || String(row.github_id) === githubId;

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

/**
 * The leaderboard of a platform: each entry's profile there (`url`) and its page on the site (`page`),
 * the person page of the account linked to its GitHub login or else that login's developer page. A
 * hosted owner's entry is its account's: its page, name and linked GitHub (none without one: `url` null).
 */
export function contributorRanking(rows: Contribution[], platform: SocialPlatform, accounts: LinkedSocialAccount[] = [], excludedUrls: string[] = [], handles: LinkedHandle[] = []) {
  // Two accounts can hold one GitHub login when it was renamed and claimed again: the developer's is the one whose GitHub id matches.
  const linked = new Map<string, LinkedSocialAccount[]>();
  for (const account of accounts) {
    if (!account.github_login || !account.github_id) continue;
    const login = account.github_login.toLowerCase();
    linked.set(login, [...(linked.get(login) ?? []), account]);
  }
  const byUser = new Map(accounts.map((account) => [account.user_id, account]));
  const handleOf = new Map(handles.map((h) => [h.github_login.toLowerCase(), h]));
  const entries = new Map<string, { login: string; name: string; url: string | null; page: string; gizlets: number; fame: number }>();
  for (const row of rows) {
    if (platform === "github") {
      if (row.hosted) {
        const { name, handle, github_login } = row.hosted;
        entries.set(row.login.toLowerCase(), { login: row.login, name: name || row.login, url: github_login ? `https://github.com/${github_login}` : null, page: `/@${handle ?? row.login}`, gizlets: row.gizlets, fame: row.fame });
        continue;
      }
      const own = handleOf.get(row.login.toLowerCase());
      const page = personPage(row.login, own && sameGitHub(row, own.github_id) ? own.handle : null);
      entries.set(row.login.toLowerCase(), { login: row.login, name: row.name || row.login, url: `https://github.com/${row.login}`, page, gizlets: row.gizlets, fame: row.fame });
      continue;
    }
    // A hosted owner is its account, found by its id; a GitHub owner, by the account linked to its login.
    const account = row.hosted ? byUser.get(row.hosted.user_id) : linked.get(row.login.toLowerCase())?.find((a) => sameGitHub(row, a.github_id!));
    if (!account) continue;
    if (platform === "x" && !/^[A-Za-z0-9_]{1,15}$/.test(account.social_login)) continue;
    if (platform === "discord" && !/^\d{17,20}$/.test(account.social_id)) continue;
    const url = platform === "x" ? `https://x.com/${account.social_login}` : `https://discord.com/users/${account.social_id}`;
    const page = row.hosted ? `/@${account.handle ?? row.hosted.handle ?? row.login}` : personPage(row.login, account.handle);
    const entry = entries.get(account.social_id) ?? { login: account.social_login, name: row.hosted?.name || row.name || row.login, url, page, gizlets: 0, fame: 0 };
    entry.gizlets += row.gizlets;
    entry.fame += row.fame;
    entries.set(account.social_id, entry);
  }
  const excluded = new Set(excludedUrls.map((url) => url.toLowerCase().replace(/\/$/, "")));
  return [...entries.values()]
    .filter((entry) => !entry.url || !excluded.has(entry.url.toLowerCase().replace(/\/$/, "")))
    .sort((left, right) => right.fame - left.fame || right.gizlets - left.gizlets || left.login.toLowerCase().localeCompare(right.login.toLowerCase(), "en"))
    .slice(0, 20)
    .map((entry, index) => ({ rank: index + 1, ...entry }));
}
import { DISCORD_URL, GITHUB_URL, GIZLET_PAGE, personPage } from "../public/static/app/ui.js";

export type SocialPlatform = "github" | "x" | "discord";
