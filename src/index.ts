import { WorkerEntrypoint } from "cloudflare:workers";
import { recordHttpRequest } from "./analytics.ts";
import { api } from "./api";
import { blogFrame, isBlogFrame } from "./blog-frame";
import { resolveClient, RESOLVED_IP_HEADER } from "./client-ip.ts";
import { cleanup, flushDownloadsAndRankings, scheduledFame } from "./maintenance";
import { dl } from "./dl";
import type { Env, MirrorJob } from "./env";
import { sweepHosted } from "./hosted";
import { authorCheck } from "./fame-authors";
import { mirrorRelease, reportInfected, requeueStuck, settle } from "./mirror";
import { withPgScope } from "./pg.ts";
import { dispatchQuality, refillQuality, runQuality } from "./quality-jobs.ts";
import { claimScanJob, completeScan, markScanJobRetry, requeueStuckScans, type ScanCompletion } from "./scan-jobs.ts";
import { isPlayFile, playFile } from "./play";
import { sdkAsset } from "./sdk";
import { refreshStale, retryDeletedFiles } from "./registry";
import { site } from "./site";
import { siteVersion } from "./version";

/** Must match the second cron in wrangler.jsonc. */
const REFRESH_CRON = "17 */6 * * *";

/** A deploy's own scripts and stylesheet: /static/v-<version>/... (src/version.ts). */
const VERSIONED = /^\/static\/v-([a-z0-9]+)(\/.+)$/;
function staticAsset(path: string) {
  if (path === "/peetty/cdn/chat/panel.js") return "/static/app/peetty-panel.js";
  if (path.startsWith("/peetty/")) return `/static/vendor/peetty-0.4.0/${path.slice("/peetty/".length)}`;
  return `/static${path}`;
}

async function routeRequest(
  request: Request,
  env: Env & { ASSETS: Fetcher },
  ctx: ExecutionContext,
): Promise<Response> {
  const url = new URL(request.url);
  if (url.hostname === "www.gizlet.io") return Response.redirect(`${env.SITE_ORIGIN}${url.pathname}${url.search}`, 301);
  // Web packages' files for the player's game frame, sandboxed (src/play.ts).
  if (isPlayFile(url.pathname)) return playFile(request, env);
  // Blog posts' own HTML and scripts, for the sandboxed frames that show them (src/blog-frame.ts).
  if (isBlogFrame(url.pathname)) return blogFrame(request, env);
  // The input module games and the player load, from any origin (src/sdk.ts).
  if (url.pathname.startsWith("/sdk/")) return sdkAsset(request, env);
  if (url.pathname.startsWith("/assets/")) {
    url.pathname = url.pathname.slice("/assets".length);
    return dl.fetch(new Request(url, request), env, ctx);
  }
  // The mirror rewrites ordinary download links itself. Only public Store images get
  // a direct CDN URL in API responses and pages. Never mutate the shared bindings.
  if (env.STORE_ART_CDNS && request.headers.has("x-forwarded-host")) {
    const client = resolveClient(request, env);
    const cdn = client.viaMirror && env.STORE_ART_CDNS[client.site];
    // Both ends must agree. The incoming header cannot supply an arbitrary asset host.
    if (cdn && request.headers.get("x-gizlet-store-art-cdn") === cdn) {
      env = { ...env, STORE_ART_ORIGIN: `https://${cdn}/assets` };
    }
  }
  if (url.pathname === "/api/v1" || url.pathname.startsWith("/api/v1/")) return api.fetch(request, env, ctx);
  // Browsers and crawlers ask for /favicon.ico whatever the page links.
  if (url.pathname === "/favicon.ico") url.pathname = "/static/favicon.ico";
  // The service worker (public/static/app/sw.js) at the root, so it can serve every page; checked
  // on every visit, so a deploy replaces it at once.
  if (url.pathname === "/sw.js") {
    url.pathname = "/static/app/sw.js";
    const res = await env.ASSETS.fetch(new Request(url, request));
    const out = new Response(res.body, res);
    out.headers.set("cache-control", "no-cache");
    return out;
  }
  const versioned = VERSIONED.exec(url.pathname);
  if (versioned) {
    // Cached for good when it names this deploy. Another deploy's path (a page from before a
    // deploy, or one that raced it) gets this deploy's file, which nobody may keep under that
    // name; the service worker keeps only its own deploy's (public/static/app/sw.js).
    const current = siteVersion(env);
    url.pathname = staticAsset(versioned[2]!);
    const res = await env.ASSETS.fetch(new Request(url, request));
    const out = new Response(res.body, res);
    out.headers.set("cache-control", current === "dev" ? "no-cache" : versioned[1] === current ? "public, max-age=31536000, immutable" : "no-store");
    return out;
  }
  if (url.pathname.startsWith("/static/")) {
    url.pathname = staticAsset(url.pathname.slice("/static".length));
    const res = await env.ASSETS.fetch(new Request(url, request));
    const out = new Response(res.body, res);
    // Fonts never change under one name. Anything else here by its plain path (pictures; and the
    // scripts and stylesheet, which pages load from their deploy's path above) is revalidated.
    out.headers.set("cache-control", url.pathname.startsWith("/static/fonts/") ? "public, max-age=31536000, immutable" : "no-cache");
    return out;
  }
  return site.fetch(request, env, ctx);
}

export default {
  async fetch(request, env, ctx) {
    const startedAt = Date.now();
    // During planned read-only maintenance windows, block mutating methods immediately.
    if (env.READ_ONLY_MAINTENANCE === "1" && request.method !== "GET" && request.method !== "HEAD" && request.method !== "OPTIONS") {
      return new Response(
        JSON.stringify({ error: { code: "maintenance", message: "Gizlet is briefly in read-only maintenance; please retry shortly." } }),
        { status: 503, headers: { "content-type": "application/json; charset=utf-8", "retry-after": "60", "cache-control": "no-store" } },
      );
    }
    // Never allow callers to spoof our internal resolved-IP header.
    let incoming = request;
    if (request.headers.has(RESOLVED_IP_HEADER)) {
      const headers = new Headers(request.headers);
      headers.delete(RESOLVED_IP_HEADER);
      incoming = new Request(request, { headers });
    }
    const response = await withPgScope(env, ctx, (trackedCtx) => routeRequest(incoming, env, trackedCtx));
    recordHttpRequest(request, response, env, ctx, startedAt);
    return response;
  },

  async queue(batch, env) {
    if (env.READ_ONLY_MAINTENANCE === "1") {
      for (const msg of batch.messages) msg.retry({ delaySeconds: 60 });
      return;
    }
    await withPgScope(env, undefined, async () => {
      for (const msg of batch.messages) {
        try {
          if ("id" in msg.body) {
            const delay = await runQuality(env, msg.body.id);
            if (delay !== null) {
              msg.retry({ delaySeconds: delay });
              continue;
            }
            await refillQuality(env).catch(() => console.error("quality refill deferred"));
          } else {
            await mirrorRelease(env, msg.body, msg.attempts);
            // A failed dispatch leaves durable work for the scheduled outbox drain.
            await dispatchQuality(env, msg.body).catch(() => console.error("quality dispatch deferred"));
          }
          msg.ack();
        } catch (e) {
          if ("id" in msg.body) console.error("quality worker failed", msg.body.id);
          else console.error("mirror failed", msg.body, e);
          msg.retry({ delaySeconds: Math.min(30 * msg.attempts, 300) });
        }
      }
    });
  },

  async scheduled(event, env, ctx) {
    if (env.READ_ONLY_MAINTENANCE === "1") return;
    await withPgScope(env, ctx, async (trackedCtx) => {
      trackedCtx.waitUntil(requeueStuck(env));
      trackedCtx.waitUntil(requeueStuckScans(env, { settle }).catch((e: unknown) => console.error("scan requeue failed", e)));
      trackedCtx.waitUntil(dispatchQuality(env));
      trackedCtx.waitUntil(sweepHosted(env).catch((e: unknown) => console.error("hosted sweep failed", e)));
      trackedCtx.waitUntil(retryDeletedFiles(env));
      trackedCtx.waitUntil(flushDownloadsAndRankings(env, event.cron === REFRESH_CRON).catch((e: unknown) => console.error("rankings/downloads maintenance failed", e)));
      if (event.cron === REFRESH_CRON) {
        trackedCtx.waitUntil(refreshStale(env));
      } else {
        trackedCtx.waitUntil(cleanup(env));
        trackedCtx.waitUntil(scheduledFame(env, authorCheck).catch((e: unknown) => console.error("fame maintenance failed", e)));
      }
    });
  },
} satisfies ExportedHandler<Env & { ASSETS: Fetcher }, MirrorJob | { id: string }>;

/** Internal Service Binding RPC entrypoint used only by the companion `gizlet-scanner` Worker. */
export class ScanCallback extends WorkerEntrypoint<Env> {
  private assertWritable() {
    if (this.env.READ_ONLY_MAINTENANCE === "1") {
      throw new Error("maintenance_mode");
    }
  }

  async claimScanJob(id: string, workerId: string, defsVersion: string | null) {
    this.assertWritable();
    return withPgScope(this.env, this.ctx, () => claimScanJob(this.env, id, workerId, defsVersion, { reportInfected, settle }));
  }

  async markScanJobRetry(id: string, error: string, retryable: boolean) {
    this.assertWritable();
    return withPgScope(this.env, this.ctx, () => markScanJobRetry(this.env, id, error, retryable, { settle }));
  }

  async completeScan(input: ScanCompletion) {
    this.assertWritable();
    return withPgScope(this.env, this.ctx, () => completeScan(this.env, input, { reportInfected, settle }));
  }
}
