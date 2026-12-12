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
 * Postgres holds who owns what (cloud_profile, cloud_revision, cloud_blob, cloud_trash, migrations/pg/0004_cloud.sql);
 * the private CLOUD bucket holds the bytes, under one prefix per account and one per profile:
 *
 *   users/<userId>/profiles/<profileId>/blobs/<sha256>/<upload id>
 *
 * Each upload gets its own key, so deleting an unused blob never removes the bytes of another
 * upload of the same file. A manifest is a blob too. Every blob records the newest revision that
 * holds it; the newest KEEP_REVISIONS revisions are kept, with their blobs, and the rest deleted.
 * An upload reserves its room in the quota before it is stored, under the account's lock. Rows
 * deleted put their R2 keys in cloud_trash, which keeps them until R2 has deleted them.
 */
import { Pool, type PoolClient } from "pg";
import { hintCleanup } from "./cleanup-hints.ts";
import type { Env } from "./env";

export const PROFILE_ID = /^[0-9a-f]{24}$/;
export const SHA256 = /^[0-9a-f]{64}$/;
/** Live cloud profiles an account may have. */
export const MAX_PROFILES = 16;
export const MAX_FILES = 50_000;
/** The largest file a profile may hold; a Worker request body is at most 100 MB. */
export const MAX_FILE_BYTES = 64 * 1024 * 1024;
export const MAX_PATH_BYTES = 1024;
/** The largest manifest, as stored: a Worker holds the request, its files and the manifest at once within 128 MB. */
export const MAX_MANIFEST_BYTES = 16 * 1024 * 1024;
/** The largest request body committing a revision: its manifest and room for the rest. */
export const MAX_COMMIT_BODY_BYTES = MAX_MANIFEST_BYTES + 4 * 1024 * 1024;
/**
 * What a file's entry in a stored manifest takes besides its quoted path, at most: its keys, the
 * largest size, sha256, mtime and mode, braces and a comma (139 bytes), rounded up.
 */
const ENTRY_BYTES = 160;
/** The manifest's own wrapper, `{"schema":1,"files":[]}`, rounded up. */
const MANIFEST_WRAPPER_BYTES = 64;
export const MAX_NAME = 24;
/** Revisions kept per profile, with the files they hold. */
export const KEEP_REVISIONS = 20;
/** The latest time a JavaScript date holds, in milliseconds since 1970. */
const MAX_TIME = 8_640_000_000_000_000;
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
  if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(path)) return "a path must be well-formed Unicode";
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
  const encoder = new TextEncoder();
  let total = MANIFEST_WRAPPER_BYTES;
  for (const f of input as Record<string, unknown>[]) {
    if (!f || typeof f !== "object") return { problem: "each file must be an object" };
    const bad = pathProblem(f.path);
    if (bad) return { problem: `${JSON.stringify(f.path)}: ${bad}` };
    const path = f.path as string;
    if (seen.has(path)) return { problem: `${path} is listed twice` };
    seen.add(path);
    total += encoder.encode(JSON.stringify(path)).length + ENTRY_BYTES;
    if (total > MAX_MANIFEST_BYTES) return { problem: `a profile's file list has at most ${MAX_MANIFEST_BYTES} bytes; use fewer files or shorter paths` };
    if (typeof f.size !== "number" || !Number.isSafeInteger(f.size) || f.size < 0) return { problem: `${path}: size must be a whole number of bytes` };
    if (f.size > MAX_FILE_BYTES) return { problem: `${path}: a file has at most ${MAX_FILE_BYTES} bytes` };
    if (typeof f.sha256 !== "string" || !SHA256.test(f.sha256)) return { problem: `${path}: sha256 must be 64 lowercase hex digits` };
    const file: ManifestFile = { path, size: f.size, sha256: f.sha256 };
    if (f.mtime !== undefined && f.mtime !== null) {
      if (typeof f.mtime !== "number" || !Number.isSafeInteger(f.mtime) || f.mtime < 0 || f.mtime > MAX_TIME) return { problem: `${path}: mtime must be milliseconds since 1970, a date` };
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

/**
 * Bytes the account stores, history included. Uploads in progress count: they reserve their room.
 * So do deleted profiles until their purge has removed their files, or deleting a profile while an
 * upload to it is pending would free room the account still uses; and trashed files until R2 has
 * deleted them.
 */
export async function usedBytes(db: Pool | PoolClient, userId: string): Promise<number> {
  const { rows } = await db.query<{ n: string }>(
    `SELECT COALESCE((SELECT sum(b.size) FROM cloud_blob b JOIN cloud_profile p ON p.id = b."profileId" WHERE p."userId" = $1), 0)
          + COALESCE((SELECT sum(size) FROM cloud_trash WHERE "userId" = $1), 0) AS n`,
    [userId],
  );
  return Number(rows[0]!.n);
}

/** The account's storage: its quota, what it uses, and its profiles. */
export async function cloudSummary(env: Env, pool: Pool, userId: string) {
  const [profiles, used] = await Promise.all([listProfiles(pool, userId), usedBytes(pool, userId)]);
  return { quota_bytes: quotaOf(env), used_bytes: used, max_file_bytes: MAX_FILE_BYTES, max_profiles: MAX_PROFILES, keep_revisions: KEEP_REVISIONS, profiles };
}

/** A new, empty profile; counted and made under the account's lock, so requests at once cannot pass MAX_PROFILES. */
export async function createProfile(pool: Pool, userId: string, name: string): Promise<CloudProfile | { problem: "too_many" }> {
  return transaction(pool, async (c) => {
    await lockAccount(c, userId);
    const { rows } = await c.query<{ n: string }>(`SELECT count(*) AS n FROM cloud_profile WHERE "userId" = $1 AND "deletedAt" IS NULL`, [userId]);
    if (Number(rows[0]!.n) >= MAX_PROFILES) return { problem: "too_many" as const };
    const id = newProfileId();
    await c.query(`INSERT INTO cloud_profile (id, "userId", name) VALUES ($1, $2, $3)`, [id, userId, name]);
    return snapshot(c, id);
  });
}

/** A profile as it is in this transaction. */
async function snapshot(c: PoolClient, id: string): Promise<CloudProfile> {
  const { rows } = await c.query<ProfileRow>(`${PROFILE_SELECT} WHERE p.id = $1`, [id]);
  return profileJson(rows[0]!);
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

/** Run `fn` in a transaction on one of the pool's connections; it is committed unless `fn` throws. */
export async function transaction<T>(pool: Pool, fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const out = await fn(client);
    await client.query("COMMIT");
    return out;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

/**
 * Hold the account's lock until the transaction ends. Whatever changes what an account stores
 * takes it, then the profile's row, always in that order: an upload reserving room, a commit,
 * the sweep and purging a profile. So two uploads cannot both take the last of the quota, and the
 * sweep never deletes a file a commit is taking.
 */
const lockAccount = (client: PoolClient, userId: string) => client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [`cloud:${userId}`]);

/**
 * A DELETE of blob rows, with their keys put in the trash in the same statement, charged to their
 * account until R2 has deleted them; it returns every deleted key.
 */
const trashing = (deleteBlobs: string) =>
  `WITH gone AS (${deleteBlobs} RETURNING key, size, "profileId"),
    kept AS (INSERT INTO cloud_trash (key, "userId", size) SELECT g.key, p."userId", g.size FROM gone g JOIN cloud_profile p ON p.id = g."profileId" ON CONFLICT DO NOTHING)
  SELECT key FROM gone`;

/** Blob rows a purge or the sweep deletes in one transaction: a profile may hold a million, too many keys for one Worker to hold. */
export const DELETE_BATCH = 1000;

/** Blob rows of a profile matching `where`, at most DELETE_BATCH of them, deleted with their keys put in the trash. */
const trashingBatch = (where: string) =>
  trashing(`DELETE FROM cloud_blob WHERE ctid IN (SELECT ctid FROM cloud_blob WHERE "profileId" = $1 ${where} LIMIT ${DELETE_BATCH})`);

async function deleteKeys(bucket: R2Bucket, keys: string[]): Promise<void> {
  for (let i = 0; i < keys.length; i += 1000) await bucket.delete(keys.slice(i, i + 1000));
}

export async function deletePrefix(bucket: R2Bucket, prefix: string): Promise<void> {
  // Each pass deletes the first page; what follows moves up, so list from the start again.
  for (;;) {
    const list = await bucket.list({ prefix });
    if (!list.objects.length) return;
    await bucket.delete(list.objects.map((o) => o.key));
    if (!list.truncated) return;
  }
}

/** Delete trashed keys from R2, then from the trash: a key leaves it only once R2 has deleted it. */
export async function emptyTrash(env: Env, pool: Pool, keys: string[]): Promise<void> {
  if (!keys.length) return;
  await deleteKeys(env.CLOUD, keys);
  await pool.query(`DELETE FROM cloud_trash WHERE key = ANY($1::text[])`, [keys]);
}

/**
 * Delete a deleted profile's files: its blob rows (their keys going to the trash), the trash, then
 * everything left under its R2 prefix, and only then its row. Cut short anywhere, the row stays
 * deleted but present, so the cron's sweep finds it and tries again. While an upload is still
 * being written it waits: a deleted profile takes no new uploads, so the cron finishes once they
 * end, or after an hour count as cut short.
 */
export async function purgeProfile(env: Env, pool: Pool, userId: string, id: string): Promise<void> {
  // A batch at a time, each emptied from R2 before the next: cut short, the next purge goes on from there.
  for (;;) {
    const keys = await transaction(pool, async (c) => {
      await lockAccount(c, userId);
      const p = await c.query(`SELECT 1 FROM cloud_profile WHERE id = $1 AND "deletedAt" IS NOT NULL FOR UPDATE`, [id]);
      if (!p.rowCount) return null;
      const writing = await c.query(`SELECT 1 FROM cloud_blob WHERE "profileId" = $1 AND "uploadedAt" IS NULL AND "createdAt" > now() - interval '1 hour' LIMIT 1`, [id]);
      if (writing.rowCount) return null;
      const trashed = await c.query<{ key: string }>(trashingBatch(""), [id]);
      return trashed.rows.map((r) => r.key);
    });
    if (keys === null) return;
    if (!keys.length) break;
    await emptyTrash(env, pool, keys);
  }
  // Anything left under its prefix that no row named, such as the manifest of a commit cut short.
  await deletePrefix(env.CLOUD, profilePrefix(userId, id));
  await pool.query(`DELETE FROM cloud_profile WHERE id = $1 AND "deletedAt" IS NOT NULL`, [id]);
}

/** Blobs no revision took: uploaded more than a day ago, or an upload cut short an hour ago. */
const UNUSED = `"lastRevision" IS NULL AND (("uploadedAt" IS NOT NULL AND "createdAt" < now() - interval '1 day') OR ("uploadedAt" IS NULL AND "createdAt" < now() - interval '1 hour'))`;

/**
 * The cron's part: finish deleting profiles whose deletion was cut short, delete blobs no revision
 * took (profile by profile, under the locks a commit takes), and empty what is left in the trash.
 */
export async function sweepCloud(env: Env, pool: Pool): Promise<void> {
  const deleted = await pool.query<{ id: string; userId: string }>(`SELECT id, "userId" FROM cloud_profile WHERE "deletedAt" < now() - interval '5 minutes' ORDER BY "deletedAt" LIMIT 20`);
  for (const p of deleted.rows) await purgeProfile(env, pool, p.userId, p.id);
  const stale = await pool.query<{ id: string; userId: string }>(
    `SELECT p.id, p."userId" FROM cloud_profile p WHERE p."deletedAt" IS NULL AND EXISTS (SELECT 1 FROM cloud_blob WHERE "profileId" = p.id AND ${UNUSED}) LIMIT 50`,
  );
  for (const p of stale.rows) {
    const keys = await transaction(pool, async (c) => {
      await lockAccount(c, p.userId);
      await c.query(`SELECT 1 FROM cloud_profile WHERE id = $1 FOR UPDATE`, [p.id]);
      const trashed = await c.query<{ key: string }>(trashingBatch(`AND ${UNUSED}`), [p.id]);
      return trashed.rows.map((r) => r.key);
    });
    await emptyTrash(env, pool, keys);
  }
  // The rest of the trash, its rows locked until R2 has deleted their keys: a commit claims its
  // manifest's row under the same lock before writing it, so it never writes one being deleted.
  await transaction(pool, async (c) => {
    const left = await c.query<{ key: string }>(
      `SELECT key FROM cloud_trash WHERE "createdAt" < now() - interval '5 minutes' ORDER BY "createdAt" LIMIT 1000 FOR UPDATE SKIP LOCKED`,
    );
    const keys = left.rows.map((r) => r.key);
    if (!keys.length) return;
    await deleteKeys(env.CLOUD, keys);
    await c.query(`DELETE FROM cloud_trash WHERE key = ANY($1::text[])`, [keys]);
  });
}

export type BlobResult =
  | { status: "created" | "exists" }
  | { problem: "quota"; used: number; quota: number }
  | { problem: "busy" }
  | { problem: "gone" }
  | { problem: "checksum" }
  | { problem: "size" };

/**
 * Store a file's bytes in a profile, checked against its sha256 as R2 receives them. Its room in
 * the quota is reserved first, under the account's lock, so uploads at the same time cannot
 * overrun it. A blob the profile has already is not sent again; one being uploaded is `busy`.
 */
export async function putBlob(env: Env, pool: Pool, userId: string, profileId: string, sha256: string, size: number, body: ReadableStream | null): Promise<BlobResult> {
  const quota = quotaOf(env);
  const reserved = await transaction(pool, async (c): Promise<BlobResult | { key: string }> => {
    await lockAccount(c, userId);
    const p = await c.query(`SELECT 1 FROM cloud_profile WHERE id = $1 AND "userId" = $2 AND "deletedAt" IS NULL FOR SHARE`, [profileId, userId]);
    if (!p.rowCount) return { problem: "gone" };
    // Asked for again: an upload no revision took yet is kept another day. An unfinished one keeps
    // its time, so retries cannot keep an abandoned reservation from being swept within the hour.
    const had = await c.query<{ uploadedAt: Date | null }>(
      `UPDATE cloud_blob SET "createdAt" = CASE WHEN "lastRevision" IS NULL AND "uploadedAt" IS NOT NULL THEN now() ELSE "createdAt" END WHERE "profileId" = $1 AND sha256 = $2 RETURNING "uploadedAt"`,
      [profileId, sha256],
    );
    if (had.rows[0]) return had.rows[0].uploadedAt ? { status: "exists" } : { problem: "busy" };
    const used = await usedBytes(c, userId);
    if (used + size > quota) return { problem: "quota", used, quota };
    const key = newBlobKey(userId, profileId, sha256);
    await c.query(`INSERT INTO cloud_blob ("profileId", sha256, size, key) VALUES ($1, $2, $3, $4)`, [profileId, sha256, size, key]);
    return { key };
  });
  if (!("key" in reserved)) return reserved;
  // If the upload finishes, the sweep will move this to its one-day deadline.
  await hintCleanup(env, "cloud", 60 * 60_000);
  const { key } = reserved;
  // A failed upload: its bytes from R2 first, then its reservation. A reservation left behind is swept within the hour.
  const release = async () => {
    await env.CLOUD.delete(key);
    await pool.query(`DELETE FROM cloud_blob WHERE "profileId" = $1 AND sha256 = $2 AND key = $3 AND "uploadedAt" IS NULL`, [profileId, sha256, key]);
  };
  let stored: R2Object;
  try {
    stored = await env.CLOUD.put(key, body ?? "", { sha256, httpMetadata: { contentType: "application/octet-stream" } });
  } catch (e) {
    await release();
    // R2 refuses bytes that do not match the sha256, and stores nothing.
    if (e instanceof Error && /checksum/i.test(e.message)) return { problem: "checksum" };
    throw e;
  }
  if (stored.size !== size) {
    await release();
    return { problem: "size" };
  }
  const done = await pool.query(`UPDATE cloud_blob SET "uploadedAt" = now(), "createdAt" = now() WHERE "profileId" = $1 AND sha256 = $2 AND key = $3`, [profileId, sha256, key]);
  if (!done.rowCount) {
    // The profile was deleted meanwhile, its rows with it.
    await env.CLOUD.delete(key);
    return { problem: "gone" };
  }
  return { status: "created" };
}

/** A blob of the profile from R2, whole or the part `range` (request headers) asks for. */
export async function getBlob(env: Env, pool: Pool, profileId: string, sha256: string, range?: Headers): Promise<R2ObjectBody | null> {
  const { rows } = await pool.query<{ key: string }>(`SELECT key FROM cloud_blob WHERE "profileId" = $1 AND sha256 = $2 AND "uploadedAt" IS NOT NULL`, [profileId, sha256]);
  if (!rows[0]) return null;
  return env.CLOUD.get(rows[0].key, range ? { range } : undefined);
}

/** Which of these blobs the profile lacks; one still being uploaded is lacking too. */
export async function missingBlobs(pool: Pool, profileId: string, hashes: string[]): Promise<string[]> {
  const { rows } = await pool.query<{ sha256: string }>(
    `SELECT sha256 FROM cloud_blob WHERE "profileId" = $1 AND sha256 = ANY($2::text[]) AND "uploadedAt" IS NOT NULL`,
    [profileId, hashes],
  );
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
  | { revision: number; created: boolean; trashed: string[]; profile: CloudProfile }
  | { problem: "not_found" }
  | { problem: "conflict"; revision: number }
  | { problem: "missing"; missing: string[] }
  | { problem: "size_mismatch"; path: string }
  | { problem: "quota"; used: number; quota: number }
  | { problem: "busy" };

/**
 * Make `files` the profile's newest revision, if it still is at `base`. Committing what the newest
 * revision already holds changes nothing. A new manifest needs room in the quota like any file.
 * Revisions beyond KEEP_REVISIONS go, and the blobs only they held go to the trash; their keys are
 * returned, to be emptied once the transaction is committed. So is the profile as this commit left
 * it: read later, another device's commit could already be the newest.
 *
 * A new manifest is written to R2 under a key put in the trash beforehand, and the commit takes it
 * out again; a commit cut short leaves it in the trash, for the sweep to delete.
 */
export async function commitRevision(env: Env, pool: Pool, userId: string, profileId: string, input: CommitInput): Promise<CommitResult> {
  const manifest = manifestBytes(input.files);
  const manifestSha = await sha256Hex(manifest);
  const hashes = [...new Set(input.files.map((f) => f.sha256))];
  const planned = newBlobKey(userId, profileId, manifestSha);
  await pool.query(`INSERT INTO cloud_trash (key) VALUES ($1)`, [planned]);
  await hintCleanup(env, "cloud", 5 * 60_000);
  // Whether this commit wrote the manifest, which its transaction then took out of the trash.
  let written = false;
  const out = await transaction(pool, async (c): Promise<CommitResult> => {
    await lockAccount(c, userId);
    const p = await c.query<{ revision: number }>(`SELECT revision FROM cloud_profile WHERE id = $1 AND "userId" = $2 AND "deletedAt" IS NULL FOR UPDATE`, [profileId, userId]);
    const current = p.rows[0]?.revision;
    if (current === undefined) return { problem: "not_found" };
    if (input.base !== null && input.base !== current) return { problem: "conflict", revision: current };
    const head = await c.query<{ manifest: string }>(`SELECT manifest FROM cloud_revision WHERE "profileId" = $1 AND revision = $2`, [profileId, current]);
    if (head.rows[0]?.manifest === manifestSha || (current === 0 && input.files.length === 0)) {
      return { revision: current, created: false, trashed: [], profile: await snapshot(c, profileId) };
    }
    const blobs = await c.query<{ sha256: string; size: string }>(
      `SELECT sha256, size FROM cloud_blob WHERE "profileId" = $1 AND sha256 = ANY($2::text[]) AND "uploadedAt" IS NOT NULL`,
      [profileId, hashes],
    );
    const sizes = new Map(blobs.rows.map((b) => [b.sha256, Number(b.size)]));
    const missing = hashes.filter((h) => !sizes.has(h));
    if (missing.length) return { problem: "missing", missing };
    const wrong = input.files.find((f) => sizes.get(f.sha256) !== f.size);
    if (wrong) return { problem: "size_mismatch", path: wrong.path };
    const known = await c.query<{ uploadedAt: Date | null }>(`SELECT "uploadedAt" FROM cloud_blob WHERE "profileId" = $1 AND sha256 = $2`, [profileId, manifestSha]);
    if (!known.rows[0]) {
      const used = await usedBytes(c, userId);
      const quota = quotaOf(env);
      // What this commit's pruning frees: the blobs only the revision it pushes out holds.
      const freed = await c.query<{ n: string }>(
        `SELECT COALESCE(sum(size), 0) AS n FROM cloud_blob WHERE "profileId" = $1 AND "lastRevision" <= $2 AND NOT (sha256 = ANY($3::text[]))`,
        [profileId, current + 1 - KEEP_REVISIONS, hashes],
      );
      if (used - Number(freed.rows[0]!.n) + manifest.length > quota) return { problem: "quota", used, quota };
      // Claim the key's trash row first: the sweep may have taken it while this commit waited. If
      // this transaction rolls back after writing, the row comes back and the sweep deletes it.
      const claimed = await c.query(`DELETE FROM cloud_trash WHERE key = $1 RETURNING key`, [planned]);
      if (!claimed.rowCount) return { problem: "busy" };
      await env.CLOUD.put(planned, manifest, { sha256: manifestSha, httpMetadata: { contentType: "application/json" } });
      await c.query(`INSERT INTO cloud_blob ("profileId", sha256, size, key, "uploadedAt") VALUES ($1, $2, $3, $4, now())`, [profileId, manifestSha, manifest.length, planned]);
      written = true;
    } else if (!known.rows[0].uploadedAt) {
      return { problem: "busy" };
    }
    const next = current + 1;
    const bytes = input.files.reduce((n, f) => n + f.size, 0);
    await c.query(
      `INSERT INTO cloud_revision ("profileId", revision, manifest, files, bytes, device, "clientId", "restoredFrom") VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [profileId, next, manifestSha, input.files.length, bytes, input.device, input.clientId, input.restoredFrom ?? null],
    );
    await c.query(`UPDATE cloud_blob SET "lastRevision" = $3 WHERE "profileId" = $1 AND sha256 = ANY($2::text[])`, [profileId, [...hashes, manifestSha], next]);
    await c.query(`UPDATE cloud_profile SET revision = $2, "updatedAt" = now() WHERE id = $1`, [profileId, next]);
    const oldest = next - KEEP_REVISIONS;
    await c.query(`DELETE FROM cloud_revision WHERE "profileId" = $1 AND revision <= $2`, [profileId, oldest]);
    const trashed = await c.query<{ key: string }>(trashing(`DELETE FROM cloud_blob WHERE "profileId" = $1 AND "lastRevision" <= $2`), [profileId, oldest]);
    return { revision: next, created: true, trashed: trashed.rows.map((r) => r.key), profile: await snapshot(c, profileId) };
  });
  // Committed without writing a manifest: there is nothing in R2 to delete. A commit that failed
  // after writing one leaves its key in the trash, and the sweep deletes it.
  if (!written) await pool.query(`DELETE FROM cloud_trash WHERE key = $1`, [planned]);
  return out;
}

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
