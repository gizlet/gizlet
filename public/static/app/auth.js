// Shared helpers for the page scripts: their strings, and JSON calls to Better Auth at /api/v1/auth.
import { router } from "./nav.js";

/**
 * The page scripts' strings in the page's language, from the JSON block the page carries
 * (layout.js). The same object throughout: router.js fills it again when the language changes.
 */
export const t = {};
export function readMessages() {
  for (const key of Object.keys(t)) delete t[key];
  Object.assign(t, JSON.parse(globalThis.document?.querySelector("#i18n")?.textContent ?? "{}"));
}
readMessages();

/** Fill `{name}` placeholders. */
export const fmt = (s, vars = {}) => s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
export const message = (text) => {
  document.querySelector("#message").textContent = text;
};

/** Seconds until a rate-limited request may be retried, from `X-Retry-After` or `Retry-After`. */
export function retryAfterSeconds(headers) {
  const raw = headers?.get?.("x-retry-after") ?? headers?.get?.("retry-after");
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
  }
  const at = Date.parse(trimmed);
  if (Number.isNaN(at)) return null;
  const seconds = Math.ceil((at - Date.now()) / 1000);
  return seconds > 0 ? seconds : null;
}

/** Localized 429 message naming the real wait from `retryAfter`, or null when unavailable. */
export function rateLimitMessage(seconds, messages = t) {
  if (!seconds || !messages?.rateLimitWait) return null;
  if (seconds < 60) {
    const forms = messages.rateLimitWait.seconds;
    const template = seconds === 1 ? forms?.one : forms?.other;
    return template ? fmt(template, { n: seconds }) : null;
  }
  const minutes = Math.ceil(seconds / 60);
  const forms = messages.rateLimitWait.minutes;
  const template = minutes === 1 ? forms?.one : forms?.other;
  return template ? fmt(template, { n: minutes }) : null;
}

export async function call(path, body) {
  const res = await fetch(`/api/v1/auth${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const code = data?.code ?? data?.error ?? (res.status === 429 ? "TOO_MANY_REQUESTS" : null);
    const retryAfter = res.status === 429 ? retryAfterSeconds(res.headers) : null;
    const text =
      (retryAfter !== null ? rateLimitMessage(retryAfter) : null) ??
      t.errors?.[code] ??
      data?.message ??
      data?.error_description ??
      fmt(t.requestFailed, { status: res.status });
    const err = new Error(text);
    err.status = res.status;
    err.code = code;
    if (retryAfter !== null) err.retryAfter = retryAfter;
    throw err;
  }
  return data;
}

/** The API on this site (/api/v1); errors carry a message in the page's language. */
export async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (res.ok) return res.status === 204 ? null : res.json();
  const data = await res.json().catch(() => null);
  const err = new Error(t.errors?.[data?.error?.code] ?? data?.error?.message ?? fmt(t.requestFailed, { status: res.status }));
  err.status = res.status;
  err.code = data?.error?.code ?? null;
  throw err;
}

/**
 * A destination to return to after sign-in, from ?next=: same-origin paths, or full URLs whose
 * origin matches one of `allowedOrigins` (e.g. dashboard.gizlet.io). Everything else is ignored.
 */
export function nextPath(fallback, allowedOrigins = []) {
  const next = new URLSearchParams(location.search).get("next");
  if (!next) return fallback;
  if (next.startsWith("/")) {
    let url;
    try {
      url = new URL(next, location.origin);
    } catch {
      return fallback;
    }
    return url.origin === location.origin ? url.pathname + url.search + url.hash : fallback;
  }
  if (!allowedOrigins.length || !/^https?:\/\//i.test(next)) return fallback;
  let url;
  try {
    url = new URL(next);
  } catch {
    return fallback;
  }
  if (url.username || url.password) return fallback;
  const allowed = new Set();
  for (const origin of allowedOrigins) {
    if (!origin) continue;
    try {
      allowed.add(new URL(origin).origin);
    } catch {}
  }
  return allowed.has(url.origin) ? url.origin + url.pathname + url.search + url.hash : fallback;
}

export function signIn(next) {
  router.navigate(`/login?next=${encodeURIComponent(next)}`);
}
