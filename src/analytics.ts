/**
 * Non-blocking HTTP request analytics for Cloudflare Workers Analytics Engine (`gizlet_http_v1`).
 *
 * Classifies routes, User-Agents (including Gizlet OS handheld models and external AI agents),
 * auth state, and geographic region (from `request.cf` on direct hits or R2 GeoIP on mirrored
 * hits), writing one data point inside `ctx.waitUntil()` with zero added response latency.
 */
import { resolveClient } from "./client-ip.ts";
import type { Env } from "./env.ts";
import { deviceIdOf } from "./fame.ts";
import { resolveGeo } from "./geoip.ts";

export type AgentCategory =
  | "gizlet_os"
  | "gizlet_macos"
  | "gizlet_windows"
  | "gizlet_script"
  | "browser"
  | "ai_agent"
  | "search_bot"
  | "cli"
  | "probe"
  | "other";

export interface AgentInfo {
  category: AgentCategory;
  name: string;
  version: string;
  model: string;
}

export interface RouteInfo {
  group: string;
  target: string;
}

export type AuthState = "anon" | "cookie" | "bearer" | "api_key";

const STATIC_PREFIXES = ["/static/", "/sdk/", "/blog-frame/"];
const STATIC_EXACT = new Set(["/favicon.ico", "/sw.js"]);
const PLAY_FILE_RE = /^\/play\/(?:github\.com|gizlet\.io)\/[^/]+\/[^/]+\/[A-Za-z0-9._+-]{1,100}\/.+/;
const ASSET_NOISE_RE = /^\/assets\/(?:avatars\/|developers\/|blog\/images\/|(?:github\.com|gizlet\.io)\/[^/]+\/[^/]+\/[^/]+\/(?:~device|~web)\/)/;
const DATA_PREFIX_RE = /^\/_data\/[A-Za-z-]{2,8}(\/.*)?$/;
const GZL_ASSET_RE = /^\/assets\/((?:github\.com|gizlet\.io)\/[^/]+\/[^/]+)\/[^/]+\/[^/]+\.gzl$/;
const ART_ASSET_RE = /^\/assets\/((?:github\.com|gizlet\.io)\/[^/]+\/[^/]+)\/[^/]+\/.+/;
const OS_ASSET_RE = /^\/assets\/releases\/([^/]+)\/(.+)$/;
const MACOS_RELEASE_RE = /^\/assets\/macos\/releases\/([^/]+)\/(.+)$/;
const WINDOWS_RELEASE_RE = /^\/assets\/windows\/releases\/([^/]+)\/(.+)$/;
const API_GIZLET_RE = /^\/api\/v1\/gizlets\/((?:github\.com|gizlet\.io)\/[^/]+\/[^/]+)(?:\/(.*))?$/;
const WEB_PLAY_RE = /^\/play\/((?:github\.com|gizlet\.io)\/[^/]+\/[^/]+)\/?$/;
const WEB_BLOG_RE = /^\/blog(?:\/([^/]+))?\/?$/;
const WEB_INSTALL_RE = /^\/install(?:\/([^/]+))?\/?$/;
const WEB_GIZLET_RE = /^\/((?:github\.com|gizlet\.io)\/[^/]+\/[^/]+)\/?$/;
const HOSTED_SHORT_RE = /^\/([a-z0-9][a-z0-9-]{0,38}\/[a-z0-9][a-z0-9._-]{0,99})\/?$/;

const KNOWN_AUTH_ACTIONS = new Set([
  "sign-in/email",
  "sign-up/email",
  "sign-in/social",
  "sign-out",
  "get-session",
  "verify-email",
  "send-verification-email",
  "forget-password",
  "request-password-reset",
  "reset-password",
  "change-email",
  "change-password",
  "device/code",
  "device/token",
  "device/approve",
  "device/deny",
  "link-social",
  "unlink-account",
  "list-accounts",
  "delete-user",
  "ok",
  "error",
]);
const KNOWN_OAUTH_PROVIDERS = new Set(["github", "twitter", "discord"]);
const KNOWN_WEB_ROOTS = new Set(["account", "controllers", "device", "developers", "dmca", "fame", "login"]);

function normalizeAuthTarget(subpath: string): string {
  const clean = subpath.replace(/^\/+|\/+$/g, "");
  if (!clean) return "";
  if (clean === "reset-password" || clean.startsWith("reset-password/")) return "reset-password";
  if (clean.startsWith("callback/")) {
    const provider = clean.slice("callback/".length).split("/")[0]?.toLowerCase() ?? "";
    return KNOWN_OAUTH_PROVIDERS.has(provider) ? `callback/${provider}` : "callback";
  }
  if (KNOWN_AUTH_ACTIONS.has(clean)) return clean;
  return "other";
}

function normalizeAccountTarget(pathname: string): string {
  const rest = pathname.slice("/api/v1/me".length).replace(/^\/+|\/+$/g, "");
  if (!rest) return "me";
  const first = rest.split("/")[0]!;
  if (["devices", "api-keys", "deletion", "input", "handle", "gizlets", "wants", "github", "openrouter", "likes", "bookmarks", "comments", "helpful", "socials"].includes(first)) {
    return `me/${first}`;
  }
  return "me/other";
}

const RESERVED_TOP = new Set([
  "api", "assets", "auth", "blog", "blog-frame", "controllers", "create", "device", "dmca",
  "explore", "github.com", "gizlet.io", "install", "login", "logout", "account", "play",
  "publish", "register", "reset-password", "sdk", "settings", "signin", "signup", "static",
  "u", "developers", "fame", "l", "verify-email",
]);

/** Return null when the request is static/sub-resource noise that should not be recorded. */
export function classifyRoute(pathname: string, method: string, searchParams?: URLSearchParams): RouteInfo | null {
  if (method === "OPTIONS") return null;
  if (STATIC_EXACT.has(pathname)) return null;
  for (const prefix of STATIC_PREFIXES) {
    if (pathname.startsWith(prefix)) return null;
  }
  if (PLAY_FILE_RE.test(pathname)) return null;
  if (ASSET_NOISE_RE.test(pathname)) return null;

  // API routes
  if (pathname === "/api/v1" || pathname.startsWith("/api/v1/")) {
    if (pathname === "/api/v1/os/releases/latest") {
      return { group: "api.os_latest", target: searchParams?.get("channel") || "stable" };
    }
    if (pathname === "/api/v1/updates") return { group: "api.updates", target: "" };
    if (pathname === "/api/v1/featured") return { group: "api.featured", target: "" };
    if (pathname === "/api/v1/gizlets") return { group: "api.gizlets", target: "" };
    const gm = API_GIZLET_RE.exec(pathname);
    if (gm) {
      const repo = gm[1]!;
      const tail = gm[2] ?? "";
      if (tail === "install") return { group: "api.gizlet_install", target: repo };
      if (
        tail === "manage" ||
        tail === "stable" ||
        tail === "github" ||
        tail === "builds" ||
        tail.startsWith("builds/") ||
        tail.startsWith("blobs/")
      ) {
        return { group: "api.publish", target: repo };
      }
      return { group: "api.gizlet_detail", target: repo };
    }
    if (pathname === "/api/v1/publish" || pathname === "/api/v1/hosted" || pathname.startsWith("/api/v1/hosted/")) {
      return { group: "api.publish", target: "" };
    }
    if (pathname.startsWith("/api/v1/auth/")) {
      return { group: "api.auth", target: normalizeAuthTarget(pathname.slice("/api/v1/auth/".length)) };
    }
    if (pathname === "/api/v1/me/cloud" || pathname.startsWith("/api/v1/me/cloud/")) {
      return { group: "api.cloud", target: "" };
    }
    if (
      pathname.startsWith("/api/v1/lan") ||
      pathname.startsWith("/api/v1/gateways") ||
      pathname.startsWith("/api/v1/me/gateways") ||
      /^\/api\/v1\/me\/devices\/[^/]+\/lan-ticket$/.test(pathname)
    ) {
      return { group: "api.lan", target: "" };
    }
    if (pathname === "/api/v1/me" || pathname.startsWith("/api/v1/me/")) {
      return { group: "api.account", target: normalizeAccountTarget(pathname) };
    }
    if (
      pathname === "/api/v1/models" ||
      pathname === "/api/v1/chat/completions" ||
      pathname.startsWith("/api/v1/audio/")
    ) {
      return { group: "api.ai", target: pathname.slice("/api/v1/".length) };
    }
    if (pathname === "/api/v1/handhelds" || pathname.startsWith("/api/v1/handhelds/")) {
      return { group: "api.handhelds", target: "" };
    }
    if (pathname === "/api/v1/resolve" || pathname.startsWith("/api/v1/links/")) {
      return { group: "api.links", target: "" };
    }
    if (
      pathname.startsWith("/api/v1/fame") ||
      pathname.startsWith("/api/v1/social/") ||
      pathname.startsWith("/api/v1/developers/") ||
      pathname.startsWith("/api/v1/blog")
    ) {
      return { group: "api.social", target: pathname.slice("/api/v1/".length).slice(0, 80) };
    }
    return { group: "api.other", target: "" };
  }

  // Asset / Download routes
  if (pathname.startsWith("/assets/")) {
    const gzl = GZL_ASSET_RE.exec(pathname);
    if (gzl) return { group: "dl.gzl", target: gzl[1]! };
    if (ART_ASSET_RE.test(pathname)) return null; // store icons/screenshots
    const os = OS_ASSET_RE.exec(pathname);
    if (os) return { group: "dl.os", target: `${os[1]}/${os[2]}` };
    if (pathname === "/assets/macos/latest.json") return { group: "dl.macos_meta", target: "latest.json" };
    const mac = MACOS_RELEASE_RE.exec(pathname);
    if (mac) return { group: "dl.macos", target: `${mac[1]}/${mac[2]}` };
    if (pathname === "/assets/macos/download" || pathname.startsWith("/assets/macos/download/")) {
      return { group: "dl.macos", target: pathname.slice("/assets/macos/".length) };
    }
    if (pathname === "/assets/windows/update.json") return { group: "dl.windows_meta", target: "update.json" };
    const win = WINDOWS_RELEASE_RE.exec(pathname);
    if (win) return { group: "dl.windows", target: `${win[1]}/${win[2]}` };
    if (pathname.startsWith("/assets/windows/latest/")) {
      return { group: "dl.windows", target: pathname.slice("/assets/windows/".length) };
    }
    return { group: "dl.other", target: "" };
  }

  // Strip SPA `/_data/<lang>` prefix so client-side page navigations map to the same web.* groups.
  let webPath = pathname;
  const dm = DATA_PREFIX_RE.exec(pathname);
  if (dm) webPath = dm[1] || "/";

  if (webPath === "/" || webPath === "") return { group: "web.home", target: "" };
  if (webPath === "/explore" || webPath === "/explore/") return { group: "web.explore", target: "" };
  if (webPath === "/create" || webPath === "/create/" || webPath === "/publish" || webPath === "/publish/") {
    return { group: "web.create", target: webPath.replace(/^\/|\/$/g, "") };
  }
  const play = WEB_PLAY_RE.exec(webPath);
  if (play) return { group: "web.play", target: play[1]! };
  const blog = WEB_BLOG_RE.exec(webPath);
  if (blog) return { group: "web.blog", target: blog[1] ?? "" };
  const inst = WEB_INSTALL_RE.exec(webPath);
  if (inst) return { group: "web.install", target: inst[1] ?? "" };
  const giz = WEB_GIZLET_RE.exec(webPath);
  if (giz) return { group: "web.gizlet", target: giz[1]! };
  const hostedShort = HOSTED_SHORT_RE.exec(webPath);
  if (hostedShort) {
    const firstSeg = hostedShort[1]!.split("/")[0]!;
    if (!RESERVED_TOP.has(firstSeg)) return { group: "web.gizlet", target: `gizlet.io/${hostedShort[1]}` };
  }
  const topSeg = webPath.replace(/^\/+/, "").split("/")[0]?.toLowerCase() ?? "";
  if (KNOWN_WEB_ROOTS.has(topSeg)) return { group: "web.other", target: `/${topSeg}` };
  if (topSeg.startsWith("@")) return { group: "web.other", target: "/@handle" };
  return { group: "web.other", target: "" };
}

const AI_AGENT_RE =
  /(ClaudeBot|Claude-User|Claude-SearchBot|Anthropic-AI|GPTBot|ChatGPT-User|OAI-SearchBot|PerplexityBot|Perplexity-User|Google-Extended|Bytespider|CCBot|Meta-ExternalAgent|Meta-ExternalFetcher|Amazonbot|Diffbot|Cohere-ai|YouBot|DeepSeekBot|Manus)(?:\/([0-9A-Za-z._-]+))?/i;
const SEARCH_BOT_RE =
  /(Googlebot|Bingbot|Baiduspider|DuckDuckBot|YandexBot|Applebot|Sogou|360Spider|YisouSpider|PetalBot|AhrefsBot|SemrushBot|Twitterbot|facebookexternalhit|Discordbot|TelegramBot|Slackbot)(?:\/([0-9A-Za-z._-]+))?/i;
const CLI_RE =
  /(curl|Wget|python-requests|python-httpx|aiohttp|HTTPie|Go-http-client|undici|node|Bun|Deno|okhttp|libwww-perl)(?:\/([0-9A-Za-z._-]+))?/i;

/** Classify a request's User-Agent (and optional `X-Gizlet-Client` header) into structured dimensions. */
export function classifyUserAgent(rawUa: string | null | undefined, clientHeader?: string | null): AgentInfo {
  const s = (rawUa ?? "").trim();
  const hdr = (clientHeader ?? "").trim().toLowerCase();

  if (/Gizlet Status/i.test(s)) {
    return { category: "probe", name: "Gizlet Status", version: "", model: "" };
  }

  // New standardized Gizlet OS UA: GizletOS/<ver> (<model>; <arch>)
  let m = /^GizletOS\/([0-9A-Za-z._+-]+)(?:\s*\(([^;)]+)(?:;\s*([^)]+))?\))?/.exec(s);
  if (m) {
    const model = (m[2] ?? "").trim();
    const arch = (m[3] ?? "").trim();
    return {
      category: "gizlet_os",
      name: "GizletOS",
      version: m[1]!,
      model: model || arch,
    };
  }
  if (/^gizlet-launcher\b/i.test(s)) {
    return { category: "gizlet_os", name: "GizletOS (legacy)", version: "legacy", model: "" };
  }
  m = /^gizlet-ai\/([0-9A-Za-z._+-]+)/i.exec(s);
  if (m) {
    return { category: "gizlet_os", name: "GizletAI", version: m[1]!, model: "" };
  }

  // Desktop Launchers: GizletLauncher/<ver> (Windows|macOS ...; <arch>)
  m = /^GizletLauncher\/([0-9A-Za-z._+-]+)(?:\s*\(([^;)]+)(?:;\s*([^)]+))?\))?/.exec(s);
  if (m) {
    const os = (m[2] ?? "").trim();
    const arch = (m[3] ?? "").trim();
    const isMac = /mac/i.test(os) || hdr === "macos";
    return {
      category: isMac ? "gizlet_macos" : "gizlet_windows",
      name: isMac ? "GizletLauncher-Mac" : "GizletLauncher-Win",
      version: m[1]!,
      model: arch || os,
    };
  }

  // Scripts / CLI release tools
  if (/^gizlet-publish(?:\/([0-9A-Za-z._+-]+))?/i.test(s)) {
    const ver = /^gizlet-publish\/([0-9A-Za-z._+-]+)/i.exec(s)?.[1] ?? "";
    return { category: "gizlet_script", name: "gizlet-publish", version: ver, model: "" };
  }
  if (/^gizlet-(?:macos|windows)-release\b/i.test(s)) {
    return { category: "gizlet_script", name: s.split(/\s+/)[0]!, version: "", model: "" };
  }

  // Legacy macOS/Windows/script clients identified via X-Gizlet-Client header
  if (hdr === "macos") {
    const cfVer = /^Gizlet\/([0-9A-Za-z._+-]+)/.exec(s)?.[1] ?? "";
    return { category: "gizlet_macos", name: "GizletLauncher-Mac", version: cfVer, model: "" };
  }
  if (hdr === "windows") {
    return { category: "gizlet_windows", name: "GizletLauncher-Win", version: "", model: "" };
  }
  if (hdr === "script") {
    return { category: "gizlet_script", name: "gizlet-script", version: "", model: "" };
  }

  // Older macOS CFNetwork default UA without X-Gizlet-Client (e.g. `Gizlet/12 CFNetwork/... Darwin/...`)
  m = /^Gizlet\/([0-9A-Za-z._+-]+)\s+CFNetwork\//i.exec(s);
  if (m) {
    return { category: "gizlet_macos", name: "GizletLauncher-Mac", version: m[1]!, model: "" };
  }

  if (!s) return { category: "other", name: "Empty", version: "", model: "" };

  const ai = AI_AGENT_RE.exec(s);
  if (ai) return { category: "ai_agent", name: ai[1]!, version: ai[2] ?? "", model: "" };

  const bot = SEARCH_BOT_RE.exec(s);
  if (bot) return { category: "search_bot", name: bot[1]!, version: bot[2] ?? "", model: "" };

  const cli = CLI_RE.exec(s);
  if (cli) return { category: "cli", name: cli[1]!, version: cli[2] ?? "", model: "" };

  // Browsers
  const deviceClass = /iPhone|iPad|Android|Mobile/i.test(s) ? "Mobile" : "Desktop";
  let bm = /MicroMessenger\/([0-9.]+)/i.exec(s);
  if (bm) return { category: "browser", name: "WeChat", version: bm[1]!, model: deviceClass };
  bm = /Edg(?:A|iOS)?\/([0-9.]+)/.exec(s);
  if (bm) return { category: "browser", name: "Edge", version: bm[1]!, model: deviceClass };
  bm = /OPR\/([0-9.]+)/.exec(s);
  if (bm) return { category: "browser", name: "Opera", version: bm[1]!, model: deviceClass };
  bm = /(?:Firefox|FxiOS)\/([0-9.]+)/.exec(s);
  if (bm) return { category: "browser", name: "Firefox", version: bm[1]!, model: deviceClass };
  bm = /(?:Chrome|CriOS)\/([0-9.]+)/.exec(s);
  if (bm) return { category: "browser", name: "Chrome", version: bm[1]!, model: deviceClass };
  bm = /Version\/([0-9.]+).*Safari\//.exec(s) ?? /Safari\/([0-9.]+)/.exec(s);
  if (bm) return { category: "browser", name: "Safari", version: bm[1]!, model: deviceClass };

  return { category: "other", name: s.slice(0, 32), version: "", model: "" };
}

export function classifyAuthState(headers: Headers): AuthState {
  const auth = headers.get("authorization") ?? "";
  if (/^Bearer\s+gzk_/i.test(auth)) return "api_key";
  if (/^Bearer\s+\S/i.test(auth)) return "bearer";
  if (/(?:^|;\s*)(?:__Secure-)?better-auth\.session_token=/.test(headers.get("cookie") ?? "")) return "cookie";
  return "anon";
}

/** Record one HTTP request asynchronously via `ctx.waitUntil()`. Never throws. */
export function recordHttpRequest(
  request: Request,
  response: Response,
  env: Env,
  ctx: { waitUntil(p: Promise<unknown>): void },
  startedAt: number,
): void {
  if (!env.HTTP_STATS) return;
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }
  const route = classifyRoute(url.pathname, request.method, url.searchParams);
  if (!route) return;

  const latencyMs = Math.max(0, Date.now() - startedAt);
  const client = resolveClient(request, env);
  const rawUa = (request.headers.get("user-agent") ?? "").trim().slice(0, 200);
  const agent = classifyUserAgent(rawUa, request.headers.get("x-gizlet-client"));
  const deviceId = deviceIdOf(request.headers.get("x-gizlet-device")) ?? "";
  const authState = classifyAuthState(request.headers);
  const isRange = request.headers.has("range") ? 1 : 0;
  const status = response.status;
  const method = request.method.toUpperCase();

  ctx.waitUntil(
    (async () => {
      const geo = await resolveGeo(request, client.clientIp, client.viaMirror, env.BUCKET, env.SITE_ORIGIN).catch(() => ({
        country: "",
        region: "",
        city: "",
      }));
      env.HTTP_STATS!.writeDataPoint({
        indexes: [route.group],
        blobs: [
          client.site,                  // blob1:  site (gizlet.io | gizlet.cc | ...)
          route.group,                  // blob2:  route_group
          method,                       // blob3:  method
          agent.category,               // blob4:  agent_category
          agent.name,                   // blob5:  agent_name
          agent.version,                // blob6:  client_version
          agent.model,                  // blob7:  device_model
          rawUa,                        // blob8:  user_agent (<= 200 chars)
          client.clientIp,              // blob9:  client_ip
          geo.country,                  // blob10: country
          geo.region,                   // blob11: region
          geo.city,                     // blob12: city
          deviceId,                     // blob13: device_id
          route.target.slice(0, 160),   // blob14: target_key
          authState,                    // blob15: auth_state
        ],
        doubles: [
          status,                       // double1: status_code
          latencyMs,                    // double2: latency_ms
          isRange,                      // double3: is_range
        ],
      });
    })().catch((e: unknown) => console.error("analytics write failed", e)),
  );
}
