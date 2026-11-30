// The site's languages, shared by the Worker (src/i18n.ts) and the browser.

export const LOCALES = ["en", "zh-CN", "zh-TW", "ja"];
export const DEFAULT_LOCALE = "en";

/** Each language's name in itself, for the language switcher. */
export const LOCALE_NAMES = { en: "English", "zh-CN": "简体中文", "zh-TW": "繁體中文", ja: "日本語" };

/** Map any language tag onto a supported locale, or null. */
export function matchLocale(tag) {
  const t = (tag ?? "").trim().toLowerCase();
  if (!t) return null;
  if (t === "en" || t.startsWith("en-")) return "en";
  if (t === "ja" || t.startsWith("ja-")) return "ja";
  if (t === "zh" || t.startsWith("zh-")) {
    // Traditional script, or a region that writes it, unless Simplified is named.
    if (/\bhans\b/.test(t)) return "zh-CN";
    if (/\bhant\b/.test(t) || /-(tw|hk|mo)\b/.test(t)) return "zh-TW";
    return "zh-CN";
  }
  return null;
}
