/**
 * Creator social profiles: declarative normalization and storage for all 9 profile-managed social
 * platforms (`user_social_links`), plus unified creator resolution for both GitHub and hosted gizlets.
 *
 * GitHub stays the sole OAuth identity (`verified: true`); every other platform is self-declared
 * (`verified: false`). Users only need their nickname / username (or QQ number); web profile URLs
 * are optional on app-first platforms (Bilibili, Xiaohongshu, Douyin, Discord, YouTube, Weibo)
 * and auto-derived whenever deterministic (QQ, X, TikTok, Weibo, YouTube `@handle`, numeric UIDs).
 */
import type { Pool } from "pg";
import type { Env } from "./env";
import { pgRead, queryAll, queryOne, type PgExecutor } from "./pg.ts";
import {
  EDITABLE_SOCIAL_PLATFORMS,
  SOCIAL_PLATFORMS,
  extractUrlFromPaste,
  formatSocialMention,
  isEditableSocialPlatform as isEditableSocialPlatformJs,
  isSocialPlatform as isSocialPlatformJs,
} from "../public/static/app/social-platforms.js";

export type SocialPlatform =
  | "github"
  | "bilibili"
  | "xiaohongshu"
  | "douyin"
  | "qq"
  | "x"
  | "youtube"
  | "tiktok"
  | "discord"
  | "weibo";

export type EditableSocialPlatform = Exclude<SocialPlatform, "github">;

export function isSocialPlatform(value: unknown): value is SocialPlatform {
  return isSocialPlatformJs(value);
}

export function isEditableSocialPlatform(value: unknown): value is EditableSocialPlatform {
  return isEditableSocialPlatformJs(value);
}

export { EDITABLE_SOCIAL_PLATFORMS, SOCIAL_PLATFORMS };

export interface UserSocialRow {
  user_id: string;
  platform: EditableSocialPlatform;
  handle: string;
  url: string;
  updated_at: string;
}

export interface PublicSocialLink {
  platform: SocialPlatform;
  handle: string;
  mention: string;
  url: string;
  verified: boolean;
}

export type SocialValidationProblem = "bad_platform" | "bad_url" | "missing_handle" | "bad_handle";

export type NormalizeSocialResult =
  | { ok: true; platform: EditableSocialPlatform; handle: string; mention: string; url: string }
  | { ok: false; problem: SocialValidationProblem; message: string };

const MAX_HANDLE_LEN = 80;
const MAX_URL_LEN = 300;
// Reject ASCII control chars, line breaks, and C1 control characters.
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/;
const X_RESERVED = new Set([
  "home", "explore", "notifications", "messages", "i", "search", "settings", "intent", "share",
  "compose", "login", "logout", "signup", "tos", "privacy", "about", "help", "hashtag",
]);
const WEIBO_RESERVED = new Set([
  "login", "signup", "home", "hot", "search", "u", "n", "p", "ttarticle", "tv", "a", "newlogin",
  "ajax", "mygroups", "fav", "at", "comment", "like", "dm",
]);

const PLATFORM_DISPLAY: Record<SocialPlatform, string> = {
  github: "GitHub",
  bilibili: "Bilibili",
  xiaohongshu: "小红书",
  douyin: "抖音",
  qq: "QQ",
  x: "X",
  youtube: "YouTube",
  tiktok: "TikTok",
  discord: "Discord",
  weibo: "微博",
};

const QQ_UIN_RE = /^[1-9]\d{4,11}$/;

function parseQqUin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const bare = /^(?:qq\s*[:：\s-]*)?([1-9]\d{4,11})$/i.exec(trimmed);
  if (bare) return bare[1]!;
  const u = parseProfileUrl(trimmed);
  if (!u) return null;
  const host = u.hostname.toLowerCase();
  if (host !== "wpa.qq.com") return null;
  if (u.pathname.toLowerCase() !== "/msgrd") return null;
  const uin = u.searchParams.get("uin")?.trim() ?? "";
  return QQ_UIN_RE.test(uin) ? uin : null;
}

const qqFriendUrl = (uin: string) => `https://wpa.qq.com/msgrd?v=3&uin=${uin}&site=qq&menu=yes`;

function isValidYoutubeHandle(decoded: string): boolean {
  if (!decoded || CONTROL_RE.test(decoded)) return false;
  const chars = [...decoded].length;
  const isAscii = /^[\x00-\x7F]+$/.test(decoded);
  if (chars > 30 || (isAscii ? chars < 3 : chars < 1)) return false;
  if (!/^[\p{L}\p{M}\p{N}._\-·]+$/u.test(decoded)) return false;
  if (!/[\p{L}\p{N}]/u.test(decoded)) return false;
  if (decoded.startsWith(".") || decoded.endsWith(".") || decoded.includes("..")) return false;
  return true;
}

function cleanHandle(raw: unknown): { ok: true; value: string | null } | { ok: false; message: string } {
  if (raw === undefined || raw === null) return { ok: true, value: null };
  if (typeof raw !== "string") return { ok: false, message: "handle must be a string" };
  const stripped = raw.trim().replace(/^[@＠]+/, "").trim();
  if (!stripped) return { ok: true, value: null };
  if (CONTROL_RE.test(stripped) || stripped.length > MAX_HANDLE_LEN) {
    return { ok: false, message: `handle must be 1–${MAX_HANDLE_LEN} printable characters` };
  }
  return { ok: true, value: stripped };
}

function parseProfileUrl(rawUrl: string): URL | null {
  const candidate = extractUrlFromPaste(rawUrl);
  if (!candidate || CONTROL_RE.test(candidate) || /\s/.test(candidate)) return null;
  // Reject explicit non-http(s) schemes (javascript:, data:, file:, mailto:, etc.).
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(candidate);
  if (scheme && scheme[1]!.toLowerCase() !== "https" && scheme[1]!.toLowerCase() !== "http") return null;
  let parsed: URL;
  try {
    parsed = new URL(scheme ? candidate : `https://${candidate}`);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (parsed.username || parsed.password || parsed.port) return null;
  if (!parsed.hostname.includes(".")) return null;
  return parsed;
}

interface ParsedPlatformUrl {
  url: string;
  derivedHandle?: string;
  /** When true (QQ), `derivedHandle` is canonical and any differing explicit handle is rejected. */
  lockHandle?: boolean;
}

type PlatformRule = {
  parse: (rawUrl: string, rawHandle: string | null, opts?: { explicitAt?: boolean }) => ParsedPlatformUrl | null;
  /** Whether submitting only a handle (empty `url`) is valid without a web profile URL. */
  optionalUrl?: boolean;
  example: string;
};

const PLATFORM_RULES: Record<EditableSocialPlatform, PlatformRule> = {
  bilibili: {
    optionalUrl: true,
    example: "123456 or https://space.bilibili.com/123456",
    parse(rawUrl) {
      const bareUid = /^(?:uid\s*[:：\s-]*)?([1-9]\d{0,15})$/i.exec(rawUrl.trim());
      if (bareUid) return { url: `https://space.bilibili.com/${bareUid[1]}` };
      const u = parseProfileUrl(rawUrl);
      if (!u) return null;
      const host = u.hostname.toLowerCase();
      if (host !== "space.bilibili.com" && host !== "m.bilibili.com") return null;
      const m = host === "space.bilibili.com"
        ? /^\/(\d{1,16})(?:\/(?:dynamic|video|channel|lists|favlist|article|album|opus)?)?\/?$/i.exec(u.pathname)
        : /^\/space\/(\d{1,16})\/?$/i.exec(u.pathname);
      if (!m) return null;
      return { url: `https://space.bilibili.com/${m[1]}` };
    },
  },
  xiaohongshu: {
    optionalUrl: true,
    example: "https://www.xiaohongshu.com/user/profile/<id>",
    parse(rawUrl) {
      const u = parseProfileUrl(rawUrl);
      if (!u) return null;
      const host = u.hostname.toLowerCase();
      if (host !== "xiaohongshu.com" && host !== "www.xiaohongshu.com") return null;
      const m = /^\/user\/profile\/([A-Za-z0-9]{16,40})\/?$/.exec(u.pathname);
      if (!m) return null;
      return { url: `https://www.xiaohongshu.com/user/profile/${m[1]}` };
    },
  },
  douyin: {
    optionalUrl: true,
    example: "https://www.douyin.com/user/<id>",
    parse(rawUrl) {
      const u = parseProfileUrl(rawUrl);
      if (!u) return null;
      const host = u.hostname.toLowerCase();
      if (host === "douyin.com" || host === "www.douyin.com") {
        const m = /^\/user\/([A-Za-z0-9_-]{8,128})\/?$/.exec(u.pathname);
        return m ? { url: `https://www.douyin.com/user/${m[1]}` } : null;
      }
      if (host === "m.douyin.com" || host === "iesdouyin.com" || host === "www.iesdouyin.com") {
        const m = /^\/share\/user\/([A-Za-z0-9_-]{8,128})\/?$/.exec(u.pathname);
        return m ? { url: `https://www.douyin.com/user/${m[1]}` } : null;
      }
      return null;
    },
  },
  qq: {
    example: "123456789 (5–12 digits)",
    parse(rawUrl, rawHandle) {
      const fromUrl = rawUrl ? parseQqUin(rawUrl) : null;
      const fromHandle = rawHandle ? parseQqUin(rawHandle) : null;
      if (rawUrl && !fromUrl) return null;
      const uin = fromUrl ?? fromHandle;
      if (!uin) return null;
      return { url: qqFriendUrl(uin), derivedHandle: uin, lockHandle: true };
    },
  },
  x: {
    example: "@<handle> or https://x.com/<handle>",
    parse(rawUrl, rawHandle) {
      const trimmed = rawUrl.trim();
      const candidate = trimmed || (rawHandle ?? "").trim();
      const bareMatch = /^[@＠]?([A-Za-z0-9_]{1,15})$/.exec(candidate);
      if (bareMatch && !X_RESERVED.has(bareMatch[1]!.toLowerCase())) {
        return { url: `https://x.com/${bareMatch[1]}`, derivedHandle: bareMatch[1] };
      }
      const u = parseProfileUrl(candidate);
      if (!u) return null;
      const host = u.hostname.toLowerCase();
      if (!["x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"].includes(host)) return null;
      const m = /^\/([A-Za-z0-9_]{1,15})\/?$/.exec(u.pathname);
      if (!m || X_RESERVED.has(m[1]!.toLowerCase())) return null;
      return { url: `https://x.com/${m[1]}`, derivedHandle: m[1] };
    },
  },
  youtube: {
    optionalUrl: true,
    example: "@<handle> or https://www.youtube.com/@<handle>",
    parse(rawUrl, rawHandle, opts) {
      const trimmed = rawUrl.trim();
      if (!trimmed && rawHandle) {
        if (opts?.explicitAt && isValidYoutubeHandle(rawHandle)) {
          const encoded = encodeURIComponent(rawHandle);
          const built = `https://www.youtube.com/@${encoded}`;
          if (built.length <= MAX_URL_LEN) return { url: built, derivedHandle: rawHandle };
        }
        return { url: "" };
      }
      const u = parseProfileUrl(trimmed);
      if (!u) return null;
      const host = u.hostname.toLowerCase();
      if (host !== "youtube.com" && host !== "www.youtube.com" && host !== "m.youtube.com") return null;
      const decodeSegment = (raw: string): string | null => {
        try {
          return decodeURIComponent(raw);
        } catch {
          return null;
        }
      };
      // YouTube handles support ASCII (3..30 chars) as well as Unicode scripts such as CJK/Kana/Hangul (1..30 chars).
      let m = /^\/@([^/?#]{1,275})\/?$/.exec(u.pathname);
      if (m) {
        const decoded = decodeSegment(m[1]!);
        if (!decoded || !isValidYoutubeHandle(decoded)) return null;
        const encoded = encodeURIComponent(decoded);
        return { url: `https://www.youtube.com/@${encoded}`, derivedHandle: decoded };
      }
      m = /^\/channel\/(UC[A-Za-z0-9_-]{20,30})\/?$/.exec(u.pathname);
      if (m) return { url: `https://www.youtube.com/channel/${m[1]}` };
      m = /^\/(c|user)\/([^/?#]{1,180})\/?$/.exec(u.pathname);
      if (m) {
        const decoded = decodeSegment(m[2]!);
        if (!decoded || CONTROL_RE.test(decoded) || /[\s/\\]/.test(decoded)) return null;
        const chars = [...decoded].length;
        if (chars < 2 || chars > 60 || !/[\p{L}\p{N}]/u.test(decoded)) return null;
        const encoded = encodeURIComponent(decoded);
        return { url: `https://www.youtube.com/${m[1]}/${encoded}`, derivedHandle: decoded };
      }
      return null;
    },
  },
  tiktok: {
    example: "@<handle> or https://www.tiktok.com/@<handle>",
    parse(rawUrl, rawHandle) {
      const trimmed = rawUrl.trim();
      const candidate = trimmed || (rawHandle ?? "").trim();
      const bareMatch = /^[@＠]?([A-Za-z0-9._]{2,24})$/.exec(candidate);
      if (bareMatch && !bareMatch[1]!.endsWith(".")) {
        return { url: `https://www.tiktok.com/@${bareMatch[1]}`, derivedHandle: bareMatch[1] };
      }
      const u = parseProfileUrl(candidate);
      if (!u) return null;
      const host = u.hostname.toLowerCase();
      if (host !== "tiktok.com" && host !== "www.tiktok.com" && host !== "m.tiktok.com") return null;
      const m = /^\/@([A-Za-z0-9._]{2,24})\/?$/.exec(u.pathname);
      if (!m) return null;
      return { url: `https://www.tiktok.com/@${m[1]}`, derivedHandle: m[1] };
    },
  },
  discord: {
    optionalUrl: true,
    example: "username, 18-digit user ID, or https://discord.gg/<invite>",
    parse(rawUrl) {
      const bareId = /^(\d{17,20})$/.exec(rawUrl.trim());
      if (bareId) return { url: `https://discord.com/users/${bareId[1]}` };
      const u = parseProfileUrl(rawUrl);
      if (!u) return null;
      const host = u.hostname.toLowerCase();
      if (host === "discord.gg" || host === "www.discord.gg") {
        const m = /^\/([A-Za-z0-9-]{2,32})\/?$/.exec(u.pathname);
        return m ? { url: `https://discord.gg/${m[1]}` } : null;
      }
      if (["discord.com", "www.discord.com", "ptb.discord.com", "canary.discord.com", "discordapp.com", "www.discordapp.com"].includes(host)) {
        let m = /^\/users\/(\d{17,20})\/?$/.exec(u.pathname);
        if (m) return { url: `https://discord.com/users/${m[1]}` };
        m = /^\/invite\/([A-Za-z0-9-]{2,32})\/?$/.exec(u.pathname);
        if (m) return { url: `https://discord.gg/${m[1]}` };
      }
      return null;
    },
  },
  weibo: {
    optionalUrl: true,
    example: "nickname, UID, or https://weibo.com/u/<uid>",
    parse(rawUrl, rawHandle) {
      const trimmed = rawUrl.trim();
      if (!trimmed && rawHandle) {
        if (!/[\s/?#\\]/.test(rawHandle)) {
          const built = `https://weibo.com/n/${encodeURIComponent(rawHandle)}`;
          if (built.length <= MAX_URL_LEN) return { url: built, derivedHandle: rawHandle };
        }
        return { url: "" };
      }
      const bareUid = /^([1-9]\d{4,15})$/.exec(trimmed);
      if (bareUid) return { url: `https://weibo.com/u/${bareUid[1]}` };
      const u = parseProfileUrl(trimmed);
      if (!u) return null;
      const host = u.hostname.toLowerCase();
      if (host === "m.weibo.cn") {
        const m = /^\/(?:u|profile)\/(\d{5,16})\/?$/.exec(u.pathname);
        return m ? { url: `https://weibo.com/u/${m[1]}` } : null;
      }
      if (host === "weibo.com" || host === "www.weibo.com") {
        let m = /^\/u\/(\d{5,16})\/?$/.exec(u.pathname);
        if (m) return { url: `https://weibo.com/u/${m[1]}` };
        m = /^\/n\/([^/?#]{1,275})\/?$/.exec(u.pathname);
        if (m) {
          let decoded = "";
          try {
            decoded = decodeURIComponent(m[1]!);
          } catch {
            return null;
          }
          if (!decoded || CONTROL_RE.test(decoded) || decoded.length > MAX_HANDLE_LEN) return null;
          return { url: `https://weibo.com/n/${encodeURIComponent(decoded)}`, derivedHandle: decoded };
        }
        m = /^\/([A-Za-z0-9_-]{3,40})\/?$/.exec(u.pathname);
        if (m && !WEIBO_RESERVED.has(m[1]!.toLowerCase())) {
          return { url: `https://weibo.com/${m[1]}`, derivedHandle: m[1] };
        }
      }
      return null;
    },
  },
};

/** Normalize and strictly validate a user's input for one of the 9 self-declared social platforms. */
export function normalizeSocialInput(
  platform: string,
  input: { url?: unknown; handle?: unknown },
): NormalizeSocialResult {
  if (!isEditableSocialPlatform(platform)) {
    return {
      ok: false,
      problem: "bad_platform",
      message: `platform must be one of ${EDITABLE_SOCIAL_PLATFORMS.join(", ")}`,
    };
  }
  const rawUrlInput = typeof input.url === "string" ? input.url.trim() : "";
  const rawHandleInput = typeof input.handle === "string" ? input.handle.trim() : "";
  const explicitAt = /^[@＠]/.test(rawHandleInput);
  const extractedFromHandle = !rawUrlInput && (platform === "x" || platform === "tiktok" || platform === "qq") && rawHandleInput
    ? extractUrlFromPaste(rawHandleInput)
    : "";
  const handleAsUrl = Boolean(extractedFromHandle && /^https?:\/\//i.test(extractedFromHandle));
  const handleCheck = handleAsUrl ? ({ ok: true as const, value: null }) : cleanHandle(input.handle);
  if (!handleCheck.ok) return { ok: false, problem: "bad_handle", message: handleCheck.message };
  const rawUrl = handleAsUrl ? extractedFromHandle : rawUrlInput;
  const rule = PLATFORM_RULES[platform];

  // App-first platforms allow handle-only submissions (empty URL) without forcing users to find a web link.
  if (!rawUrl && rule.optionalUrl) {
    if (!handleCheck.value) {
      return { ok: false, problem: "missing_handle", message: `${platform} requires a profile handle / display name` };
    }
    const derived = rule.parse("", handleCheck.value, { explicitAt });
    const candidateUrl = derived?.url && derived.url.startsWith("https://") && derived.url.length >= 12 && derived.url.length <= MAX_URL_LEN
      ? derived.url
      : "";
    const derivedUrl = candidateUrl && rule.parse(candidateUrl, handleCheck.value, { explicitAt })?.url === candidateUrl
      ? candidateUrl
      : "";
    return {
      ok: true,
      platform,
      handle: handleCheck.value,
      mention: formatSocialMention(platform, handleCheck.value),
      url: derivedUrl,
    };
  }

  const parsed = rule.parse(rawUrl, handleCheck.value);
  if (!parsed || parsed.url.length < 12 || parsed.url.length > MAX_URL_LEN || !parsed.url.startsWith("https://")) {
    return { ok: false, problem: "bad_url", message: `${platform} profile is invalid (example: ${rule.example})` };
  }
  // When a single-field platform (X / TikTok) receives a pasted URL or `@handle` in `handle`
  // (with empty `url`), use the clean derived handle instead of storing a raw URL as the handle.
  if (parsed.lockHandle && parsed.derivedHandle) {
    if (handleCheck.value) {
      const parsedHandleUin = parseQqUin(handleCheck.value);
      if (parsedHandleUin !== parsed.derivedHandle) {
        return { ok: false, problem: "bad_handle", message: "QQ number must match the profile link" };
      }
    }
  }
  const finalHandle = parsed.lockHandle || (!rawUrl && parsed.derivedHandle)
    ? (parsed.derivedHandle ?? null)
    : (handleCheck.value ?? parsed.derivedHandle ?? null);
  if (!finalHandle) {
    return { ok: false, problem: "missing_handle", message: `${platform} requires a profile handle / display name` };
  }
  if (CONTROL_RE.test(finalHandle) || finalHandle.length > MAX_HANDLE_LEN) {
    return { ok: false, problem: "bad_handle", message: `handle must be 1–${MAX_HANDLE_LEN} printable characters` };
  }
  return {
    ok: true,
    platform,
    handle: finalHandle,
    mention: formatSocialMention(platform, finalHandle),
    url: parsed.url,
  };
}

/** Validate an official Gizlet profile URL for an editable platform (strictly requires https://). */
export function normalizeOfficialPlatformUrl(platform: EditableSocialPlatform, rawUrl?: string): { url: string; handle: string } | null {
  if (!rawUrl || !rawUrl.startsWith("https://")) return null;
  try {
    const u = new URL(rawUrl);
    if (u.search || u.hash || u.port || u.username || u.password) return null;
  } catch {
    return null;
  }
  const parsed = PLATFORM_RULES[platform].parse(rawUrl, null);
  if (!parsed) return null;
  return { url: parsed.url, handle: parsed.derivedHandle ?? "gizlet" };
}

/** Order and serialize an account's public socials (GitHub OAuth first, then profile-managed). */
export function buildPublicSocials(
  githubLogin: string | null | undefined,
  rows: readonly Pick<UserSocialRow, "platform" | "handle" | "url">[],
): PublicSocialLink[] {
  const byPlatform = new Map<SocialPlatform, PublicSocialLink>();
  if (githubLogin) {
    byPlatform.set("github", {
      platform: "github",
      handle: githubLogin,
      mention: `@${githubLogin}`,
      url: `https://github.com/${githubLogin}`,
      verified: true,
    });
  }
  for (const row of rows) {
    if (!isEditableSocialPlatform(row.platform)) continue;
    byPlatform.set(row.platform, {
      platform: row.platform,
      handle: row.handle,
      mention: formatSocialMention(row.platform, row.handle),
      url: row.url,
      verified: false,
    });
  }
  const ordered: PublicSocialLink[] = [];
  for (const p of SOCIAL_PLATFORMS as readonly SocialPlatform[]) {
    const item = byPlatform.get(p);
    if (item) ordered.push(item);
  }
  return ordered;
}

/** Convert public socials (excluding GitHub, already linked as github_url) into Developer `Link[]`. */
export function socialsToLinks(socials: readonly PublicSocialLink[]): { kind: string; name: string; url: string; shown: string; copy?: string }[] {
  return socials
    .filter((s) => s.platform !== "github")
    .map((s) => ({
      kind: s.platform,
      name: PLATFORM_DISPLAY[s.platform],
      url: s.url,
      shown: s.mention,
      copy: s.handle,
    }));
}

export async function listUserSocialLinks(db: PgExecutor | Pool, userId: string): Promise<UserSocialRow[]> {
  const rows = await queryAll<{ user_id: string; platform: EditableSocialPlatform; handle: string; url: string; updated_at: Date | string }>(
    db,
    `SELECT user_id, platform, handle, url, updated_at
       FROM user_social_links
      WHERE user_id = $1`,
    [userId],
  );
  const byPlatform = new Map(
    rows.map((r) => [
      r.platform,
      {
        user_id: r.user_id,
        platform: r.platform,
        handle: r.handle,
        url: r.url,
        updated_at: new Date(r.updated_at).toISOString(),
      },
    ]),
  );
  return (EDITABLE_SOCIAL_PLATFORMS as readonly EditableSocialPlatform[])
    .map((p) => byPlatform.get(p))
    .filter((x): x is UserSocialRow => Boolean(x));
}

export async function loadSocialLinksByUsers(db: PgExecutor | Pool, userIds: readonly string[]): Promise<Map<string, UserSocialRow[]>> {
  const unique = [...new Set(userIds.filter(Boolean))];
  const out = new Map<string, UserSocialRow[]>();
  if (!unique.length) return out;
  const rows = await queryAll<{ user_id: string; platform: EditableSocialPlatform; handle: string; url: string; updated_at: Date | string }>(
    db,
    `SELECT user_id, platform, handle, url, updated_at
       FROM user_social_links
      WHERE user_id = ANY($1::text[])`,
    [unique],
  );
  for (const r of rows) {
    const list = out.get(r.user_id) ?? [];
    list.push({
      user_id: r.user_id,
      platform: r.platform,
      handle: r.handle,
      url: r.url,
      updated_at: new Date(r.updated_at).toISOString(),
    });
    out.set(r.user_id, list);
  }
  return out;
}

export async function upsertUserSocialLink(
  db: PgExecutor | Pool,
  userId: string,
  platform: string,
  input: { url?: unknown; handle?: unknown },
): Promise<{ ok: true; social: UserSocialRow & { mention: string; verified: false } } | { ok: false; problem: SocialValidationProblem; message: string }> {
  const norm = normalizeSocialInput(platform, input);
  if (!norm.ok) return norm;
  const row = await queryOne<{ user_id: string; platform: EditableSocialPlatform; handle: string; url: string; updated_at: Date | string }>(
    db,
    `INSERT INTO user_social_links (user_id, platform, handle, url, updated_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (user_id, platform) DO UPDATE
       SET handle = excluded.handle, url = excluded.url, updated_at = now()
     RETURNING user_id, platform, handle, url, updated_at`,
    [userId, norm.platform, norm.handle, norm.url],
  );
  const saved = row!;
  return {
    ok: true,
    social: {
      user_id: saved.user_id,
      platform: saved.platform,
      handle: saved.handle,
      mention: formatSocialMention(saved.platform, saved.handle),
      url: saved.url,
      verified: false,
      updated_at: new Date(saved.updated_at).toISOString(),
    },
  };
}

export async function deleteUserSocialLink(db: PgExecutor | Pool, userId: string, platform: string): Promise<boolean> {
  if (!isEditableSocialPlatform(platform)) return false;
  const res = await db.query("DELETE FROM user_social_links WHERE user_id = $1 AND platform = $2", [userId, platform]);
  return (res.rowCount ?? 0) > 0;
}

/** Public HTTPS image URL helper (ignores non-https or empty values). */
export const safeHttpsImage = (value: string | null | undefined): string | null =>
  typeof value === "string" && /^https:\/\//i.test(value) ? value : null;

export interface LinkedUserSummary {
  id: string;
  name: string | null;
  handle: string | null;
  image: string | null;
  github_login: string | null;
}

/**
 * Look up the canonical Gizlet account owning a GitHub login, guarded by `developers.github_id`
 * so a renamed and reclaimed GitHub username can never attach another user's socials.
 */
export async function canonicalGithubAccount(
  env: Env,
  login: string,
  githubId: number | null,
): Promise<{ user: LinkedUserSummary; socials: PublicSocialLink[] } | null> {
  const db = pgRead(env);
  const user = await queryOne<LinkedUserSummary>(
    db,
    `SELECT u.id, u.name, u.handle, u.image, u."githubLogin" AS github_login
       FROM "user" u
       JOIN LATERAL (
         SELECT a."accountId"
           FROM account a
          WHERE a."userId" = u.id AND a."providerId" = 'github'
          ORDER BY a."updatedAt" DESC
          LIMIT 1
       ) gh ON true
      WHERE lower(u."githubLogin") = lower($1)
        AND ($2::text IS NULL OR gh."accountId" = $2::text)
      ORDER BY u."createdAt" ASC, u.id ASC
      LIMIT 1`,
    [login, githubId !== null ? String(githubId) : null],
  );
  if (!user) return null;
  const rows = await listUserSocialLinks(db, user.id);
  return { user, socials: buildPublicSocials(user.github_login ?? login, rows) };
}

/** Look up a hosted gizlet's owning Gizlet account and its public socials. */
export async function hostedCreatorAccount(
  env: Env,
  repo: string,
): Promise<{ owner: string; user: LinkedUserSummary | null; socials: PublicSocialLink[] } | null> {
  const db = pgRead(env);
  const row = await queryOne<LinkedUserSummary & { owner: string }>(
    db,
    `SELECT h.owner, u.id, u.name, u.handle, u.image,
            CASE WHEN gh."accountId" IS NOT NULL THEN u."githubLogin" END AS github_login
       FROM hosted_gizlets h
       LEFT JOIN "user" u ON u.id = h.owner_user_id
       LEFT JOIN LATERAL (
         SELECT a."accountId"
           FROM account a
          WHERE a."userId" = u.id AND a."providerId" = 'github'
          ORDER BY a."updatedAt" DESC
          LIMIT 1
       ) gh ON true
      WHERE h.repo = $1
      LIMIT 1`,
    [repo],
  );
  if (!row) return null;
  const rows = row.id ? await listUserSocialLinks(db, row.id) : [];
  return {
    owner: row.owner,
    user: row.id ? { id: row.id, name: row.name, handle: row.handle, image: row.image, github_login: row.github_login } : null,
    socials: buildPublicSocials(row.github_login ?? null, rows),
  };
}
