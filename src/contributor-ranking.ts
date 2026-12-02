export interface Contribution {
  login: string;
  name: string | null;
  github_id: number | null;
  gizlets: number;
  fame: number;
}

export interface LinkedSocialAccount {
  github_login: string;
  github_id: string;
  social_login: string;
  social_id: string;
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
  return { rank: 0, official: true, name: "Gizlet", login: platform === "x" ? new URL(url).pathname.slice(1) : "gizlet", url };
}

export function contributorRanking(rows: Contribution[], platform: SocialPlatform, accounts: LinkedSocialAccount[] = [], excludedUrls: string[] = []) {
  const linked = new Map(accounts.map((account) => [account.github_login.toLowerCase(), account]));
  const entries = new Map<string, { login: string; name: string; url: string; gizlets: number; fame: number }>();
  for (const row of rows) {
    if (platform === "github") {
      entries.set(row.login.toLowerCase(), { login: row.login, name: row.name || row.login, url: `https://github.com/${row.login}`, gizlets: row.gizlets, fame: row.fame });
      continue;
    }
    const account = linked.get(row.login.toLowerCase());
    if (!account || (row.github_id !== null && String(row.github_id) !== account.github_id)) continue;
    if (platform === "x" && !/^[A-Za-z0-9_]{1,15}$/.test(account.social_login)) continue;
    if (platform === "discord" && !/^\d{17,20}$/.test(account.social_id)) continue;
    const url = platform === "x" ? `https://x.com/${account.social_login}` : `https://discord.com/users/${account.social_id}`;
    const entry = entries.get(account.social_id) ?? { login: account.social_login, name: row.name || row.login, url, gizlets: 0, fame: 0 };
    entry.gizlets += row.gizlets;
    entry.fame += row.fame;
    entries.set(account.social_id, entry);
  }
  const excluded = new Set(excludedUrls.map((url) => url.toLowerCase().replace(/\/$/, "")));
  return [...entries.values()]
    .filter((entry) => !excluded.has(entry.url.toLowerCase().replace(/\/$/, "")))
    .sort((left, right) => right.fame - left.fame || right.gizlets - left.gizlets || left.login.toLowerCase().localeCompare(right.login.toLowerCase(), "en"))
    .slice(0, 20)
    .map((entry, index) => ({ rank: index + 1, ...entry }));
}
import { DISCORD_URL, GITHUB_URL } from "../public/static/app/ui.js";

export type SocialPlatform = "github" | "x" | "discord";

