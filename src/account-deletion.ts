import { randomBytes } from "node:crypto";
import type { Pool } from "pg";
import { devGithubUrl, type Auth } from "./auth.ts";
import { deletePrefix, transaction } from "./cloud.ts";
import type { Env } from "./env";
import { forgetFameAccountTx, purgeFameR2Objects } from "./fame.ts";
import { rescoreMany } from "./score.ts";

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

/**
 * Atomically delete the verified account and clean/anonymize/recount ALL relational tables in a
 * single Postgres transaction. Enqueues only asynchronous R2 object garbage collection into
 * `account_deletion_cleanup`.
 */
export async function deleteVerifiedAccount(pool: Pool, identity: Identity, proof: string): Promise<boolean> {
  const userId = identity.user.id;
  return transaction(pool, async (client) => {
    const check = await client.query(
      `DELETE FROM account_deletion_check WHERE user_id=$1 AND session_id=$2 AND proof=$3 AND expires_at>now()`,
      [userId, identity.session.id, proof],
    );
    if (!check.rowCount) return false;

    // Lock the user row before relational cleanup so concurrent FK-checked writes (e.g. comments,
    // likes, ratings, blog_helpful) serialize with deletion instead of slipping past scrubbing
    // before `DELETE FROM "user"` runs `ON DELETE SET NULL`.
    const userRow = await client.query(`SELECT 1 FROM "user" WHERE id=$1 FOR UPDATE`, [userId]);
    if (!userRow.rows.length) return false;

    // 1. Delete ratings and rescore affected gizlets under sorted parent row locks.
    const rated = await client.query<{ repo: string }>("DELETE FROM ratings WHERE user_id=$1 RETURNING repo", [userId]);
    if (rated.rows.length) {
      const ratedRepos = [...new Set(rated.rows.map((r) => r.repo))].sort();
      await rescoreMany(client, ratedRepos);
    }

    // 2. Delete likes / blog_helpful and apply atomic deltas (composable with concurrent setLike / setPostHelpful).
    const liked = await client.query<{ repo: string }>("DELETE FROM likes WHERE user_id=$1 RETURNING repo", [userId]);
    if (liked.rows.length) {
      const likeCounts = new Map<string, number>();
      for (const r of liked.rows) likeCounts.set(r.repo, (likeCounts.get(r.repo) ?? 0) + 1);
      const repos = [...likeCounts.keys()].sort();
      const deltas = repos.map((k) => likeCounts.get(k)!);
      await client.query(
        `UPDATE gizlets g
            SET like_count = GREATEST(0, g.like_count - d.cnt)
           FROM unnest($1::text[], $2::integer[]) AS d(repo, cnt)
          WHERE g.repo = d.repo`,
        [repos, deltas],
      );
    }

    const helpful = await client.query<{ post_id: number }>("DELETE FROM blog_helpful WHERE user_id=$1 RETURNING post_id", [userId]);
    if (helpful.rows.length) {
      const helpfulCounts = new Map<number, number>();
      for (const r of helpful.rows) {
        const id = Number(r.post_id);
        helpfulCounts.set(id, (helpfulCounts.get(id) ?? 0) + 1);
      }
      const postIds = [...helpfulCounts.keys()].sort((a, b) => a - b);
      const deltas = postIds.map((k) => helpfulCounts.get(k)!);
      await client.query(
        `UPDATE blog_posts p
            SET helpful_count = GREATEST(0, p.helpful_count - d.cnt)
           FROM unnest($1::bigint[], $2::integer[]) AS d(post_id, cnt)
          WHERE p.id = d.post_id`,
        [postIds, deltas],
      );
    }

    // 3. Anonymize comments and subtract only previously non-deleted comments atomically.
    const newlyDeleted = await client.query<{ repo: string; cnt: number }>(
      `WITH deleted_live AS (
         UPDATE comments
            SET user_id = NULL, author_name = '', author_image = NULL, author_github = NULL,
                developer = false, body = '', deleted_at = now()
          WHERE user_id = $1 AND deleted_at IS NULL
          RETURNING repo
       )
       SELECT repo, COUNT(*)::integer AS cnt FROM deleted_live GROUP BY repo ORDER BY repo`,
      [userId],
    );
    await client.query(
      `UPDATE comments
          SET user_id = NULL, author_name = '', author_image = NULL, author_github = NULL,
              developer = false, body = ''
        WHERE user_id = $1`,
      [userId],
    );
    if (newlyDeleted.rows.length) {
      const repos = newlyDeleted.rows.map((r) => r.repo);
      const deltas = newlyDeleted.rows.map((r) => Number(r.cnt));
      await client.query(
        `UPDATE gizlets g
            SET comment_count = GREATEST(0, g.comment_count - d.cnt)
           FROM unnest($1::text[], $2::integer[]) AS d(repo, cnt)
          WHERE g.repo = d.repo`,
        [repos, deltas],
      );
    }

    // 4. Reattribute blog post editor history.
    await client.query(
      `UPDATE blog_posts
          SET created_by   = CASE WHEN created_by   = $1 THEN 'system:deleted' ELSE created_by END,
              updated_by   = CASE WHEN updated_by   = $1 THEN 'system:deleted' ELSE updated_by END,
              published_by = CASE WHEN published_by = $1 THEN 'system:deleted' ELSE published_by END
        WHERE created_by = $1 OR updated_by = $1 OR published_by = $1`,
      [userId],
    );

    // 5. Fame anonymization + capture candidate R2 avatar keys before user cascade.
    const avatarObjects = await forgetFameAccountTx(client, userId);

    // 6. Queue purely external R2 GC (CLOUD prefix, Fame cards prefix, unshared avatar objects).
    await client.query(
      `INSERT INTO account_deletion_cleanup (user_id, avatar_objects)
       VALUES ($1, $2::text[])
       ON CONFLICT (user_id) DO UPDATE SET avatar_objects = excluded.avatar_objects, retry_at = now()`,
      [userId, avatarObjects],
    );

    // 7. Auth & user delete (FKs atomically cascade wants, input_mappings, fame_*, cloud_*, sessions, etc.
    //    and nullify links.user_id, hosted_gizlets.owner_user_id).
    await client.query(`DELETE FROM verification WHERE value=$1 AND identifier LIKE 'reset-password:%'`, [userId]);
    await client.query(`DELETE FROM "deviceCode" WHERE "userId"=$1`, [userId]);
    await client.query(`UPDATE "staffRole" SET "grantedBy"=NULL WHERE "grantedBy"=$1`, [userId]);
    await client.query(`DELETE FROM "user" WHERE id=$1`, [userId]);
    return true;
  });
}

/** Asynchronous external R2 garbage collection for a deleted account (no business DB cleanup remains). */
export async function cleanDeletedAccount(env: Env, pool: Pool, userId: string): Promise<void> {
  const { rows: [job] } = await pool.query<{ avatar_objects: string[] }>(
    "SELECT avatar_objects FROM account_deletion_cleanup WHERE user_id = $1",
    [userId],
  );
  await purgeFameR2Objects(env, pool, userId, job?.avatar_objects ?? []);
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
