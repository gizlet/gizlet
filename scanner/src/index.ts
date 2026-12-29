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

interface ScanJobResult {
  verdict: "clean" | "review" | "infected";
  engine: string;
  durationMs: number;
  filesScanned: number;
  squashfsUnpacked: number;
  findings: ScanFinding[];
  packageVerdicts: Array<{ sha256: string; verdict: "clean" | "review" | "infected"; report: ScanReport }>;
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

/** Must match `containers[0].max_instances` and `queues.consumers[0].max_concurrency` in scanner/wrangler.jsonc. */
const SHARD_COUNT = 4;
const CHUNK_BYTES = 32 * 1024 * 1024;
const INACTIVITY_MS = 5 * 60_000;
const DEFS_CHECK_TTL_MS = 5 * 60_000;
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
  private ready = false;
  private syncedDefs: { version: string; checkedAt: number } | null = null;
  private activeScan: { id: string; token: string; until: number } | null = null;

  private async ensureRunning(): Promise<void> {
    const container = this.ctx.container;
    if (!container) throw new Error("container_binding_missing");
    if (container.running && this.ready) return;
    this.ready = false;
    this.syncedDefs = null;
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
        if (res.ok) {
          await res.body?.cancel().catch(() => {});
          this.ready = true;
          return;
        }
        await res.body?.cancel().catch(() => {});
      } catch {
        // Container server is still starting.
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    throw new Error("container_health_timeout");
  }

  private async ensureReady(): Promise<Container> {
    const container = this.ctx.container;
    if (!container) throw new Error("container_binding_missing");
    if (!container.running || !this.ready) {
      this.starting ??= this.ensureRunning().finally(() => {
        this.starting = undefined;
      });
      await this.starting;
    }
    return container;
  }

  private async containerFetch(request: Request): Promise<Response> {
    const container = await this.ensureReady();
    const url = new URL(request.url);
    url.protocol = "http:";
    url.host = "container";
    try {
      return await container.getTcpPort(8080).fetch(new Request(url, request));
    } catch (err) {
      this.ready = false;
      this.syncedDefs = null;
      throw err;
    }
  }

  async fetch(request: Request): Promise<Response> {
    return this.containerFetch(request);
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
    const healthRes = await this.containerFetch(new Request("http://container/health"));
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
        const putRes = await this.containerFetch(
          new Request(`http://container/defs/${name}`, {
            method: "PUT",
            headers: { "content-length": String(obj.size) },
            body: obj.body,
          }),
        );
        if (!putRes.ok) throw new Error(`defs_sync_failed_${name}`);
      }
    }

    const reloadRes = await this.containerFetch(new Request("http://container/defs/reload", { method: "POST" }));
    if (!reloadRes.ok) {
      const detail = await reloadRes.text().catch(() => "");
      console.error("defs_reload_failed", reloadRes.status, detail.slice(0, 1500));
      throw new Error("defs_reload_failed");
    }

    if (!needReloadOnly) {
      const manifestObj = await this.env.SCANNER_DEFS.get("manifest.json");
      if (manifestObj) {
        const putManifest = await this.containerFetch(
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

  private cachedDefsVersion(): string | null {
    if (!this.ctx.container?.running) {
      this.ready = false;
      this.syncedDefs = null;
      return null;
    }
    if (
      this.ready &&
      this.syncedDefs &&
      this.syncedDefs.version !== "bootstrap-baseline" &&
      Date.now() - this.syncedDefs.checkedAt < DEFS_CHECK_TTL_MS
    ) {
      return this.syncedDefs.version;
    }
    return null;
  }

  /** Serialize definition uploads and reload per container shard so concurrent jobs never interleave. */
  async syncDefs(): Promise<string> {
    const fresh = this.cachedDefsVersion();
    if (fresh) return fresh;
    while (this.syncing) {
      await this.syncing.catch(() => {});
    }
    const rechecked = this.cachedDefsVersion();
    if (rechecked) return rechecked;
    const run = this.performSyncDefs().then((version) => {
      if (version !== "bootstrap-baseline") {
        this.syncedDefs = { version, checkedAt: Date.now() };
      } else {
        this.syncedDefs = null;
      }
      return version;
    });
    this.syncing = run;
    try {
      return await run;
    } finally {
      if (this.syncing === run) this.syncing = undefined;
    }
  }

  private releaseScanLocal(jobId: string, token: string): void {
    if (this.activeScan?.id === jobId && this.activeScan.token === token) {
      this.activeScan = null;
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

  /** Acquire this shard and ensure definitions are synced in one DO RPC round-trip. */
  async tryAcquireAndSync(jobId: string, ttlMs = 30 * 60_000): Promise<{ token: string; defsVersion: string } | null> {
    const token = await this.tryAcquireScan(jobId, ttlMs);
    if (!token) return null;
    try {
      const defsVersion = await this.syncDefs();
      return { token, defsVersion };
    } catch (err) {
      this.releaseScanLocal(jobId, token);
      throw err;
    }
  }

  async releaseScan(jobId: string, token: string): Promise<void> {
    this.releaseScanLocal(jobId, token);
  }

  private async parseScanResponse(
    scanRes: Response,
    scanId: string,
  ): Promise<{ verdict: "clean" | "review" | "infected"; report: ScanReport }> {
    if (!scanRes.ok) {
      const body = (await scanRes.json().catch(() => ({}))) as { error?: string; detail?: string };
      if (body.detail) {
        console.error("scan_server_detail", scanId, body.error, body.detail.slice(0, 1500));
      }
      if (body.error === "clamd_unavailable" || body.error === "clamav_db_missing") {
        this.syncedDefs = null;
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
  }

  private async scanOnePackageLocal(
    jobId: string,
    pkg: ClaimedScanPackage,
    idx: number,
  ): Promise<{ verdict: "clean" | "review" | "infected"; report: ScanReport }> {
    const scanId = `${jobId.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48)}_${idx}`;
    await this.ensureReady();

    // Fast path for single-chunk packages (<= 32 MiB): stream R2 directly into POST /scan-direct
    // so the container completes the scan in 1 HTTP hop instead of 3.
    if (pkg.size <= CHUNK_BYTES) {
      const obj = await this.env.BUCKET.get(pkg.object);
      if (!obj || !obj.body) throw new Error("r2_object_missing");
      if (obj.size <= CHUNK_BYTES) {
        const directRes = await this.containerFetch(
          new Request("http://container/scan-direct", {
            method: "POST",
            headers: {
              "content-length": String(obj.size),
              "x-scan-job-id": scanId,
              "x-scan-sha256": pkg.sha256,
              "x-scan-file": encodeURIComponent(pkg.file),
            },
            body: obj.body,
          }),
        );
        if (directRes.status === 404) {
          const errBody = (await directRes.json().catch(() => ({}))) as { error?: string };
          if (errBody.error !== "not_found") {
            throw new Error(errBody.error ? `scan_error_${errBody.error}` : "container_scan_failed");
          }
          // Older container still warming out during rolling deploy: fall through to chunked path.
        } else {
          return this.parseScanResponse(directRes, scanId);
        }
      } else {
        await obj.body.cancel().catch(() => {});
      }
    }

    const createRes = await this.containerFetch(
      new Request("http://container/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ job_id: scanId, sha256: pkg.sha256, file: pkg.file }),
      }),
    );
    if (!createRes.ok) throw new Error("container_job_create_failed");

    try {
      let offset = 0;
      while (offset < pkg.size) {
        const length = Math.min(CHUNK_BYTES, pkg.size - offset);
        const obj = await this.env.BUCKET.get(pkg.object, { range: { offset, length } });
        if (!obj || !obj.body) throw new Error("r2_object_missing");
        const putRes = await this.containerFetch(
          new Request(`http://container/jobs/${scanId}/chunks/${offset}`, {
            method: "PUT",
            headers: { "content-length": String(length) },
            body: obj.body,
          }),
        );
        if (!putRes.ok) throw new Error("container_chunk_upload_failed");
        offset += length;
      }

      const scanRes = await this.containerFetch(new Request(`http://container/jobs/${scanId}/scan`, { method: "POST" }));
      return await this.parseScanResponse(scanRes, scanId);
    } catch (err) {
      await this.containerFetch(new Request(`http://container/jobs/${scanId}`, { method: "DELETE" })).catch(() => {});
      throw err;
    }
  }

  /**
   * Scan every package of a claimed job directly from the container-hosting DO and release
   * the shard lock before returning so DB settlement never holds the container slot busy.
   */
  async scanJob(jobId: string, token: string, packages: ClaimedScanPackage[]): Promise<ScanJobResult> {
    if (this.activeScan?.id !== jobId || this.activeScan.token !== token) {
      throw new Error("scan_lock_lost");
    }
    const startedAt = Date.now();
    let worst: "clean" | "review" | "infected" = "clean";
    const allFindings: ScanFinding[] = [];
    let filesScanned = 0;
    let squashfsUnpacked = 0;
    let engine = "yara-x";
    const packageVerdicts: Array<{ sha256: string; verdict: "clean" | "review" | "infected"; report: ScanReport }> = [];
    try {
      for (let i = 0; i < packages.length; i++) {
        const pkg = packages[i]!;
        const out = await this.scanOnePackageLocal(jobId, pkg, i);
        packageVerdicts.push({ sha256: pkg.sha256, verdict: out.verdict, report: out.report });
        allFindings.push(...out.report.findings);
        filesScanned += out.report.files_scanned;
        squashfsUnpacked += out.report.squashfs_unpacked;
        engine = out.report.engine;
        if (out.verdict === "infected") {
          worst = "infected";
          break;
        }
        if (out.verdict === "review" && worst === "clean") worst = "review";
      }
      return {
        verdict: worst,
        engine,
        durationMs: Date.now() - startedAt,
        filesScanned,
        squashfsUnpacked,
        findings: allFindings.slice(0, 100),
        packageVerdicts,
      };
    } finally {
      this.releaseScanLocal(jobId, token);
    }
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
      // Prefer scanner-0 first on attempt 1 so low-volume traffic reuses a single warm container
      // instead of cold-booting all 4 shards; rotate on retries to avoid a degraded shard.
      const start = msg.attempts > 1 ? (msg.attempts - 1) % SHARD_COUNT : 0;
      let shard = `scanner-${start}`;
      let stub: DurableObjectStub<ScannerContainer> | null = null;
      let claimed: ClaimedScanJob | null = null;
      let scanToken: string | null = null;
      let defsVersion = "bootstrap-baseline";
      try {
        let acquireError: unknown = null;
        for (let offset = 0; offset < SHARD_COUNT; offset++) {
          const candidate = `scanner-${(start + offset) % SHARD_COUNT}`;
          const candidateStub = env.SCANNER.get(env.SCANNER.idFromName(candidate));
          try {
            const acquired = await candidateStub.tryAcquireAndSync(body.id);
            if (acquired) {
              shard = candidate;
              stub = candidateStub;
              scanToken = acquired.token;
              defsVersion = acquired.defsVersion;
              break;
            }
          } catch (err) {
            acquireError = err;
            console.error("scanner_shard_unavailable", {
              job_id: body.id,
              shard: candidate,
              code: err instanceof Error ? err.message.slice(0, 80) : "acquire_failed",
            });
          }
        }
        if (!scanToken || !stub) {
          if (acquireError) throw acquireError;
          msg.retry({ delaySeconds: 15 });
          continue;
        }
        claimed = await env.GIZLET.claimScanJob(body.id, `cf-container:${shard}`, defsVersion);
        if (!claimed) {
          msg.ack();
          continue;
        }

        const scanned = await stub.scanJob(claimed.id, scanToken, claimed.packages);
        // scanJob released the shard lock before returning, so completeScan never holds the container busy.
        scanToken = null;

        if (scanned.verdict === "infected") {
          // Commit confirmed malware immediately so a subsequent corrupt artifact cannot discard it.
          // Never cache clean/review siblings scanned without ClamAV defs.
          const verdictsToCache =
            defsVersion === "bootstrap-baseline"
              ? scanned.packageVerdicts.filter((v) => v.verdict === "infected")
              : scanned.packageVerdicts;
          await env.GIZLET.completeScan({
            job_id: claimed.id,
            repo: claimed.repo,
            tag: claimed.tag,
            revision: claimed.revision,
            verdict: "infected",
            report: {
              engine: scanned.engine,
              defs_version: defsVersion,
              duration_ms: scanned.durationMs,
              files_scanned: scanned.filesScanned,
              squashfs_unpacked: scanned.squashfsUnpacked,
              findings: scanned.findings,
              scanned_at: new Date().toISOString(),
            },
            package_verdicts: verdictsToCache,
          });
          msg.ack();
          continue;
        }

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
          verdict: scanned.verdict,
          report: {
            engine: scanned.engine,
            defs_version: defsVersion,
            duration_ms: scanned.durationMs,
            files_scanned: scanned.filesScanned,
            squashfs_unpacked: scanned.squashfsUnpacked,
            findings: scanned.findings,
            scanned_at: new Date().toISOString(),
          },
          package_verdicts: scanned.packageVerdicts,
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
        const nonRetryable = /^scan_error_(?:sha256_mismatch|path_traversal|path_escape|forbidden_entry_type|too_many_entries|unpacked_limit_exceeded|unsquashfs_ambiguous_listing|unsquashfs_unsafe_path|squashfs_nesting_limit_exceeded|clamav_size_limit_exceeded|clamav_limit_(?:max_files|max_file_size|max_scan_size|max_recursion))/.test(code);
        if (claimed) {
          await env.GIZLET.markScanJobRetry(claimed.id, code, !nonRetryable).catch(() => {});
        }
        if (nonRetryable) msg.ack();
        else msg.retry({ delaySeconds: Math.min(60 * msg.attempts, 600) });
      } finally {
        if (scanToken && stub) {
          await stub.releaseScan(body.id, scanToken).catch(() => {});
        }
      }
    }
  },
};
