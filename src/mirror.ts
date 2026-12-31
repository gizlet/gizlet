/**
 * Queue consumer: copy GitHub releases into R2 (or verify uploaded blobs in place with zero copy),
 * verify checksums, run the static checks, and settle stable pointers and retention.
 */
import { checkAssetPack, checkPackage, type CheckedAssetPack, type ExpectedAsset } from "./check";
import { KEEP_HOSTED } from "./hosted-keep";
import { isHostedKey } from "./repo";
import {
  normalizePackageRow,
  normalizeReleaseAssetRow,
  normalizeReleaseRow,
  type PackageRow,
  type ReleaseAssetRow,
  type ReleaseRow,
  type ReleaseSource,
} from "./db";
import { deviceArt, deviceArtKey, deviceRoot, storeDeviceArt, webRoot } from "./device-art";
import type { Env, MirrorJob } from "./env";
import { adoptRepositoryId } from "./links";
import type { RepoRef } from "./repo";
import { readCapped, reader, repositoryIdAt, UpstreamError, type Reader } from "./github";
import { fromMs, pgWrite, queryAll, queryExec, queryOne, toMs, withTransaction, type PgExecutor } from "./pg";
import { artKey, deletePrefix, githubAssetKey, githubAssetTempPrefix, newGithubAssetTempKey, newPackageKey, packagesPrefix, pruneRevisions, TAINTED_LINEAGE_CTE } from "./r2";
import { appPackageLimitForRelease } from "./package-limit";
import { refreshLatest } from "./registry";
import { handlePostCheckScan } from "./scan-jobs";
import { channelOf, compareVersions, MAX_PACKAGE_BYTES, storedSpec, totalPackageBytes, type GizletToml } from "./schema";

export const MAX_ART_BYTES = 10 * 1024 * 1024;
const MAX_ATTEMPTS = 5;
/** A release this long in pending, mirroring or checking has lost its job; queue it again. */
export const STUCK_AFTER_MS = 30 * 60 * 1000;

const CONTENT_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  mp4: "video/mp4",
  webm: "video/webm",
  gzl: "application/vnd.gizlet.package+zip",
  gzla: "application/vnd.gizlet.assets+zip",
  json: "application/json",
  md: "text/markdown; charset=utf-8",
};
export function contentType(file: string): string {
  return CONTENT_TYPES[file.split(".").pop()!.toLowerCase()] ?? "application/octet-stream";
}

/** What gizlet.toml names: its packages, shared asset packs (release assets) and store art (repository paths). Nothing else is served. */
export function indexedFiles(spec: GizletToml): { packages: Set<string>; assets: Set<string>; art: Set<string> } {
  const packages = new Set(spec.packages.map((p) => p.file));
  const assets = new Set((spec.assets ?? []).filter((a) => a.download !== false && a.file).map((a) => a.file));
  const art = [spec.icon, spec.cover, spec.pattern, ...spec.screenshots, ...Object.values(spec.about)].filter((f): f is string => !!f);
  return { packages, assets, art: new Set(art) };
}

/** A release that can never become ready as published. */
class Rejected extends Error {}
/** The release was indexed again while this job ran. */
class Superseded extends Error {}
/** The gizlet was blocked while its release was mirrored. */
class Blocked extends Error {}

const isBlockedOrGone = async (env: Env, repo: string) =>
  !(await queryOne(pgWrite(env), "SELECT 1 FROM gizlets WHERE repo = $1 AND visibility <> 'blocked'", [repo]));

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

/** Packages, shared asset packs (or legacy pre-migration lineage hashes) of one revision found infected. */
const INFECTED_PACKAGES = `SELECT 1 FROM packages p JOIN infected i ON i.sha256 = p.sha256
  WHERE p.repo = releases.repo AND p.tag = releases.tag AND p.revision = releases.revision
  UNION ALL
  SELECT 1 FROM release_assets a JOIN infected i ON i.sha256 = a.sha256
  WHERE a.repo = releases.repo AND a.tag = releases.tag AND a.revision = releases.revision AND a.sha256 IS NOT NULL
  UNION ALL
  SELECT 1 FROM package_lineage l JOIN infected i ON i.sha256 = l.source_sha256
  WHERE l.repo = releases.repo AND l.tag = releases.tag`;

/**
 * Set the status of one revision of a release; false when the release has moved on. Failed is
 * final for a revision (a malware report can fail it while its job still runs), and a revision
 * with infected packages never becomes ready.
 */
async function lockReleasePtr(exec: PgExecutor, repo: string): Promise<void> {
  await exec.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`release:ptr:${repo}`]);
}

async function lockInfectedShared(exec: PgExecutor): Promise<void> {
  await exec.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('infected:global', 0))");
}

async function lockInfectedExclusive(exec: PgExecutor): Promise<void> {
  await exec.query("SELECT pg_advisory_xact_lock(hashtextextended('infected:global', 0))");
}

export async function setStatus(env: Env, job: MirrorJob, status: ReleaseRow["status"], error: string | null, warnings: string[] = [], mirrored = false): Promise<boolean> {
  return withTransaction(env, async (client) => {
    // Global lock order: infected:global -> release:ptr:<repo> -> gizlets (parent) -> releases (deadlock-free).
    if (status === "ready") await lockInfectedShared(client);
    await lockReleasePtr(client, job.repo);
    await client.query("SELECT 1 FROM gizlets WHERE repo = $1 FOR NO KEY UPDATE", [job.repo]);
    const changes = await queryExec(
      client,
      `UPDATE releases SET status = $1, error = $2, warnings = $3::jsonb, mirrored = $4, updated_at = $5
        WHERE repo = $6 AND tag = $7 AND revision = $8 AND status <> 'failed'
          AND ($1 <> 'ready' OR NOT EXISTS (${INFECTED_PACKAGES}))`,
      [status, error, JSON.stringify(warnings), mirrored, new Date(), job.repo, job.tag, job.revision],
    );
    return changes > 0;
  });
}

/** Why a revision may not be served: the report on one of its packages/assets (or legacy lineage), or null. */
export async function infectedError(env: Env, job: MirrorJob): Promise<string | null> {
  const row = await queryOne<{ error: string }>(
    pgWrite(env),
    `SELECT error FROM (
       SELECT i.error FROM packages p JOIN infected i ON i.sha256 = p.sha256
        WHERE p.repo = $1 AND p.tag = $2 AND p.revision = $3
       UNION ALL
       SELECT i.error FROM release_assets a JOIN infected i ON i.sha256 = a.sha256
        WHERE a.repo = $1 AND a.tag = $2 AND a.revision = $3 AND a.sha256 IS NOT NULL
       UNION ALL
       SELECT i.error FROM package_lineage l JOIN infected i ON i.sha256 = l.source_sha256
        WHERE l.repo = $1 AND l.tag = $2
     ) AS sub LIMIT 1`,
    [job.repo, job.tag, job.revision],
  );
  return row?.error ?? null;
}

/**
 * GitHub's id for the repository at the release's path now: null when there is none, undefined
 * when GitHub did not say.
 */
async function checkRepository(env: Env, src: Reader, ref: RepoRef, pinned: number | null, tag: string): Promise<number | null | undefined> {
  const info = await src.info().catch(() => null);
  const id = info ? info.id : await repositoryIdAt(env, ref).catch(() => undefined);
  if (pinned == null) return id;
  if (id === undefined) throw new Unverified(`Waiting for GitHub to say which repository ${ref.key} is`);
  if (id !== pinned) throw new Rejected(`${ref.key} is no longer the GitHub repository ${tag} was indexed from`);
  return id;
}

async function learnRepository(env: Env, job: MirrorJob, id: number): Promise<void> {
  const db = pgWrite(env);
  await db.query(
    "UPDATE releases SET repository_id = $1 WHERE repo = $2 AND tag = $3 AND revision = $4 AND repository_id IS NULL",
    [id, job.repo, job.tag, job.revision],
  );
  const g = await queryOne<{ repo: string; repository_id: number | null }>(db, "SELECT repo, repository_id FROM gizlets WHERE repo = $1", [job.repo]);
  if (g && g.repository_id == null) await adoptRepositoryId(env, g, id);
}

/** Verify an uploaded blob exists whole in R2 and (for multi-part blobs not yet verified) matches its sha256. */
async function verifyUploadedBlob(env: Env, repo: string, sha256: string, size: number, object: string, what: string): Promise<void> {
  const db = pgWrite(env);
  const b = await queryOne<{ object: string; size: number; complete: boolean; verified: boolean }>(
    db,
    "SELECT object, size, complete, verified FROM hosted_blobs WHERE repo = $1 AND sha256 = $2",
    [repo, sha256],
  );
  if (!b || !b.complete) throw new Rejected(`${what} was never uploaded whole`);
  if (b.size !== size || b.object !== object) throw new Rejected(`${what} is not the size it was uploaded as`);
  if (b.verified) {
    const head = await env.BUCKET.head(b.object);
    if (!head || head.size !== size) throw new Rejected(`${what} is missing from storage; upload it again`);
    return;
  }
  const obj = await env.BUCKET.get(b.object);
  if (!obj) throw new Rejected(`${what} is missing from storage; upload it again`);
  if (obj.size !== size) {
    await obj.body.cancel();
    throw new Rejected(`${what} is not the size it was uploaded as`);
  }
  const digest = new crypto.DigestStream("SHA-256");
  await obj.body.pipeTo(digest);
  if (hex(await digest.digest) !== sha256) {
    throw new Rejected(`${what}: the uploaded bytes do not match their sha256 (blob_mismatch); upload the build again`);
  }
  await db.query("UPDATE hosted_blobs SET verified = true WHERE repo = $1 AND sha256 = $2", [repo, sha256]);
}

/** Read a store art file belonging to an uploaded build from its blob in R2, verifying its sha256 once. */
async function readUploadedArtBytes(env: Env, repo: string, tag: string, path: string): Promise<Uint8Array | null> {
  const db = pgWrite(env);
  const row = await queryOne<{ sha256: string; size: number; object: string; complete: boolean; verified: boolean }>(
    db,
    `SELECT f.sha256, f.size, b.object, b.complete, b.verified
       FROM hosted_tags t
       JOIN hosted_build_files f ON f.repo = t.repo AND f.build = t.build AND f.kind = 'art' AND f.path = $3
       JOIN hosted_blobs b ON b.repo = f.repo AND b.sha256 = f.sha256
      WHERE t.repo = $1 AND t.tag = $2`,
    [repo, tag, path],
  );
  if (!row) return null;
  if (!row.complete) throw new Rejected(`${path} was never uploaded whole`);
  if (row.size > MAX_ART_BYTES) throw new Rejected(`${path} is larger than 10 MiB`);
  const obj = await env.BUCKET.get(row.object);
  if (!obj) throw new Rejected(`${path} is missing from storage; upload it again`);
  const bytes = new Uint8Array(await obj.arrayBuffer());
  if (bytes.length !== row.size) throw new Rejected(`${path} is not the size it was uploaded as`);
  if (!row.verified) {
    if (hex(await crypto.subtle.digest("SHA-256", bytes)) !== row.sha256) {
      throw new Rejected(`${path}: the uploaded bytes do not match their sha256 (blob_mismatch); upload the build again`);
    }
    await db.query("UPDATE hosted_blobs SET verified = true WHERE repo = $1 AND sha256 = $2", [repo, row.sha256]);
  }
  return bytes;
}

export async function mirrorRelease(env: Env, job: MirrorJob, attempt: number): Promise<void> {
  const db = pgWrite(env);
  const relRaw = await queryOne<Record<string, unknown>>(db, "SELECT * FROM releases WHERE repo = $1 AND tag = $2", [job.repo, job.tag]);
  const rel = relRaw ? normalizeReleaseRow(relRaw) : null;
  if (!rel || rel.revision !== job.revision) return;
  if (rel.status === "ready" || rel.status === "failed") return settle(env, job, rel.status);
  const g = await queryOne<{ owner: string; name_repo: string; visibility: string }>(
    db,
    "SELECT owner, name_repo, visibility FROM gizlets WHERE repo = $1",
    [job.repo],
  );
  if (!g || g.visibility === "blocked") return;
  const spec = storedSpec(rel.spec_json);
  const [rawPkgs, rawAssets] = await Promise.all([
    queryAll<Record<string, unknown>>(db, "SELECT * FROM packages WHERE repo = $1 AND tag = $2 AND revision = $3", [job.repo, job.tag, job.revision]),
    queryAll<Record<string, unknown>>(db, "SELECT * FROM release_assets WHERE repo = $1 AND tag = $2 AND revision = $3", [job.repo, job.tag, job.revision]),
  ]);
  const pkgs = rawPkgs.map(normalizePackageRow);
  const assets = rawAssets.map(normalizeReleaseAssetRow);
  const warnings: string[] = [];
  const uploaded = isHostedKey(job.repo) || rel.source === "uploaded";
  try {
    const infected = await infectedError(env, job);
    if (infected) throw new Rejected(infected);
    if (!(await setStatus(env, job, "mirroring", null))) throw new Superseded();
    const devices = [...deviceArt(spec)];

    if (uploaded) {
      // Zero-copy fast path: packages and hosted .gzla assets stay at hosted/<repo>/blobs/<sha256> and are checked read-only by range.
      for (const a of assets) {
        if (!a.download) continue;
        if (!a.object || !a.sha256 || !a.size) throw new Rejected(`${a.file} was never uploaded whole`);
        await verifyUploadedBlob(env, job.repo, a.sha256, a.size, a.object, a.file);
        const bad = await infectedError(env, job);
        if (bad) throw new Rejected(bad);
      }
      for (const p of pkgs) {
        if (!p.object || !p.sha256 || !p.size) throw new Rejected(`${p.file} was never uploaded whole`);
        await verifyUploadedBlob(env, job.repo, p.sha256, p.size, p.object, p.file);
        const bad = await infectedError(env, job);
        if (bad) throw new Rejected(bad);
      }
      for (const file of indexedFiles(spec).art) {
        const bytes = await readUploadedArtBytes(env, job.repo, job.tag, file);
        if (!bytes) {
          warnings.push(`${file} is missing from the upload at ${job.tag}`);
          await env.BUCKET.delete(artKey(job.repo, job.tag, file));
          continue;
        }
        await env.BUCKET.put(artKey(job.repo, job.tag, file), bytes, {
          httpMetadata: { contentType: contentType(file) },
          customMetadata: { revision: String(job.revision) },
        });
        let unreadable = false;
        for (const [name, art] of devices.filter(([, a]) => a.source === file)) {
          if (!(await storeDeviceArt(env, deviceArtKey(job.repo, job.tag, job.revision, name), art, bytes))) unreadable = true;
        }
        if (unreadable) warnings.push(`${file} could not be read as an image`);
      }
    } else {
      const ref = { owner: g.owner, name: g.name_repo, key: job.repo };
      const src = await reader(env, ref);
      const first = await checkRepository(env, src, ref, rel.repository_id, job.tag);
      let reused = false;
      for (const a of assets) {
        if (!a.download) continue;
        if (a.object && a.sha256 && a.size && (await env.BUCKET.head(a.object))?.size === a.size) {
          reused = true;
          continue;
        }
        let got: { size: number; sha256: string } | null = null;
        let destKey: string | null = null;
        const meta = await src.assetMeta?.(job.tag, a.file);
        if (meta?.sha256 && meta.size) {
          const candidate = githubAssetKey(job.repo, meta.sha256);
          if ((await env.BUCKET.head(candidate))?.size === meta.size) {
            got = { size: meta.size, sha256: meta.sha256 };
            destKey = candidate;
            reused = true;
          }
        }
        if (!got || !destKey) {
          const tmpKey = newGithubAssetTempKey(job.repo, job.tag, job.revision, a.file);
          try {
            got = await copyToR2(env, await src.asset(job.tag, a.file), tmpKey, a.file);
            destKey = githubAssetKey(job.repo, got.sha256);
            if ((await env.BUCKET.head(destKey))?.size !== got.size) {
              const tmpObj = await env.BUCKET.get(tmpKey);
              if (!tmpObj) throw new UpstreamError(`${a.file} disappeared from temporary storage`);
              await env.BUCKET.put(destKey, tmpObj.body, {
                httpMetadata: { contentType: contentType(a.file), contentDisposition: `attachment; filename="${a.file}"` },
                sha256: got.sha256,
              });
            }
          } finally {
            await env.BUCKET.delete(tmpKey).catch(() => {});
          }
        }
        const won = await queryExec(
          db,
          "UPDATE release_assets SET size = $1, sha256 = $2, object = $3 WHERE repo = $4 AND tag = $5 AND revision = $6 AND name = $7 AND object IS NOT DISTINCT FROM $8",
          [got.size, got.sha256, destKey, job.repo, job.tag, job.revision, a.name, a.object ?? null],
        );
        if (won > 0) {
          Object.assign(a, got, { object: destKey });
        } else {
          reused = true;
          const mine = await queryOne<Pick<ReleaseAssetRow, "size" | "sha256" | "object">>(
            db,
            "SELECT size, sha256, object FROM release_assets WHERE repo = $1 AND tag = $2 AND revision = $3 AND name = $4",
            [job.repo, job.tag, job.revision, a.name],
          );
          if (!mine?.object) throw new Superseded();
          Object.assign(a, mine);
        }
        const bad = await infectedError(env, job);
        if (bad) throw new Rejected(bad);
      }
      for (const p of pkgs) {
        if (p.object && p.sha256 && p.size && (await env.BUCKET.head(p.object))?.size === p.size) {
          reused = true;
          continue;
        }
        const key = newPackageKey(job.repo, job.tag, job.revision, p.file);
        const got = await copyToR2(env, await src.asset(job.tag, p.file), key, p.file);
        const won = await queryExec(
          db,
          "UPDATE packages SET size = $1, sha256 = $2, object = $3 WHERE repo = $4 AND tag = $5 AND file = $6 AND revision = $7 AND object IS NOT DISTINCT FROM $8",
          [got.size, got.sha256, key, job.repo, job.tag, p.file, job.revision, p.object ?? null],
        );
        if (won > 0) {
          if (p.object) await env.BUCKET.delete(p.object);
          Object.assign(p, got, { object: key });
        } else {
          reused = true;
          await env.BUCKET.delete(key);
          const mine = await queryOne<Pick<PackageRow, "size" | "sha256" | "object">>(
            db,
            "SELECT size, sha256, object FROM packages WHERE repo = $1 AND tag = $2 AND file = $3 AND revision = $4",
            [job.repo, job.tag, p.file, job.revision],
          );
          if (!mine?.object) throw new Superseded();
          Object.assign(p, mine);
        }
        const bad = await infectedError(env, job);
        if (bad) throw new Rejected(bad);
      }
      for (const file of indexedFiles(spec).art) {
        const res = await src.file(job.tag, file);
        if (!res.ok) {
          await res.body?.cancel();
          warnings.push(`${file} is missing from the repository at ${job.tag}`);
          await env.BUCKET.delete(artKey(job.repo, job.tag, file));
          continue;
        }
        const bytes = await readCapped(res, MAX_ART_BYTES).catch(() => null);
        if (!bytes) {
          warnings.push(`${file} is larger than 10 MiB`);
          await env.BUCKET.delete(artKey(job.repo, job.tag, file));
          continue;
        }
        await env.BUCKET.put(artKey(job.repo, job.tag, file), bytes, {
          httpMetadata: { contentType: contentType(file) },
          customMetadata: { revision: String(job.revision) },
        });
        let unreadable = false;
        for (const [name, art] of devices.filter(([, a]) => a.source === file)) {
          if (!(await storeDeviceArt(env, deviceArtKey(job.repo, job.tag, job.revision, name), art, bytes))) unreadable = true;
        }
        if (unreadable) warnings.push(`${file} could not be read as an image`);
      }
      const last = await checkRepository(env, src, ref, rel.repository_id, job.tag);
      if (rel.repository_id == null && !reused && typeof first === "number" && first === last) await learnRepository(env, job, first);
    }

    if (spec.kind === "app") {
      const packageSizes = pkgs.map((p) => p.size);
      if (packageSizes.some((size) => size === null)) throw new Rejected("app package sizes are incomplete");
      const packageBytes = totalPackageBytes(packageSizes.filter((size): size is number => size !== null));
      const limit = await appPackageLimitForRelease(env, job.repo, job.tag);
      if (packageBytes > limit) {
        throw new Rejected(`all app packages total ${packageBytes} bytes, over the ${limit}-byte app package limit`);
      }
    }

    if (await isBlockedOrGone(env, job.repo)) throw new Blocked();

    if (!(await setStatus(env, job, "checking", null))) throw new Superseded();
    const errors: string[] = [];
    const checkedAssetByName = new Map<string, CheckedAssetPack>();
    const assetRowByName = new Map(assets.map((a) => [a.name, a]));
    const specAssetByName = new Map((spec.assets ?? []).map((a) => [a.name, a]));
    const checkedByKey = new Map<string, { errors: string[]; warnings: string[]; pack: CheckedAssetPack | null }>();
    for (const a of assets) {
      if (!a.download) continue;
      const cacheKey = `${a.sha256!}:${a.name}:${a.mount}:${a.kind}`;
      let found = checkedByKey.get(cacheKey);
      if (!found) {
        found = await checkAssetPack(env, a.object!, a.file, a.size!, {
          id: spec.id,
          name: a.name,
          mount: a.mount,
          kind: a.kind,
          sha256: a.sha256!,
        });
        checkedByKey.set(cacheKey, found);
        errors.push(...found.errors);
        warnings.push(...found.warnings);
      }
      if (found.pack) checkedAssetByName.set(a.name, found.pack);
    }
    if (errors.length) throw new Rejected(errors.slice(0, 10).join("; "));

    for (const p of pkgs) {
      const declared = spec.packages.find((s) => s.file === p.file);
      const declaredAssetNames = declared?.assets ?? [];
      const expectedAssets: ExpectedAsset[] = [];
      const checkedAssets: CheckedAssetPack[] = [];
      for (const name of declaredAssetNames) {
        const declaredAsset = specAssetByName.get(name);
        const row = assetRowByName.get(name);
        if (!declaredAsset || !row) {
          errors.push(`${p.file} references missing asset pack ${JSON.stringify(name)}`);
          continue;
        }
        const hosted = declaredAsset.download !== false;
        if (hosted) {
          const pack = checkedAssetByName.get(name);
          if (!row.size || !row.sha256 || !pack) {
            errors.push(`${p.file} references missing asset pack ${JSON.stringify(name)}`);
            continue;
          }
          expectedAssets.push({
            name: declaredAsset.name,
            mount: declaredAsset.mount,
            ...(declaredAsset.kind !== undefined ? { kind: declaredAsset.kind } : {}),
            ...(declaredAsset.download !== undefined ? { download: declaredAsset.download } : {}),
            ...(declaredAsset.required !== undefined ? { required: declaredAsset.required } : {}),
            ...(declaredAsset.title !== undefined ? { title: declaredAsset.title } : {}),
            ...(declaredAsset.titles !== undefined ? { titles: declaredAsset.titles } : {}),
            ...(declaredAsset.detect !== undefined ? { detect: declaredAsset.detect } : {}),
            size: row.size,
            sha256: row.sha256,
          });
          checkedAssets.push(pack);
        } else {
          expectedAssets.push({
            name: declaredAsset.name,
            mount: declaredAsset.mount,
            ...(declaredAsset.kind !== undefined ? { kind: declaredAsset.kind } : {}),
            download: false,
            ...(declaredAsset.required !== undefined ? { required: declaredAsset.required } : {}),
            ...(declaredAsset.generic ? { generic: true } : {}),
            ...(declaredAsset.title !== undefined ? { title: declaredAsset.title } : {}),
            ...(declaredAsset.titles !== undefined ? { titles: declaredAsset.titles } : {}),
            ...(declaredAsset.detect !== undefined ? { detect: declaredAsset.detect } : {}),
          });
        }
      }
      if (errors.length) continue;
      const found = await checkPackage(env, p.object!, p.file, p.size!, {
        id: spec.id,
        name: spec.name,
        version: rel.version,
        kind: spec.kind,
        platform: spec.platform ?? null,
        runtime: spec.runtime,
        target: p.target,
        tier: p.tier,
        entry: declared?.entry ?? (p.entry || null),
        settings: declared?.settings ?? null,
        icon: Boolean(spec.icon),
        background: spec.background ?? [],
        permissions: spec.permissions ?? [],
        desktop_session: spec.desktop_session ?? null,
        rootfs: declared?.rootfs ?? null,
        capabilities: declared?.capabilities ?? null,
        runner: declared?.runner ?? null,
        runtimes: declared?.runtimes ?? null,
        args: declared?.args ?? null,
        payload: declared?.payload ?? null,
        mount_names: declared?.mount_names ?? null,
        assets: expectedAssets.length ? expectedAssets : null,
        checkedAssets: checkedAssets.length ? checkedAssets : null,
      });
      errors.push(...found.errors);
      warnings.push(...found.warnings);
    }
    if (errors.length) throw new Rejected(errors.slice(0, 10).join("; "));
  } catch (e) {
    if (e instanceof Blocked || (await isBlockedOrGone(env, job.repo))) {
      await deletePrefix(env, `${job.repo}/`);
      await deletePrefix(env, `hosted/${job.repo}/`);
      await withTransaction(env, async (client) => {
        await client.query("UPDATE packages SET size = NULL, sha256 = NULL, object = NULL WHERE repo = $1 AND tag = $2 AND revision = $3", [job.repo, job.tag, job.revision]);
        await client.query("UPDATE release_assets SET size = NULL, sha256 = NULL, object = NULL WHERE repo = $1 AND tag = $2 AND revision = $3", [job.repo, job.tag, job.revision]);
        await client.query("UPDATE hosted_blobs SET complete = false, verified = false, upload_id = NULL WHERE repo = $1", [job.repo]);
        await client.query("DELETE FROM hosted_blob_parts WHERE repo = $1", [job.repo]);
      });
      await setStatus(env, job, "pending", "blocked while mirroring");
      return;
    }
    if (e instanceof Superseded) {
      await deletePrefix(env, packagesPrefix(job.repo, job.tag, job.revision));
      await deletePrefix(env, githubAssetTempPrefix(job.repo, job.tag, job.revision));
      await deletePrefix(env, `${deviceRoot(job.repo, job.tag)}r${job.revision}/`);
      await deletePrefix(env, `${webRoot(job.repo, job.tag)}r${job.revision}/`);
      return;
    }
    if (e instanceof Unverified) {
      await setStatus(env, job, "pending", e.message);
      if (attempt >= MAX_ATTEMPTS) return;
      throw e;
    }
    if (e instanceof Rejected || attempt >= MAX_ATTEMPTS) {
      if (!(await setStatus(env, job, "failed", e instanceof Error ? e.message : String(e)))) return;
      return settle(env, job, "failed");
    }
    await setStatus(env, job, "pending", null);
    throw e;
  }
  if (!spec.icon) warnings.push("gizlet.toml names no icon");
  if (!spec.description) warnings.push("gizlet.toml has no description");
  const outcome = await handlePostCheckScan(env, job, warnings, { reportInfected, settle, setStatus });
  if (outcome === "failed") {
    const infected = await infectedError(env, job);
    if (infected && (await setStatus(env, job, "failed", infected))) await settle(env, job, "failed");
    return;
  }
}

/**
 * Quarantine a release whose packages were reported infected. When `onlySha256s` is supplied
 * (automated per-artifact scanner verdicts), only those confirmed infected hashes and their
 * lineage are blacklisted and propagated; clean shared `.gzla` assets stay intact.
 * If a quarantined tag was `stable_tag`, fall back to `previous_stable_tag` (when ready) or clear `stable_tag`.
 */
export async function reportInfected(
  env: Env,
  job: MirrorJob,
  report: string,
  error: string,
  onlySha256s?: readonly string[],
): Promise<boolean> {
  const scoped = onlySha256s ? [...new Set(onlySha256s.map((s) => s.toLowerCase()).filter((s) => /^[0-9a-f]{64}$/.test(s)))] : null;
  const nowDate = new Date();
  const changed = await withTransaction(env, async (client) => {
    // Acquire exclusive infection lock before reading/inserting infected hashes so no concurrent
    // mirror transition to `ready` or `setStableTag` can commit while propagation is in flight.
    await lockInfectedExclusive(client);
    const seedCte = scoped
      ? `WITH RECURSIVE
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
             SELECT unnest($6::text[])
             UNION
             SELECT e.b FROM tainted t JOIN edges e ON e.a = t.sha256
           )`
      : TAINTED_LINEAGE_CTE;
    const seedParams = scoped ? [job.repo, job.tag, job.revision, error, nowDate, scoped] : [job.repo, job.tag, job.revision, error, nowDate];
    if (!scoped || scoped.length > 0) {
      await client.query(
        `${seedCte}
         INSERT INTO infected (sha256, repo, tag, error, created_at)
         SELECT sha256, $1, $2, $4, $5 FROM tainted
          WHERE EXISTS (SELECT 1 FROM releases WHERE repo = $1 AND tag = $2 AND revision = $3)
         ON CONFLICT (sha256) DO NOTHING`,
        seedParams,
      );
    }
    // Pre-lock every affected parent gizlet row in deterministic repo order BEFORE updating any
    // release so asset-rule triggers never acquire a second gizlet row lock while already holding
    // `asset_rule_rev_counter` (which would deadlock with concurrent single-repo gizlets updates).
    const locked = await queryAll<{ repo: string }>(
      client,
      `SELECT repo
         FROM gizlets
        WHERE repo = $1
           OR repo IN (
             SELECT releases.repo
               FROM releases
              WHERE releases.status <> 'failed'
                AND EXISTS (SELECT 1 FROM releases r0 WHERE r0.repo = $1 AND r0.tag = $2 AND r0.revision = $3)
                AND EXISTS (${INFECTED_PACKAGES})
           )
        ORDER BY repo ASC
          FOR NO KEY UPDATE`,
      [job.repo, job.tag, job.revision],
    );
    const lockedRepos = locked.map((row) => row.repo);
    const res = await queryExec(
      client,
      "UPDATE releases SET scan = 'infected', scan_report = $1::jsonb, status = 'failed', error = $2, updated_at = $3 WHERE repo = $4 AND tag = $5 AND revision = $6",
      [report, error, nowDate, job.repo, job.tag, job.revision],
    );
    if (lockedRepos.length) {
      await client.query(
        `UPDATE releases SET status = 'failed', error = $1, updated_at = $2
          WHERE repo = ANY($6::text[])
            AND status <> 'failed'
            AND EXISTS (SELECT 1 FROM releases WHERE repo = $3 AND tag = $4 AND revision = $5)
            AND EXISTS (${INFECTED_PACKAGES})`,
        [error, nowDate, job.repo, job.tag, job.revision, lockedRepos],
      );
    }
    return res;
  });
  if (!changed) return false;

  const db = pgWrite(env);
  const tainted = scoped
    ? (
        await queryAll<{ sha256: string }>(
          db,
          `WITH RECURSIVE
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
               SELECT unnest($1::text[])
               UNION
               SELECT e.b FROM tainted t JOIN edges e ON e.a = t.sha256
             )
           SELECT sha256 FROM tainted`,
          [scoped],
        )
      ).map((r) => r.sha256)
    : (await queryAll<{ sha256: string }>(db, `${TAINTED_LINEAGE_CTE} SELECT sha256 FROM tainted`, [job.repo, job.tag, job.revision])).map(
        (r) => r.sha256,
      );

  const affected = await queryAll<MirrorJob>(
    db,
    `SELECT DISTINCT r.repo, r.tag, r.revision FROM releases r
      WHERE r.status = 'failed'
        AND (
          (r.repo = $1 AND r.tag = $2 AND r.revision = $3)
          OR EXISTS (SELECT 1 FROM packages p WHERE p.repo = r.repo AND p.tag = r.tag AND p.revision = r.revision AND p.sha256 = ANY($4::text[]))
          OR EXISTS (SELECT 1 FROM release_assets a WHERE a.repo = r.repo AND a.tag = r.tag AND a.revision = r.revision AND a.sha256 IS NOT NULL AND a.sha256 = ANY($4::text[]))
          OR EXISTS (SELECT 1 FROM package_lineage l WHERE l.repo = r.repo AND l.tag = r.tag AND l.source_sha256 = ANY($4::text[]))
        )`,
    [job.repo, job.tag, job.revision, tainted],
  );

  // Delete any infected uploaded blobs and GitHub-mirrored asset packs from R2 immediately.
  if (tainted.length) {
    const [badBlobs, badAssets] = await Promise.all([
      queryAll<{ repo: string; sha256: string; object: string }>(
        db,
        "SELECT repo, sha256, object FROM hosted_blobs WHERE sha256 = ANY($1::text[])",
        [tainted],
      ),
      queryAll<{ object: string }>(
        db,
        "SELECT DISTINCT object FROM release_assets WHERE object IS NOT NULL AND sha256 = ANY($1::text[])",
        [tainted],
      ),
    ]);
    for (const b of badBlobs) {
      await env.BUCKET.delete(b.object).catch(() => {});
      await withTransaction(env, async (client) => {
        await client.query("UPDATE hosted_blobs SET complete = false, verified = false, upload_id = NULL WHERE repo = $1 AND sha256 = $2", [b.repo, b.sha256]);
        await client.query("DELETE FROM hosted_blob_parts WHERE repo = $1 AND sha256 = $2", [b.repo, b.sha256]);
      }).catch(() => {});
    }
    for (const a of badAssets) {
      await env.BUCKET.delete(a.object).catch(() => {});
    }
  }

  // Clear or roll back stable_tag / previous_stable_tag on every repo whose pointer hit a failed release.
  const affectedRepos = [...new Set(affected.map((a) => a.repo))];
  for (const repo of affectedRepos) {
    await withTransaction(env, async (client) => {
      await client.query(
        `UPDATE gizlets SET previous_stable_tag = NULL
          WHERE repo = $1 AND previous_stable_tag IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM releases r WHERE r.repo = $1 AND r.tag = gizlets.previous_stable_tag AND r.status = 'ready')`,
        [repo],
      );
      await client.query(
        `UPDATE gizlets
            SET stable_tag = CASE
                  WHEN previous_stable_tag IS NOT NULL
                   AND EXISTS (SELECT 1 FROM releases r WHERE r.repo = $1 AND r.tag = gizlets.previous_stable_tag AND r.status = 'ready')
                  THEN previous_stable_tag
                  ELSE NULL
                END,
                previous_stable_tag = NULL
          WHERE repo = $1 AND stable_tag IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM releases r WHERE r.repo = $1 AND r.tag = gizlets.stable_tag AND r.status = 'ready')`,
        [repo],
      );
    });
  }

  for (const one of affected) {
    try {
      await settle(env, one, "failed");
    } catch (e) {
      console.error("quarantine follow-up failed; queued", one, e);
      await queueMirror(env, one.repo, one.tag, one.revision);
    }
  }
  return true;
}

/**
 * When a GitHub release without '-' becomes ready for a revision not yet evaluated, and its
 * version is newer than the current `stable_tag` (or none is set yet), atomically advance
 * `previous_stable_tag <- stable_tag <- tag` and record `stable_checked_revision` so duplicate
 * queue deliveries can never undo a subsequent manual rollback.
 */
async function advanceGithubStable(env: Env, repo: string, tag: string, revision: number, version: string): Promise<void> {
  const db = pgWrite(env);
  for (let attempt = 0; attempt < 4; attempt++) {
    const [g, rel] = await Promise.all([
      queryOne<{ stable_tag: string | null }>(db, "SELECT stable_tag FROM gizlets WHERE repo = $1", [repo]),
      queryOne<{ status: string; stable_checked_revision: number | null }>(
        db,
        "SELECT status, stable_checked_revision FROM releases WHERE repo = $1 AND tag = $2 AND revision = $3",
        [repo, tag, revision],
      ),
    ]);
    if (!g || !rel || rel.status !== "ready" || rel.stable_checked_revision === revision) return;
    if (g.stable_tag === tag) {
      await db.query("UPDATE releases SET stable_checked_revision = $1 WHERE repo = $2 AND tag = $3 AND revision = $1", [revision, repo, tag]);
      return;
    }
    if (g.stable_tag) {
      const cur = await queryOne<{ version: string; status: string }>(
        db,
        "SELECT version, status FROM releases WHERE repo = $1 AND tag = $2",
        [repo, g.stable_tag],
      );
      if (cur && cur.status === "ready" && compareVersions(version, cur.version) <= 0) {
        await db.query("UPDATE releases SET stable_checked_revision = $1 WHERE repo = $2 AND tag = $3 AND revision = $1", [revision, repo, tag]);
        return;
      }
    }
    const advanced = await withTransaction(env, async (client) => {
      const n = await queryExec(
        client,
        `UPDATE gizlets
            SET previous_stable_tag = CASE WHEN stable_tag IS NOT NULL AND stable_tag <> $1 THEN stable_tag ELSE previous_stable_tag END,
                stable_tag = $1
          WHERE repo = $2 AND stable_tag IS NOT DISTINCT FROM $3
            AND EXISTS (
              SELECT 1 FROM releases
               WHERE repo = $2 AND tag = $1 AND revision = $4 AND status = 'ready'
                 AND (stable_checked_revision IS NULL OR stable_checked_revision <> $4)
            )`,
        [tag, repo, g.stable_tag, revision],
      );
      await client.query(
        `UPDATE releases SET stable_checked_revision = $1
          WHERE repo = $2 AND tag = $3 AND revision = $1 AND status = 'ready'
            AND EXISTS (SELECT 1 FROM gizlets WHERE repo = $2 AND stable_tag = $3)`,
        [revision, repo, tag],
      );
      return n;
    });
    if (advanced > 0) return;
  }
}

/**
 * Immediately delete R2 asset pack objects (both `hosted/<repo>/blobs/<sha256>` and GitHub-mirrored
 * `<repo>/assets/<sha256>.gzla`) that are no longer referenced by any active release, package,
 * or non-expired upload build. Atomically guards Postgres before deleting from R2.
 */
export async function pruneUnreferencedAssetObjects(
  env: Env,
  repo: string,
  candidates: readonly { sha256: string | null; object: string | null }[],
): Promise<void> {
  const db = pgWrite(env);
  const nowDate = new Date();
  const seen = new Set<string>();
  const hostedPrefix = `hosted/${repo}/blobs/`;
  const githubPrefix = `${repo}/assets/`;
  for (const c of candidates) {
    if (!c.object || !c.sha256 || seen.has(c.object)) continue;
    seen.add(c.object);
    if (c.object.startsWith(hostedPrefix)) {
      const deleted = await queryExec(
        db,
        `DELETE FROM hosted_blobs
          WHERE repo = $1 AND sha256 = $2 AND object = $3
            AND NOT EXISTS (SELECT 1 FROM packages p WHERE p.repo = $1 AND p.object = $3)
            AND NOT EXISTS (SELECT 1 FROM release_assets a WHERE a.repo = $1 AND a.object = $3)
            AND NOT EXISTS (
              SELECT 1 FROM hosted_build_files f
                JOIN hosted_builds h ON h.repo = f.repo AND h.build = f.build
               WHERE f.repo = $1 AND f.sha256 = $2
                 AND (
                   (h.status IN ('reserved', 'uploading') AND h.expires_at > $4)
                   OR EXISTS (SELECT 1 FROM hosted_tags t WHERE t.repo = h.repo AND t.build = h.build)
                 )
            )`,
        [repo, c.sha256, c.object, nowDate],
      );
      if (deleted > 0) {
        await db.query("DELETE FROM hosted_blob_parts WHERE repo = $1 AND sha256 = $2", [repo, c.sha256]).catch(() => {});
        await env.BUCKET.delete(c.object).catch(() => {});
      }
    } else if (c.object.startsWith(githubPrefix)) {
      const stillUsed = await queryOne(
        db,
        `SELECT 1 FROM release_assets a
           JOIN releases r ON r.repo = a.repo AND r.tag = a.tag
          WHERE a.repo = $1 AND a.object = $2
            AND (
              (a.revision = r.revision AND r.mirrored = true AND r.status <> 'failed')
              OR (a.revision <= r.revision AND r.status IN ('pending', 'mirroring', 'checking'))
            )
          LIMIT 1`,
        [repo, c.object],
      );
      if (!stillUsed) {
        await env.BUCKET.delete(c.object).catch(() => {});
      }
    }
  }
}

/**
 * Enforce single-version steady-state R2 storage for shared `.gzla` asset packs after `stable_tag`
 * advances or is switched: if `previous_stable_tag` references an older `.gzla` not used by the new
 * `stable_tag` or latest ready `dev`, immediately reclaim that old `.gzla` (clearing
 * `previous_stable_tag` and removing the release for R2-only uploads, or unmirroring GitHub Releases
 * while preserving GitHub fallback). When only code changed and `previous_stable_tag` shares the
 * exact same `.gzla`, rollback stays intact with 1 copy in R2.
 */
export async function enforceSingleVersionAssets(env: Env, repo: string): Promise<void> {
  const db = pgWrite(env);
  const [g, rawRels, allAssets] = await Promise.all([
    queryOne<{ stable_tag: string | null; previous_stable_tag: string | null }>(
      db,
      "SELECT stable_tag, previous_stable_tag FROM gizlets WHERE repo = $1",
      [repo],
    ),
    queryAll<{ tag: string; version: string; revision: number; status: ReleaseRow["status"]; source: ReleaseSource; mirrored: boolean; published_at: Date }>(
      db,
      "SELECT tag, version, revision, status, source, mirrored, published_at FROM releases WHERE repo = $1",
      [repo],
    ),
    queryAll<Pick<ReleaseAssetRow, "tag" | "revision" | "sha256" | "object">>(
      db,
      "SELECT tag, revision, sha256, object FROM release_assets WHERE repo = $1 AND object IS NOT NULL",
      [repo],
    ),
  ]);
  const rels = rawRels.map((r) => ({ ...r, published_at: toMs(r.published_at) }));
  if (!g?.stable_tag || !allAssets.length) return;
  const stableRel = rels.find((r) => r.tag === g.stable_tag);
  if (!stableRel) return;

  const assetsOf = (tag: string, revision: number) => allAssets.filter((a) => a.tag === tag && a.revision === revision);

  const activeTags = new Set<string>([stableRel.tag]);
  // Always protect releases that are still pending, mirroring, or checking so asset cleanup can
  // never delete an in-flight build or its blobs before it finishes settling.
  for (const r of rels) {
    if (r.status === "pending" || r.status === "mirroring" || r.status === "checking") {
      activeTags.add(r.tag);
    }
  }
  // Only a ready dev release strictly newer than stable_tag is allowed to hold a second .gzla copy
  // during dev/stable divergence; older spare/previous releases must not pin obsolete .gzla packs.
  const newerDev = rels
    .filter((r) => r.status === "ready" && r.tag !== stableRel.tag && compareVersions(r.version, stableRel.version) > 0)
    .sort((a, b) => compareVersions(b.version, a.version) || b.published_at - a.published_at)[0];
  if (newerDev) activeTags.add(newerDev.tag);

  const activeShas = new Set<string>();
  for (const r of rels) {
    if (!activeTags.has(r.tag)) continue;
    for (const a of assetsOf(r.tag, r.revision)) {
      if (a.sha256) activeShas.add(a.sha256);
    }
  }

  const reclaimedAssets: { sha256: string | null; object: string | null }[] = [];
  for (const rel of rels) {
    if (activeTags.has(rel.tag) || (rel.status !== "ready" && rel.status !== "failed")) continue;
    const relAssets = assetsOf(rel.tag, rel.revision);
    if (!relAssets.some((a) => a.sha256 && !activeShas.has(a.sha256))) continue;

    const r2Only = isHostedKey(repo) || (rel.source ?? "github") === "uploaded";
    if (r2Only) {
      const deleted = await withTransaction(env, async (client) => {
        await lockReleasePtr(client, repo);
        await client.query("UPDATE gizlets SET previous_stable_tag = NULL WHERE repo = $1 AND previous_stable_tag = $2", [repo, rel.tag]);
        const n = await queryExec(
          client,
          `DELETE FROM releases
            WHERE repo = $1 AND tag = $2 AND revision = $3 AND status IN ('ready', 'failed')
              AND NOT EXISTS (SELECT 1 FROM gizlets WHERE repo = $1 AND stable_tag = $2)`,
          [repo, rel.tag, rel.revision],
        );
        await client.query("DELETE FROM packages WHERE repo = $1 AND tag = $2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = $1 AND tag = $2)", [repo, rel.tag]);
        await client.query("DELETE FROM release_assets WHERE repo = $1 AND tag = $2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = $1 AND tag = $2)", [repo, rel.tag]);
        await client.query("DELETE FROM hosted_tags WHERE repo = $1 AND tag = $2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = $1 AND tag = $2)", [repo, rel.tag]);
        await client.query("DELETE FROM package_lineage WHERE repo = $1 AND tag = $2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = $1 AND tag = $2)", [repo, rel.tag]);
        return n;
      });
      if (deleted > 0) {
        await deletePrefix(env, `${repo}/${rel.tag}/`);
        reclaimedAssets.push(...relAssets);
      }
    } else {
      const unmarked = await withTransaction(env, async (client) => {
        await lockReleasePtr(client, repo);
        await client.query("UPDATE gizlets SET previous_stable_tag = NULL WHERE repo = $1 AND previous_stable_tag = $2", [repo, rel.tag]);
        return queryExec(
          client,
          `UPDATE releases SET mirrored = false
            WHERE repo = $1 AND tag = $2 AND revision = $3 AND status IN ('ready', 'failed') AND mirrored = true
              AND NOT EXISTS (SELECT 1 FROM gizlets WHERE repo = $1 AND stable_tag = $2)`,
          [repo, rel.tag, rel.revision],
        );
      });
      if (unmarked > 0) {
        await deletePrefix(env, `${repo}/${rel.tag}/`);
        reclaimedAssets.push(...relAssets);
      }
    }
  }
  if (reclaimedAssets.length) {
    await pruneUnreferencedAssetObjects(env, repo, reclaimedAssets);
  }
}

export async function settle(env: Env, job: MirrorJob, status: "ready" | "failed"): Promise<void> {
  const db = pgWrite(env);
  if (status === "failed") {
    // Only deletes GitHub-mirrored package/temp copies under <repo>/<tag>/; never touches hosted/<repo>/blobs/.
    const failedAssets = await queryAll<{ sha256: string | null; object: string | null }>(
      db,
      "SELECT sha256, object FROM release_assets WHERE repo = $1 AND tag = $2 AND revision = $3 AND object IS NOT NULL",
      [job.repo, job.tag, job.revision],
    );
    await deletePrefix(env, packagesPrefix(job.repo, job.tag, job.revision));
    await deletePrefix(env, githubAssetTempPrefix(job.repo, job.tag, job.revision));
    await pruneUnreferencedAssetObjects(
      env,
      job.repo,
      failedAssets.filter((a) => a.object?.startsWith(`${job.repo}/assets/`)),
    );
  }
  await pruneRevisions(env, job.repo, job.tag, job.revision);
  // Drop previous revisions' release_assets rows for this tag and reclaim any R2 asset objects
  // that are no longer referenced by the replacement revision or any other active release.
  const supersededRevAssets = await queryAll<{ sha256: string | null; object: string | null }>(
    db,
    "SELECT sha256, object FROM release_assets WHERE repo = $1 AND tag = $2 AND revision < $3 AND object IS NOT NULL",
    [job.repo, job.tag, job.revision],
  );
  await db.query("DELETE FROM release_assets WHERE repo = $1 AND tag = $2 AND revision < $3", [job.repo, job.tag, job.revision]);
  if (supersededRevAssets.length) {
    await pruneUnreferencedAssetObjects(env, job.repo, supersededRevAssets);
  }
  if (status === "ready") {
    const rel = await queryOne<{ source: ReleaseSource | null; version: string; tag: string; stable_checked_revision: number | null }>(
      db,
      "SELECT source, version, tag, stable_checked_revision FROM releases WHERE repo = $1 AND tag = $2 AND revision = $3",
      [job.repo, job.tag, job.revision],
    );
    if (rel && rel.stable_checked_revision !== job.revision) {
      if ((rel.source ?? "github") === "github" && channelOf(rel.version) === "stable") {
        await advanceGithubStable(env, job.repo, rel.tag, job.revision, rel.version);
        await enforceSingleVersionAssets(env, job.repo);
      } else {
        await db.query("UPDATE releases SET stable_checked_revision = $1 WHERE repo = $2 AND tag = $3 AND revision = $1", [
          job.revision,
          job.repo,
          rel.tag,
        ]);
      }
    }
  }
  await removeSupersededDev(env, job.repo);
  await refreshLatest(env, job.repo);
  if (status === "ready") await pruneMirrors(env, job.repo);
}

/**
 * Remove superseded dev releases while permanently preserving `stable_tag` and `previous_stable_tag`.
 * Claims/deletes the release row atomically against `gizlets.stable_tag` and `previous_stable_tag`
 * BEFORE deleting R2 objects so a concurrent `POST /stable` can never end up pointing at deleted files.
 * For split-asset releases, never retains a second dev release that holds a distinct `.gzla` asset,
 * capping R2 to at most 2 asset versions during dev/stable divergence.
 */
export async function removeSupersededDev(env: Env, repo: string): Promise<void> {
  const db = pgWrite(env);
  const [g, rawResults, allAssets] = await Promise.all([
    queryOne<{ stable_tag: string | null; previous_stable_tag: string | null }>(
      db,
      "SELECT stable_tag, previous_stable_tag FROM gizlets WHERE repo = $1",
      [repo],
    ),
    queryAll<{ tag: string; version: string; revision: number; status: ReleaseRow["status"]; source: ReleaseSource; published_at: Date }>(
      db,
      "SELECT tag, version, revision, status, source, published_at FROM releases WHERE repo = $1",
      [repo],
    ),
    queryAll<Pick<ReleaseAssetRow, "tag" | "revision" | "sha256" | "object">>(
      db,
      "SELECT tag, revision, sha256, object FROM release_assets WHERE repo = $1 AND object IS NOT NULL",
      [repo],
    ),
  ]);
  const results = rawResults.map((r) => ({ ...r, published_at: toMs(r.published_at) }));
  const assetsOf = (tag: string, revision: number) => allAssets.filter((a) => a.tag === tag && a.revision === revision);
  const protectedTags = new Set([g?.stable_tag, g?.previous_stable_tag].filter((t): t is string => Boolean(t)));
  const dev = results
    .filter((r) => !protectedTags.has(r.tag) && ((r.source ?? "github") === "uploaded" || channelOf(r.version) === "dev"))
    .sort((a, b) => compareVersions(b.version, a.version) || b.published_at - a.published_at);
  const limit = isHostedKey(repo) ? KEEP_HOSTED.dev : 1;
  const readyDev = dev.filter((r) => r.status === "ready");
  if (!readyDev.length) return;

  // Asset hashes already kept by stable_tag, previous_stable_tag, and the newest ready dev.
  const activeAssetShas = new Set<string>();
  for (const r of results) {
    if (!protectedTags.has(r.tag) && r !== readyDev[0]) continue;
    for (const a of assetsOf(r.tag, r.revision)) {
      if (a.sha256) activeAssetShas.add(a.sha256);
    }
  }
  const kept: typeof readyDev = [readyDev[0]!];
  for (const r of readyDev.slice(1)) {
    if (kept.length >= limit) break;
    const rAssets = assetsOf(r.tag, r.revision);
    // Do not keep an older dev release if it would retain an extra distinct .gzla copy in R2.
    if (rAssets.some((a) => a.sha256 && !activeAssetShas.has(a.sha256))) continue;
    kept.push(r);
  }
  const newestKept = kept[0]!;
  for (const r of dev) {
    if (kept.includes(r) || protectedTags.has(r.tag) || (r.status !== "ready" && r.status !== "failed") || compareVersions(r.version, newestKept.version) > 0) continue;
    const rAssets = assetsOf(r.tag, r.revision);
    const deleted = await withTransaction(env, async (client) => {
      await lockReleasePtr(client, repo);
      const n = await queryExec(
        client,
        `DELETE FROM releases
          WHERE repo = $1 AND tag = $2 AND revision = $3 AND status IN ('ready', 'failed')
            AND NOT EXISTS (SELECT 1 FROM gizlets WHERE repo = $1 AND (stable_tag = $2 OR previous_stable_tag = $2))`,
        [repo, r.tag, r.revision],
      );
      await client.query("DELETE FROM packages WHERE repo = $1 AND tag = $2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = $1 AND tag = $2)", [repo, r.tag]);
      await client.query("DELETE FROM release_assets WHERE repo = $1 AND tag = $2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = $1 AND tag = $2)", [repo, r.tag]);
      await client.query("DELETE FROM hosted_tags WHERE repo = $1 AND tag = $2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = $1 AND tag = $2)", [repo, r.tag]);
      await client.query("DELETE FROM package_lineage WHERE repo = $1 AND tag = $2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = $1 AND tag = $2)", [repo, r.tag]);
      return n;
    });
    if (!deleted) continue;
    await deletePrefix(env, `${repo}/${r.tag}/`);
    await pruneUnreferencedAssetObjects(env, repo, rAssets);
  }
}

export async function queueMirror(env: Env, repo: string, tag: string, revision: number): Promise<void> {
  await env.MIRROR.send({ repo, tag, revision });
}

export async function requeueStuck(env: Env): Promise<void> {
  const db = pgWrite(env);
  const results = await queryAll<{ repo: string; tag: string; revision: number }>(
    db,
    "SELECT repo, tag, revision FROM releases WHERE status IN ('pending', 'mirroring', 'checking') AND updated_at < $1 ORDER BY updated_at LIMIT 50",
    [fromMs(Date.now() - STUCK_AFTER_MS)],
  );
  for (const r of results) {
    await db.query("UPDATE releases SET status = 'pending', updated_at = $1 WHERE repo = $2 AND tag = $3 AND revision = $4", [
      new Date(),
      r.repo,
      r.tag,
      r.revision,
    ]);
    await queueMirror(env, r.repo, r.tag, r.revision);
  }
}

/**
 * Keep only the newest mirrored releases in R2, permanently skipping `stable_tag` and `previous_stable_tag`.
 * Atomically removes or marks `mirrored = false` in Postgres guarded against `stable_tag`/`previous_stable_tag`
 * BEFORE deleting R2 objects so concurrent stable promotions can never race with cleanup.
 */
export async function pruneMirrors(env: Env, repo: string): Promise<void> {
  const db = pgWrite(env);
  const hosted = isHostedKey(repo);
  const keep = hosted ? KEEP_HOSTED.stable : Math.max(1, Number.parseInt(env.KEEP_MIRRORED_RELEASES, 10) || 2);
  const [g, rawResults, allAssets] = await Promise.all([
    queryOne<{ stable_tag: string | null; previous_stable_tag: string | null }>(
      db,
      "SELECT stable_tag, previous_stable_tag FROM gizlets WHERE repo = $1",
      [repo],
    ),
    queryAll<Record<string, unknown>>(db, "SELECT * FROM releases WHERE repo = $1 AND status = 'ready' AND mirrored = true", [repo]),
    queryAll<Pick<ReleaseAssetRow, "tag" | "revision" | "sha256" | "object">>(
      db,
      "SELECT tag, revision, sha256, object FROM release_assets WHERE repo = $1 AND object IS NOT NULL",
      [repo],
    ),
  ]);
  const results = rawResults.map(normalizeReleaseRow);
  const assetsOf = (tag: string, revision: number) => allAssets.filter((a) => a.tag === tag && a.revision === revision);
  const protectedTags = new Set([g?.stable_tag, g?.previous_stable_tag].filter((t): t is string => Boolean(t)));
  const newestFirst = results.sort((a, b) => compareVersions(b.version, a.version) || b.published_at - a.published_at);
  const old = [
    ...newestFirst
      .filter((r) => (r.source ?? "github") === "github" && channelOf(r.version) === "stable")
      .slice(keep)
      .filter((r) => !protectedTags.has(r.tag)),
    ...newestFirst
      .filter((r) => !protectedTags.has(r.tag) && ((r.source ?? "github") === "uploaded" || channelOf(r.version) === "dev"))
      .slice(hosted ? KEEP_HOSTED.dev : 1),
  ];
  for (const r of old) {
    if (protectedTags.has(r.tag)) continue;
    const rAssets = assetsOf(r.tag, r.revision);
    const r2Only = hosted || (r.source as ReleaseSource | undefined) === "uploaded";
    if (r2Only) {
      const deleted = await withTransaction(env, async (client) => {
        await lockReleasePtr(client, repo);
        const n = await queryExec(
          client,
          `DELETE FROM releases
            WHERE repo = $1 AND tag = $2 AND revision = $3 AND status = 'ready'
              AND NOT EXISTS (SELECT 1 FROM gizlets WHERE repo = $1 AND (stable_tag = $2 OR previous_stable_tag = $2))`,
          [repo, r.tag, r.revision],
        );
        await client.query("DELETE FROM packages WHERE repo = $1 AND tag = $2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = $1 AND tag = $2)", [repo, r.tag]);
        await client.query("DELETE FROM release_assets WHERE repo = $1 AND tag = $2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = $1 AND tag = $2)", [repo, r.tag]);
        await client.query("DELETE FROM hosted_tags WHERE repo = $1 AND tag = $2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = $1 AND tag = $2)", [repo, r.tag]);
        await client.query("DELETE FROM package_lineage WHERE repo = $1 AND tag = $2 AND NOT EXISTS (SELECT 1 FROM releases WHERE repo = $1 AND tag = $2)", [repo, r.tag]);
        return n;
      });
      if (!deleted) continue;
    } else {
      const unmarked = await withTransaction(env, async (client) => {
        await lockReleasePtr(client, repo);
        return queryExec(
          client,
          `UPDATE releases SET mirrored = false
            WHERE repo = $1 AND tag = $2 AND revision = $3 AND mirrored = true
              AND NOT EXISTS (SELECT 1 FROM gizlets WHERE repo = $1 AND (stable_tag = $2 OR previous_stable_tag = $2))`,
          [repo, r.tag, r.revision],
        );
      });
      if (!unmarked) continue;
    }
    await deletePrefix(env, `${repo}/${r.tag}/`);
    await pruneUnreferencedAssetObjects(env, repo, rAssets);
  }
}

export { artKey, deletePrefix } from "./r2";
