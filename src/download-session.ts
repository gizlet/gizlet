import type { AccountUser } from "./account";
import { PUBLISH_CLIENT, type Auth } from "./auth.ts";

export type DownloadStats = {
  credential: "anonymous" | "cookie" | "bearer";
  session: "none" | "live";
  author: "none" | "local" | "hit" | "miss";
};

export function downloadStats(headers: Headers): DownloadStats {
  const credential = /^Bearer\s/i.test(headers.get("authorization") ?? "") ? "bearer"
    : /(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=/.test(headers.get("cookie") ?? "") ? "cookie" : "anonymous";
  return { credential, session: "none", author: "none" };
}

/** Use the same live session check as the account API. Publishing sessions never earn Fame. */
export async function downloadUser(headers: Headers, auth: Auth, stats: DownloadStats): Promise<AccountUser | null> {
  if (stats.credential === "anonymous") return null;
  stats.session = "live";
  const found = await auth.api.getSession({ headers }).catch(() => null);
  if (!found || (found.session as { clientId?: string | null }).clientId === PUBLISH_CLIENT) return null;
  return found.user as AccountUser;
}
