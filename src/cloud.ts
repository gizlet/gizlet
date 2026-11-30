/**
 * Cloud storage: each account keeps cloud profiles, copies of the local profiles of Gizlet OS
 * (its Launcher settings, the apps' saves, the services' state, the home folder), one per person.
 *
 * A profile is a list of revisions. A revision is a manifest: every file's profile-relative path,
 * size, sha256, and optionally its modification time and mode. The files themselves are blobs,
 * stored once per profile by their sha256. A device uploads the blobs the profile lacks, then
 * commits a manifest naming the revision it started from; if another device committed since, the
 * commit is refused (`conflict`) and the device decides what to keep.
 *
 * Postgres holds who owns what (cloud_profile, cloud_revision, cloud_blob, migrations/pg/0003);
 * the private CLOUD bucket holds the bytes, under one prefix per account and one per profile:
 *
 *   users/<userId>/profiles/<profileId>/blobs/<sha256>/<upload id>
 *
 * Each upload gets its own key, so deleting an unused blob never removes the bytes of another
 * upload of the same file. A manifest is a blob too. Every blob records the newest revision that
 * holds it; the newest KEEP_REVISIONS revisions are kept, with their blobs, and the rest deleted.
 */
import { Pool } from "pg";
import type { Env } from "./env";

export const PROFILE_ID = /^[0-9a-f]{24}$/;
export const SHA256 = /^[0-9a-f]{64}$/;
/** Live cloud profiles an account may have. */
export const MAX_PROFILES = 16;
export const MAX_FILES = 50_000;
/** The largest file a profile may hold; a Worker request body is at most 100 MB. */
export const MAX_FILE_BYTES = 64 * 1024 * 1024;
export const MAX_PATH_BYTES = 1024;
export const MAX_NAME = 24;
/** Revisions kept per profile, with the files they hold. */
export const KEEP_REVISIONS = 20;
/** Each account's storage when CLOUD_QUOTA_BYTES is unset. */
export const DEFAULT_QUOTA_BYTES = 1024 * 1024 * 1024;

export function quotaOf(env: Pick<Env, "CLOUD_QUOTA_BYTES">): number {
  const n = Number(env.CLOUD_QUOTA_BYTES);
  return Number.isSafeInteger(n) && n > 0 ? n : DEFAULT_QUOTA_BYTES;
}

export const profilePrefix = (userId: string, profileId: string) => `users/${userId}/profiles/${profileId}/`;
const newBlobKey = (userId: string, profileId: string, sha256: string) => `${profilePrefix(userId, profileId)}blobs/${sha256}/${crypto.randomUUID()}`;

/** A connection of its own, for work that outlives a request's (deleting files after answering, the cron). */
export async function withCloudPool(env: Pick<Env, "HYPERDRIVE">, fn: (pool: Pool) => Promise<void>): Promise<void> {
  const pool = new Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 1 });
  try {
    await fn(pool);
  } finally {
    await pool.end().catch(() => {});
  }
}

/** Why `name` cannot name a cloud profile, as the launcher names its profiles; null when it can. */
export function nameProblem(name: unknown): string | null {
  if (typeof name !== "string" || !name) return "a profile needs a name";
  if (name.trim() !== name) return "a profile name cannot start or end with a space";
  if ([...name].length > MAX_NAME) return `a profile name has at most ${MAX_NAME} characters`;
  if (/[\u0000-\u001f\u007f]/.test(name)) return "a profile name cannot hold control characters";
  return null;
}

/** Why `path` cannot name a file in a profile; null when it can. Paths are relative, with `/` between folders. */
export function pathProblem(path: unknown): string | null {
  if (typeof path !== "string" || !path) return "a path cannot be empty";
  if (new TextEncoder().encode(path).length > MAX_PATH_BYTES) return `a path has at most ${MAX_PATH_BYTES} bytes`;
  if (/[\u0000-\u001f\u007f]/.test(path)) return "a path cannot hold control characters";
  if (path.split("/").some((s) => s === "" || s === "." || s === "..")) return "a path is relative, without empty, . or .. parts";
  return null;
}

export interface ManifestFile {
  path: string;
  size: number;
  sha256: string;
  /** Modification time, in milliseconds since 1970. */
  mtime?: number;
  /** Permission bits, such as 0o755. */
  mode?: number;
}

/** A manifest's files from a request or from R2, checked and sorted by path; or what is wrong with them. */
export function parseFiles(input: unknown): { files: ManifestFile[] } | { problem: string } {
  if (!Array.isArray(input)) return { problem: "files must be a list" };
  if (input.length > MAX_FILES) return { problem: `a profile holds at most ${MAX_FILES} files` };
  const files: ManifestFile[] = [];
  const seen = new Set<string>();
  for (const f of input as Record<string, unknown>[]) {
    if (!f || typeof f !== "object") return { problem: "each file must be an object" };
    const bad = pathProblem(f.path);
    if (bad) return { problem: `${JSON.stringify(f.path)}: ${bad}` };
    const path = f.path as string;
    if (seen.has(path)) return { problem: `${path} is listed twice` };
    seen.add(path);
    if (typeof f.size !== "number" || !Number.isSafeInteger(f.size) || f.size < 0) return { problem: `${path}: size must be a whole number of bytes` };
    if (f.size > MAX_FILE_BYTES) return { problem: `${path}: a file has at most ${MAX_FILE_BYTES} bytes` };
    if (typeof f.sha256 !== "string" || !SHA256.test(f.sha256)) return { problem: `${path}: sha256 must be 64 lowercase hex digits` };
    const file: ManifestFile = { path, size: f.size, sha256: f.sha256 };
    if (f.mtime !== undefined && f.mtime !== null) {
      if (typeof f.mtime !== "number" || !Number.isSafeInteger(f.mtime) || f.mtime < 0) return { problem: `${path}: mtime must be milliseconds since 1970` };
      file.mtime = f.mtime;
    }
    if (f.mode !== undefined && f.mode !== null) {
      if (typeof f.mode !== "number" || !Number.isInteger(f.mode) || f.mode < 0 || f.mode > 0o7777) return { problem: `${path}: mode must be permission bits, 0 to 0o7777` };
      file.mode = f.mode;
    }
    files.push(file);
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return { files };
}

/** A manifest as stored: the same files always give the same bytes, so the same sha256. */
export function manifestBytes(files: ManifestFile[]): Uint8Array {
  const list = files.map((f) => ({ path: f.path, size: f.size, sha256: f.sha256, ...(f.mtime === undefined ? {} : { mtime: f.mtime }), ...(f.mode === undefined ? {} : { mode: f.mode }) }));
  return new TextEncoder().encode(JSON.stringify({ schema: 1, files: list }));
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function newProfileId(): string {
  return [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const iso = (d: Date | string | null) => (d ? new Date(d).toISOString() : null);

interface ProfileRow {
  id: string;
  name: string;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
  files: number | null;
  bytes: string | null;
  device: string | null;
  clientId: string | null;
  syncedAt: Date | null;
  stored: string;
}

const PROFILE_SELECT = `SELECT p.id, p.name, p.revision, p."createdAt", p."updatedAt",
    r.files, r.bytes, r.device, r."clientId", r."createdAt" AS "syncedAt",
    COALESCE((SELECT sum(b.size) FROM cloud_blob b WHERE b."profileId" = p.id), 0) AS stored
  FROM cloud_profile p LEFT JOIN cloud_revision r ON r."profileId" = p.id AND r.revision = p.revision`;

/** A cloud profile as the API answers it. `bytes` is what its newest revision holds; `stored_bytes` what it takes, history included. */
function profileJson(p: ProfileRow) {
  return {
    id: p.id,
    name: p.name,
    revision: p.revision,
    files: p.files ?? 0,
    bytes: Number(p.bytes ?? 0),
    stored_bytes: Number(p.stored),
    synced_at: iso(p.syncedAt),
    device: p.device,
    client_id: p.clientId,
    created_at: iso(p.createdAt)!,
    updated_at: iso(p.updatedAt)!,
  };
}
export type CloudProfile = ReturnType<typeof profileJson>;

export async function listProfiles(pool: Pool, userId: string): Promise<CloudProfile[]> {
  const { rows } = await pool.query<ProfileRow>(`${PROFILE_SELECT} WHERE p."userId" = $1 AND p."deletedAt" IS NULL ORDER BY p."createdAt", p.id`, [userId]);
  return rows.map(profileJson);
}

/** One of the user's live profiles, or null: another account's profile is not found either. */
export async function getProfile(pool: Pool, userId: string, id: string): Promise<CloudProfile | null> {
  if (!PROFILE_ID.test(id)) return null;
  const { rows } = await pool.query<ProfileRow>(`${PROFILE_SELECT} WHERE p.id = $1 AND p."userId" = $2 AND p."deletedAt" IS NULL`, [id, userId]);
  return rows[0] ? profileJson(rows[0]) : null;
}

/** Bytes the account stores, in all its live profiles. */
export async function usedBytes(pool: Pool, userId: string): Promise<number> {
  const { rows } = await pool.query<{ n: string }>(
    `SELECT COALESCE(sum(b.size), 0) AS n FROM cloud_blob b JOIN cloud_profile p ON p.id = b."profileId" WHERE p."userId" = $1 AND p."deletedAt" IS NULL`,
    [userId],
  );
  return Number(rows[0]!.n);
}

/** The account's storage: its quota, what it uses, and its profiles. */
export async function cloudSummary(env: Env, pool: Pool, userId: string) {
  const [profiles, used] = await Promise.all([listProfiles(pool, userId), usedBytes(pool, userId)]);
  return { quota_bytes: quotaOf(env), used_bytes: used, max_file_bytes: MAX_FILE_BYTES, max_profiles: MAX_PROFILES, keep_revisions: KEEP_REVISIONS, profiles };
}

export async function createProfile(pool: Pool, userId: string, name: string): Promise<CloudProfile | { problem: "too_many" }> {
  const { rows } = await pool.query<{ n: string }>(`SELECT count(*) AS n FROM cloud_profile WHERE "userId" = $1 AND "deletedAt" IS NULL`, [userId]);
  if (Number(rows[0]!.n) >= MAX_PROFILES) return { problem: "too_many" };
  const id = newProfileId();
  await pool.query(`INSERT INTO cloud_profile (id, "userId", name) VALUES ($1, $2, $3)`, [id, userId, name]);
  return (await getProfile(pool, userId, id))!;
}

export async function renameProfile(pool: Pool, userId: string, id: string, name: string): Promise<CloudProfile | null> {
  if (!PROFILE_ID.test(id)) return null;
  const res = await pool.query(`UPDATE cloud_profile SET name = $3, "updatedAt" = now() WHERE id = $1 AND "userId" = $2 AND "deletedAt" IS NULL`, [id, userId, name]);
  return res.rowCount ? getProfile(pool, userId, id) : null;
}

/** Delete a profile: it is gone at once; its files are deleted from R2 by `purgeProfile`, now or by the cron. */
export async function deleteProfile(pool: Pool, userId: string, id: string): Promise<boolean> {
  if (!PROFILE_ID.test(id)) return false;
  const res = await pool.query(`UPDATE cloud_profile SET "deletedAt" = now() WHERE id = $1 AND "userId" = $2 AND "deletedAt" IS NULL`, [id, userId]);
  return (res.rowCount ?? 0) > 0;
}

async function deleteKeys(bucket: R2Bucket, keys: string[]): Promise<void> {
  for (let i = 0; i < keys.length; i += 1000) await bucket.delete(keys.slice(i, i + 1000));
}

async function deletePrefix(bucket: R2Bucket, prefix: string): Promise<void> {
  // Each pass deletes the first page; what follows moves up, so list from the start again.
  for (;;) {
    const list = await bucket.list({ prefix });
    if (!list.objects.length) return;
    await bucket.delete(list.objects.map((o) => o.key));
    if (!list.truncated) return;
  }
}

/** Delete a deleted profile's files from R2, then its rows. */
export async function purgeProfile(env: Env, pool: Pool, userId: string, id: string): Promise<void> {
  await deletePrefix(env.CLOUD, profilePrefix(userId, id));
  await pool.query(`DELETE FROM cloud_profile WHERE id = $1 AND "deletedAt" IS NOT NULL`, [id]);
}

/**
 * The cron's part: finish deleting profiles whose deletion was cut short, and delete blobs no
 * revision took within a day (uploads whose commit never came).
 */
export async function sweepCloud(env: Env, pool: Pool): Promise<void> {
  const { rows } = await pool.query<{ id: string; userId: string }>(`SELECT id, "userId" FROM cloud_profile WHERE "deletedAt" < now() - interval '5 minutes' ORDER BY "deletedAt" LIMIT 20`);
  for (const p of rows) await purgeProfile(env, pool, p.userId, p.id);
  const unused = await pool.query<{ key: string }>(
    `DELETE FROM cloud_blob WHERE ctid IN (SELECT ctid FROM cloud_blob WHERE "lastRevision" IS NULL AND "createdAt" < now() - interval '1 day' LIMIT 1000) RETURNING key`,
  );
  await deleteKeys(env.CLOUD, unused.rows.map((r) => r.key));
}

export type BlobResult = { status: "created" | "exists" } | { problem: "quota"; used: number; quota: number } | { problem: "checksum" } | { problem: "size" };

/**
 * Store a file's bytes in a profile, checked against its sha256 as R2 receives them. A blob the
 * profile has already is not sent again.
 */
export async function putBlob(env: Env, pool: Pool, userId: string, profileId: string, sha256: string, size: number, body: ReadableStream | null): Promise<BlobResult> {
  const touched = await pool.query(
    `UPDATE cloud_blob SET "createdAt" = CASE WHEN "lastRevision" IS NULL THEN now() ELSE "createdAt" END WHERE "profileId" = $1 AND sha256 = $2`,
    [profileId, sha256],
  );
  if (touched.rowCount) return { status: "exists" };
  const used = await usedBytes(pool, userId);
  const quota = quotaOf(env);
  if (used + size > quota) return { problem: "quota", used, quota };
  const key = newBlobKey(userId, profileId, sha256);
  let stored: R2Object;
  try {
    stored = await env.CLOUD.put(key, body ?? "", { sha256, httpMetadata: { contentType: "application/octet-stream" } });
  } catch (e) {
    // R2 refuses bytes that do not match the sha256; nothing is stored.
    console.error("cloud blob put", e);
    return { problem: "checksum" };
  }
  if (stored.size !== size) {
    await env.CLOUD.delete(key);
    return { problem: "size" };
  }
  const ins = await pool.query(`INSERT INTO cloud_blob ("profileId", sha256, size, key) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [profileId, sha256, size, key]);
  if (!ins.rowCount) {
    // Another upload of the same file won.
    await env.CLOUD.delete(key);
    return { status: "exists" };
  }
  return { status: "created" };
}

/** A blob of the profile from R2, whole or the part `range` (request headers) asks for. */
export async function getBlob(env: Env, pool: Pool, profileId: string, sha256: string, range?: Headers): Promise<R2ObjectBody | null> {
  const { rows } = await pool.query<{ key: string }>(`SELECT key FROM cloud_blob WHERE "profileId" = $1 AND sha256 = $2`, [profileId, sha256]);
  if (!rows[0]) return null;
  return env.CLOUD.get(rows[0].key, range ? { range } : undefined);
}

/** Which of these blobs the profile lacks. */
export async function missingBlobs(pool: Pool, profileId: string, hashes: string[]): Promise<string[]> {
  const { rows } = await pool.query<{ sha256: string }>(`SELECT sha256 FROM cloud_blob WHERE "profileId" = $1 AND sha256 = ANY($2::text[])`, [profileId, hashes]);
  const have = new Set(rows.map((r) => r.sha256));
  return [...new Set(hashes)].filter((h) => !have.has(h));
}

export interface CommitInput {
  /** The revision the device started from; null takes whatever is newest (restoring on the web). */
  base: number | null;
  files: ManifestFile[];
  device: string | null;
  clientId: string | null;
  restoredFrom?: number;
}

export type CommitResult =
  | { revision: number; created: boolean; deleteKeys: string[] }
  | { problem: "not_found" }
  | { problem: "conflict"; revision: number }
  | { problem: "missing"; missing: string[] }
  | { problem: "size_mismatch"; path: string };

/**
 * Make `files` the profile's newest revision, if it still is at `base`. Committing what the newest
 * revision already holds changes nothing. Older revisions beyond KEEP_REVISIONS, and the blobs only
 * they held, go; so do blobs no revision took within an hour. Their R2 keys are returned, to be
 * deleted once the transaction is committed.
 */
export async function commitRevision(env: Env, pool: Pool, userId: string, profileId: string, input: CommitInput): Promise<CommitResult> {
  const manifest = manifestBytes(input.files);
  const manifestSha = await sha256Hex(manifest);
  const hashes = [...new Set(input.files.map((f) => f.sha256))];
  const client = await pool.connect();
  let manifestKey: string | null = null;
  try {
    await client.query("BEGIN");
    const p = await client.query<{ revision: number }>(`SELECT revision FROM cloud_profile WHERE id = $1 AND "userId" = $2 AND "deletedAt" IS NULL FOR UPDATE`, [profileId, userId]);
    const current = p.rows[0]?.revision;
    if (current === undefined) {
      await client.query("ROLLBACK");
      return { problem: "not_found" };
    }
    if (input.base !== null && input.base !== current) {
      await client.query("ROLLBACK");
      return { problem: "conflict", revision: current };
    }
    const head = await client.query<{ manifest: string }>(`SELECT manifest FROM cloud_revision WHERE "profileId" = $1 AND revision = $2`, [profileId, current]);
    if (head.rows[0]?.manifest === manifestSha || (current === 0 && input.files.length === 0)) {
      await client.query("ROLLBACK");
      return { revision: current, created: false, deleteKeys: [] };
    }
    const blobs = await client.query<{ sha256: string; size: string }>(`SELECT sha256, size FROM cloud_blob WHERE "profileId" = $1 AND sha256 = ANY($2::text[])`, [profileId, hashes]);
    const sizes = new Map(blobs.rows.map((b) => [b.sha256, Number(b.size)]));
    const missing = hashes.filter((h) => !sizes.has(h));
    if (missing.length) {
      await client.query("ROLLBACK");
      return { problem: "missing", missing };
    }
    const wrong = input.files.find((f) => sizes.get(f.sha256) !== f.size);
    if (wrong) {
      await client.query("ROLLBACK");
      return { problem: "size_mismatch", path: wrong.path };
    }
    const known = await client.query(`SELECT 1 FROM cloud_blob WHERE "profileId" = $1 AND sha256 = $2`, [profileId, manifestSha]);
    if (!known.rowCount) {
      manifestKey = newBlobKey(userId, profileId, manifestSha);
      await env.CLOUD.put(manifestKey, manifest, { sha256: manifestSha, httpMetadata: { contentType: "application/json" } });
      await client.query(`INSERT INTO cloud_blob ("profileId", sha256, size, key) VALUES ($1, $2, $3, $4)`, [profileId, manifestSha, manifest.length, manifestKey]);
    }
    const next = current + 1;
    const bytes = input.files.reduce((n, f) => n + f.size, 0);
    await client.query(
      `INSERT INTO cloud_revision ("profileId", revision, manifest, files, bytes, device, "clientId", "restoredFrom") VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [profileId, next, manifestSha, input.files.length, bytes, input.device, input.clientId, input.restoredFrom ?? null],
    );
    await client.query(`UPDATE cloud_blob SET "lastRevision" = $3 WHERE "profileId" = $1 AND sha256 = ANY($2::text[])`, [profileId, [...hashes, manifestSha], next]);
    await client.query(`UPDATE cloud_profile SET revision = $2, "updatedAt" = now() WHERE id = $1`, [profileId, next]);
    const oldest = next - KEEP_REVISIONS;
    await client.query(`DELETE FROM cloud_revision WHERE "profileId" = $1 AND revision <= $2`, [profileId, oldest]);
    const gone = await client.query<{ key: string }>(
      `DELETE FROM cloud_blob WHERE "profileId" = $1 AND ("lastRevision" <= $2 OR ("lastRevision" IS NULL AND "createdAt" < now() - interval '1 hour')) RETURNING key`,
      [profileId, oldest],
    );
    await client.query("COMMIT");
    manifestKey = null;
    return { revision: next, created: true, deleteKeys: gone.rows.map((r) => r.key) };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
    // A manifest stored for a transaction that did not commit.
    if (manifestKey) await env.CLOUD.delete(manifestKey).catch(() => {});
  }
}

export const deleteBlobKeys = (env: Env, keys: string[]) => deleteKeys(env.CLOUD, keys);

interface RevisionRow {
  revision: number;
  manifest: string;
  files: number;
  bytes: string;
  device: string | null;
  clientId: string | null;
  restoredFrom: number | null;
  createdAt: Date;
}

const revisionJson = (r: RevisionRow) => ({
  revision: r.revision,
  files: r.files,
  bytes: Number(r.bytes),
  device: r.device,
  client_id: r.clientId,
  restored_from: r.restoredFrom,
  created_at: iso(r.createdAt)!,
});
export type CloudRevision = ReturnType<typeof revisionJson>;

/** The profile's kept revisions, newest first. */
export async function listRevisions(pool: Pool, profileId: string): Promise<CloudRevision[]> {
  const { rows } = await pool.query<RevisionRow>(`SELECT * FROM cloud_revision WHERE "profileId" = $1 ORDER BY revision DESC`, [profileId]);
  return rows.map(revisionJson);
}

/** A kept revision with its files; revision 0, before the first commit, holds none. Null when it is not kept. */
export async function readRevision(env: Env, pool: Pool, profileId: string, revision: number): Promise<(CloudRevision & { list: ManifestFile[] }) | null> {
  if (revision === 0) return { revision: 0, files: 0, bytes: 0, device: null, client_id: null, restored_from: null, created_at: new Date(0).toISOString(), list: [] };
  const { rows } = await pool.query<RevisionRow & { key: string }>(
    `SELECT r.*, b.key FROM cloud_revision r JOIN cloud_blob b ON b."profileId" = r."profileId" AND b.sha256 = r.manifest WHERE r."profileId" = $1 AND r.revision = $2`,
    [profileId, revision],
  );
  const row = rows[0];
  if (!row) return null;
  const obj = await env.CLOUD.get(row.key);
  if (!obj) throw new Error(`cloud manifest ${row.key} is missing`);
  const parsed = parseFiles(((await obj.json()) as { files?: unknown }).files);
  if ("problem" in parsed) throw new Error(`cloud manifest ${row.key}: ${parsed.problem}`);
  return { ...revisionJson(row), list: parsed.files };
}
