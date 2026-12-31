import assert from "node:assert/strict";
import test from "node:test";
import { getGizlet, gizletDetail } from "../../src/db.ts";
import type { Env } from "../../src/env.ts";
import {
  deleteGizletVideo,
  detectVideoFormat,
  listGizletVideos,
  MAX_VIDEOS_PER_GIZLET,
  updateGizletVideo,
  uploadGizletVideo,
} from "../../src/videos.ts";
import { createTestPg, testEnv } from "./pg-test.ts";

function fakeMp4(tag: string): Uint8Array {
  const payload = new TextEncoder().encode(tag);
  const out = new Uint8Array(24 + payload.length);
  // Box size = 20, type = 'ftyp', major brand = 'isom', minor = 0, compatible = 'mp42'
  out[3] = 20;
  out.set([0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0, 0, 0, 0, 0x6d, 0x70, 0x34, 0x32], 4);
  out.set([0x00, 0x00, 0x00, 0x08], 20);
  out.set(payload, 24);
  return out;
}

function fakeWebm(tag: string): Uint8Array {
  const head = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84, 0x77, 0x65, 0x62, 0x6d, 0x42, 0x87, 0x81, 0x02]);
  const payload = new TextEncoder().encode(tag);
  const out = new Uint8Array(head.length + payload.length);
  out.set(head, 0);
  out.set(payload, head.length);
  return out;
}

function memoryBucket() {
  const store = new Map<string, { bytes: Uint8Array; httpMetadata?: Record<string, string> }>();
  const bucket = {
    async head(key: string) {
      const hit = store.get(key);
      return hit ? { key, size: hit.bytes.byteLength } : null;
    },
    async put(key: string, value: Uint8Array | ArrayBuffer, opts?: { httpMetadata?: Record<string, string> }) {
      const bytes = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(value);
      store.set(key, { bytes, httpMetadata: opts?.httpMetadata });
      return { key, size: bytes.byteLength };
    },
    async delete(keys: string | string[]) {
      for (const k of Array.isArray(keys) ? keys : [keys]) store.delete(k);
    },
  };
  return { bucket: bucket as unknown as R2Bucket, store };
}

test("detectVideoFormat accepts MP4 only and rejects WebM, still images, and arbitrary bytes", () => {
  assert.deepEqual(detectVideoFormat(fakeMp4("clip1")), { ext: "mp4", contentType: "video/mp4" });
  assert.equal(detectVideoFormat(fakeWebm("clip2")), null);

  // Reject AVIF/HEIC still-image ISO-BMFF containers.
  const avif = fakeMp4("still");
  avif.set([0x61, 0x76, 0x69, 0x66], 8);
  assert.equal(detectVideoFormat(avif), null);

  // Reject non-video text and tiny payloads.
  assert.equal(detectVideoFormat(new TextEncoder().encode("not a video file at all")), null);
  assert.equal(detectVideoFormat(new Uint8Array(8)), null);
});

test("gizlet videos support upload, multi-clip ordering, replace modes, detail exposure, cap, and R2 cleanup", async (t) => {
  const db = await createTestPg();
  t.after(() => db.close());
  const repo = "github.com/demo/arcade";
  await db.pool.query(
    `INSERT INTO gizlets (repo, owner, name_repo, app_id, name, visibility, publish, latest_tag, stable_tag, created_at, updated_at, checked_at)
     VALUES ($1, 'demo', 'arcade', 'io.demo.arcade', 'Arcade', 'listed', true, 'v1.0.0', 'v1.0.0', now(), now(), now())`,
    [repo],
  );
  await db.pool.query(
    `INSERT INTO releases (repo, tag, version, status, spec_json, mirrored, published_at, updated_at)
     VALUES ($1, 'v1.0.0', '1.0.0', 'ready', '{}'::jsonb, true, now(), now())`,
    [repo],
  );

  const { bucket, store } = memoryBucket();
  const env = testEnv(db.pool, { BUCKET: bucket }) as unknown as Env;

  // Upload two MP4 clips and reject WebM uploads.
  const webmRejected = await uploadGizletVideo(env, {
    repo,
    bytes: fakeWebm("rejected-webm"),
    uploadedBy: "runner",
  });
  assert.equal(webmRejected.ok, false);
  if (!webmRejected.ok) assert.equal(webmRejected.status, 415);

  const first = await uploadGizletVideo(env, {
    repo,
    bytes: fakeMp4("gameplay-1"),
    uploadedBy: "runner",
    title: "Gameplay Intro",
    tag: "v1.0.0",
    source: "deep_ai",
    durationMs: 12_500,
    width: 640,
    height: 480,
  });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.video.content_type, "video/mp4");
  assert.equal(first.video.sort_order, 0);
  assert.equal(first.video_url, first.video.url);
  assert.equal(store.size, 1);

  const second = await uploadGizletVideo(env, {
    repo,
    bytes: fakeMp4("boss-fight"),
    uploadedBy: "runner",
    title: "Boss Fight",
    source: "deep_ai",
    durationMs: 8_000,
  });
  assert.equal(second.ok, true);
  if (!second.ok) return;
  assert.equal(second.video.content_type, "video/mp4");
  assert.equal(second.video.sort_order, 1);
  assert.equal(second.videos.length, 2);
  assert.equal(second.video_url, first.video.url);
  assert.equal(store.size, 2);

  // gizletDetail exposes primary video_url and ordered videos[].
  const row = (await getGizlet(env, repo))!;
  const detail = await gizletDetail(env, row);
  assert.equal(detail.video_url, first.video.url);
  assert.equal(detail.videos.length, 2);
  assert.equal(detail.videos[0]!.title, "Gameplay Intro");
  assert.equal(detail.videos[1]!.title, "Boss Fight");

  // When STORE_ART_ORIGIN is configured (mirror CDN such as dl.gizway.com), public gizlets emit direct CDN URLs.
  const cdnEnv = testEnv(db.pool, { BUCKET: bucket, STORE_ART_ORIGIN: "https://dl.gizway.com/assets" }) as unknown as Env;
  const cdnDetail = await gizletDetail(cdnEnv, row);
  assert.equal(
    cdnDetail.video_url,
    `https://dl.gizway.com/assets/${repo}/~videos/${encodeURIComponent(first.video.filename)}`,
  );
  // Private gizlets never leak onto the public CDN origin.
  const privateCdnDetail = await gizletDetail(cdnEnv, { ...row, private: true });
  assert.equal(privateCdnDetail.video_url, first.video.url);

  // Reordering second clip ahead of first updates primary video_url.
  const reordered = await updateGizletVideo(env, repo, first.video.id, { sortOrder: 5, title: "Intro Updated" });
  assert.equal(reordered.ok, true);
  if (!reordered.ok) return;
  assert.equal(reordered.video_url, second.video.url);
  assert.equal(reordered.videos[1]!.title, "Intro Updated");

  // Add an owner clip and then replace only `deep_ai` clips; owner clip must stay untouched and old R2 objects cleaned up.
  const ownerClip = await uploadGizletVideo(env, {
    repo,
    bytes: fakeMp4("owner-trailer"),
    uploadedBy: "user-1",
    title: "Owner Trailer",
    source: "owner",
  });
  assert.equal(ownerClip.ok, true);
  assert.equal(store.size, 3);

  const replacedSource = await uploadGizletVideo(env, {
    repo,
    bytes: fakeMp4("deep-ai-v2"),
    uploadedBy: "runner",
    title: "Deep AI v2",
    source: "deep_ai",
    replace: "source",
  });
  assert.equal(replacedSource.ok, true);
  if (!replacedSource.ok) return;
  assert.equal(replacedSource.videos.length, 2);
  assert.deepEqual(
    replacedSource.videos.map((v) => v.source).sort(),
    ["deep_ai", "owner"],
  );
  // Both old deep_ai R2 objects were pruned; only owner-trailer and deep-ai-v2 remain in R2.
  assert.equal(store.size, 2);

  // Enforce MAX_VIDEOS_PER_GIZLET cap.
  for (let i = 2; i < MAX_VIDEOS_PER_GIZLET; i++) {
    const added = await uploadGizletVideo(env, {
      repo,
      bytes: fakeMp4(`extra-${i}`),
      uploadedBy: "runner",
      source: "deep_ai",
    });
    assert.equal(added.ok, true);
  }
  const overCap = await uploadGizletVideo(env, {
    repo,
    bytes: fakeMp4("too-many"),
    uploadedBy: "runner",
    source: "deep_ai",
  });
  assert.equal(overCap.ok, false);
  if (!overCap.ok) assert.equal(overCap.status, 409);

  // Deleting all videos via replace="all" and deleting the last remaining video empties R2.
  const onlyOne = await uploadGizletVideo(env, {
    repo,
    bytes: fakeMp4("final-clip"),
    uploadedBy: "runner",
    replace: "all",
  });
  assert.equal(onlyOne.ok, true);
  if (!onlyOne.ok) return;
  assert.equal(onlyOne.videos.length, 1);
  assert.equal(store.size, 1);

  const deleted = await deleteGizletVideo(env, repo, onlyOne.video.id);
  assert.equal(deleted.ok, true);
  if (!deleted.ok) return;
  assert.equal(deleted.video_url, null);
  assert.deepEqual(deleted.videos, []);
  assert.equal(store.size, 0);
  assert.deepEqual(await listGizletVideos(env, repo), []);

  // Blocked gizlets reject uploads.
  await db.pool.query("UPDATE gizlets SET visibility = 'blocked' WHERE repo = $1", [repo]);
  const blocked = await uploadGizletVideo(env, { repo, bytes: fakeMp4("blocked"), uploadedBy: "runner" });
  assert.equal(blocked.ok, false);
  if (!blocked.ok) assert.equal(blocked.status, 403);
});
