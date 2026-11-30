/**
 * The people and organizations gizlets come from, as GitHub describes them: name, bio, picture,
 * website and social accounts. A gizlet's developer is the owner of its repository, which
 * publishing proves (src/oidc.ts), so nobody claims a profile. Profiles are kept in D1 and read
 * again a day later in the background of a view. The picture is copied into R2 as a 128×128 PNG,
 * so pages and handhelds load it from Gizlet, through mirrors too.
 */
import { parse } from "./db";
import { renderDeviceArt } from "./device-art";
import type { Env, Waiter } from "./env";
import { ghFetch, githubProfile, readCapped, type GithubProfile } from "./github";
import { LINK_KINDS } from "./schema";

const REFRESH_MS = 24 * 60 * 60 * 1000;
/** After GitHub did not answer, ask again this soon. */
const RETRY_MS = 60 * 60 * 1000;
const MAX_AVATAR_BYTES = 4 * 1024 * 1024;
const MAX_LINKS = 8;

export interface DeveloperRow {
  login: string;
  github_id: number | null;
  /** GitHub's account type: User or Organization; null until read, or when GitHub has no such account. */
  kind: string | null;
  name: string | null;
  bio: string | null;
  blog: string | null;
  location: string | null;
  followers: number | null;
  /** JSON array of Link. */
  links: string;
  /** R2 key of the picture, a PNG named by its hash. */
  avatar: string | null;
  checked_at: number;
}

/** Link kinds a profile can show besides the ones gizlet.toml names, recognised by host. */
const PROFILE_KINDS: readonly { key: string; name: string; hosts?: string[] }[] = [
  ...LINK_KINDS,
  { key: "github", name: "GitHub", hosts: ["github.com"] },
  { key: "linkedin", name: "LinkedIn", hosts: ["linkedin.com"] },
  { key: "instagram", name: "Instagram", hosts: ["instagram.com"] },
  { key: "facebook", name: "Facebook", hosts: ["facebook.com"] },
  { key: "reddit", name: "Reddit", hosts: ["reddit.com"] },
  { key: "threads", name: "Threads", hosts: ["threads.net", "threads.com"] },
  { key: "tiktok", name: "TikTok", hosts: ["tiktok.com"] },
  { key: "douyin", name: "抖音", hosts: ["douyin.com"] },
  { key: "zhihu", name: "知乎", hosts: ["zhihu.com"] },
];

/** A link as pages and handhelds show it: what it is (`website` when no service is recognised), where, and a short form of where. */
export interface Link {
  kind: string;
  name: string;
  url: string;
  shown: string;
}

/**
 * A link from a URL, recognised by its host, or by GitHub's provider name for services on any host
 * (Mastodon). Null when it is not an http(s) URL.
 */
export function linkOf(raw: string, provider?: string): Link | null {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if ((url.protocol !== "https:" && url.protocol !== "http:") || !url.hostname.includes(".")) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const byHost = PROFILE_KINDS.find((k) => k.hosts?.some((h) => host === h || host.endsWith(`.${h}`)));
  const byProvider = PROFILE_KINDS.find((k) => k.key === (provider === "twitter" ? "x" : provider));
  const kind = byHost ?? byProvider ?? PROFILE_KINDS[0]!;
  const path = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "");
  return { kind: kind.key, name: kind.name, url: url.href, shown: `${host}${path}` };
}

/** A gizlet's own links (gizlet.toml `[links]`), in the order the store shows them. */
export function gizletLinks(links: Record<string, string>): Link[] {
  return LINK_KINDS.flatMap((k) => {
    const url = links[k.key];
    const link = url ? linkOf(url) : null;
    return link ? [{ ...link, kind: k.key, name: k.name }] : [];
  });
}

/** Where a URL leads, as two links to the same place share it: its host without case, its path and query with it. */
function sameUrl(url: string): string {
  const rest = url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  const slash = rest.indexOf("/");
  return slash < 0 ? rest.toLowerCase() : rest.slice(0, slash).toLowerCase() + rest.slice(slash);
}

/** The gizlet's links, then its developer's that are not among them. */
export function mergeLinks(...lists: Link[][]): Link[] {
  const seen = new Set<string>();
  return lists.flat().filter((l) => {
    const key = sameUrl(l.url);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** A profile's links: its website, its X account and the social accounts it lists. */
export function profileLinks(p: Pick<GithubProfile, "blog" | "twitter_username" | "social">): Link[] {
  const found = [
    p.blog ? linkOf(p.blog) : null,
    p.twitter_username ? linkOf(`https://x.com/${p.twitter_username}`) : null,
    ...p.social.map((s) => (typeof s?.url === "string" ? linkOf(s.url, s.provider) : null)),
  ];
  return mergeLinks(found.filter((l): l is Link => l !== null)).slice(0, MAX_LINKS);
}

export type Developer = ReturnType<typeof developerJson>;

/** What the API and pages show of a developer; `owner` when GitHub has not been read yet. */
export function developerJson(env: Env, owner: string, d: DeveloperRow | null) {
  const login = d?.login ?? owner;
  return {
    login,
    kind: d?.kind === "Organization" ? ("organization" as const) : d?.kind ? ("user" as const) : null,
    name: d?.name || null,
    bio: d?.bio || null,
    location: d?.location || null,
    followers: d?.followers ?? null,
    github_url: `https://github.com/${login}`,
    page_url: `${env.SITE_ORIGIN}/github.com/${login}`,
    /** 128×128 PNG, for pages and handhelds alike. */
    avatar_url: d?.avatar ? `${env.DL_ORIGIN}/developers/github.com/${login.toLowerCase()}/${d.avatar.split("/").pop()}` : null,
    links: parse<Link[]>(d?.links ?? null, []),
  };
}

export const getDeveloper = (env: Env, login: string) => env.DB.prepare("SELECT * FROM developers WHERE login = ?").bind(login).first<DeveloperRow>();

/**
 * The developer of a gizlet. A profile older than a day is read again in the background of `ctx`;
 * one never read is read now.
 */
export async function developerFor(env: Env, login: string, ctx?: Waiter): Promise<DeveloperRow | null> {
  const row = await getDeveloper(env, login);
  if (row && Date.now() - row.checked_at < REFRESH_MS) return row;
  if (row && ctx) {
    ctx.waitUntil(refreshDeveloper(env, login).catch((e: unknown) => console.error("developer refresh failed", login, e)));
    return row;
  }
  try {
    return (await refreshDeveloper(env, login)) ?? row;
  } catch (e) {
    console.error("developer refresh failed", login, e);
    return row;
  }
}

/**
 * Read a developer's profile from GitHub. The read is claimed first, in one statement, so a burst
 * of views reads GitHub once; when GitHub does not answer, the profile read before stays.
 */
export async function refreshDeveloper(env: Env, login: string): Promise<DeveloperRow | null> {
  const now = Date.now();
  const claimed = await env.DB.prepare(
    `INSERT INTO developers (login, checked_at) VALUES (?1, ?2)
     ON CONFLICT (login) DO UPDATE SET checked_at = ?2 WHERE developers.checked_at <= ?3 RETURNING login`,
  )
    .bind(login, now, now - REFRESH_MS)
    .first();
  const before = await getDeveloper(env, login);
  if (!claimed) return before;
  const p = await githubProfile(env, login);
  if (p === undefined) {
    await env.DB.prepare("UPDATE developers SET checked_at = ? WHERE login = ?").bind(now - REFRESH_MS + RETRY_MS, login).run();
    return getDeveloper(env, login);
  }
  if (p === null) {
    if (before?.avatar) await env.BUCKET.delete(before.avatar);
    await env.DB.prepare("UPDATE developers SET github_id = NULL, kind = NULL, name = NULL, bio = NULL, blog = NULL, location = NULL, followers = NULL, links = '[]', avatar = NULL WHERE login = ?")
      .bind(login)
      .run();
    return getDeveloper(env, login);
  }
  const avatar = await storeAvatar(env, p, before?.avatar ?? null);
  const clip = (s: string | null, n: number) => (s?.trim() ? s.trim().slice(0, n) : null);
  await env.DB.prepare(
    "UPDATE developers SET login = ?, github_id = ?, kind = ?, name = ?, bio = ?, blog = ?, location = ?, followers = ?, links = ?, avatar = ? WHERE login = ?",
  )
    .bind(
      p.login.toLowerCase() === login.toLowerCase() ? p.login : login,
      p.id,
      p.type,
      clip(p.name, 100),
      clip(p.bio, 300),
      clip(p.blog, 300),
      clip(p.location, 100),
      typeof p.followers === "number" ? p.followers : null,
      JSON.stringify(profileLinks(p)),
      avatar,
      login,
    )
    .run();
  return getDeveloper(env, login);
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Copy the profile's picture into R2 as a PNG named by its hash; the previous key when it cannot be read. */
async function storeAvatar(env: Env, p: GithubProfile, previous: string | null): Promise<string | null> {
  if (!p.avatar_url) return null;
  try {
    const url = new URL(p.avatar_url);
    if (url.protocol !== "https:" && env.DEV_HOST_OVERRIDE !== "1") return previous;
    url.searchParams.set("s", "256");
    const res = await ghFetch(url.href);
    if (!res.ok) {
      await res.body?.cancel();
      return previous;
    }
    const png = await renderDeviceArt(env, await readCapped(res, MAX_AVATAR_BYTES), { source: "avatar", width: 128, height: 128 });
    if (!png) return previous;
    const key = `developers/github.com/${p.login.toLowerCase()}/${hex(await crypto.subtle.digest("SHA-256", png)).slice(0, 16)}.png`;
    if (key === previous) return key;
    await env.BUCKET.put(key, png, { httpMetadata: { contentType: "image/png" } });
    if (previous) await env.BUCKET.delete(previous);
    return key;
  } catch (e) {
    console.error("avatar copy failed", p.login, e);
    return previous;
  }
}
