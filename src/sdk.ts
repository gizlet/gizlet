/**
 * /sdk/input/: gizlet-input, the keyboard and controller module from gizlet/device-input's `web/`,
 * which the player page and every web package load. `scripts/sdk-input.mjs <tag>` copies a release
 * into public/sdk/input/<version>/ and points /sdk/input/1.js at it. A version's files never change;
 * 1.js follows the newest compatible release within minutes. Starting with 2.0.0, the host
 * intentionally removed `textMode` / `gizlet-input-text` forwarding so the keyboard always stays a
 * virtual gamepad without a controller (and yields to direct typing when one is connected), while
 * 2.0.0's guest keeps `setTextMode()` as a no-op and `nextChar() => ""` so already-published web
 * packages never throw and can drive their built-in on-screen keyboards without IME lockups.
 * Any origin may load them: game frames have none.
 */
import type { Env } from "./env";

const SDK = /^\/sdk\/input\/(?:1\.js|\d+\.\d+\.\d+\/[a-z]+\.js)$/;

export async function sdkAsset(request: Request, env: Env & { ASSETS: Fetcher }): Promise<Response> {
  const url = new URL(request.url);
  if (!SDK.test(url.pathname)) return new Response("Not found", { status: 404 });
  const res = await env.ASSETS.fetch(new Request(url, request));
  const out = new Response(res.body, res);
  out.headers.set("access-control-allow-origin", "*");
  out.headers.set("cross-origin-resource-policy", "cross-origin");
  out.headers.set("content-type", "text/javascript; charset=utf-8");
  out.headers.set("cache-control", url.pathname === "/sdk/input/1.js" ? "public, max-age=300" : "public, max-age=31536000, immutable");
  return out;
}
