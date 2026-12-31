import type { Pool } from "pg";
import type { AccountUser } from "./account.ts";
import { apiKeyAccount, personalBearer } from "./api-keys.ts";
import { rolesOf } from "./roles.ts";

export interface QualityAuthEnv {
  BOOTSTRAP_ADMINS?: string;
  QUALITY_RUNNER_TOKEN?: string;
}

export async function timingSafeTokensEqual(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [da, db] = await Promise.all([
    crypto.subtle.digest("SHA-256", enc.encode(a)),
    crypto.subtle.digest("SHA-256", enc.encode(b)),
  ]);
  const x = new Uint8Array(da);
  const y = new Uint8Array(db);
  if (x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i]! ^ y[i]!;
  return diff === 0;
}

export type QualityRunnerAuthResult =
  | { ok: true; actorId: string; userId?: string }
  | { ok: false; status: 401 | 403; code: "unauthorized" | "scope" | "forbidden"; message: string };

/**
 * Authorize a quality runner request (`/api/v1/runner/quality/*`) via stateless bearer auth:
 * 1. Staff Personal API Key (`gzk_...`) with `account` scope and `admin` or `curator` role.
 * 2. Optional fallback `QUALITY_RUNNER_TOKEN` shared bearer secret when configured.
 *
 * Never consults ambient browser cookies.
 */
export async function authorizeQualityRunnerRequest(
  pool: Pool,
  env: QualityAuthEnv,
  headers: Headers,
): Promise<QualityRunnerAuthResult> {
  const apiKey = personalBearer(headers);
  if (apiKey !== null) {
    const found = await apiKeyAccount(pool, apiKey);
    if (!found) {
      return { ok: false, status: 401, code: "unauthorized", message: "Invalid Gizlet API key" };
    }
    if (!found.scopes.includes("account")) {
      return {
        ok: false,
        status: 403,
        code: "scope",
        message: "Quality runner API requires a staff Personal API Key with the account scope",
      };
    }
    const staffRoles = await rolesOf(pool, found.user, env.BOOTSTRAP_ADMINS);
    if (!staffRoles.includes("admin") && !staffRoles.includes("curator")) {
      return {
        ok: false,
        status: 403,
        code: "forbidden",
        message: "Quality runner API requires admin or curator role",
      };
    }
    return { ok: true, actorId: `user:${found.user.id}`, userId: found.user.id };
  }

  const expected = env.QUALITY_RUNNER_TOKEN;
  const supplied = /^Bearer\s+(\S+)$/i.exec(headers.get("authorization") ?? "")?.[1] ?? "";
  if (expected && supplied && (await timingSafeTokensEqual(supplied, expected))) {
    return { ok: true, actorId: "runner" };
  }

  return {
    ok: false,
    status: 401,
    code: "unauthorized",
    message: "Provide a staff Personal API Key (account scope, admin/curator role) or a valid runner token",
  };
}

export type VideoApiKeyAuthResult =
  | { kind: "none" }
  | { kind: "staff"; user: AccountUser }
  | { kind: "check_ownership"; user: AccountUser }
  | { kind: "error"; status: 401 | 403; code: "unauthorized" | "scope"; message: string };

/**
 * Evaluate a Personal API Key (`gzk_...`) on video mutation endpoints:
 * - Invalid/revoked key -> 401 (never falls back to cookies).
 * - `account` scope + `admin`/`curator` role -> staff bypass (`kind: "staff"`).
 * - Otherwise requires `publish` scope and per-gizlet ownership (`kind: "check_ownership"`).
 *   Publish-only keys never inherit staff privileges.
 */
export async function authorizeVideoPersonalApiKey(
  pool: Pool,
  env: Pick<QualityAuthEnv, "BOOTSTRAP_ADMINS">,
  headers: Headers,
): Promise<VideoApiKeyAuthResult> {
  const apiKey = personalBearer(headers);
  if (apiKey === null) return { kind: "none" };
  const found = await apiKeyAccount(pool, apiKey);
  if (!found) {
    return { kind: "error", status: 401, code: "unauthorized", message: "Invalid Gizlet key." };
  }
  if (found.scopes.includes("account")) {
    const staffRoles = await rolesOf(pool, found.user, env.BOOTSTRAP_ADMINS);
    if (staffRoles.includes("admin") || staffRoles.includes("curator")) {
      return { kind: "staff", user: found.user };
    }
  }
  if (!found.scopes.includes("publish")) {
    return {
      kind: "error",
      status: 403,
      code: "scope",
      message: "this API key cannot manage videos; create one with the publish scope in Account → Security, or use an admin/curator key with the account scope",
    };
  }
  return { kind: "check_ownership", user: found.user };
}
