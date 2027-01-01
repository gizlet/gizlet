// Shared metadata and brand glyphs for all 9 creator social platforms, used by both the Worker
// (SSR + API) and the browser (account profile editor, header dialogs, and /fame/:platform boards).
import { html, raw } from "./html.js";
import { icon } from "./ui.js";

/** All ranked creator social platforms in display order (GitHub OAuth + 8 profile-managed). */
export const SOCIAL_PLATFORMS = [
  "github",
  "bilibili",
  "xiaohongshu",
  "douyin",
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
 * Custom crisp monochrome brand glyphs for platforms absent from the bundled Phosphor font
 * (Bilibili TV, Xiaohongshu RED book-spark, Douyin duotone-ready note, Weibo eye-wave).
 */
const BRAND_SVGS = {
  bilibili: `<svg class="social-svg social-svg-bilibili" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M8.3 3.2a.9.9 0 0 1 1.27.08L11.6 5.5h.8l2.03-2.22a.9.9 0 1 1 1.35 1.19L14.84 5.5H17.6A4.4 4.4 0 0 1 22 9.9v6.7a4.4 4.4 0 0 1-4.4 4.4H6.4A4.4 4.4 0 0 1 2 16.6V9.9a4.4 4.4 0 0 1 4.4-4.4h2.76l-.94-1.03a.9.9 0 0 1 .08-1.27ZM6.4 7.5A2.4 2.4 0 0 0 4 9.9v6.7A2.4 2.4 0 0 0 6.4 19h11.2a2.4 2.4 0 0 0 2.4-2.4V9.9a2.4 2.4 0 0 0-2.4-2.4H6.4Zm2.2 3.7a1.1 1.1 0 0 1 1.1 1.1v2.1a1.1 1.1 0 1 1-2.2 0v-2.1a1.1 1.1 0 0 1 1.1-1.1Zm6.8 0a1.1 1.1 0 0 1 1.1 1.1v2.1a1.1 1.1 0 1 1-2.2 0v-2.1a1.1 1.1 0 0 1 1.1-1.1Z"/></svg>`,
  xiaohongshu: `<svg class="social-svg social-svg-xiaohongshu" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M5.5 3h13A2.5 2.5 0 0 1 21 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 18.5v-13A2.5 2.5 0 0 1 5.5 3Zm1.6 4.4v9.2h2.1v-3.5h1.5l1.9 3.5h2.4l-2.1-3.8c1.1-.4 1.8-1.3 1.8-2.6 0-1.8-1.2-2.8-3.3-2.8H7.1Zm2.1 1.8h2c.9 0 1.4.4 1.4 1.1s-.5 1.1-1.4 1.1h-2V9.2Zm6.7 5.2a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6Z"/></svg>`,
  douyin: `<svg class="social-svg social-svg-douyin" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M15.8 3h-2.9v11.6a2.7 2.7 0 1 1-2-2.6V9a5.7 5.7 0 1 0 4.9 5.6V8.9a7.1 7.1 0 0 0 4.2 1.4V7.4a4.2 4.2 0 0 1-4.2-4.4Z"/></svg>`,
  weibo: `<svg class="social-svg social-svg-weibo" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M10.1 19.8c-4.3 0-7.7-2-7.7-4.8 0-1.5.9-3.2 2.4-4.7 2-2 4.4-2.9 5.4-1.9.4.4.4 1.2.1 2.1 1.6-.6 3.1-.5 3.7.2.4.5.3 1.2 0 2 1.5.5 2.5 1.5 2.5 2.7 0 2.5-2.8 4.4-6.4 4.4Zm-.4-6.9c-2.2.2-3.9 1.5-3.8 2.9.1 1.4 2 2.4 4.2 2.2 2.2-.2 3.9-1.5 3.8-2.9-.1-1.4-2-2.4-4.2-2.2Zm-.9 3.6c-.7.1-1.3-.3-1.4-.8-.1-.6.4-1.1 1.1-1.2.7-.1 1.3.3 1.4.8.1.6-.4 1.1-1.1 1.2Zm5.6-9.5a5.3 5.3 0 0 1 4.6 5.4.9.9 0 1 0 1.8.1 7.1 7.1 0 0 0-6.2-7.3.9.9 0 1 0-.2 1.8Zm-.4 3a2.5 2.5 0 0 1 2.1 2.5.9.9 0 1 0 1.8.1 4.3 4.3 0 0 0-3.7-4.4.9.9 0 1 0-.2 1.8Z"/></svg>`,
};

const PHOSPHOR_MAP = {
  github: "github-logo",
  x: "x-logo",
  youtube: "youtube-logo",
  tiktok: "tiktok-logo",
  discord: "discord-logo",
};

/** Declarative metadata for every creator social platform. */
export const SOCIAL_META = {
  github: { id: "github", oauth: true, autoHandle: true, handleOnlyUrl: false, fallbackName: "GitHub" },
  bilibili: { id: "bilibili", oauth: false, autoHandle: false, handleOnlyUrl: false, fallbackName: "Bilibili" },
  xiaohongshu: { id: "xiaohongshu", oauth: false, autoHandle: false, handleOnlyUrl: false, fallbackName: "小红书" },
  douyin: { id: "douyin", oauth: false, autoHandle: false, handleOnlyUrl: false, fallbackName: "抖音" },
  x: { id: "x", oauth: false, autoHandle: true, handleOnlyUrl: true, fallbackName: "X" },
  youtube: { id: "youtube", oauth: false, autoHandle: true, handleOnlyUrl: false, fallbackName: "YouTube" },
  tiktok: { id: "tiktok", oauth: false, autoHandle: true, handleOnlyUrl: false, fallbackName: "TikTok" },
  discord: { id: "discord", oauth: false, autoHandle: false, handleOnlyUrl: false, fallbackName: "Discord" },
  weibo: { id: "weibo", oauth: false, autoHandle: false, handleOnlyUrl: false, fallbackName: "微博" },
};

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
 * Leaves bare handles or clean URLs untouched.
 */
export function extractUrlFromPaste(input) {
  const trimmed = String(input ?? "").trim();
  if (!trimmed) return "";
  if (/^https?:\/\/\S+$/i.test(trimmed)) return trimmed;
  const match = /https?:\/\/[^\s"'<>，。！？、）】》」』]+/i.exec(trimmed);
  return match ? match[0].replace(/[.,;:!?)]+$/, "") : trimmed;
}
