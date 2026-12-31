/**
 * Store preview videos attached to a gizlet (`gizlet_videos`), curated by official staff,
 * stored as MP4 (H.264) under `<repo>/videos/<id>-<sha256>.mp4` in R2, and distributed
 * via Cloudflare Edge (`gizlet.io/assets`) and mirror CDN (`STORE_ART_ORIGIN`, e.g. `dl.gizway.com`).
 */
import type { Env } from "./env.ts";
import { pgRead, pgWrite, queryAll, queryOne, withTransaction, type PgExecutor } from "./pg.ts";
import { videoKey } from "./r2.ts";

export const MAX_VIDEO_BYTES = 32 * 1024 * 1024;
export const MIN_VIDEO_BYTES = 16;
export const MAX_VIDEOS_PER_GIZLET = 8;
export const VIDEO_FILENAME_RE = /^[0-9a-f-]{36}-[0-9a-f]{16}\.mp4$/;
export const VIDEO_SOURCE_RE = /^[A-Za-z0-9._-]{1,40}$/;
export const VIDEO_TAG_RE = /^[A-Za-z0-9._+-]{1,100}$/;

const STILL_IMAGE_BRANDS = new Set([
  "avif",
  "avis",
  "heic",
  "heix",
  "hevc",
  "hevx",
  "mif1",
  "msf1",
  "jxl ",
]);

export interface DetectedVideoFormat {
  ext: "mp4";
  contentType: "video/mp4";
}

export interface GizletVideoRow {
  id: string;
  repo: string;
  object?: string;
  filename: string;
  sha256: string;
  content_type: "video/mp4";
  size: number;
  title: string;
  tag: string | null;
  source: string;
  duration_ms: number | null;
  width: number | null;
  height: number | null;
  sort_order: number;
  created_at: Date | string;
}

export interface GizletVideoJson {
  id: string;
  url: string;
  filename: string;
  sha256: string;
  content_type: "video/mp4";
  size: number;
  title: string;
  tag: string | null;
  source: string;
  duration_ms: number | null;
  width: number | null;
  height: number | null;
  sort_order: number;
  created_at: string;
}

export interface UploadGizletVideoInput {
  repo: string;
  bytes: Uint8Array;
  uploadedBy: string;
  title?: string;
  tag?: string | null;
  source?: string;
  durationMs?: number | null;
  width?: number | null;
  height?: number | null;
  sortOrder?: number | null;
  replace?: "all" | "source" | string | null;
}

export type VideoWriteResult<T> =
  | ({ ok: true } & T)
  | { ok: false; status: 400 | 403 | 404 | 409 | 413 | 415; code: string; message: string };

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Validate MP4 container magic bytes (ISO-BMFF `ftyp`, excluding still-image brands such as AVIF/HEIC). */
export function detectVideoFormat(bytes: Uint8Array): DetectedVideoFormat | null {
  if (bytes.byteLength < MIN_VIDEO_BYTES) return null;
  // MP4 / ISO Base Media File Format: 4-byte size + 'ftyp' + 4-byte major brand.
  if (
    bytes[4] === 0x66 &&
    bytes[5] === 0x74 &&
    bytes[6] === 0x79 &&
    bytes[7] === 0x70
  ) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const boxSize = view.getUint32(0, false);
    if (boxSize === 1 || (boxSize >= 12 && boxSize <= bytes.byteLength)) {
      const brand = String.fromCharCode(bytes[8]!, bytes[9]!, bytes[10]!, bytes[11]!);
      if (/^[\x20-\x7e]{4}$/.test(brand) && !STILL_IMAGE_BRANDS.has(brand.toLowerCase())) {
        return { ext: "mp4", contentType: "video/mp4" };
      }
    }
    return null;
  }
  return null;
}

function isPublicVideoGizlet(g: { private?: boolean | number; publish?: boolean | number; visibility: string }): boolean {
  return !g.private && !!g.publish && (g.visibility === "listed" || g.visibility === "published");
}

export function videoUrl(
  env: Pick<Env, "DL_ORIGIN" | "SITE_ORIGIN" | "STORE_ART_ORIGIN">,
  repo: string,
  filename: string,
  isPublic = false,
): string {
  const base = ((isPublic && env.STORE_ART_ORIGIN) || env.DL_ORIGIN || `${env.SITE_ORIGIN}/assets`).replace(/\/+$/, "");
  return `${base}/${repo}/~videos/${encodeURIComponent(filename)}`;
}

function toVideoJson(
  env: Pick<Env, "DL_ORIGIN" | "SITE_ORIGIN" | "STORE_ART_ORIGIN">,
  row: GizletVideoRow,
  isPublic = false,
): GizletVideoJson {
  return {
    id: row.id,
    url: videoUrl(env, row.repo, row.filename, isPublic),
    filename: row.filename,
    sha256: row.sha256,
    content_type: row.content_type,
    size: Number(row.size),
    title: row.title ?? "",
    tag: row.tag ?? null,
    source: row.source,
    duration_ms: row.duration_ms == null ? null : Number(row.duration_ms),
    width: row.width == null ? null : Number(row.width),
    height: row.height == null ? null : Number(row.height),
    sort_order: Number(row.sort_order ?? 0),
    created_at: new Date(row.created_at).toISOString(),
  };
}

const PUBLIC_VIDEO_COLS = `id, repo, filename, sha256, content_type, size, title, tag, source, duration_ms, width, height, sort_order, created_at`;

export async function listGizletVideos(
  env: Pick<Env, "DL_ORIGIN" | "SITE_ORIGIN" | "STORE_ART_ORIGIN" | "HYPERDRIVE" | "HYPERDRIVE_READ">,
  repo: string,
  exec?: PgExecutor,
  isPublic = false,
): Promise<GizletVideoJson[]> {
  const rows = await queryAll<GizletVideoRow>(
    exec ?? pgRead(env),
    `SELECT ${PUBLIC_VIDEO_COLS}
       FROM gizlet_videos
      WHERE repo = $1
        AND content_type = 'video/mp4'
      ORDER BY sort_order ASC, created_at ASC, id ASC`,
    [repo],
  );
  return rows.map((row) => toVideoJson(env, row, isPublic));
}

function cleanOptionalInt(value: number | null | undefined, min: number, max: number): number | null | "invalid" {
  if (value === undefined || value === null) return null;
  if (!Number.isInteger(value) || value < min || value > max) return "invalid";
  return value;
}

export async function uploadGizletVideo(
  env: Env,
  input: UploadGizletVideoInput,
): Promise<VideoWriteResult<{ video: GizletVideoJson; video_url: string | null; videos: GizletVideoJson[] }>> {
  if (input.bytes.byteLength < MIN_VIDEO_BYTES) {
    return { ok: false, status: 400, code: "invalid_video", message: "Video body is empty or too small" };
  }
  if (input.bytes.byteLength > MAX_VIDEO_BYTES) {
    return {
      ok: false,
      status: 413,
      code: "video_too_large",
      message: `Video exceeds the ${Math.round(MAX_VIDEO_BYTES / (1024 * 1024))} MiB limit`,
    };
  }
  const format = detectVideoFormat(input.bytes);
  if (!format) {
    return { ok: false, status: 415, code: "unsupported_media_type", message: "Only valid MP4 (video/mp4) videos are supported" };
  }
  const title = typeof input.title === "string" ? input.title.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) : "";
  const source = typeof input.source === "string" && input.source.trim() ? input.source.trim() : "upload";
  if (!VIDEO_SOURCE_RE.test(source)) {
    return { ok: false, status: 400, code: "bad_request", message: "source must be 1–40 characters of letters, digits, ., _, -" };
  }
  const tag = typeof input.tag === "string" && input.tag.trim() ? input.tag.trim() : null;
  if (tag !== null && !VIDEO_TAG_RE.test(tag)) {
    return { ok: false, status: 400, code: "bad_request", message: "tag contains invalid characters" };
  }
  const durationMs = cleanOptionalInt(input.durationMs, 0, 3_600_000);
  const width = cleanOptionalInt(input.width, 1, 8192);
  const height = cleanOptionalInt(input.height, 1, 8192);
  const explicitSortOrder = cleanOptionalInt(input.sortOrder, 0, 10_000);
  if (durationMs === "invalid" || width === "invalid" || height === "invalid" || explicitSortOrder === "invalid") {
    return { ok: false, status: 400, code: "bad_request", message: "duration_ms, width, height, and sort_order must be valid integers" };
  }
  const replace = typeof input.replace === "string" && input.replace.trim() ? input.replace.trim() : null;
  if (replace !== null && replace.length > 80) {
    return { ok: false, status: 400, code: "bad_request", message: "replace parameter is invalid" };
  }

  // Preflight gizlet existence before storing bytes in R2 (avoids holding a DB connection across R2 I/O).
  const preflight = await queryOne<{ visibility: string }>(
    pgWrite(env),
    "SELECT visibility FROM gizlets WHERE repo = $1",
    [input.repo],
  );
  if (!preflight) return { ok: false, status: 404, code: "not_found", message: `${input.repo} is not a gizlet` };
  if (preflight.visibility === "blocked") {
    return { ok: false, status: 403, code: "blocked", message: `${input.repo} is blocked` };
  }

  const id = crypto.randomUUID().toLowerCase();
  const digest = hex(await crypto.subtle.digest("SHA-256", input.bytes as Uint8Array<ArrayBuffer>));
  const filename = `${id}-${digest.slice(0, 16)}.${format.ext}`;
  const key = videoKey(input.repo, id, digest, format.ext);
  await env.BUCKET.put(key, input.bytes, {
    httpMetadata: { contentType: format.contentType },
    customMetadata: { repo: input.repo, id, sha256: digest },
  });

  try {
    const txRes = await withTransaction(env, async (tx) => {
      const gizlet = await queryOne<{ visibility: string; publish: boolean | number; private: boolean | number }>(
        tx,
        "SELECT visibility, publish, private FROM gizlets WHERE repo = $1 FOR UPDATE",
        [input.repo],
      );
      if (!gizlet) {
        return { ok: false as const, status: 404 as const, code: "not_found", message: `${input.repo} is not a gizlet` };
      }
      if (gizlet.visibility === "blocked") {
        return { ok: false as const, status: 403 as const, code: "blocked", message: `${input.repo} is blocked` };
      }
      const isPublic = isPublicVideoGizlet(gizlet);

      let removedObjects: string[] = [];
      let inheritedSortOrder: number | null = null;
      if (replace === "all") {
        const deleted = await queryAll<{ object: string }>(
          tx,
          "DELETE FROM gizlet_videos WHERE repo = $1 RETURNING object",
          [input.repo],
        );
        removedObjects = deleted.map((r) => r.object);
      } else if (replace === "source") {
        const deleted = await queryAll<{ object: string }>(
          tx,
          "DELETE FROM gizlet_videos WHERE repo = $1 AND source = $2 RETURNING object",
          [input.repo, source],
        );
        removedObjects = deleted.map((r) => r.object);
      } else if (replace) {
        const deleted = await queryOne<{ object: string; sort_order: number }>(
          tx,
          "DELETE FROM gizlet_videos WHERE repo = $1 AND id = $2 RETURNING object, sort_order",
          [input.repo, replace],
        );
        if (!deleted) {
          return { ok: false as const, status: 404 as const, code: "video_not_found", message: `Video ${replace} was not found` };
        }
        removedObjects = [deleted.object];
        inheritedSortOrder = Number(deleted.sort_order);
      }

      const stats = await queryOne<{ count: number; max_order: number | null }>(
        tx,
        "SELECT count(*)::integer AS count, max(sort_order)::integer AS max_order FROM gizlet_videos WHERE repo = $1",
        [input.repo],
      );
      if ((stats?.count ?? 0) >= MAX_VIDEOS_PER_GIZLET) {
        return {
          ok: false as const,
          status: 409 as const,
          code: "video_limit",
          message: `A gizlet may have at most ${MAX_VIDEOS_PER_GIZLET} videos; delete or replace an existing video first`,
        };
      }

      const sortOrder = explicitSortOrder ?? inheritedSortOrder ?? (stats?.max_order == null ? 0 : stats.max_order + 1);
      const inserted = await queryOne<GizletVideoRow>(
        tx,
        `INSERT INTO gizlet_videos (
           id, repo, object, filename, sha256, content_type, size, title, tag, source,
           uploaded_by, duration_ms, width, height, sort_order
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         RETURNING ${PUBLIC_VIDEO_COLS}`,
        [
          id,
          input.repo,
          key,
          filename,
          digest,
          format.contentType,
          input.bytes.byteLength,
          title,
          tag,
          source,
          input.uploadedBy.slice(0, 120),
          durationMs,
          width,
          height,
          sortOrder,
        ],
      );
      const allRows = await queryAll<GizletVideoRow>(
        tx,
        `SELECT ${PUBLIC_VIDEO_COLS}
           FROM gizlet_videos
          WHERE repo = $1
            AND content_type = 'video/mp4'
          ORDER BY sort_order ASC, created_at ASC, id ASC`,
        [input.repo],
      );
      return {
        ok: true as const,
        video: toVideoJson(env, inserted!, isPublic),
        videos: allRows.map((row) => toVideoJson(env, row, isPublic)),
        removedObjects,
      };
    });

    if (!txRes.ok) {
      await env.BUCKET.delete(key).catch(() => {});
      return txRes;
    }

    for (const oldKey of txRes.removedObjects) {
      await env.BUCKET.delete(oldKey).catch(() => {});
    }
    return {
      ok: true,
      video: txRes.video,
      video_url: txRes.videos[0]?.url ?? null,
      videos: txRes.videos,
    };
  } catch (err) {
    await env.BUCKET.delete(key).catch(() => {});
    throw err;
  }
}

export async function updateGizletVideo(
  env: Env,
  repo: string,
  id: string,
  patch: { title?: string; sortOrder?: number },
): Promise<VideoWriteResult<{ video: GizletVideoJson; video_url: string | null; videos: GizletVideoJson[] }>> {
  const hasTitle = patch.title !== undefined;
  const hasOrder = patch.sortOrder !== undefined;
  if (!hasTitle && !hasOrder) {
    return { ok: false, status: 400, code: "bad_request", message: "Provide title and/or sort_order to update" };
  }
  const title = hasTitle ? String(patch.title).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120) : null;
  const sortOrder = hasOrder ? cleanOptionalInt(patch.sortOrder, 0, 10_000) : null;
  if (sortOrder === "invalid") {
    return { ok: false, status: 400, code: "bad_request", message: "sort_order must be an integer between 0 and 10000" };
  }
  return withTransaction(env, async (tx) => {
    const gizlet = await queryOne<{ visibility: string; publish: boolean | number; private: boolean | number }>(
      tx,
      "SELECT visibility, publish, private FROM gizlets WHERE repo = $1 FOR UPDATE",
      [repo],
    );
    const updated = await queryOne<GizletVideoRow>(
      tx,
      `UPDATE gizlet_videos
          SET title = CASE WHEN $3::boolean THEN $4 ELSE title END,
              sort_order = CASE WHEN $5::boolean THEN $6 ELSE sort_order END
        WHERE repo = $1 AND id = $2
        RETURNING ${PUBLIC_VIDEO_COLS}`,
      [repo, id, hasTitle, title ?? "", hasOrder, sortOrder ?? 0],
    );
    if (!updated) {
      return { ok: false as const, status: 404 as const, code: "video_not_found", message: `Video ${id} was not found` };
    }
    const isPublic = gizlet ? isPublicVideoGizlet(gizlet) : false;
    const videos = await listGizletVideos(env, repo, tx, isPublic);
    return {
      ok: true as const,
      video: toVideoJson(env, updated, isPublic),
      video_url: videos[0]?.url ?? null,
      videos,
    };
  });
}

export async function deleteGizletVideo(
  env: Env,
  repo: string,
  id: string,
): Promise<VideoWriteResult<{ deleted: string; video_url: string | null; videos: GizletVideoJson[] }>> {
  const res = await withTransaction(env, async (tx) => {
    const gizlet = await queryOne<{ visibility: string; publish: boolean | number; private: boolean | number }>(
      tx,
      "SELECT visibility, publish, private FROM gizlets WHERE repo = $1 FOR UPDATE",
      [repo],
    );
    const deleted = await queryOne<{ object: string }>(
      tx,
      "DELETE FROM gizlet_videos WHERE repo = $1 AND id = $2 RETURNING object",
      [repo, id],
    );
    if (!deleted) {
      return { ok: false as const, status: 404 as const, code: "video_not_found", message: `Video ${id} was not found` };
    }
    const isPublic = gizlet ? isPublicVideoGizlet(gizlet) : false;
    const videos = await listGizletVideos(env, repo, tx, isPublic);
    return {
      ok: true as const,
      removedObject: deleted.object,
      videos,
    };
  });
  if (!res.ok) return res;
  await env.BUCKET.delete(res.removedObject).catch(() => {});
  return {
    ok: true,
    deleted: id,
    video_url: res.videos[0]?.url ?? null,
    videos: res.videos,
  };
}
