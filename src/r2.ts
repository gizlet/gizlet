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

/** Per-upload immutable R2 key for a gizlet preview video (deleted automatically when `<repo>/` is purged). */
export function videoKey(repo: string, id: string, sha256: string, ext: "mp4" | "webm"): string {
  return `${repo}/videos/${id}/${sha256}.${ext}`;
}

/** Content-addressed R2 key for a GitHub-Release-mirrored `.gzla` shared asset pack (deduplicated per repo). */
export function githubAssetKey(repo: string, sha256: string): string {
  return `${repo}/assets/${sha256}.gzla`;
}

/** Temporary R2 staging key while streaming a GitHub Release `.gzla` to compute its sha256. */
export function githubAssetTempPrefix(repo: string, tag: string, revision: number): string {
  return `${repo}/${tag}/assets/r${revision}/`;
}
export function newGithubAssetTempKey(repo: string, tag: string, revision: number, file: string): string {
  return `${githubAssetTempPrefix(repo, tag, revision)}${crypto.randomUUID()}/${file}`;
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
export async function pruneRevisions(env: Env, repo: string, tag: string, revision: number): Promise<void> {
  for (const root of [packagesRoot(repo, tag), `${repo}/${tag}/assets/`, `${repo}/${tag}/device/`, `${repo}/${tag}/web/`]) {
    // List them all first: deleting while paging through a listing would skip some.
    const old: string[] = [];
    let cursor: string | undefined;
    do {
      const list = await env.BUCKET.list({ prefix: root, delimiter: "/", cursor });
      for (const prefix of list.delimitedPrefixes) {
        const n = Number(/^r(\d+)\/$/.exec(prefix.slice(root.length))?.[1]);
        if (Number.isSafeInteger(n) && n < revision) old.push(prefix);
      }
      cursor = list.truncated ? list.cursor : undefined;
    } while (cursor);
    for (const prefix of old) await deletePrefix(env, prefix);
  }
}

/**
 * Legacy read-only package-hash closure across `packages` and pre-migration `package_lineage`
 * for a reported release revision ($1 = repo, $2 = tag, $3 = revision). New uploads never write
 * to `package_lineage` because `.gzl` bytes are never rewritten on the server, but keeping the
 * closure ensures pre-migration rewritten releases still quarantine when their source is reported.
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
    SELECT sha256 FROM packages WHERE repo = $1 AND tag = $2 AND revision = $3 AND sha256 IS NOT NULL
    UNION
    SELECT sha256 FROM release_assets WHERE repo = $1 AND tag = $2 AND revision = $3 AND sha256 IS NOT NULL
    UNION
    SELECT source_sha256 FROM package_lineage WHERE repo = $1 AND tag = $2
    UNION
    SELECT e.b FROM tainted t JOIN edges e ON e.a = t.sha256
  )`;
