import assert from "node:assert/strict";
import { test } from "node:test";
import { classifyAuthState, classifyRoute, classifyUserAgent, recordHttpRequest } from "../../src/analytics.ts";
import type { Env } from "../../src/env.ts";

test("classifyRoute normalizes API, downloads, web, SPA _data, and skips static noise", () => {
  assert.deepEqual(classifyRoute("/api/v1/os/releases/latest", "GET", new URLSearchParams("channel=dev")), {
    group: "api.os_latest",
    target: "dev",
  });
  assert.deepEqual(classifyRoute("/api/v1/updates", "POST"), { group: "api.updates", target: "" });
  assert.deepEqual(classifyRoute("/api/v1/gizlets/github.com/gizlet/overeaten/install", "GET"), {
    group: "api.gizlet_install",
    target: "github.com/gizlet/overeaten",
  });
  assert.deepEqual(classifyRoute("/api/v1/gizlets/gizlet.io/idy/demo/builds/3/submit", "POST"), {
    group: "api.publish",
    target: "gizlet.io/idy/demo",
  });
  assert.deepEqual(classifyRoute("/assets/github.com/gizlet/overeaten/v1.0.0/overeaten.gzl", "GET"), {
    group: "dl.gzl",
    target: "github.com/gizlet/overeaten",
  });
  assert.deepEqual(classifyRoute("/assets/macos/latest.json", "GET"), {
    group: "dl.macos_meta",
    target: "latest.json",
  });
  assert.deepEqual(classifyRoute("/assets/windows/update.json", "GET"), {
    group: "dl.windows_meta",
    target: "update.json",
  });
  assert.deepEqual(classifyRoute("/_data/zh-CN/blog/r36max2", "GET"), {
    group: "web.blog",
    target: "r36max2",
  });
  assert.deepEqual(classifyRoute("/play/github.com/gizlet/overeaten", "GET"), {
    group: "web.play",
    target: "github.com/gizlet/overeaten",
  });

  // Credential-bearing paths must NEVER leak tokens or IDs into target_key
  assert.deepEqual(classifyRoute("/api/v1/auth/reset-password/super-secret-reset-token-xyz", "GET"), {
    group: "api.auth",
    target: "reset-password",
  });
  assert.deepEqual(classifyRoute("/api/v1/auth/callback/github", "GET"), {
    group: "api.auth",
    target: "callback/github",
  });
  assert.deepEqual(classifyRoute("/api/v1/auth/callback/unknown-token-provider", "GET"), {
    group: "api.auth",
    target: "callback",
  });
  assert.deepEqual(classifyRoute("/api/v1/auth/custom-secret/tok_12345", "POST"), {
    group: "api.auth",
    target: "other",
  });
  assert.deepEqual(classifyRoute("/api/v1/me/api-keys/key_secret_999", "DELETE"), {
    group: "api.account",
    target: "me/api-keys",
  });
  assert.deepEqual(classifyRoute("/api/v1/me/bookmarks", "GET"), {
    group: "api.account",
    target: "me/bookmarks",
  });
  assert.deepEqual(classifyRoute("/api/v1/me/bookmarks/merge", "POST"), {
    group: "api.account",
    target: "me/bookmarks",
  });
  assert.deepEqual(classifyRoute("/api/v1/me/bookmarks/github.com/gizlet/overeaten", "PUT"), {
    group: "api.account",
    target: "me/bookmarks",
  });
  assert.deepEqual(classifyRoute("/reset-password/super-secret-token", "GET"), {
    group: "web.other",
    target: "",
  });
  assert.deepEqual(classifyRoute("/account/security/secret", "GET"), {
    group: "web.other",
    target: "/account",
  });

  // Noise & sub-resources must be skipped
  for (const [path, method] of [
    ["/static/v-abc123/app.js", "GET"],
    ["/favicon.ico", "GET"],
    ["/sw.js", "GET"],
    ["/sdk/input/1.js", "GET"],
    ["/blog-frame/en/post", "GET"],
    ["/play/github.com/gizlet/overeaten/v1.0.0/game.wasm", "GET"],
    ["/assets/github.com/gizlet/overeaten/v1.0.0/~device/icon.png", "GET"],
    ["/assets/github.com/gizlet/overeaten/v1.0.0/~web/cover.webp", "GET"],
    ["/assets/github.com/gizlet/overeaten/v1.0.0/art/icon.png", "GET"],
    ["/assets/avatars/0123456789abcdef.png", "GET"],
    ["/api/v1/gizlets", "OPTIONS"],
  ] as const) {
    assert.equal(classifyRoute(path, method), null, `${method} ${path} should be skipped`);
  }
});

test("classifyUserAgent parses GizletOS models, desktop launchers, browsers, AI agents, and probes", () => {
  assert.deepEqual(classifyUserAgent("GizletOS/0.12.9 (R36MAX2 1024x768; aarch64)"), {
    category: "gizlet_os",
    name: "GizletOS",
    version: "0.12.9",
    model: "R36MAX2 1024x768",
  });
  assert.deepEqual(classifyUserAgent("gizlet-launcher"), {
    category: "gizlet_os",
    name: "GizletOS (legacy)",
    version: "legacy",
    model: "",
  });
  assert.deepEqual(classifyUserAgent("GizletLauncher/0.11.2 (Windows; x86_64-pc-windows-msvc)"), {
    category: "gizlet_windows",
    name: "GizletLauncher-Win",
    version: "0.11.2",
    model: "x86_64-pc-windows-msvc",
  });
  assert.deepEqual(classifyUserAgent("GizletLauncher/0.5.0 (macOS 15.3; aarch64-apple-darwin)"), {
    category: "gizlet_macos",
    name: "GizletLauncher-Mac",
    version: "0.5.0",
    model: "aarch64-apple-darwin",
  });
  assert.deepEqual(classifyUserAgent("Gizlet/42 CFNetwork/1496 Darwin/23.5.0", "macos"), {
    category: "gizlet_macos",
    name: "GizletLauncher-Mac",
    version: "42",
    model: "",
  });
  assert.deepEqual(
    classifyUserAgent("Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)"),
    { category: "ai_agent", name: "ClaudeBot", version: "1.0", model: "" },
  );
  assert.deepEqual(classifyUserAgent("Gizlet Status (+https://status.gizlet.io)"), {
    category: "probe",
    name: "Gizlet Status",
    version: "",
    model: "",
  });
  assert.deepEqual(classifyUserAgent("curl/8.7.1"), {
    category: "cli",
    name: "curl",
    version: "8.7.1",
    model: "",
  });
  assert.deepEqual(
    classifyUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36"),
    { category: "browser", name: "Chrome", version: "131.0.0.0", model: "Desktop" },
  );
});

test("classifyAuthState detects api_key, bearer, cookie, and anon", () => {
  assert.equal(classifyAuthState(new Headers({ authorization: "Bearer gzk_abc123" })), "api_key");
  assert.equal(classifyAuthState(new Headers({ authorization: "Bearer sess_token" })), "bearer");
  assert.equal(classifyAuthState(new Headers({ cookie: "__Secure-better-auth.session_token=xyz" })), "cookie");
  assert.equal(classifyAuthState(new Headers()), "anon");
});

test("recordHttpRequest writes expected Analytics Engine data point asynchronously", async () => {
  const points: AnalyticsEngineDataPoint[] = [];
  const pending: Promise<unknown>[] = [];
  const req = new Request("https://gizlet.io/api/v1/os/releases/latest?channel=stable", {
    headers: {
      "cf-connecting-ip": "203.0.113.5",
      "user-agent": "GizletOS/0.12.9 (R36S; aarch64)",
      "x-gizlet-device": "device_0123456789abcdef",
    },
  });
  Object.defineProperty(req, "cf", { value: { country: "JP", region: "Tokyo", city: "Shibuya" } });

  const env = {
    SITE_ORIGIN: "https://gizlet.io",
    HTTP_STATS: {
      writeDataPoint(p: AnalyticsEngineDataPoint) {
        points.push(p);
      },
    },
  } as unknown as Env;

  recordHttpRequest(req, new Response("{}", { status: 200 }), env, { waitUntil: (p) => pending.push(p) }, Date.now() - 12);
  await Promise.all(pending);

  assert.equal(points.length, 1);
  assert.deepEqual(points[0]!.indexes, ["api.os_latest"]);
  assert.deepEqual(points[0]!.blobs, [
    "gizlet.io",
    "api.os_latest",
    "GET",
    "gizlet_os",
    "GizletOS",
    "0.12.9",
    "R36S",
    "GizletOS/0.12.9 (R36S; aarch64)",
    "203.0.113.5",
    "JP",
    "Tokyo",
    "Shibuya",
    "device_0123456789abcdef",
    "stable",
    "anon",
  ]);
  assert.equal(points[0]!.doubles?.[0], 200);
  assert.ok((points[0]!.doubles?.[1] ?? -1) >= 0);
  assert.equal(points[0]!.doubles?.[2], 0);
});
