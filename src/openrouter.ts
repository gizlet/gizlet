import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { Buffer } from "node:buffer";
import type { Pool } from "pg";
import type { Env } from "./env";
import { TEST_MODEL, testModelEntry, type ModelType } from "./ai-test";

function encryptionKey(env: Env) {
  return Buffer.from(hkdfSync("sha256", env.BETTER_AUTH_SECRET, "gizlet/openrouter", "api-key.v1", 32));
}

function seal(env: Env, user: string, value: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(env), nonce);
  cipher.setAAD(Buffer.from(user));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString("base64url");
}

export async function accountKey(env: Env, pool: Pool, user: string) {
  const result = await pool.query("SELECT encrypted_key FROM openrouter_connection WHERE user_id = $1 AND connected_at <= now()", [user]);
  const value = result.rows[0]?.encrypted_key;
  if (!value) return null;
  const bytes = Buffer.from(value, "base64url");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(env), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(user));
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
}

export async function connectionDate(pool: Pool, user: string): Promise<Date | null> {
  const result = await pool.query("SELECT connected_at FROM openrouter_connection WHERE user_id = $1 AND connected_at <= now()", [user]);
  return result.rows[0]?.connected_at ?? null;
}

function upstream(env: Env) {
  return env.DEV_HOST_OVERRIDE === "1" ? `${env.GITHUB_API}/openrouter` : "https://openrouter.ai";
}

export async function startConnection(env: Env, pool: Pool, user: string, session: string, origin: string) {
  const attempt = randomBytes(32).toString("base64url");
  const verifier = randomBytes(32).toString("base64url");
  await pool.query(`INSERT INTO openrouter_connection (user_id, attempt, verifier, session_id, callback_origin, expires_at)
    VALUES ($1,$2,$3,$4,$5,now() + interval '10 minutes') ON CONFLICT (user_id) DO UPDATE SET
    attempt=excluded.attempt, verifier=excluded.verifier, session_id=excluded.session_id,
    callback_origin=excluded.callback_origin, expires_at=excluded.expires_at, exchanging=false`, [user, attempt, verifier, session, origin]);
  const url = new URL(`${upstream(env)}/auth`);
  url.searchParams.set("callback_url", `${origin}/api/v1/me/openrouter/callback/${attempt}`);
  url.searchParams.set("code_challenge_method", "S256");
  url.searchParams.set("code_challenge", createHash("sha256").update(verifier).digest("base64url"));
  return url.href;
}

export async function finishConnection(env: Env, pool: Pool, user: string, session: string, origin: string, attempt: string, code: string) {
  const claimed = await pool.query(`UPDATE openrouter_connection SET exchanging=true WHERE
    user_id=$1 AND session_id=$2 AND callback_origin=$3 AND attempt=$4 AND expires_at>now() AND NOT exchanging RETURNING verifier`,
    [user, session, origin, attempt]);
  if (!claimed.rowCount) return false;
  const response = await fetch(`${upstream(env)}/api/v1/auth/keys`, {
    method: "POST", redirect: "manual", headers: { "content-type": "application/json" },
    body: JSON.stringify({ code, code_verifier: claimed.rows[0].verifier, code_challenge_method: "S256" }),
  });
  if (!response.ok) return false;
  const { key } = await response.json<{ key?: string }>();
  if (typeof key !== "string" || !key) return false;
  const saved = await pool.query(`UPDATE openrouter_connection SET encrypted_key=$3, connected_at=now(), attempt=NULL,
    verifier=NULL, session_id=NULL, callback_origin=NULL, expires_at=NULL, exchanging=false WHERE user_id=$1 AND attempt=$2`,
    [user, attempt, seal(env, user, key)]);
  return Boolean(saved.rowCount);
}

function fail(status: number, code: string, message: string) {
  return Response.json({ error: { type: code, code, message } }, { status, headers: { "cache-control": "no-store" } });
}

interface CatalogModel {
  id: string;
  created?: number;
  output_modalities?: { supported_parameters?: { voice?: { values?: string[] } } }[];
}

export async function inference(env: Env, request: Request, key: string) {
  const url = new URL(request.url);
  const path = url.pathname.slice("/api/v1".length);
  const call = (route: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("authorization", `Bearer ${key}`);
    return fetch(`${upstream(env)}/api/v1${route}`, { ...init, headers, redirect: "manual", signal: request.signal });
  };
  const upstreamError = (response: Response) => fail(response.status >= 400 ? response.status : 502, "openrouter_error",
    `OpenRouter could not complete the request (${response.status}).`);
  if (path === "/models") {
    const responses = await Promise.all(["/models/user", "/audio/speech/models", "/audio/transcriptions/models"].map((route) => call(route)));
    const failed = responses.find((response) => !response.ok);
    if (failed) return upstreamError(failed);
    const catalogs = await Promise.all(responses.map((response) => response.json<{ data: CatalogModel[] }>()));
    // Each catalog's models serve one kind of request; a model listed in several serves each.
    const kinds: ModelType[] = ["chat", "speech", "transcription"];
    const models = new Map<string, { id: string; object: string; created: number; owned_by: string; types: ModelType[] }>();
    catalogs.forEach((catalog, index) => {
      for (const model of catalog.data) {
        const entry = models.get(model.id) ?? { id: model.id, object: "model", created: 0, owned_by: model.id.split("/")[0]!, types: [] };
        entry.created ||= model.created ?? 0;
        if (!entry.types.includes(kinds[index]!)) entry.types.push(kinds[index]!);
        models.set(model.id, entry);
      }
    });
    models.set(TEST_MODEL, testModelEntry());
    return Response.json({ object: "list", data: [...models.values()] }, { headers: { "cache-control": "no-store" } });
  }
  if (path === "/audio/voices") {
    const model = url.searchParams.get("model") ?? "";
    if (!/^[\w-]+\/[\w.:-]+$/.test(model)) return fail(400, "invalid_model", "Specify a speech model as author/slug.");
    const response = await call(`/audio/speech/models/${model}`);
    if (!response.ok) return upstreamError(response);
    const detail = await response.json<CatalogModel>();
    const voices = new Set(detail.output_modalities?.flatMap((output) => output.supported_parameters?.voice?.values ?? []));
    return Response.json({ model, data: [...voices].map((id) => ({ id })) }, { headers: { "cache-control": "no-store" } });
  }
  const type = request.headers.get("content-type") ?? "";
  const json = /^application\/json(?:\s*;|$)/i.test(type);
  const multipart = path === "/audio/transcriptions" && /^multipart\/form-data\s*;/i.test(type);
  if (!json && !multipart) return fail(415, "invalid_content_type", "Send JSON, or multipart form data for transcription.");
  const response = await call(path, { method: "POST", headers: { "content-type": type }, body: request.body });
  if (!response.ok) return upstreamError(response);
  const headers = new Headers({ "cache-control": "no-store", "content-type": response.headers.get("content-type") ?? "application/octet-stream" });
  if (headers.get("content-type")?.startsWith("text/event-stream")) headers.set("x-accel-buffering", "no");
  return new Response(response.body, { status: response.status, headers });
}
