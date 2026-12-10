/**
 * The Reader of a release promoted in-page from an existing ready dev release in R2 (src/hosted.ts).
 * Packages are copied byte for byte from the source dev release's R2 objects with only
 * manifest.json's `version` and its CHECKSUMS line rewritten (src/zip-rewrite.ts); store art is
 * read from the source dev release's mirrored R2 objects.
 */
import type { Env } from "./env";
import type { Download, Reader, RepoInfo } from "./github";
import { HostedRejected } from "./hosted-reader";
import type { RepoRef } from "./repo";
import { packageFile, type Tier } from "./schema";
import { rewriteVersion, ZipRewriteError, type ZipSource } from "./zip-rewrite";

export interface PromotedPackageSource {
  target: string;
  tier: Tier;
  object: string;
  size: number;
  sha256: string;
}

export interface PromotedArtSource {
  path: string;
  object: string;
}

interface PromotedRow {
  source_tag: string;
  source_revision: number;
  source_packages: string;
  source_art: string;
}

export class PromotedReader implements Reader {
  readonly via = "promoted" as const;
  private env: Env;
  private ref: RepoRef;

  constructor(env: Env, ref: RepoRef) {
    this.env = env;
    this.ref = ref;
  }

  async latestTag(): Promise<string | null> {
    return null;
  }

  async info(): Promise<RepoInfo | null> {
    const row = await this.env.DB.prepare("SELECT repository_id, owner, name_repo, private FROM gizlets WHERE repo = ?")
      .bind(this.ref.key)
      .first<{ repository_id: number | null; owner: string; name_repo: string; private: number }>();
    if (!row || row.repository_id == null) return null;
    return { id: row.repository_id, owner: row.owner, name: row.name_repo, private: row.private === 1 };
  }

  private async lookup(tag: string): Promise<PromotedRow | null> {
    return this.env.DB.prepare("SELECT source_tag, source_revision, source_packages, source_art FROM promoted_releases WHERE repo = ? AND tag = ?")
      .bind(this.ref.key, tag)
      .first<PromotedRow>();
  }

  async asset(tag: string, file: string): Promise<Response> {
    const [row, gizlet] = await Promise.all([
      this.lookup(tag),
      this.env.DB.prepare("SELECT app_id, visibility FROM gizlets WHERE repo = ?").bind(this.ref.key).first<{ app_id: string; visibility: string }>(),
    ]);
    if (!row || !gizlet || gizlet.visibility === "blocked") return new Response(null, { status: 404 });
    const version = tag.replace(/^v/, "");
    const packages = JSON.parse(row.source_packages) as PromotedPackageSource[];
    const pkg = packages.find((p) => packageFile(gizlet.app_id, version, p.target, p.tier) === file);
    if (!pkg) return new Response(null, { status: 404 });
    const infected = await this.env.DB.prepare("SELECT error FROM infected WHERE sha256 = ?").bind(pkg.sha256).first<{ error: string }>();
    if (infected) throw new HostedRejected(infected.error);
    const head = await this.env.BUCKET.head(pkg.object);
    if (!head || head.size !== pkg.size) {
      throw new HostedRejected(`${file} source package is no longer in storage; upload or rebuild a development release first`);
    }
    const bucket = this.env.BUCKET;
    const src: ZipSource = {
      size: pkg.size,
      read: async (offset, length) => {
        const o = await bucket.get(pkg.object, { range: { offset, length } });
        if (!o) throw new HostedRejected(`${file} vanished from storage`);
        return new Uint8Array(await o.arrayBuffer());
      },
      stream: async (offset, length) => {
        const o = await bucket.get(pkg.object, { range: { offset, length } });
        if (!o) throw new HostedRejected(`${file} vanished from storage`);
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
    const row = await this.lookup(tag);
    if (!row) return new Response(null, { status: 404 });
    const art = (JSON.parse(row.source_art) as PromotedArtSource[]).find((a) => a.path === path);
    if (!art) return new Response(null, { status: 404 });
    const obj = await this.env.BUCKET.get(art.object);
    if (!obj) return new Response(null, { status: 404 });
    return new Response(obj.body, { headers: { "content-length": String(obj.size) } });
  }

  /** Promoted releases exist only in R2; never redirect to GitHub. */
  async download(): Promise<Download | null> {
    return null;
  }
}
