/**
 * A fingerprint of a repository's releases: which tags, at which revision, in which state. A
 * refresh writes what it derived from the releases it read only while the table still has this
 * fingerprint, so an older refresh that overlaps a newer one cannot undo it (src/registry.ts).
 */
export function releasesSnapshot(rows: readonly { tag: string; revision: number; status: string }[]): string {
  return rows
    .map((r) => `${r.tag} ${r.revision} ${r.status}`)
    .sort()
    .join("\n");
}

/** SQL: the same fingerprint of the releases of the repository bound to `param`, read when the statement runs. */
export const releasesSnapshotSql = (param: string) =>
  `(SELECT coalesce(group_concat(s, char(10)), '') FROM (SELECT tag || ' ' || revision || ' ' || status AS s FROM releases WHERE repo = ${param} ORDER BY s))`;
