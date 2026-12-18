/**
 * Who develops a gizlet, for Fame (src/fame.ts) and for marking comments as their developer's: its
 * GitHub owner, or an admin or maintainer of its repository, as GitHub answers for the account's
 * linked GitHub account. The answer is kept a day in `fame_authors`.
 */
import type { Pool } from "pg";
import { githubAccount } from "./account";
import type { GizletRow } from "./db";
import type { Env } from "./env";
import type { DownloadStats } from "./download-session";
import type { AuthorCheck, Someone } from "./fame";
import { DAY_MS } from "./fame-rules";
import { appCanManage, canManage, githubUser } from "./github";
import { fromMs, pgWrite, queryOne, toMs } from "./pg";
import { isHostedKey } from "./repo";

type GizletRef = Pick<GizletRow, "owner" | "name_repo" | "repo" | "repository_id" | "private">;

/**
 * Whether the account develops the gizlet. GitHub is asked with the linked account's token, for the
 * repository by its id, and the account it answers for must be the linked one by its id: logins
 * change hands. Null when it cannot be told yet: GitHub is not linked, or could not be asked.
 */
export async function developsGizlet(env: Env, pool: Pool, userId: string, g: GizletRef): Promise<boolean | null> {
  const account = await githubAccount(pool, userId);
  if (!account) return null;
  try {
    const me = await githubUser(env, account.token);
    if (String(me.id) !== account.githubId) return false;
    const repo = { owner: g.owner, name: g.name_repo, key: g.repo };
    if ((await canManage(env, account.token, repo, g.repository_id ?? null)) !== null) return true;
    // Users' tokens do not see private repositories; the app installed there asks for this login.
    return Boolean(g.private) && (await appCanManage(env, repo, me.login, g.repository_id ?? null)) !== null;
  } catch {
    return null;
  }
}

const AUTHOR_CHECK_MS = DAY_MS;

/**
 * Whether the account develops the gizlet: its owner by the linked GitHub login at once, else
 * GitHub's answer, kept for a day. `fresh` asks GitHub again and trusts only its answer, as marking a
 * comment as the developer's does: a login can be released and registered by someone else. An
 * account without GitHub linked develops nothing, but that is not kept: linking may change it.
 * Without a database connection, only what is known already.
 */
export async function authorOf(env: Env, pool: Pool | null, user: Someone, repo: string, { fresh = false, stats }: { fresh?: boolean; stats?: DownloadStats } = {}): Promise<boolean> {
  if (stats) stats.author = "local";
  const db = pgWrite(env);
  if (isHostedKey(repo)) {
    const h = await queryOne<{ owner_user_id: string | null }>(db, "SELECT owner_user_id FROM hosted_gizlets WHERE repo = $1", [repo]);
    return h?.owner_user_id === user.id;
  }
  const g = await queryOne<GizletRef>(db, "SELECT owner, name_repo, repo, repository_id, private FROM gizlets WHERE repo = $1", [repo]);
  if (!g) return false;
  if (!fresh && user.githubLogin && user.githubLogin.toLowerCase() === g.owner.toLowerCase()) return true;
  const now = Date.now();
  const known = await queryOne<{ developer: boolean; checked_at: Date }>(
    db,
    "SELECT developer, checked_at FROM fame_authors WHERE repo = $1 AND user_id = $2",
    [repo, user.id],
  );
  if (known && ((!fresh && now - toMs(known.checked_at) < AUTHOR_CHECK_MS) || !pool)) {
    if (stats) stats.author = "hit";
    return Boolean(known.developer);
  }
  if (stats) stats.author = "miss";
  if (!pool) return false;
  const answer = await developsGizlet(env, pool, user.id, g);
  if (answer === null) return !fresh && Boolean(known?.developer);
  await db.query(
    `INSERT INTO fame_authors (repo, user_id, developer, checked_at) VALUES ($1, $2, $3, $4)
     ON CONFLICT (repo, user_id) DO UPDATE SET developer = EXCLUDED.developer, checked_at = EXCLUDED.checked_at`,
    [repo, user.id, answer, fromMs(now)],
  );
  return answer;
}

/** authorOf, bound to an environment and a database connection (or none). */
export const authorCheck = (env: Env, pool: Pool | null): AuthorCheck => (user, repo) => authorOf(env, pool, user, repo);
