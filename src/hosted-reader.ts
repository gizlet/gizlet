/**
 * The Reader of a hosted gizlet (src/hosted.ts): what the registry and the mirror job read from
 * GitHub for other gizlets, read from what its developer uploaded. A tag's packages are the
 * build's uploaded packages with the tag's version written into their manifests
 * (src/zip-rewrite.ts); its store art is the build's uploaded files. Each blob's sha256 is checked
 * against its bytes once, the first time a release reads it.
 */
import type { Env } from "./env";
import type { Download, Reader, RepoInfo } from "./github";
import { isHostedKey, type RepoRef } from "./repo";
import { packageFile, type Tier } from "./schema";
import { rewriteVersion, ZipRewriteError, type ZipSource } from "./zip-rewrite";

/** A hosted release that can never become ready as uploaded (the mirror job fails it). */
export class HostedRejected extends Error {}

export interface HostedFile {
  kind: "package" | "art";
  path: string;
  target: string | null;
  tier: Tier | null;
  sha256: string;
  size: number;
}

/** The build a hosted gizlet's tag is made from, and its files; null for a tag it has not. */
export async function tagBuild(env: Env, repo: string, tag: string): Promise<{ build: number; files: HostedFile[] } | null> {
  const row = await env.DB.prepare("SELECT build FROM hosted_tags WHERE repo = ? AND tag = ?").bind(repo, tag).first<{ build: number }>();
  if (!row) return null;
  const { results } = await env.DB.prepare("SELECT kind, path, target, tier, sha256, size FROM hosted_build_files WHERE repo = ? AND build = ?")
    .bind(repo, row.build)
    .all<HostedFile>();
  return { build: row.build, files: results };
}

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

async function readAll(stream: ReadableStream<Uint8Array>, length: number): Promise<Uint8Array> {
  const out = new Uint8Array(length);
  let p = 0;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (p + value.length > length) {
      await reader.cancel();
      throw new HostedRejected("an upload is longer than it said");
    }
    out.set(value, p);
    p += value.length;
  }
  if (p !== length) throw new HostedRejected("an upload is shorter than it said");
  return out;
}

export class HostedReader implements Reader {
  readonly via = "hosted" as const;
  private env: Env;
  private ref: RepoRef;

  constructor(env: Env, ref: RepoRef) {
    this.env = env;
    this.ref = ref;
  }

  /** Hosted gizlets have no "latest release" to discover: they change only when a build is submitted. */
  async latestTag(): Promise<string | null> {
    return null;
  }

  async info(): Promise<RepoInfo | null> {
    if (isHostedKey(this.ref.key)) {
      const row = await this.env.DB.prepare("SELECT repository_id, owner, slug FROM hosted_gizlets WHERE repo = ? AND deleted_at IS NULL")
        .bind(this.ref.key)
        .first<{ repository_id: number; owner: string; slug: string }>();
      return row ? { id: row.repository_id, owner: row.owner, name: row.slug, private: false } : null;
    }
    const row = await this.env.DB.prepare("SELECT repository_id, owner, name_repo, private FROM gizlets WHERE repo = ?")
      .bind(this.ref.key)
      .first<{ repository_id: number | null; owner: string; name_repo: string; private: number }>();
    return row && row.repository_id != null ? { id: row.repository_id, owner: row.owner, name: row.name_repo, private: row.private === 1 } : null;
  }

  /** The blob's object, its sha256 checked against its bytes the first time. */
  private async blob(sha256: string, size: number, what: string): Promise<string> {
    const b = await this.env.DB.prepare("SELECT object, size, complete, verified FROM hosted_blobs WHERE repo = ? AND sha256 = ?")
      .bind(this.ref.key, sha256)
      .first<{ object: string; size: number; complete: number; verified: number }>();
    if (!b || !b.complete) throw new HostedRejected(`${what} was never uploaded whole`);
    if (b.size !== size) throw new HostedRejected(`${what} is not the size it was uploaded as`);
    if (b.verified) return b.object;
    const obj = await this.env.BUCKET.get(b.object);
    if (!obj) throw new HostedRejected(`${what} is missing from storage; upload it again`);
    if (obj.size !== size) {
      await obj.body.cancel();
      throw new HostedRejected(`${what} is not the size it was uploaded as`);
    }
    const digest = new crypto.DigestStream("SHA-256");
    await obj.body.pipeTo(digest);
    if (hex(await digest.digest) !== sha256) throw new HostedRejected(`${what}: the uploaded bytes do not match their sha256 (blob_mismatch); upload the build again`);
    await this.env.DB.prepare("UPDATE hosted_blobs SET verified = 1 WHERE repo = ? AND sha256 = ?").bind(this.ref.key, sha256).run();
    return b.object;
  }

  async asset(tag: string, file: string): Promise<Response> {
    const found = await tagBuild(this.env, this.ref.key, tag);
    const row = isHostedKey(this.ref.key)
      ? await this.env.DB.prepare("SELECT app_id FROM hosted_gizlets WHERE repo = ?").bind(this.ref.key).first<{ app_id: string }>()
      : await this.env.DB.prepare("SELECT app_id FROM gizlets WHERE repo = ?").bind(this.ref.key).first<{ app_id: string }>();
    if (!found || !row) return new Response(null, { status: 404 });
    const version = tag.replace(/^v/, "");
    const pkg = found.files.find((f) => f.kind === "package" && f.target && f.tier && packageFile(row.app_id, version, f.target, f.tier) === file);
    if (!pkg) return new Response(null, { status: 404 });
    const object = await this.blob(pkg.sha256, pkg.size, file);
    const bucket = this.env.BUCKET;
    const src: ZipSource = {
      size: pkg.size,
      read: async (offset, length) => {
        const o = await bucket.get(object, { range: { offset, length } });
        if (!o) throw new Error(`${file} vanished from storage`);
        return new Uint8Array(await o.arrayBuffer());
      },
      stream: async (offset, length) => {
        const o = await bucket.get(object, { range: { offset, length } });
        if (!o) throw new Error(`${file} vanished from storage`);
        return o.body;
      },
    };
    let out;
    try {
      out = await rewriteVersion(src, version);
    } catch (e) {
      if (e instanceof ZipRewriteError) throw new HostedRejected(`${file} ${e.message}`);
      throw e;
    }
    return new Response(out.body(), { headers: { "content-length": String(out.size), "content-type": "application/vnd.gizlet.package+zip" } });
  }

  async file(tag: string, path: string): Promise<Response> {
    const found = await tagBuild(this.env, this.ref.key, tag);
    const art = found?.files.find((f) => f.kind === "art" && f.path === path);
    if (!art) return new Response(null, { status: 404 });
    const b = await this.env.DB.prepare("SELECT object, complete FROM hosted_blobs WHERE repo = ? AND sha256 = ?").bind(this.ref.key, art.sha256).first<{ object: string; complete: number }>();
    if (!b?.complete) throw new HostedRejected(`${path} was never uploaded whole`);
    const obj = await this.env.BUCKET.get(b.object);
    if (!obj) throw new HostedRejected(`${path} is missing from storage; upload it again`);
    const bytes = await readAll(obj.body, art.size);
    if (hex(await crypto.subtle.digest("SHA-256", bytes)) !== art.sha256) throw new HostedRejected(`${path}: the uploaded bytes do not match their sha256 (blob_mismatch); upload the build again`);
    return new Response(bytes, { headers: { "content-length": String(bytes.length) } });
  }

  /** Every hosted release is served from R2; there is nowhere else to send a download. */
  async download(): Promise<Download | null> {
    return null;
  }
}
