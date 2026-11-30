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

/** A date and time, in UTC like `day`, and saying so. */
export const moment = (lang, date) => `${new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }).format(new Date(date))} UTC`;

/** A size in bytes as people read it: 512 B, 1.4 MB, 1 GB (powers of 1024). */
export function bytes(lang, n) {
  if (n < 1024) return `${new Intl.NumberFormat(lang).format(n)} B`;
  const units = ["kilobyte", "megabyte", "gigabyte", "terabyte"];
  let i = 0;
  let v = n / 1024;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return new Intl.NumberFormat(lang, { style: "unit", unit: units[i], unitDisplay: "short", maximumFractionDigits: v < 10 ? 1 : 0 }).format(v);
}
