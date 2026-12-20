import type { Env } from "./env";
import { pgWrite, queryOne } from "./pg";
import {
  DEFAULT_APP_PACKAGE_LIMIT_BYTES,
  MAX_APP_PACKAGE_LIMIT_BYTES,
  normalizeAppPackageLimit,
} from "./schema";

/** The configured app package cap for a user, falling back to the service default. */
export async function appPackageLimitForUser(env: Env, userId: string | null | undefined): Promise<number> {
  if (!userId || userId.startsWith("github:")) return DEFAULT_APP_PACKAGE_LIMIT_BYTES;
  const row = await queryOne<{ limit_bytes: string | number | null }>(
    pgWrite(env),
    'SELECT "appPackageLimitBytes" AS limit_bytes FROM "user" WHERE id = $1',
    [userId],
  );
  return normalizeAppPackageLimit(row?.limit_bytes);
}

/**
 * Resolve the user cap for a release. Direct uploads carry their user in hosted_builds.created_by.
 * Hosted gizlets retain the owner fallback, and GitHub releases use a linked GitHub login when one
 * exists. Repositories without a linked account use the service default.
 */
export async function appPackageLimitForRelease(env: Env, repo: string, tag: string): Promise<number> {
  const row = await queryOne<{ limit_bytes: string | number | null }>(
    pgWrite(env),
    `SELECT COALESCE(
       (SELECT u."appPackageLimitBytes"
          FROM hosted_tags t
          JOIN hosted_builds b ON b.repo = t.repo AND b.build = t.build
          JOIN "user" u ON u.id = b.created_by
         WHERE t.repo = $1 AND t.tag = $2 AND b.created_by NOT LIKE 'github:%'
         LIMIT 1),
       (SELECT u."appPackageLimitBytes"
          FROM hosted_gizlets h
          JOIN "user" u ON u.id = h.owner_user_id
         WHERE h.repo = $1 AND h.deleted_at IS NULL),
       (SELECT u."appPackageLimitBytes"
          FROM gizlets g
          JOIN "user" u ON lower(u."githubLogin") = lower(g.owner)
         WHERE g.repo = $1
         LIMIT 1),
       $3::bigint
     ) AS limit_bytes`,
    [repo, tag, DEFAULT_APP_PACKAGE_LIMIT_BYTES],
  );
  return normalizeAppPackageLimit(row?.limit_bytes);
}

export { DEFAULT_APP_PACKAGE_LIMIT_BYTES, MAX_APP_PACKAGE_LIMIT_BYTES };
