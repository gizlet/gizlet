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

export async function call(path, body) {
  const res = await fetch(`/api/v1/auth${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: "same-origin",
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(t.errors?.[data?.code] ?? data?.message ?? data?.error_description ?? fmt(t.requestFailed, { status: res.status }));
    err.status = res.status;
    err.code = data?.code ?? data?.error ?? null;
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
  throw new Error(t.errors?.[data?.error?.code] ?? data?.error?.message ?? fmt(t.requestFailed, { status: res.status }));
}

/** A path on this site to return to, from ?next=; anything that resolves elsewhere is ignored. */
export function nextPath(fallback) {
  const next = new URLSearchParams(location.search).get("next");
  if (!next || !next.startsWith("/")) return fallback;
  let url;
  try {
    url = new URL(next, location.origin);
  } catch {
    return fallback;
  }
  return url.origin === location.origin ? url.pathname + url.search + url.hash : fallback;
}

export function signIn(next) {
  router.navigate(`/login?next=${encodeURIComponent(next)}`);
}
