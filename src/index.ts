import { recordHttpRequest } from "./analytics.ts";
import { api } from "./api";
import { blogFrame, isBlogFrame } from "./blog-frame";
import { RESOLVED_IP_HEADER } from "./client-ip.ts";
import { cleanup, scheduledFame } from "./maintenance";
import { dl } from "./dl";
import type { Env, MirrorJob } from "./env";
import { sweepHosted } from "./hosted";
import { authorCheck } from "./fame-authors";
import { mirrorRelease, requeueStuck } from "./mirror";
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
  if (url.pathname === "/api/v1" || url.pathname.startsWith("/api/v1/")) return api.fetch(request, env, ctx);
  if (url.pathname.startsWith("/assets/")) {
    url.pathname = url.pathname.slice("/assets".length);
    return dl.fetch(new Request(url, request), env, ctx);
  }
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
    // Never allow callers to spoof our internal resolved-IP header.
    let incoming = request;
    if (request.headers.has(RESOLVED_IP_HEADER)) {
      const headers = new Headers(request.headers);
      headers.delete(RESOLVED_IP_HEADER);
      incoming = new Request(request, { headers });
    }
    const response = await routeRequest(incoming, env, ctx);
    recordHttpRequest(request, response, env, ctx, startedAt);
    return response;
  },

  async queue(batch, env) {
    for (const msg of batch.messages) {
      try {
        await mirrorRelease(env, msg.body, msg.attempts);
        msg.ack();
      } catch (e) {
        console.error("mirror failed", msg.body, e);
        msg.retry({ delaySeconds: Math.min(30 * msg.attempts, 300) });
      }
    }
  },

  async scheduled(event, env, ctx) {
    ctx.waitUntil(requeueStuck(env));
    ctx.waitUntil(sweepHosted(env).catch((e: unknown) => console.error("hosted sweep failed", e)));
    ctx.waitUntil(retryDeletedFiles(env));
    if (event.cron === REFRESH_CRON) {
      ctx.waitUntil(refreshStale(env));
    } else {
      ctx.waitUntil(cleanup(env));
      ctx.waitUntil(scheduledFame(env, authorCheck).catch((e: unknown) => console.error("fame maintenance failed", e)));
    }
  },
} satisfies ExportedHandler<Env & { ASSETS: Fetcher }, MirrorJob>;
