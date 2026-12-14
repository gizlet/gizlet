import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { devGithubUrl, type Auth } from "./auth.ts";
import { deletePrefix, transaction } from "./cloud.ts";
import type { Env } from "./env";
import { forgetFameAccount } from "./fame.ts";
import { rescoreStatement } from "./score.ts";

const nonce = () => randomBytes(32).toString("base64url");
export const deletionStatePrefix = "delete-account.";
const lifetime = "interval '10 minutes'";

type Identity = { user: { id: string }; session: { id: string } };
type Link = { id: string; providerId: string; accountId: string };
type CheckResult = { url: string } | { proof: string } | { error: "delete_verify_failed" | "delete_rate_limited" };
const failed = { error: "delete_verify_failed" } as const;

async function prove(pool: Pool, identity: Identity, challenge: string): Promise<CheckResult> {
  const proof = nonce();
  const result = await pool.query(
    `UPDATE account_deletion_check SET proof=$4, verifier=NULL, expires_at=now()+${lifetime}
     WHERE user_id=$1 AND session_id=$2 AND challenge=$3 AND proof IS NULL AND expires_at>now()`,
    [identity.user.id, identity.session.id, challenge, proof],
  );
  return result.rowCount ? { proof } : failed;
}

export async function startDeletionCheck(
  env: Env, auth: Auth, pool: Pool, identity: Identity, request: Request, accountId: string, password?: string,
): Promise<CheckResult> {
  const { rows: [link] } = await pool.query<Link>(
    `SELECT id, "providerId", "accountId" FROM account WHERE id=$1 AND "userId"=$2`, [accountId, identity.user.id],
  );
  if (!link) return failed;
  const provider = (await auth.$context).socialProviders.find((candidate) => candidate.id === link.providerId);
  const credential = link.providerId === "credential";
  if (credential && (!password || password.length > 1024)) return failed;
  if (!credential && !provider) return failed;
  const challenge = deletionStatePrefix + nonce();
  const verifier = credential ? null : nonce();
  const started = await pool.query(
    `INSERT INTO account_deletion_check AS current (user_id, session_id, account_id, challenge, verifier, expires_at)
     VALUES ($1,$2,$3,$4,$5,now()+${lifetime})
     ON CONFLICT(user_id) DO UPDATE SET session_id=excluded.session_id, account_id=excluded.account_id,
       challenge=excluded.challenge, verifier=excluded.verifier, proof=NULL, expires_at=excluded.expires_at,
       attempts=CASE WHEN current.window_start+${lifetime}<=now() THEN 1 ELSE current.attempts+1 END,
       window_start=CASE WHEN current.window_start+${lifetime}<=now() THEN now() ELSE current.window_start END
     WHERE current.attempts<8 OR current.window_start+${lifetime}<=now()`, [identity.user.id, identity.session.id, link.id, challenge, verifier],
  );
  if (!started.rowCount) return { error: "delete_rate_limited" };
  if (credential && password) {
    const result = await auth.api.verifyPassword({ headers: request.headers, body: { password }, asResponse: true });
    return result.ok ? prove(pool, identity, challenge) : failed;
  }
  if (!provider || !verifier) return failed;
  const url = await provider.createAuthorizationURL({
    state: challenge, codeVerifier: verifier, redirectURI: `${env.SITE_ORIGIN}/api/v1/auth/callback/${link.providerId}`,
  });
  if (provider.id === "github") url.searchParams.set("prompt", "select_account");
  return { url: env.DEV_HOST_OVERRIDE === "1" ? devGithubUrl(env, url.href) : url.href };
}

export async function finishDeletionOAuth(
  env: Env, auth: Auth, pool: Pool, identity: Identity, providerId: string, challenge: string, code: string,
): Promise<CheckResult> {
  const { rows: [check] } = await pool.query<{ verifier: string; subject: string }>(
    `SELECT d.verifier, a."accountId" AS subject FROM account_deletion_check d JOIN account a ON a.id=d.account_id
     WHERE d.user_id=$1 AND d.session_id=$2 AND d.challenge=$3 AND a."providerId"=$4 AND a."userId"=d.user_id
       AND d.expires_at>now() AND d.verifier IS NOT NULL AND d.proof IS NULL`, [identity.user.id, identity.session.id, challenge, providerId],
  );
  if (!check || !code) return failed;
  const provider = (await auth.$context).socialProviders.find((candidate) => candidate.id === providerId);
  if (!provider) return failed;
  const tokens = await provider.validateAuthorizationCode({
    code, codeVerifier: check.verifier, redirectURI: `${env.SITE_ORIGIN}/api/v1/auth/callback/${providerId}`,
  });
  if (!tokens) return failed;
  const profile = await provider.getUserInfo(tokens);
  if (!profile?.data || typeof profile.data !== "object") return failed;
  const subject = await provider.accountSubject({ tokens, profile: profile.data });
  return String(subject) === check.subject ? prove(pool, identity, challenge) : failed;
}

export async function deleteVerifiedAccount(pool: Pool, identity: Identity, proof: string): Promise<boolean> {
  const userId = identity.user.id;
  return transaction(pool, async (client) => {
    const check = await client.query(
      `DELETE FROM account_deletion_check WHERE user_id=$1 AND session_id=$2 AND proof=$3 AND expires_at>now()`,
      [userId, identity.session.id, proof],
    );
    if (!check.rowCount) return false;
    await client.query(`INSERT INTO account_deletion_cleanup (user_id) VALUES ($1)`, [userId]);
    await client.query(`DELETE FROM verification WHERE value=$1 AND identifier LIKE 'reset-password:%'`, [userId]);
    await client.query(`DELETE FROM "deviceCode" WHERE "userId"=$1`, [userId]);
    await client.query(`UPDATE "staffRole" SET "grantedBy"=NULL WHERE "grantedBy"=$1`, [userId]);
    await client.query(`DELETE FROM "user" WHERE id=$1`, [userId]);
    return true;
  });
}

export async function cleanDeletedAccount(env: Env, pool: Pool, userId: string): Promise<void> {
  const database = env.DB;
  for (;;) {
    const { results } = await database.prepare(
      `SELECT r.repo, coalesce(g.downloads,0) AS downloads FROM ratings r LEFT JOIN gizlets g ON g.repo=r.repo WHERE r.user_id=? LIMIT 30`,
    ).bind(userId).all<{ repo: string; downloads: number }>();
    if (!results.length) break;
    await database.batch([
      database.prepare("DELETE FROM ratings WHERE user_id=? AND repo IN (SELECT value FROM json_each(?))").bind(userId, JSON.stringify(results.map(({ repo }) => repo))),
      ...results.map(({ repo, downloads }) => rescoreStatement(env, repo, downloads)),
    ]);
  }
  await database.batch([
    database.prepare(`UPDATE gizlets SET like_count=(SELECT count(*) FROM likes WHERE repo=gizlets.repo AND user_id<>?1)
      WHERE repo IN (SELECT repo FROM likes WHERE user_id=?1)`).bind(userId),
    database.prepare(`UPDATE gizlets SET comment_count=(SELECT count(*) FROM comments WHERE repo=gizlets.repo AND user_id<>?1 AND deleted_at IS NULL)
      WHERE repo IN (SELECT repo FROM comments WHERE user_id=?1)`).bind(userId),
    database.prepare(`UPDATE blog_posts SET helpful_count=(SELECT count(*) FROM blog_helpful WHERE post_id=blog_posts.id AND user_id<>?1)
      WHERE id IN (SELECT post_id FROM blog_helpful WHERE user_id=?1)`).bind(userId),
    database.prepare("DELETE FROM likes WHERE user_id=?").bind(userId),
    database.prepare("DELETE FROM blog_helpful WHERE user_id=?").bind(userId),
    database.prepare("DELETE FROM wants WHERE user_id=?").bind(userId),
    database.prepare("DELETE FROM input_mappings WHERE user_id=?").bind(userId),
    database.prepare(`UPDATE comments SET user_id='', author_name='', author_image=NULL, author_github=NULL, developer=0, body='',
      deleted_at=coalesce(deleted_at,?1) WHERE user_id=?2`).bind(Date.now(), userId),
    database.prepare("UPDATE links SET user_id=NULL WHERE user_id=?").bind(userId),
    ...["created_by", "updated_by", "published_by"].map((field) =>
      database.prepare(`UPDATE blog_posts SET ${field}='system:deleted' WHERE ${field}=?`).bind(userId)),
  ]);
  await forgetFameAccount(env, userId);
  await deletePrefix(env.CLOUD, `users/${userId}/`);
  await pool.query(`DELETE FROM cloud_trash WHERE "userId"=$1`, [userId]);
  await pool.query("DELETE FROM account_deletion_cleanup WHERE user_id=$1 AND created_at<=now()-interval '1 hour'", [userId]);
  await pool.query("UPDATE account_deletion_cleanup SET retry_at=created_at+interval '1 hour' WHERE user_id=$1", [userId]);
}

export async function retryAccountCleanup(env: Env, pool: Pool): Promise<void> {
  await pool.query("DELETE FROM account_deletion_check WHERE expires_at<=now()");
  const { rows } = await pool.query<{ user_id: string }>(
    `UPDATE account_deletion_cleanup SET retry_at=now()+interval '10 minutes' WHERE user_id IN
     (SELECT user_id FROM account_deletion_cleanup WHERE retry_at<=now() ORDER BY retry_at LIMIT 10 FOR UPDATE SKIP LOCKED) RETURNING user_id`,
  );
  for (const row of rows) await cleanDeletedAccount(env, pool, row.user_id);
}
