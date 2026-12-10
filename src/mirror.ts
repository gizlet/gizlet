/**
 * Queue consumer: copy a release into R2, verify checksums, run the static checks.
 *
 * Each indexing of a release bumps its `revision`, and every job carries the revision it was
 * queued for. A job for an older revision does nothing, and every status change is conditional
 * on the revision, so a job that was already running when the tag was republished cannot mark
 * the new gizlet.toml ready. A package's size and sha256 are learnt here, as it streams from
 * GitHub into R2. Each mirror attempt writes its own R2 object, so jobs never overwrite each
 * other's files, and a revision's objects are deleted once a newer one is decided.
 */
import { checkPackage } from "./check";
import { HostedReader, HostedRejected } from "./hosted-reader";
import { hostedSettled, KEEP_HOSTED } from "./hosted-keep";
import { PromotedReader } from "./promoted-reader";
import { isHostedKey } from "./repo";
import type { PackageRow, ReleaseRow, ReleaseSource } from "./db";
import { deviceArt, deviceArtKey, deviceRoot, storeDeviceArt, webRoot } from "./device-art";
import type { Env, MirrorJob } from "./env";
import { adoptRepositoryId } from "./links";
import type { RepoRef } from "./repo";
import { readCapped, reader, repositoryIdAt, UpstreamError, type Reader } from "./github";
import { artKey } from "./r2";
import { deletePrefix, newPackageKey, packagesPrefix, pinnedPromotionSources, pruneTagRevisions } from "./r2";
import { refreshLatest } from "./registry";
import { channelOf, compareVersions, MAX_PACKAGE_BYTES, storedSpec, type GizletToml } from "./schema";

export const MAX_ART_BYTES = 10 * 1024 * 1024;
const MAX_ATTEMPTS = 5;
/** A release this long in pending, mirroring or checking has lost its job; queue it again. */
export const STUCK_AFTER_MS = 30 * 60 * 1000;

const CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gzl: "application/vnd.gizlet.package+zip",
  json: "application/json",
  md: "text/markdown; charset=utf-8",
};
export function contentType(file: string): string {
  return CONTENT_TYPES[file.split(".").pop()!.toLowerCase()] ?? "application/octet-stream";
}

/** What gizlet.toml names: its packages (release assets) and store art (repository paths). Nothing else is served. */
export function indexedFiles(spec: GizletToml): { packages: Set<string>; art: Set<string> } {
  const packages = new Set(spec.packages.map((p) => p.file));
  const art = [spec.icon, spec.cover, spec.pattern, ...spec.screenshots, ...Object.values(spec.about)].filter((f): f is string => !!f);
  return { packages, art: new Set(art) };
}

/** A release that can never become ready as published. */
class Rejected extends Error {}
/** The release was indexed again while this job ran. */
class Superseded extends Error {}
/** The gizlet was blocked while its release was mirrored. */
class Blocked extends Error {}

const isBlockedOrGone = async (env: Env, repo: string) =>
  !(await env.DB.prepare("SELECT 1 FROM gizlets WHERE repo = ? AND visibility != 'blocked'").bind(repo).first());

/** GitHub did not say which repository the path holds; the release waits until it does. */
class Unverified extends UpstreamError {}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Stream a GitHub release asset into R2 under `key`, learning its size and sha256 on the way. */
async function copyToR2(env: Env, res: Response, key: string, file: string): Promise<{ size: number; sha256: string }> {
  if (res.status === 404) {
    await res.body?.cancel();
    throw new Rejected(`${file} is missing from the GitHub release`);
  }
  if (!res.ok || !res.body) {
    await res.body?.cancel();
    throw new UpstreamError(`GitHub answered ${res.status} for ${file}`);
  }
  const size = Number(res.headers.get("content-length") ?? NaN);
  if (!Number.isSafeInteger(size) || size <= 0) {
    await res.body.cancel();
    throw new UpstreamError(`GitHub sent ${file} without its length`);
  }
  if (size > MAX_PACKAGE_BYTES) {
    await res.body.cancel();
    throw new Rejected(`${file} is larger than ${MAX_PACKAGE_BYTES} bytes`);
  }
  // Hash each chunk on its way to R2; awaiting the digest's writer keeps the two in step.
  const digest = new crypto.DigestStream("SHA-256");
  const hasher = digest.getWriter();
  const hashing = new TransformStream<Uint8Array, Uint8Array>({
    async transform(chunk, out) {
      await hasher.write(chunk);
      out.enqueue(chunk);
    },
    async flush() {
      await hasher.close();
    },
  });
  const fixed = new FixedLengthStream(size);
  const piping = res.body.pipeThrough(hashing).pipeTo(fixed.writable).catch((e: unknown) => {
    throw new UpstreamError(`${file} did not arrive whole: ${String(e)}`);
  });
  await Promise.all([
    env.BUCKET.put(key, fixed.readable, {
      httpMetadata: { contentType: contentType(file), contentDisposition: `attachment; filename="${file}"` },
    }),
    piping,
  ]);
  return { size, sha256: hex(await digest.digest) };
}

/** Packages of one revision (or the source packages it was rewritten from) whose bytes a malware scan found infected. */
const INFECTED_PACKAGES = `SELECT 1 FROM packages p JOIN infected i ON i.sha256 = p.sha256
  WHERE p.repo = releases.repo AND p.tag = releases.tag AND p.revision = releases.revision
  UNION ALL
  SELECT 1 FROM package_lineage l JOIN infected i ON i.sha256 = l.source_sha256
  WHERE l.repo = releases.repo AND l.tag = releases.tag`;

/**
 * Set the status of one revision of a release; false when the release has moved on. Failed is
 * final for a revision (a malware report can fail it while its job still runs), and a revision
 * with infected packages never becomes ready.
 */
async function setStatus(env: Env, job: MirrorJob, status: ReleaseRow["status"], error: string | null, warnings: string[] = [], mirrored = false): Promise<boolean> {
  const res = await env.DB.prepare(
    `UPDATE releases SET status = ?1, error = ?2, warnings = ?3, mirrored = ?4, updated_at = ?5
      WHERE repo = ?6 AND tag = ?7 AND revision = ?8 AND status != 'failed'
        AND (?1 != 'ready' OR NOT EXISTS (${INFECTED_PACKAGES}))`,
  )
    .bind(status, error, JSON.stringify(warnings), mirrored ? 1 : 0, Date.now(), job.repo, job.tag, job.revision)
    .run();
  return res.meta.changes > 0;
}

/** Why a revision may not be served: the report on one of its packages' bytes (or its source package lineage), or null. */
async function infectedError(env: Env, job: MirrorJob): Promise<string | null> {
  const row = await env.DB.prepare(
    `SELECT error FROM (
       SELECT i.error FROM packages p JOIN infected i ON i.sha256 = p.sha256
        WHERE p.repo = ?1 AND p.tag = ?2 AND p.revision = ?3
       UNION ALL
       SELECT i.error FROM package_lineage l JOIN infected i ON i.sha256 = l.source_sha256
        WHERE l.repo = ?1 AND l.tag = ?2
     ) LIMIT 1`,
  )
    .bind(job.repo, job.tag, job.revision)
    .first<{ error: string }>();
  return row?.error ?? null;
}

/**
 * GitHub's id for the repository at the release's path now: null when there is none, undefined
 * when GitHub did not say. When `pinned`, the id the release was indexed under, the release is
 * rejected when GitHub names another repository, and waits (Unverified) when GitHub does not say:
 * bytes read by path are another repository's once the path changes hands.
 */
async function checkRepository(env: Env, src: Reader, ref: RepoRef, pinned: number | null, tag: string): Promise<number | null | undefined> {
  const info = await src.info().catch(() => null);
  const id = info ? info.id : await repositoryIdAt(env, ref).catch(() => undefined);
  if (pinned == null) return id;
  if (id === undefined) throw new Unverified(`Waiting for GitHub to say which repository ${ref.key} is`);
  if (id !== pinned) throw new Rejected(`${ref.key} is no longer the GitHub repository ${tag} was indexed from`);
  return id;
}

/**
 * A release indexed without GitHub's id, whose path held repository `id` before its first file was
 * read and after its last: its files are that repository's, so it takes the id, and so does its
 * gizlet if it has none yet.
 */
async function learnRepository(env: Env, job: MirrorJob, id: number): Promise<void> {
  await env.DB.prepare("UPDATE releases SET repository_id = ? WHERE repo = ? AND tag = ? AND revision = ? AND repository_id IS NULL")
    .bind(id, job.repo, job.tag, job.revision)
    .run();
  const g = await env.DB.prepare("SELECT repo, repository_id FROM gizlets WHERE repo = ?").bind(job.repo).first<{ repo: string; repository_id: number | null }>();
  if (g && g.repository_id == null) await adoptRepositoryId(env, g, id);
}

export async function mirrorRelease(env: Env, job: MirrorJob, attempt: number): Promise<void> {
  const rel = await env.DB.prepare("SELECT * FROM releases WHERE repo = ? AND tag = ?").bind(job.repo, job.tag).first<ReleaseRow>();
  if (!rel || rel.revision !== job.revision) return;
  // Already decided: a retry (the follow-up work threw last time) redoes only that work.
  if (rel.status === "ready" || rel.status === "failed") return settle(env, job, rel.status);
  const g = await env.DB.prepare("SELECT owner, name_repo, visibility FROM gizlets WHERE repo = ?").bind(job.repo).first<{ owner: string; name_repo: string; visibility: string }>();
  // A blocked gizlet's files were deleted; nothing of it is mirrored again.
  if (!g || g.visibility === "blocked") return;
  const spec = storedSpec(rel.spec_json);
  const { results: pkgs } = await env.DB.prepare("SELECT * FROM packages WHERE repo = ? AND tag = ? AND revision = ?").bind(job.repo, job.tag, job.revision).all<PackageRow>();
  const warnings: string[] = [];
  try {
    const infected = await infectedError(env, job);
    if (infected) throw new Rejected(infected);
    if (!(await setStatus(env, job, "mirroring", null))) throw new Superseded();
    const ref = { owner: g.owner, name: g.name_repo, key: job.repo };
    const src: Reader = isHostedKey(job.repo) || rel.source === "uploaded"
      ? new HostedReader(env, ref)
      : rel.source === "promoted"
        ? new PromotedReader(env, ref)
        : await reader(env, ref);
    // Files are read by path. The path must still hold the repository the release was indexed
    // from, before the first file and after the last, or another repository's bytes would be
    // recorded under its id and offered to its installs as an update.
    const first = await checkRepository(env, src, ref, rel.repository_id, job.tag);
    // Packages another attempt mirrored were read while the path held whatever it held then.
    let reused = false;
    for (const p of pkgs) {
      // Mirrored already, by an earlier attempt or another delivery of this job.
      if (p.object && p.sha256 && p.size && (await env.BUCKET.head(p.object))?.size === p.size) {
        reused = true;
        continue;
      }
      const key = newPackageKey(job.repo, job.tag, job.revision, p.file);
      const got = await copyToR2(env, await src.asset(job.tag, p.file), key, p.file);
      // The first attempt to finish is the package; a later one drops its copy and uses that one.
      // An object recorded earlier and gone since (deleted by a block, say) is replaced.
      const won = await env.DB.prepare(
        "UPDATE packages SET size = ?, sha256 = ?, object = ? WHERE repo = ? AND tag = ? AND file = ? AND revision = ? AND object IS ?",
      )
        .bind(got.size, got.sha256, key, job.repo, job.tag, p.file, job.revision, p.object ?? null)
        .run();
      if (won.meta.changes > 0) {
        if (p.object) await env.BUCKET.delete(p.object);
        Object.assign(p, got, { object: key });
      } else {
        reused = true;
        await env.BUCKET.delete(key);
        const mine = await env.DB.prepare("SELECT size, sha256, object FROM packages WHERE repo = ? AND tag = ? AND file = ? AND revision = ?")
          .bind(job.repo, job.tag, p.file, job.revision)
          .first<Pick<PackageRow, "size" | "sha256" | "object">>();
        if (!mine?.object) throw new Superseded();
        Object.assign(p, mine);
      }
      // Bytes a malware scan found infected, in any release, are never served again.
      const infected = await infectedError(env, job);
      if (infected) throw new Rejected(infected);
    }
    // The handhelds' copies, made again on every index (the art at the tag may have changed), from
    // each file as it is copied, so no more than one file's bytes are held at a time.
    const devices = [...deviceArt(spec)];
    for (const file of indexedFiles(spec).art) {
      const res = await src.file(job.tag, file);
      if (!res.ok) {
        await res.body?.cancel();
        warnings.push(`${file} is missing from the repository at ${job.tag}`);
        // A copy an earlier revision left is not this revision's art.
        await env.BUCKET.delete(artKey(job.repo, job.tag, file));
        continue;
      }
      const bytes = await readCapped(res, MAX_ART_BYTES).catch(() => null);
      if (!bytes) {
        warnings.push(`${file} is larger than 10 MiB`);
        await env.BUCKET.delete(artKey(job.repo, job.tag, file));
        continue;
      }
      // Labelled with its revision: device art is made from it only for that revision (src/dl.ts).
      await env.BUCKET.put(artKey(job.repo, job.tag, file), bytes, { httpMetadata: { contentType: contentType(file) }, customMetadata: { revision: String(job.revision) } });
      let unreadable = false;
      for (const [name, art] of devices.filter(([, a]) => a.source === file)) {
        if (!(await storeDeviceArt(env, deviceArtKey(job.repo, job.tag, job.revision, name), art, bytes))) unreadable = true;
      }
      if (unreadable) warnings.push(`${file} could not be read as an image`);
    }
    const last = await checkRepository(env, src, ref, rel.repository_id, job.tag);
    if (rel.repository_id == null && !reused && typeof first === "number" && first === last) await learnRepository(env, job, first);
    // Blocking deletes the gizlet's files once its visibility says so: files written before then go
    // with them, and a job that sees the block after its last write deletes its own.
    if (await isBlockedOrGone(env, job.repo)) throw new Blocked();

    if (!(await setStatus(env, job, "checking", null))) throw new Superseded();
    const errors: string[] = [];
    for (const p of pkgs) {
      const found = await checkPackage(env, p.object!, p.file, p.size!, {
        id: spec.id,
        name: spec.name,
        version: rel.version,
        kind: spec.kind,
        runtime: spec.runtime,
        target: p.target,
        tier: p.tier,
        entry: p.entry,
        settings: spec.packages.find((s) => s.file === p.file)?.settings ?? null,
      });
      errors.push(...found.errors);
      warnings.push(...found.warnings);
    }
    if (errors.length) throw new Rejected(errors.slice(0, 10).join("; "));
  } catch (e) {
    if (e instanceof Blocked || (await isBlockedOrGone(env, job.repo))) {
      // Nothing of a blocked gizlet stays in R2. Pending, and without the packages it recorded, it is
      // mirrored again from the start if it is unblocked.
      await deletePrefix(env, `${job.repo}/`);
      await env.DB.prepare("UPDATE packages SET size = NULL, sha256 = NULL, object = NULL WHERE repo = ? AND tag = ? AND revision = ?")
        .bind(job.repo, job.tag, job.revision)
        .run();
      await setStatus(env, job, "pending", "blocked while mirroring");
      return;
    }
    if (e instanceof Superseded) {
      // A newer revision is being indexed; nothing this job wrote will be served.
      await deletePrefix(env, packagesPrefix(job.repo, job.tag, job.revision));
      await deletePrefix(env, `${deviceRoot(job.repo, job.tag)}r${job.revision}/`);
      await deletePrefix(env, `${webRoot(job.repo, job.tag)}r${job.revision}/`);
      return;
    }
    if (e instanceof Unverified) {
      // Never failed for it: once the queue gives up, the cron asks again (requeueStuck).
      await setStatus(env, job, "pending", e.message);
      if (attempt >= MAX_ATTEMPTS) return;
      throw e;
    }
    if (e instanceof Rejected || e instanceof HostedRejected || attempt >= MAX_ATTEMPTS) {
      if (!(await setStatus(env, job, "failed", e instanceof Error ? e.message : String(e)))) return;
      return settle(env, job, "failed");
    }
    await setStatus(env, job, "pending", null);
    throw e;
  }
  if (!spec.icon) warnings.push("gizlet.toml names no icon");
  if (!spec.description) warnings.push("gizlet.toml has no description");
  if (!(await setStatus(env, job, "ready", null, warnings, true))) {
    // Superseded, failed by a malware report meanwhile, or its bytes were reported in another release.
    const infected = await infectedError(env, job);
    if (infected && (await setStatus(env, job, "failed", infected))) await settle(env, job, "failed");
    return;
  }
  await settle(env, job, "ready");
}

/**
 * A malware scan found one revision of a release infected. In one transaction: record the scan,
 * fail the revision whatever state it is in (a running job cannot undo it), remember its
 * packages' sha256, so no later re-index serves those bytes, and fail every other release whose
 * current revision has any of them (the same files released under another tag or repository).
 * Then the follow-up work of every affected revision, chosen by its packages rather than by
 * what this call changed, so reporting again redoes it all; one that throws is also queued,
 * and the queue retries it until it is done. False when the release has moved on.
 */
export async function reportInfected(env: Env, job: MirrorJob, report: string, error: string): Promise<boolean> {
  const now = Date.now();
  const [res] = (await env.DB.batch([
    env.DB.prepare("UPDATE releases SET scan = 'infected', scan_report = ?, status = 'failed', error = ?, updated_at = ? WHERE repo = ? AND tag = ? AND revision = ?").bind(
      report,
      error,
      now,
      job.repo,
      job.tag,
      job.revision,
    ),
    env.DB.prepare(
      "INSERT OR IGNORE INTO infected (sha256, repo, tag, error, created_at) SELECT sha256, repo, tag, ?, ? FROM packages WHERE repo = ? AND tag = ? AND revision = ? AND sha256 IS NOT NULL AND EXISTS (SELECT 1 FROM releases WHERE repo = ?3 AND tag = ?4 AND revision = ?5)",
    ).bind(error, now, job.repo, job.tag, job.revision),
    // Propagate back to the source package hashes this release was rewritten from (promotions & uploaded builds).
    env.DB.prepare(
      `INSERT OR IGNORE INTO infected (sha256, repo, tag, error, created_at)
       SELECT l.source_sha256, l.repo, l.tag, ?1, ?2 FROM package_lineage l
        WHERE l.repo = ?3 AND l.tag = ?4
          AND EXISTS (SELECT 1 FROM releases WHERE repo = ?3 AND tag = ?4 AND revision = ?5)`,
    ).bind(error, now, job.repo, job.tag, job.revision),
    // Also record the rewritten zip hashes of any dependent releases derived from infected sources.
    env.DB.prepare(
      `INSERT OR IGNORE INTO infected (sha256, repo, tag, error, created_at)
       SELECT p.sha256, p.repo, p.tag, ?1, ?2 FROM packages p
         JOIN releases r ON r.repo = p.repo AND r.tag = p.tag AND r.revision = p.revision
        WHERE p.sha256 IS NOT NULL
          AND EXISTS (SELECT 1 FROM releases WHERE repo = ?3 AND tag = ?4 AND revision = ?5)
          AND EXISTS (SELECT 1 FROM package_lineage l JOIN infected i ON i.sha256 = l.source_sha256 WHERE l.repo = r.repo AND l.tag = r.tag)`,
    ).bind(error, now, job.repo, job.tag, job.revision),
    env.DB.prepare(
      `UPDATE releases SET status = 'failed', error = ?1, updated_at = ?2
        WHERE status != 'failed'
          AND EXISTS (SELECT 1 FROM releases WHERE repo = ?3 AND tag = ?4 AND revision = ?5)
          AND EXISTS (${INFECTED_PACKAGES})`,
    ).bind(error, now, job.repo, job.tag, job.revision),
  ])) as D1Result[];
  if (!res!.meta.changes) return false;
  const { results: affected } = await env.DB.prepare(
    `WITH seed(sha256) AS (
       SELECT sha256 FROM packages WHERE repo = ?1 AND tag = ?2 AND revision = ?3 AND sha256 IS NOT NULL
       UNION
       SELECT source_sha256 FROM package_lineage WHERE repo = ?1 AND tag = ?2
     ),
     reported(sha256) AS (
       SELECT sha256 FROM seed
       UNION
       SELECT p.sha256 FROM packages p
         JOIN releases r ON r.repo = p.repo AND r.tag = p.tag AND r.revision = p.revision
         JOIN package_lineage l ON l.repo = r.repo AND l.tag = r.tag
        WHERE p.sha256 IS NOT NULL AND l.source_sha256 IN (SELECT sha256 FROM seed)
     )
     SELECT DISTINCT r.repo, r.tag, r.revision FROM releases r
      WHERE r.status = 'failed'
        AND (
          (r.repo = ?1 AND r.tag = ?2 AND r.revision = ?3)
          OR EXISTS (SELECT 1 FROM packages p WHERE p.repo = r.repo AND p.tag = r.tag AND p.revision = r.revision AND p.sha256 IN (SELECT sha256 FROM reported))
          OR EXISTS (SELECT 1 FROM package_lineage l WHERE l.repo = r.repo AND l.tag = r.tag AND l.source_sha256 IN (SELECT sha256 FROM reported))
        )`,
  )
    .bind(job.repo, job.tag, job.revision)
    .all<MirrorJob>();
  for (const one of affected) {
    try {
      await settle(env, one, "failed");
    } catch (e) {
      // A job for a failed revision only settles it (mirrorRelease), retried by the queue.
      console.error("quarantine follow-up failed; queued", one, e);
      await queueMirror(env, one.repo, one.tag, one.revision);
    }
  }
  return true;
}

/**
 * The work that follows a release's verdict: drop the development releases a newer ready one
 * replaced, point the gizlet at its shown release and update its visibility, then prune old
 * mirrors, or drop a failed release's packages from R2. Every step is idempotent; if one throws,
 * the queue retries the job, which comes back here.
 */
async function settle(env: Env, job: MirrorJob, status: "ready" | "failed"): Promise<void> {
  if (status === "failed") {
    // Nothing of a failed release is served, so its packages need not stay in R2.
    await deletePrefix(env, packagesPrefix(job.repo, job.tag, job.revision));
  }
  // Clear a GitHub promotion reservation first so source-tag pruning below sees this promotion is done.
  if (!isHostedKey(job.repo) && channelOf(job.tag.replace(/^v/, "")) === "stable") {
    await env.DB.prepare("UPDATE repo_upload_state SET promoting_tag = NULL, promoting_at = NULL WHERE repo = ? AND promoting_tag = ?").bind(job.repo, job.tag).run();
  }
  await pruneTagRevisions(env, job.repo, job.tag, job.revision);
  // If this was a promoted stable release, release any superseded source revision that waited for it.
  const promoted = await env.DB.prepare("SELECT source_tag FROM promoted_releases WHERE repo = ? AND tag = ?")
    .bind(job.repo, job.tag)
    .first<{ source_tag: string }>();
  if (promoted) {
    const src = await env.DB.prepare("SELECT revision FROM releases WHERE repo = ? AND tag = ?")
      .bind(job.repo, promoted.source_tag)
      .first<{ revision: number }>();
    if (src) await pruneTagRevisions(env, job.repo, promoted.source_tag, src.revision);
  }
  await removeSupersededDev(env, job.repo);
  // A hosted gizlet's next version moves on once a stable release of it is ready.
  if (isHostedKey(job.repo)) await hostedSettled(env, job.repo, job.tag, status);
  await refreshLatest(env, job.repo);
  if (status === "ready") await pruneMirrors(env, job.repo);
}

/**
 * A gizlet keeps one development release: once one is ready, every older one that is decided
 * (ready or failed) leaves R2 and then the registry, so it is no longer offered or served. Its files
 * go first: if deleting them fails, the release is still there for the retry (or the next
 * development release) to find. Downloads of it meanwhile go to GitHub, as for any release not in
 * R2. One still being mirrored or checked is left until it is decided, when this runs again. Stable
 * releases are never removed. GitHub's copies are deleted by the publishing workflow.
 */
export async function removeSupersededDev(env: Env, repo: string): Promise<void> {
  const { results } = await env.DB.prepare("SELECT tag, version, revision, status, published_at FROM releases WHERE repo = ?")
    .bind(repo)
    .all<Pick<ReleaseRow, "tag" | "version" | "revision" | "status" | "published_at">>();
  const dev = results.filter((r) => channelOf(r.version) === "dev").sort((a, b) => compareVersions(b.version, a.version) || b.published_at - a.published_at);
  // A hosted gizlet keeps a second ready one, which its developer can still publish as stable.
  const kept = dev.filter((r) => r.status === "ready").slice(0, isHostedKey(repo) ? KEEP_HOSTED.dev : 1);
  const keep = kept.at(-1);
  if (!keep) return;
  const pinned = await pinnedPromotionSources(env, repo);
  const protectedTags = new Set(pinned.map((p) => p.source_tag));
  for (const r of dev) {
    if (kept.includes(r) || protectedTags.has(r.tag) || (r.status !== "ready" && r.status !== "failed") || compareVersions(r.version, keep.version) > 0) continue;
    await deletePrefix(env, `${repo}/${r.tag}/`);
    // Only the revision that was decided: a tag published again meanwhile is being indexed anew.
    await env.DB.batch([
      env.DB.prepare("DELETE FROM releases WHERE repo = ? AND tag = ? AND revision = ? AND status IN ('ready', 'failed')").bind(repo, r.tag, r.revision),
      env.DB.prepare("DELETE FROM packages WHERE repo = ?1 AND tag = ?2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?2)").bind(repo, r.tag),
      env.DB.prepare("DELETE FROM hosted_tags WHERE repo = ?1 AND tag = ?2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?2)").bind(repo, r.tag),
      env.DB.prepare("DELETE FROM package_lineage WHERE repo = ?1 AND tag = ?2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?2)").bind(repo, r.tag),
    ]);
  }
}

/**
 * Queue a job for a release's current revision. A job that is lost (the send failed after
 * the release was recorded, or the consumer died) is recovered by `requeueStuck`.
 */
export async function queueMirror(env: Env, repo: string, tag: string, revision: number): Promise<void> {
  await env.MIRROR.send({ repo, tag, revision });
}

/** Cron: queue again releases that have sat in pending, mirroring or checking too long. */
export async function requeueStuck(env: Env): Promise<void> {
  const { results } = await env.DB.prepare(
    "SELECT repo, tag, revision FROM releases WHERE status IN ('pending', 'mirroring', 'checking') AND updated_at < ? ORDER BY updated_at LIMIT 50",
  )
    .bind(Date.now() - STUCK_AFTER_MS)
    .all<{ repo: string; tag: string; revision: number }>();
  for (const r of results) {
    await env.DB.prepare("UPDATE releases SET status = 'pending', updated_at = ? WHERE repo = ? AND tag = ? AND revision = ?").bind(Date.now(), r.repo, r.tag, r.revision).run();
    await queueMirror(env, r.repo, r.tag, r.revision);
  }
}

/**
 * Keep only the newest KEEP_MIRRORED_RELEASES stable releases and the newest development release in
 * R2; older stable downloads redirect to GitHub (src/dl.ts).
 */
export async function pruneMirrors(env: Env, repo: string): Promise<void> {
  const hosted = isHostedKey(repo);
  const keep = hosted ? KEEP_HOSTED.stable : Math.max(1, Number.parseInt(env.KEEP_MIRRORED_RELEASES, 10) || 2);
  const { results } = await env.DB.prepare("SELECT * FROM releases WHERE repo = ? AND status = 'ready' AND mirrored = 1").bind(repo).all<ReleaseRow>();
  const newestFirst = results.sort((a, b) => compareVersions(b.version, a.version));
  const pinned = await pinnedPromotionSources(env, repo);
  const protectedTags = new Set(pinned.map((p) => p.source_tag));
  const old = [
    ...newestFirst.filter((r) => channelOf(r.version) === "stable").slice(keep),
    ...newestFirst.filter((r) => channelOf(r.version) === "dev").slice(hosted ? KEEP_HOSTED.dev : 1).filter((r) => !protectedTags.has(r.tag)),
  ];
  for (const r of old) {
    await deletePrefix(env, `${repo}/${r.tag}/`);
    const r2Only = hosted || (r.source as ReleaseSource | undefined) === "uploaded" || (r.source as ReleaseSource | undefined) === "promoted";
    if (r2Only) {
      // Nowhere else to download it from: an older R2-only release leaves the registry too.
      await env.DB.batch([
        env.DB.prepare("DELETE FROM releases WHERE repo = ? AND tag = ? AND revision = ?").bind(repo, r.tag, r.revision),
        env.DB.prepare("DELETE FROM packages WHERE repo = ?1 AND tag = ?2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?2)").bind(repo, r.tag),
        env.DB.prepare("DELETE FROM hosted_tags WHERE repo = ?1 AND tag = ?2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?2)").bind(repo, r.tag),
        env.DB.prepare("DELETE FROM promoted_releases WHERE repo = ?1 AND tag = ?2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?2)").bind(repo, r.tag),
        env.DB.prepare("DELETE FROM package_lineage WHERE repo = ?1 AND tag = ?2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = ?1 AND tag = ?2)").bind(repo, r.tag),
      ]);
    } else {
      await env.DB.prepare("UPDATE releases SET mirrored = 0 WHERE repo = ? AND tag = ? AND revision = ?").bind(repo, r.tag, r.revision).run();
    }
  }
}

export { artKey, deletePrefix } from "./r2";
