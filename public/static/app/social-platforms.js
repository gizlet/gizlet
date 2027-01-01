// Shared metadata and brand glyphs for all 10 creator social platforms, used by both the Worker
// (SSR + API) and the browser (account profile editor, header dialogs, and /fame/:platform boards).
import { html, raw } from "./html.js";
import { icon } from "./ui.js";

/** All ranked creator social platforms in display order (GitHub OAuth + 9 profile-managed). */
export const SOCIAL_PLATFORMS = [
  "github",
  "bilibili",
  "xiaohongshu",
  "douyin",
  "qq",
  "x",
  "youtube",
  "tiktok",
  "discord",
  "weibo",
];

/** Self-declared creator social platforms managed under /account#profile (no third-party OAuth). */
export const EDITABLE_SOCIAL_PLATFORMS = [
  "bilibili",
  "xiaohongshu",
  "douyin",
  "qq",
  "x",
  "youtube",
  "tiktok",
  "discord",
  "weibo",
];

const ALL_SET = new Set(SOCIAL_PLATFORMS);
const EDITABLE_SET = new Set(EDITABLE_SOCIAL_PLATFORMS);

export const isSocialPlatform = (value) => typeof value === "string" && ALL_SET.has(value);
export const isEditableSocialPlatform = (value) => typeof value === "string" && EDITABLE_SET.has(value);

/**
 * Custom crisp brand glyphs for platforms absent from the bundled Phosphor font
 * (Bilibili TV, Xiaohongshu RED badge, Douyin duotone note, QQ penguin, Weibo eye-wave).
 */
const DOUYIN_NOTE = "M15.4 3.4h-2.8v11.1a2.6 2.6 0 1 1-1.9-2.5V9.1a5.5 5.5 0 1 0 4.7 5.4V9.1a6.8 6.8 0 0 0 4 1.3V7.6a4 4 0 0 1-4-4.2Z";
const BRAND_SVGS = {
  bilibili: `<svg class="social-svg social-svg-bilibili" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path fill-rule="evenodd" d="M6.8 2.9a1 1 0 0 1 1.4.04L10.3 5.2h3.4l2.1-2.26a1 1 0 1 1 1.46 1.36L16.38 5.2h1.22A4.4 4.4 0 0 1 22 9.6v6.8a4.4 4.4 0 0 1-4.4 4.4H6.4A4.4 4.4 0 0 1 2 16.4V9.6a4.4 4.4 0 0 1 4.4-4.4h1.22l-.88-.9a1 1 0 0 1 .06-1.4ZM6.4 7.5a2.1 2.1 0 0 0-2.1 2.1v6.8a2.1 2.1 0 0 0 2.1 2.1h11.2a2.1 2.1 0 0 0 2.1-2.1V9.6a2.1 2.1 0 0 0-2.1-2.1H6.4ZM8.5 10.6a1.15 1.15 0 0 1 1.15 1.15v2.3a1.15 1.15 0 1 1-2.3 0v-2.3A1.15 1.15 0 0 1 8.5 10.6Zm7 0a1.15 1.15 0 0 1 1.15 1.15v2.3a1.15 1.15 0 1 1-2.3 0v-2.3a1.15 1.15 0 0 1 1.15-1.15Z"/></svg>`,
  xiaohongshu: `<svg class="social-svg social-svg-xiaohongshu" viewBox="0 0 48 48" fill="currentColor" aria-hidden="true" focusable="false"><path fill-rule="evenodd" d="M10.5 7h27A8.5 8.5 0 0 1 46 15.5v17a8.5 8.5 0 0 1-8.5 8.5h-27A8.5 8.5 0 0 1 2 32.5v-17A8.5 8.5 0 0 1 10.5 7ZM10.1 15.4h2.5v15.4c0 1.5-.9 2.4-2.5 2.4H8.4v-2.3h1.3c.3 0 .4-.1.4-.4V15.4Zm-2.7 4.7h2.3l-1.4 8.2H6l1.4-8.2Zm5.9 0h2.3l1.4 8.2h-2.3l-1.4-8.2Zm7.4-4.7h2.3l-1.9 4.7h2.7l-2.3 4.8h2.2v2.1h-5.6l2.3-4.8h-2.5l2.8-6.8Zm-2.6 13.7h5.3v2.3h-5.3v-2.3Zm6.4-12.5h5.8v2.3h-1.8v10.2h2.1v2.3h-6.4v-2.3h2.1V18.9h-1.8v-2.3Zm10.7-1.6h2.4v3.4h3v4.4h1.6v6.9c0 1.6-.9 2.5-2.5 2.5h-1.5v-2.2h1.2c.3 0 .4-.1.4-.4v-4.6h-2v8h-2.4v-8h-3.6v-2.2h3.6v-2.2h-2.6v-2.2h2.6V15Zm2.4 5.6v2.2h.9v-2.2h-.9Zm1.4-5.2h2.3v2.1H39v-2.1Z"/></svg>`,
  douyin: `<svg class="social-svg social-svg-douyin" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="#25f4ee" transform="translate(-0.95,-0.75)" d="${DOUYIN_NOTE}"/><path fill="#fe2c55" transform="translate(0.95,0.75)" d="${DOUYIN_NOTE}"/><path fill="currentColor" d="${DOUYIN_NOTE}"/></svg>`,
  qq: `<svg class="social-svg social-svg-qq qq-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 2.4C16.4 2.4 19.2 5.4 19.2 9.7v1.4C20.9 13 22 15.1 22 16.8c0 .9-.6 1.2-1.4.8l-1.8-1.1c-.3.7-.7 1.4-1.2 2 1.5.4 2.4 1 2.4 1.7 0 1-1.5 1.4-3.6 1.4-1.5 0-2.7-.2-3.4-.7h-2c-.7.5-1.9.7-3.4.7-2.1 0-3.6-.4-3.6-1.4 0-.7.9-1.3 2.4-1.7-.5-.6-.9-1.3-1.2-2l-1.8 1.1c-.8.4-1.4.1-1.4-.8 0-1.7 1.1-3.8 2.8-5.7V9.7C4.8 5.4 7.6 2.4 12 2.4Z"/></svg>`,
  weibo: `<svg class="social-svg social-svg-weibo" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path fill-rule="evenodd" d="M10.1 20.1c-4.4 0-7.9-2.1-7.9-5 0-1.6.9-3.3 2.5-4.9 2.1-2.1 4.6-3 5.6-2 .4.4.4 1.2.1 2.2 1.6-.6 3.2-.5 3.8.2.4.5.3 1.2 0 2.1 1.6.5 2.6 1.5 2.6 2.8 0 2.6-2.9 4.6-6.7 4.6Zm-.4-7.1c-2.3.2-4 1.5-3.9 3 .1 1.5 2 2.5 4.3 2.3 2.3-.2 4-1.5 3.9-3-.1-1.5-2-2.5-4.3-2.3Zm-.9 3.7c-.7.1-1.3-.3-1.4-.9-.1-.6.4-1.1 1.1-1.2.7-.1 1.3.3 1.4.9.1.6-.4 1.1-1.1 1.2Zm5.7-9.9a5.4 5.4 0 0 1 4.7 5.5.95.95 0 1 0 1.9.1 7.3 7.3 0 0 0-6.4-7.5.95.95 0 1 0-.2 1.9Zm-.4 3.1a2.6 2.6 0 0 1 2.2 2.6.95.95 0 1 0 1.9.1 4.5 4.5 0 0 0-3.9-4.6.95.95 0 1 0-.2 1.9Z"/></svg>`,
};

const PHOSPHOR_MAP = {
  github: "github-logo",
  x: "x-logo",
  youtube: "youtube-logo",
  tiktok: "tiktok-logo",
  discord: "discord-logo",
};

/**
 * Declarative metadata for every creator social platform.
 * `mode` drives the /account#profile form cleanly:
 * - `qq_number`: single numeric QQ input (auto-generates direct add-friend URL)
 * - `handle_or_url`: single input accepting either `@handle` or full profile URL (X, TikTok)
 * - `handle_opt_url`: primary required nickname/username + optional link/ID (Bilibili, XHS, Douyin, YouTube, Discord, Weibo)
 */
export const SOCIAL_META = {
  github: { id: "github", oauth: true, mode: "oauth", fallbackName: "GitHub" },
  bilibili: { id: "bilibili", oauth: false, mode: "handle_opt_url", fallbackName: "Bilibili" },
  xiaohongshu: { id: "xiaohongshu", oauth: false, mode: "handle_opt_url", fallbackName: "小红书" },
  douyin: { id: "douyin", oauth: false, mode: "handle_opt_url", fallbackName: "抖音" },
  qq: { id: "qq", oauth: false, mode: "qq_number", fallbackName: "QQ" },
  x: { id: "x", oauth: false, mode: "handle_or_url", fallbackName: "X" },
  youtube: { id: "youtube", oauth: false, mode: "handle_opt_url", fallbackName: "YouTube" },
  tiktok: { id: "tiktok", oauth: false, mode: "handle_or_url", fallbackName: "TikTok" },
  discord: { id: "discord", oauth: false, mode: "handle_opt_url", fallbackName: "Discord" },
  weibo: { id: "weibo", oauth: false, mode: "handle_opt_url", fallbackName: "微博" },
};

/** Format how a creator's handle is displayed across cards, leaderboards, dialogs, and APIs. */
export function formatSocialMention(platform, handle) {
  return platform === "qq" ? `QQ ${handle}` : `@${handle}`;
}

/**
 * Resolve the clickable HTTPS destination for a creator social profile.
 * - Exact canonical `url` -> `{ href: url, isSearch: false }`
 * - Handle-only on platforms with official public user-search pages (Bilibili, Xiaohongshu, Douyin,
 *   YouTube) -> `{ href: <user search URL>, isSearch: true }`
 * - Platforms with no public web user lookup (e.g. Discord username-only) -> `{ href: "", isSearch: false }`
 */
export function socialActionTarget(platform, handle, url) {
  if (url && typeof url === "string" && url.startsWith("https://")) {
    return { href: url, isSearch: false };
  }
  const q = String(handle ?? "").trim();
  if (!q) return { href: "", isSearch: false };
  const enc = encodeURIComponent(q);
  if (platform === "bilibili") return { href: `https://search.bilibili.com/upuser?keyword=${enc}`, isSearch: true };
  if (platform === "xiaohongshu") return { href: `https://www.xiaohongshu.com/search_result/?keyword=${enc}&type=51`, isSearch: true };
  if (platform === "douyin") return { href: `https://www.douyin.com/search/${enc}?type=user`, isSearch: true };
  if (platform === "youtube") return { href: `https://www.youtube.com/results?search_query=${enc}&sp=EgIQAg%3D%3D`, isSearch: true };
  return { href: "", isSearch: false };
}

/** Build `data-qr*` HTML attributes for a clickable HTTPS social link so hovering shows its QR card. */
export function socialQrAttrs(t, platform, mention, target) {
  if (!target?.href || !target.href.startsWith("https://")) return "";
  const qr = t?.social?.qr;
  const note = platform === "qq"
    ? (qr?.qq ?? "Scan with QQ to add friend")
    : target.isSearch
      ? (qr?.search ?? "Scan to search creator")
      : (qr?.profile ?? "Scan to open & follow");
  return html` data-qr="${target.href}" data-qr-platform="${platform}" data-qr-title="${platformLabel(t, platform)}" data-qr-sub="${mention}" data-qr-note="${note}"`;
}

/** Render a platform's brand icon (Phosphor font glyph or inline brand SVG). */
export function socialIcon(platform) {
  const svg = BRAND_SVGS[platform];
  if (svg) return raw(svg);
  const glyph = PHOSPHOR_MAP[platform];
  return glyph ? icon(glyph) : icon("link");
}

/** Localized platform name from `t.social.platforms`, falling back cleanly. */
export function platformLabel(t, platform) {
  return t?.social?.platforms?.[platform] ?? SOCIAL_META[platform]?.fallbackName ?? platform;
}

/**
 * Extract a URL from pasted mobile app share copy (e.g. Douyin / Xiaohongshu / Bilibili "复制链接").
 * Leaves bare handles, numeric IDs, or clean URLs untouched.
 */
export function extractUrlFromPaste(input) {
  const trimmed = String(input ?? "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\/\S+$/i.test(trimmed)) return trimmed;
  const match = /https?:\/\/[^\s"'<>，。！？、）】》」』]+/i.exec(trimmed);
  return match ? match[0].replace(/[.,;:!?)]+$/, "") : trimmed;
}
