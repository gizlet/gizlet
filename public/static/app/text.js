// Text helpers shared by the Worker and the browser: message markup, a gizlet's own languages, placeholders.
import { raw } from "./html.js";

const escape = (s) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** Render a message's markup: `code`, *emphasis*, [text](url). The text is escaped first. */
export function rich(s) {
  return raw(
    escape(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*([^*]+)\*/g, "<em>$1</em>")
      .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>'),
  );
}

/** Tags to try, in order, in a gizlet's own per-language map before its default text. */
const FALLBACKS = {
  en: ["en", "en-us", "en-gb"],
  "zh-CN": ["zh-cn", "zh-hans", "zh-hans-cn", "zh-sg", "zh"],
  "zh-TW": ["zh-tw", "zh-hant", "zh-hant-tw", "zh-hk", "zh-hant-hk", "zh"],
  ja: ["ja", "ja-jp"],
};

/** A gizlet's name, description or a collection title in this locale, from its language map. */
export function localized(map, fallback, lang) {
  if (map) {
    const lower = new Map(Object.entries(map).map(([k, v]) => [k.toLowerCase(), v]));
    for (const tag of FALLBACKS[lang] ?? []) {
      const v = lower.get(tag);
      if (v) return v;
    }
  }
  return fallback;
}

/** Fill `{name}` placeholders. */
export const fmt = (s, vars = {}) => s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));

/** One or many: `{n}` filled in with `n` written for the language. */
export const plural = (lang, forms, n) => fmt(n === 1 ? forms.one : forms.other, { n: new Intl.NumberFormat(lang).format(n) });

/** A date as pages show it, in UTC: the server and every browser write the same day. */
export const day = (lang, date) => new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(date));
