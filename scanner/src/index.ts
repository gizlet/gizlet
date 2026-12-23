import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";

interface ScanJobMessage {
  id: string;
  repo: string;
  tag: string;
  revision: number;
}

interface ClaimedScanPackage {
  file: string;
  object: string;
  sha256: string;
  size: number;
  target: string;
}

interface ClaimedScanJob {
  id: string;
  repo: string;
  tag: string;
  revision: number;
  mode: "shadow" | "enforce";
  attempt: number;
  packages: ClaimedScanPackage[];
}

interface ScanFinding {
  package_file: string;
  package_sha256: string;
  engine: "clamav" | "yara-high" | "yara-heuristic";
  rule: string;
  severity: "high" | "review";
  inner_path: string;
  inner_sha256: string;
}

interface ScanReport {
  engine: string;
  defs_version: string;
  duration_ms: number;
  files_scanned: number;
  squashfs_unpacked: number;
  findings: ScanFinding[];
  scanned_at: string;
}

declare abstract class ScanCallbackRpc extends WorkerEntrypoint {
  abstract claimScanJob(id: string, workerId: string, defsVersion: string | null): Promise<ClaimedScanJob | null>;
  abstract markScanJobRetry(id: string, error: string, retryable: boolean): Promise<boolean>;
  abstract completeScan(input: {
    job_id: string;
    repo: string;
    tag: string;
    revision: number;
    verdict: "clean" | "review" | "infected";
    report: ScanReport;
    package_verdicts: Array<{ sha256: string; verdict: "clean" | "review" | "infected"; report: ScanReport }>;
  }): Promise<{ applied: boolean; reason?: string }>;
}

export interface Env {
  BUCKET: R2Bucket;
  SCANNER_DEFS: R2Bucket;
  SCANNER: DurableObjectNamespace<ScannerContainer>;
  GIZLET: Service<ScanCallbackRpc>;
}

const CHUNK_BYTES = 32 * 1024 * 1024;
const INACTIVITY_MS = 30_000;
const DEFS_FILES = [
  "main.cvd",
  "daily.cvd",
  "bytecode.cvd",
  "high-confidence.yarx",
  "heuristic.yarx",
  "manifest.json",
] as const;

export class ScannerContainer extends DurableObject<Env> {
  private starting?: Promise<void>;
  private syncing?: Promise<string>;
  private activeScan: { id: string; token: string; until: number } | null = null;

  private async ensureRunning(): Promise<void> {
    const container = this.ctx.container;
    if (!container) throw new Error("container_binding_missing");
    if (!container.running) {
      const images = container.images ?? {};
      const image = images.base ?? Object.values(images)[0];
      if (image) {
        container.start({
          image,
          enableInternet: false,
          instance: "standard-1",
        });
      } else {
        // Under default scheduling policy, image and instance_type are owned by the app config.
        container.start({ enableInternet: false });
      }
    }
    await container.setInactivityTimeout(INACTIVITY_MS);
    const port = container.getTcpPort(8080);
    for (let i = 0; i < 60; i++) {
      try {
        const res = await port.fetch("http://container/health");
        if (res.ok) return;
      } catch {
        // Container server is still starting.
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error("container_health_timeout");
  }

  async fetch(request: Request): Promise<Response> {
    this.starting ??= this.ensureRunning().finally(() => {
      this.starting = undefined;
    });
    await this.starting;
    const container = this.ctx.container!;
    await container.setInactivityTimeout(INACTIVITY_MS);
    const url = new URL(request.url);
    url.protocol = "http:";
    url.host = "container";
    return container.getTcpPort(8080).fetch(new Request(url, request));
  }

  private async readDefsManifest(): Promise<{ defs_version: string; clamav?: boolean } | null> {
    const obj = await this.env.SCANNER_DEFS.get("manifest.json");
    if (!obj) return null;
    try {
      const parsed = (await obj.json()) as { defs_version?: unknown; clamav?: unknown };
      if (typeof parsed?.defs_version === "string" && parsed.defs_version) {
        return { defs_version: parsed.defs_version, clamav: Boolean(parsed.clamav) };
      }
    } catch {
      // Ignore malformed manifest; caller falls back to baseline.
    }
    return null;
  }

  private async performSyncDefs(): Promise<string> {
    const healthRes = await this.fetch(new Request("http://container/health"));
    if (!healthRes.ok) throw new Error("scanner_health_failed");
    const health = (await healthRes.json()) as {
      defs_version?: string;
      clamav_ready?: boolean;
      clamd_running?: boolean;
    };
    const target = await this.readDefsManifest();
    if (!target) {
      return health.defs_version ?? "bootstrap-baseline";
    }
    const needReloadOnly =
      target.defs_version === health.defs_version && Boolean(target.clamav) && !health.clamd_running;
    if (target.defs_version === health.defs_version && (!target.clamav || health.clamd_running)) {
      return health.defs_version;
    }

    if (!needReloadOnly) {
      for (const name of DEFS_FILES) {
        if (name === "manifest.json") continue;
        const obj = await this.env.SCANNER_DEFS.get(name);
        if (!obj) continue;
        const putRes = await this.fetch(
          new Request(`http://container/defs/${name}`, {
            method: "PUT",
            headers: { "content-length": String(obj.size) },
            body: obj.body,
          }),
        );
        if (!putRes.ok) throw new Error(`defs_sync_failed_${name}`);
      }
    }

    const reloadRes = await this.fetch(new Request("http://container/defs/reload", { method: "POST" }));
    if (!reloadRes.ok) {
      const detail = await reloadRes.text().catch(() => "");
      console.error("defs_reload_failed", reloadRes.status, detail.slice(0, 1500));
      throw new Error("defs_reload_failed");
    }

    if (!needReloadOnly) {
      const manifestObj = await this.env.SCANNER_DEFS.get("manifest.json");
      if (manifestObj) {
        const putManifest = await this.fetch(
          new Request("http://container/defs/manifest.json", {
            method: "PUT",
            headers: { "content-length": String(manifestObj.size) },
            body: manifestObj.body,
          }),
        );
        if (!putManifest.ok) throw new Error("defs_sync_failed_manifest");
      }
    }
    return target.defs_version;
  }

  /** Serialize definition uploads and reload per container shard so concurrent jobs never interleave. */
  async syncDefs(): Promise<string> {
    while (this.syncing) {
      await this.syncing.catch(() => {});
    }
    const run = this.performSyncDefs();
    this.syncing = run;
    try {
      return await run;
    } finally {
      if (this.syncing === run) this.syncing = undefined;
    }
  }

  /** Enforce one active package scan per container shard using a unique token so duplicate deliveries cannot release another run's slot. */
  async tryAcquireScan(jobId: string, ttlMs = 30 * 60_000): Promise<string | null> {
    const now = Date.now();
    if (this.activeScan && this.activeScan.until > now) {
      return null;
    }
    const token = crypto.randomUUID();
    this.activeScan = { id: jobId, token, until: now + ttlMs };
    return token;
  }

  async releaseScan(jobId: string, token: string): Promise<void> {
    if (this.activeScan?.id === jobId && this.activeScan.token === token) {
      this.activeScan = null;
    }
  }
}

async function scanOnePackage(
  env: Env,
  stub: DurableObjectStub<ScannerContainer>,
  jobId: string,
  pkg: ClaimedScanPackage,
  idx: number,
): Promise<{ verdict: "clean" | "review" | "infected"; report: ScanReport }> {
  const scanId = `${jobId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48)}_${idx}`;
  const createRes = await stub.fetch("http://container/jobs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ job_id: scanId, sha256: pkg.sha256, file: pkg.file }),
  });
  if (!createRes.ok) throw new Error("container_job_create_failed");

  try {
    let offset = 0;
    while (offset < pkg.size) {
      const length = Math.min(CHUNK_BYTES, pkg.size - offset);
      const obj = await env.BUCKET.get(pkg.object, { range: { offset, length } });
      if (!obj || !obj.body) throw new Error("r2_object_missing");
      const putRes = await stub.fetch(`http://container/jobs/${scanId}/chunks/${offset}`, {
        method: "PUT",
        headers: { "content-length": String(length) },
        body: obj.body,
      });
      if (!putRes.ok) throw new Error("container_chunk_upload_failed");
      offset += length;
    }

    const scanRes = await stub.fetch(`http://container/jobs/${scanId}/scan`, { method: "POST" });
    if (!scanRes.ok) {
      const body = (await scanRes.json().catch(() => ({}))) as { error?: string; detail?: string };
      if (body.detail) {
        console.error("scan_server_detail", scanId, body.error, body.detail.slice(0, 1500));
      }
      throw new Error(body.error ? `scan_error_${body.error}` : "container_scan_failed");
    }
    const result = (await scanRes.json()) as ScanReport & { verdict: "clean" | "review" | "infected" };
    return {
      verdict: result.verdict,
      report: {
        engine: result.engine,
        defs_version: result.defs_version,
        duration_ms: result.duration_ms,
        files_scanned: result.files_scanned,
        squashfs_unpacked: result.squashfs_unpacked,
        findings: Array.isArray(result.findings) ? result.findings : [],
        scanned_at: result.scanned_at,
      },
    };
  } catch (err) {
    await stub.fetch(`http://container/jobs/${scanId}`, { method: "DELETE" }).catch(() => {});
    throw err;
  }
}

export default {
  async fetch(): Promise<Response> {
    return new Response("gizlet-scanner is queue-driven\n", {
      status: 200,
      headers: { "content-type": "text/plain; charset=utf-8" },
    });
  },

  async queue(batch: MessageBatch<ScanJobMessage>, env: Env): Promise<void> {
    for (const msg of batch.messages) {
      const body = msg.body;
      if (!body?.id) {
        msg.ack();
        continue;
      }
      const idx = [...body.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) + msg.attempts;
      const shard = idx % 2 === 0 ? "scanner-0" : "scanner-1";
      const stub = env.SCANNER.get(env.SCANNER.idFromName(shard));
      let claimed: ClaimedScanJob | null = null;
      let scanToken: string | null = null;
      try {
        scanToken = await stub.tryAcquireScan(body.id);
        if (!scanToken) {
          msg.retry({ delaySeconds: 30 });
          continue;
        }
        const defsVersion = await stub.syncDefs();
        claimed = await env.GIZLET.claimScanJob(body.id, `cf-container:${shard}`, defsVersion);
        if (!claimed) {
          msg.ack();
          continue;
        }
        const startedAt = Date.now();
        let worst: "clean" | "review" | "infected" = "clean";
        const allFindings: ScanFinding[] = [];
        let filesScanned = 0;
        let squashfsUnpacked = 0;
        let engine = "yara-x";
        const packageVerdicts: Array<{ sha256: string; verdict: "clean" | "review" | "infected"; report: ScanReport }> = [];

        for (let i = 0; i < claimed.packages.length; i++) {
          const pkg = claimed.packages[i]!;
          const out = await scanOnePackage(env, stub, claimed.id, pkg, i);
          packageVerdicts.push({ sha256: pkg.sha256, verdict: out.verdict, report: out.report });
          allFindings.push(...out.report.findings);
          filesScanned += out.report.files_scanned;
          squashfsUnpacked += out.report.squashfs_unpacked;
          engine = out.report.engine;
          if (out.verdict === "infected") {
            // Commit confirmed malware immediately so a subsequent corrupt artifact cannot discard it.
            // Never cache clean/review siblings scanned without ClamAV defs.
            const verdictsToCache =
              defsVersion === "bootstrap-baseline"
                ? packageVerdicts.filter((v) => v.verdict === "infected")
                : packageVerdicts;
            await env.GIZLET.completeScan({
              job_id: claimed.id,
              repo: claimed.repo,
              tag: claimed.tag,
              revision: claimed.revision,
              verdict: "infected",
              report: {
                engine,
                defs_version: defsVersion,
                duration_ms: Date.now() - startedAt,
                files_scanned: filesScanned,
                squashfs_unpacked: squashfsUnpacked,
                findings: allFindings.slice(0, 100),
                scanned_at: new Date().toISOString(),
              },
              package_verdicts: verdictsToCache,
            });
            msg.ack();
            claimed = null;
            break;
          }
          if (out.verdict === "review" && worst === "clean") worst = "review";
        }
        if (!claimed) continue;

        // If full ClamAV defs are not synced yet, keep all non-infected results out of the cache
        // and retry once synced (confirmed infected verdicts above already exited immediately).
        if (defsVersion === "bootstrap-baseline") {
          await env.GIZLET.markScanJobRetry(claimed.id, "defs_not_synced", true);
          msg.retry({ delaySeconds: 300 });
          continue;
        }

        await env.GIZLET.completeScan({
          job_id: claimed.id,
          repo: claimed.repo,
          tag: claimed.tag,
          revision: claimed.revision,
          verdict: worst,
          report: {
            engine,
            defs_version: defsVersion,
            duration_ms: Date.now() - startedAt,
            files_scanned: filesScanned,
            squashfs_unpacked: squashfsUnpacked,
            findings: allFindings.slice(0, 100),
            scanned_at: new Date().toISOString(),
          },
          package_verdicts: packageVerdicts,
        });
        msg.ack();
      } catch (err) {
        const code = err instanceof Error ? err.message.slice(0, 80) : "scan_failed";
        console.error("scan_attempt_failed", {
          job_id: body.id,
          shard,
          attempt: msg.attempts,
          claimed: Boolean(claimed),
          code,
        });
        const nonRetryable = /^scan_error_(?:sha256_mismatch|path_traversal|path_escape|forbidden_entry_type|too_many_entries|unpacked_limit_exceeded|unsquashfs_ambiguous_listing|unsquashfs_unsafe_path|squashfs_nesting_limit_exceeded)/.test(code);
        if (claimed) {
          await env.GIZLET.markScanJobRetry(claimed.id, code, !nonRetryable).catch(() => {});
        }
        if (nonRetryable) msg.ack();
        else msg.retry({ delaySeconds: Math.min(60 * msg.attempts, 600) });
      } finally {
        if (scanToken) {
          await stub.releaseScan(body.id, scanToken).catch(() => {});
        }
      }
    }
  },
};
