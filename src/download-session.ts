import { createHmac } from "node:crypto";
import type { Pool } from "pg";
import type { AccountUser } from "./account";
import { PUBLISH_CLIENT, type Auth } from "./auth.ts";
import type { Env } from "./env";

type Downloader = Pick<AccountUser, "id" | "name" | "image" | "githubLogin" | "handle">;
export type DownloadStats = {
  credential: "anonymous" | "cookie" | "bearer";
  session: "none" | "live" | "revalidated";
  author: "none" | "local" | "hit" | "miss";
};

export function downloadStats(headers: Headers): DownloadStats {
  const credential = /^Bearer\s/i.test(headers.get("authorization") ?? "") ? "bearer"
    : /(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=/.test(headers.get("cookie") ?? "") ? "cookie" : "anonymous";
  return { credential, session: "none", author: "none" };
}

// Per isolate, bounded, no cookies, grants or user profiles. Only remember that
// Better Auth verified this exact cookie header with this secret. The session
// itself can be revoked directly in Postgres, so always revalidate it there.
const verified = new Map<string, { id: string; until: number }>();
const ttl = 5 * 60_000;

export async function downloadUser(env: Pick<Env, "SITE_ORIGIN" | "BETTER_AUTH_SECRET">, headers: Headers, auth: Auth, pool: Pool, stats: DownloadStats): Promise<Downloader | null> {
  if (stats.credential === "anonymous") return null;
  const name = (env.SITE_ORIGIN.startsWith("https:") ? "__Secure-" : "") + "better-auth.session_token=";
  const cookies = headers.get("cookie")?.split(";").map((v) => v.trim()).filter((v) => v.startsWith(name)) ?? [];
  // Ambiguous or nonstandard cookies always use Better Auth's parser.
  const signed = cookies.length === 1 ? cookies[0]!.slice(name.length) : "";
  const token = /^([A-Za-z0-9_-]+)\./.exec(signed)?.[1];
  const key = token && !headers.has("authorization")
    ? createHmac("sha256", env.BETTER_AUTH_SECRET).update(env.SITE_ORIGIN).update("\0").update(headers.get("cookie")!).digest("hex") : null;
  const now = Date.now();
  if (key) {
    const cached = verified.get(key);
    if (cached && cached.until > now) {
      try {
        const { rows } = await pool.query<Downloader>(
          `SELECT u.id, u.name, u.image, u."githubLogin", u.handle FROM session s JOIN "user" u ON u.id=s."userId"
           WHERE s.id=$1 AND s.token=$2 AND s."clientId" IS NULL AND s."expiresAt">now()`, [cached.id, token],
        );
        if (rows[0]) {
          stats.session = "revalidated";
          return rows[0];
        }
      } catch {
        // Fall back to the regular session check, including after a schema change.
      }
    }
    verified.delete(key);
  }
  stats.session = "live";
  const found = await auth.api.getSession({ headers }).catch(() => null);
  if (!found) return null;
  const session = found.session as { id: string; clientId?: string | null; expiresAt: Date };
  if (session.clientId === PUBLISH_CLIENT) return null;
  if (key && !session.clientId) {
    const until = Math.min(now + ttl, new Date(session.expiresAt).getTime());
    if (verified.size >= 512) verified.delete(verified.keys().next().value!);
    if (until > now) verified.set(key, { id: session.id, until });
  }
  return found.user as AccountUser;
}
