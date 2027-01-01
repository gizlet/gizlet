/**
 * The people and organizations gizlets come from, as GitHub describes them: name, bio, picture,
 * website and social accounts. Profiles live in Neon Postgres (`developers`) and refresh daily in
 * the background; avatars are copied into R2 as 128×128 PNGs.
 */
import { parse, type GizletRow } from "./db";
import { renderDeviceArt } from "./device-art";
import type { Env, Waiter } from "./env";
import { ghFetch, githubProfile, readCapped, type GithubProfile } from "./github";
import { fromMs, pgRead, pgWrite, queryOne, toMs } from "./pg.ts";
import { isHostedKey } from "./repo";
import { LINK_KINDS } from "./schema";
import {
  buildPublicSocials,
  canonicalGithubAccount,
  hostedCreatorAccount,
  safeHttpsImage,
  socialsToLinks,
  type PublicSocialLink,
} from "./social-profiles";

const REFRESH_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 60 * 60 * 1000;
const MAX_AVATAR_BYTES = 4 * 1024 * 1024;
const MAX_LINKS = 8;

export interface DeveloperRow {
  login: string;
  github_id: number | null;
  kind: string | null;
  name: string | null;
  bio: string | null;
  blog: string | null;
  location: string | null;
  followers: number | null;
  links: Link[] | string;
  avatar: string | null;
  checked_at: number;
}

function normalizeDeveloper(raw: Record<string, unknown>): DeveloperRow {
  return {
    ...(raw as unknown as DeveloperRow),
    github_id: raw.github_id == null ? null : Number(raw.github_id),
    followers: raw.followers == null ? null : Number(raw.followers),
    checked_at: toMs(raw.checked_at as Date | string | number),
  };
}

const PROFILE_KINDS: readonly { key: string; name: string; hosts?: string[] }[] = [
  ...LINK_KINDS,
  { key: "github", name: "GitHub", hosts: ["github.com"] },
  { key: "linkedin", name: "LinkedIn", hosts: ["linkedin.com"] },
  { key: "instagram", name: "Instagram", hosts: ["instagram.com"] },
  { key: "facebook", name: "Facebook", hosts: ["facebook.com"] },
  { key: "reddit", name: "Reddit", hosts: ["reddit.com"] },
  { key: "threads", name: "Threads", hosts: ["threads.net", "threads.com"] },
  { key: "zhihu", name: "知乎", hosts: ["zhihu.com"] },
];

export interface Link {
  kind: string;
  name: string;
  url: string;
  shown: string;
  copy?: string;
}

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

export function gizletLinks(links: Record<string, string>): Link[] {
  return LINK_KINDS.flatMap((k) => {
    const url = links[k.key];
    const link = url ? linkOf(url) : null;
    return link ? [{ ...link, kind: k.key, name: k.name }] : [];
  });
}

function sameUrl(url: string): string {
  const rest = url.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "");
  const slash = rest.indexOf("/");
  return slash < 0 ? rest.toLowerCase() : rest.slice(0, slash).toLowerCase() + rest.slice(slash);
}

export function mergeLinks(...lists: Link[][]): Link[] {
  const seen = new Set<string>();
  return lists.flat().filter((l) => {
    const key = l.url ? sameUrl(l.url) : `${l.kind}:${l.shown.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function profileLinks(p: Pick<GithubProfile, "blog" | "twitter_username" | "social">): Link[] {
  const found = [
    p.blog ? linkOf(p.blog) : null,
    p.twitter_username ? linkOf(`https://x.com/${p.twitter_username}`) : null,
    ...p.social.map((s) => (typeof s?.url === "string" ? linkOf(s.url, s.provider) : null)),
  ];
  return mergeLinks(found.filter((l): l is Link => l !== null)).slice(0, MAX_LINKS);
}

export type Developer = ReturnType<typeof developerJson> & {
  handle?: string | null;
  profile_url?: string | null;
  href?: string;
  socials?: PublicSocialLink[];
};

export type ResolvedDeveloper = ReturnType<typeof developerJson> & {
  handle: string | null;
  profile_url: string | null;
  href?: string;
  socials: PublicSocialLink[];
};

export function developerJson(env: Env, owner: string, d: DeveloperRow | null, privateRepo = false) {
  const login = d?.login ?? owner;
  const avatarBase = privateRepo ? env.DL_ORIGIN : env.STORE_ART_ORIGIN ?? env.DL_ORIGIN;
  return {
    login,
    kind: d?.kind === "Organization" ? ("organization" as const) : d?.kind ? ("user" as const) : null,
    name: d?.name || null,
    bio: d?.bio || null,
    location: d?.location || null,
    followers: d?.followers ?? null,
    github_url: `https://github.com/${login}`,
    page_url: privateRepo ? null : `${env.SITE_ORIGIN}/github.com/${login}`,
    avatar_url: d?.avatar ? `${avatarBase}/developers/github.com/${login.toLowerCase()}/${d.avatar.split("/").pop()}` : null,
    links: parse<Link[]>(d?.links ?? null, []),
  };
}

/**
 * Resolve a GitHub developer's public profile enriched with their linked Gizlet account's
 * `@handle` and self-declared social links (rename-safe via `developers.github_id`).
 */
export async function resolveGithubDeveloper(
  env: Env,
  owner: string,
  ctx?: Waiter,
  privateRepo = false,
): Promise<ResolvedDeveloper> {
  const row = await developerFor(env, owner, ctx);
  const base = developerJson(env, owner, row, privateRepo);
  const linked = await canonicalGithubAccount(env, base.login, row?.github_id ?? null);
  const socials = linked?.socials ?? buildPublicSocials(base.login, []);
  const handle = linked?.user.handle ?? null;
  const profileUrl = handle ? `${env.SITE_ORIGIN}/@${handle}` : null;
  const links = mergeLinks(socialsToLinks(socials), base.links);
  return {
    ...base,
    handle,
    profile_url: profileUrl,
    socials,
    links,
  };
}

/**
 * Unified creator resolution for BOTH `github.com/*` and `gizlet.io/*` gizlets.
 * Reused by `/api/v1/gizlets/*` (`src/api.ts`) and share/sheet pages (`src/pages.ts`).
 */
export async function resolveGizletCreator(
  env: Env,
  g: Pick<GizletRow, "repo" | "owner" | "private">,
  linksFromToml: Record<string, string>,
  ctx?: Waiter,
): Promise<{ developer: ResolvedDeveloper; links: Link[] }> {
  if (!isHostedKey(g.repo)) {
    const developer = await resolveGithubDeveloper(env, g.owner, ctx, Boolean(g.private));
    return { developer, links: mergeLinks(gizletLinks(linksFromToml), developer.links) };
  }
  const hosted = await hostedCreatorAccount(env, g.repo);
  const handle = hosted?.user?.handle ?? g.owner;
  const githubLogin = hosted?.user?.github_login ?? null;
  const socials = hosted?.socials ?? buildPublicSocials(null, []);
  const devLinks = socialsToLinks(socials);
  const profileUrl = `${env.SITE_ORIGIN}/@${handle}`;
  const developer: ResolvedDeveloper = {
    login: handle,
    kind: "user",
    name: hosted?.user?.name || null,
    bio: null,
    location: null,
    followers: null,
    github_url: githubLogin ? `https://github.com/${githubLogin}` : (null as unknown as string),
    page_url: profileUrl,
    profile_url: profileUrl,
    href: `/@${handle}`,
    handle,
    avatar_url: safeHttpsImage(hosted?.user?.image),
    socials,
    links: devLinks,
  };
  return { developer, links: mergeLinks(gizletLinks(linksFromToml), devLinks) };
}

export async function getDeveloper(env: Env, login: string, strong = false): Promise<DeveloperRow | null> {
  const row = await queryOne(strong ? pgWrite(env) : pgRead(env), "SELECT * FROM developers WHERE lower(login) = lower($1)", [login]);
  return row ? normalizeDeveloper(row) : null;
}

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

export async function refreshDeveloper(env: Env, login: string): Promise<DeveloperRow | null> {
  const now = Date.now();
  const db = pgWrite(env);
  const claimed = await queryOne<{ login: string }>(
    db,
    `INSERT INTO developers (login, checked_at) VALUES ($1, $2)
     ON CONFLICT ((lower(login))) DO UPDATE SET checked_at = $2 WHERE developers.checked_at <= $3
     RETURNING login`,
    [login, fromMs(now), fromMs(now - REFRESH_MS)],
  );
  const before = await getDeveloper(env, login, true);
  if (!claimed) return before;
  const p = await githubProfile(env, login);
  if (p === undefined) {
    await db.query("UPDATE developers SET checked_at = $1 WHERE lower(login) = lower($2)", [fromMs(now - REFRESH_MS + RETRY_MS), login]);
    return getDeveloper(env, login, true);
  }
  if (p === null) {
    await db.query(
      `UPDATE developers
          SET github_id = NULL, kind = NULL, name = NULL, bio = NULL, blog = NULL,
              location = NULL, followers = NULL, links = '[]'::jsonb, avatar = NULL
        WHERE lower(login) = lower($1)`,
      [login],
    );
    return getDeveloper(env, login, true);
  }
  const avatar = await storeAvatar(env, p, before?.avatar ?? null);
  const clip = (s: string | null, n: number) => (s?.trim() ? s.trim().slice(0, n) : null);
  await db.query(
    `UPDATE developers
        SET login = $1, github_id = $2, kind = $3, name = $4, bio = $5, blog = $6,
            location = $7, followers = $8, links = $9::jsonb, avatar = $10
      WHERE lower(login) = lower($11)`,
    [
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
    ],
  );
  return getDeveloper(env, login, true);
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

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
    return key;
  } catch (e) {
    console.error("avatar copy failed", p.login, e);
    return previous;
  }
}
