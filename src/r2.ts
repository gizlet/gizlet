/** Where mirrored files live in R2, and deleting them. Kept free of other modules for the unit tests. */
import type { Env } from "./env";

/** R2 key of store art (icon, cover, pattern, screenshots, about pages): its repository path. */
export function artKey(repo: string, tag: string, path: string): string {
  return `${repo}/${tag}/repo/${path}`;
}

/** Where a tag's packages live in R2, one folder per release revision. */
export const packagesRoot = (repo: string, tag: string) => `${repo}/${tag}/packages/`;
export const packagesPrefix = (repo: string, tag: string, revision: number) => `${packagesRoot(repo, tag)}r${revision}/`;

/**
 * A fresh R2 key for one mirror attempt of a package. Nothing ever overwrites it, so the sha256
 * recorded with it (`packages.object`) always describes its bytes, even when two deliveries of a
 * job mirror the same package at once.
 */
export function newPackageKey(repo: string, tag: string, revision: number, file: string): string {
  return `${packagesPrefix(repo, tag, revision)}${crypto.randomUUID()}/${file}`;
}

export async function deletePrefix(env: Env, prefix: string): Promise<void> {
  // Each pass deletes the first page; what follows moves up, so list from the start again.
  for (;;) {
    const list = await env.BUCKET.list({ prefix });
    if (!list.objects.length) return;
    await env.BUCKET.delete(list.objects.map((o) => o.key));
    if (!list.truncated) return;
  }
}

/**
 * Delete the package and device art objects of a tag's revisions older than `revision`: each
 * publish indexes the tag again, and only the newest revision's are ever served. A job of an older revision
 * still running when this runs finds itself superseded and deletes what it wrote after
 * (`mirrorRelease`).
 */
export async function pruneRevisions(env: Env, repo: string, tag: string, revision: number, keepRevisions: ReadonlySet<number> = new Set()): Promise<void> {
  for (const root of [packagesRoot(repo, tag), `${repo}/${tag}/device/`, `${repo}/${tag}/web/`]) {
    // List them all first: deleting while paging through a listing would skip some.
    const old: string[] = [];
    let cursor: string | undefined;
    do {
      const list = await env.BUCKET.list({ prefix: root, delimiter: "/", cursor });
      for (const prefix of list.delimitedPrefixes) {
        const n = Number(/^r(\d+)\/$/.exec(prefix.slice(root.length))?.[1]);
        if (Number.isSafeInteger(n) && n < revision && !keepRevisions.has(n)) old.push(prefix);
      }
      cursor = list.truncated ? list.cursor : undefined;
    } while (cursor);
    for (const prefix of old) await deletePrefix(env, prefix);
  }
}

/** How long an abandoned stable-promotion reservation (whose worker died before indexing) lasts. */
export const PROMOTION_RESERVE_TTL_MS = 2 * 60 * 1000;

/**
 * Recursive package-hash closure across packages and package_lineage for a reported release
 * revision (?1 = repo, ?2 = tag, ?3 = revision), propagating quarantine across any number of
 * rewrite/re-upload generations in both directions.
 */
export const TAINTED_LINEAGE_CTE = `WITH RECURSIVE
  edges(a, b) AS (
    SELECT p.sha256, l.source_sha256 FROM packages p
      JOIN releases r ON r.repo = p.repo AND r.tag = p.tag AND r.revision = p.revision
      JOIN package_lineage l ON l.repo = r.repo AND l.tag = r.tag
     WHERE p.sha256 IS NOT NULL
    UNION
    SELECT l.source_sha256, p.sha256 FROM packages p
      JOIN releases r ON r.repo = p.repo AND r.tag = p.tag AND r.revision = p.revision
      JOIN package_lineage l ON l.repo = r.repo AND l.tag = r.tag
     WHERE p.sha256 IS NOT NULL
  ),
  tainted(sha256) AS (
    SELECT sha256 FROM packages WHERE repo = ?1 AND tag = ?2 AND revision = ?3 AND sha256 IS NOT NULL
    UNION
    SELECT source_sha256 FROM package_lineage WHERE repo = ?1 AND tag = ?2
    UNION
    SELECT e.b FROM tainted t JOIN edges e ON e.a = t.sha256
  )`;

/**
 * Source dev tags and revisions currently pinned by an active or freshly reserved in-page
 * promotion, including the window after `promoteRepoStable` reserves the snapshot and before
 * `indexRelease` creates or updates the destination release row.
 */
export async function pinnedPromotionSources(
  env: Env,
  repo: string,
  now = Date.now(),
): Promise<{ source_tag: string; source_revision: number }[]> {
  const { results } = await env.DB.prepare(
    `SELECT p.source_tag, p.source_revision FROM promoted_releases p
       LEFT JOIN releases r ON r.repo = p.repo AND r.tag = p.tag
      WHERE p.repo = ?1
        AND (
          r.status IN ('pending', 'mirroring', 'checking')
          OR (coalesce(r.status, '') != 'ready' AND EXISTS (
            SELECT 1 FROM repo_upload_state u
             WHERE u.repo = p.repo AND u.promoting_tag = p.tag AND coalesce(u.promoting_at, 0) >= ?2
          ))
        )`,
  )
    .bind(repo, now - PROMOTION_RESERVE_TTL_MS)
    .all<{ source_tag: string; source_revision: number }>();
  return results;
}

/**
 * Prune R2 revision folders older than `revision` for `(repo, tag)`, preserving any source
 * revision still referenced by an active or reserved in-page stable promotion.
 */
export async function pruneTagRevisions(env: Env, repo: string, tag: string, revision: number, now = Date.now()): Promise<void> {
  const pinned = await pinnedPromotionSources(env, repo, now);
  const keep = new Set(pinned.filter((p) => p.source_tag === tag).map((p) => p.source_revision));
  await pruneRevisions(env, repo, tag, revision, keep);
}
