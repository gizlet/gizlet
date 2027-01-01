import assert from "node:assert/strict";
import { test } from "node:test";

const g = globalThis as unknown as { location: URL };

async function nextPathFor(next: string, allowedOrigins?: string[]): Promise<string> {
  g.location = new URL(`https://gizlet.io/login?next=${encodeURIComponent(next)}`);
  // @ts-expect-error: the browser module has no type declarations.
  const { nextPath } = (await import("../../public/static/app/auth.js")) as { nextPath: (fallback: string, allowedOrigins?: string[]) => string };
  return nextPath("/account", allowedOrigins);
}

test("login return paths stay on this site or allowed dashboard origin", async () => {
  assert.equal(await nextPathFor("/device?user_code=ABCD"), "/device?user_code=ABCD");
  assert.equal(await nextPathFor("/a/../account#x"), "/account#x");
  for (const bad of ["//evil.example", "/\\evil.example", "/\\\\evil.example", "https://evil.example/", "javascript:alert(1)", "evil", "/\t/evil.example"]) {
    assert.equal(await nextPathFor(bad), "/account", JSON.stringify(bad));
  }
  const allowed = ["https://dashboard.gizlet.io"];
  assert.equal(await nextPathFor("https://dashboard.gizlet.io/gizlets?q=os#top", allowed), "https://dashboard.gizlet.io/gizlets?q=os#top");
  for (const bad of [
    "https://dashboard.gizlet.io.evil.example/",
    "http://dashboard.gizlet.io/overview",
    "https://user@dashboard.gizlet.io/overview",
    "https://evil.example/",
    "//dashboard.gizlet.io/overview",
    "javascript:alert(1)",
  ]) {
    assert.equal(await nextPathFor(bad, allowed), "/account", JSON.stringify(bad));
  }
  // Without explicit allowlist, dashboard origin is still rejected.
  assert.equal(await nextPathFor("https://dashboard.gizlet.io/overview"), "/account");
});

test("authOptions trusts DASHBOARD_ORIGIN when configured", async () => {
  const { authOptions } = await import("../../src/auth.ts");
  const base = { SITE_ORIGIN: "https://gizlet.io", GITHUB_API: "https://api.github.com", BETTER_AUTH_SECRET: "x", MAIL_FROM: "Gizlet <hello@gizlet.io>" };
  assert.deepEqual(authOptions(base, {} as never).trustedOrigins, ["https://gizlet.io"]);
  assert.deepEqual(
    authOptions({ ...base, DASHBOARD_ORIGIN: "https://dashboard.gizlet.io/" }, {} as never).trustedOrigins,
    ["https://gizlet.io", "https://dashboard.gizlet.io"],
  );
});

test("device page helpers keep only user_code, detect device next paths, and pick safe account labels", async () => {
  const { deviceAccountLabel, deviceNextPath, isDeviceNext } = await import("../../src/auth.ts");
  assert.equal(deviceNextPath(""), "/device");
  assert.equal(deviceNextPath("ABCD-EFGH"), "/device?user_code=ABCD-EFGH");
  assert.equal(deviceNextPath("ABCD<script>"), "/device?user_code=ABCD%3Cscript%3E");

  for (const good of ["/device", "/device?user_code=ABCD", "/device#top"]) assert.equal(isDeviceNext(good), true, good);
  for (const bad of [undefined, "", "/account", "/devices", "/device-extra", "//evil.example/device"]) {
    assert.equal(isDeviceNext(bad), false, String(bad));
  }

  assert.equal(deviceAccountLabel({ handle: "idy", name: "Idy", githubLogin: "idy-gh" }), "@idy");
  assert.equal(deviceAccountLabel({ handle: null, name: "  Device Tester  ", githubLogin: "idy-gh" }), "Device Tester");
  assert.equal(deviceAccountLabel({ handle: null, name: "   ", githubLogin: "idy-gh" }), "@idy-gh");
  assert.equal(deviceAccountLabel({ handle: null, name: "", githubLogin: null }), "");
});

test("browser auth call attaches HTTP status and code on failure", async () => {
  const prevFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "unauthorized", error_description: "Authentication required" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
    // @ts-expect-error: the browser module has no type declarations.
    const { call } = (await import("../../public/static/app/auth.js")) as { call: (path: string, body?: unknown) => Promise<unknown> };
    await assert.rejects(
      () => call("/device/approve", { userCode: "ABCDEFGH" }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal((err as Error & { status?: number; code?: string | null }).status, 401);
        assert.equal((err as Error & { status?: number; code?: string | null }).code, "unauthorized");
        assert.equal(err.message, "Authentication required");
        return true;
      },
    );
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("account mail needs the MAIL binding, except on local runs", async () => {
  const { authOptions } = await import("../../src/auth.ts");
  const env = { SITE_ORIGIN: "https://gizlet.io", GITHUB_API: "https://api.github.com", BETTER_AUTH_SECRET: "x", MAIL_FROM: "Gizlet <hello@gizlet.io>" };
  const opts = (e: object) => authOptions({ ...env, ...e }, {} as never);
  for (const mail of [(o: ReturnType<typeof opts>) => o.emailAndPassword?.sendResetPassword, (o: ReturnType<typeof opts>) => o.emailVerification?.sendVerificationEmail]) {
    assert.equal(mail(opts({})), undefined);
    assert.equal(mail(opts({ DEV_HOST_OVERRIDE: "0" })), undefined);
    assert.equal(typeof mail(opts({ DEV_HOST_OVERRIDE: "1" })), "function");
    assert.equal(typeof mail(opts({ MAIL: { send: async () => ({}) } })), "function");
  }
  // Email accounts get no session before the address is confirmed, whatever the mail setup.
  assert.equal(opts({}).emailAndPassword?.requireEmailVerification, true);
});

test("account mail goes out through the binding, in the request's language", async () => {
  const { authOptions } = await import("../../src/auth.ts");
  const sent: unknown[] = [];
  const env = { SITE_ORIGIN: "https://gizlet.io", GITHUB_API: "https://api.github.com", BETTER_AUTH_SECRET: "x", MAIL_FROM: "Gizlet <hello@gizlet.io>", MAIL: { send: async (m: unknown) => (sent.push(m), {}) } };
  const send = authOptions(env as never, {} as never).emailVerification!.sendVerificationEmail!;
  const user = { email: "Player@Example.com" } as never;
  await send({ user, url: "https://gizlet.io/api/v1/auth/verify-email?token=t", token: "t" }, new Request("https://gizlet.io/", { headers: { "accept-language": "ja, en;q=0.5" } }));
  await send({ user, url: "https://gizlet.io/api/v1/auth/verify-email?token=u", token: "u" }, new Request("https://gizlet.io/", { headers: { cookie: "lang=zh-CN", "accept-language": "ja" } }));
  const [ja, zh] = sent as { from: unknown; to: string; subject: string; text: string }[];
  assert.deepEqual(ja!.from, { name: "Gizlet", email: "hello@gizlet.io" });
  assert.equal(ja!.to, "Player@Example.com");
  assert.match(ja!.subject, /メールアドレス/);
  assert.match(ja!.text, /verify-email\?token=t/);
  assert.match(zh!.subject, /邮箱/);
});

test("sender addresses", async () => {
  const { parseAddress } = await import("../../src/auth.ts");
  assert.deepEqual(parseAddress("Gizlet <hello@gizlet.io>"), { name: "Gizlet", email: "hello@gizlet.io" });
  assert.deepEqual(parseAddress('"Gizlet Team" <hello@gizlet.io>'), { name: "Gizlet Team", email: "hello@gizlet.io" });
  assert.equal(parseAddress(" hello@gizlet.io "), "hello@gizlet.io");
});

test("links in emails use the request's domain, if listed", async () => {
  const { linkOrigin, siteDomains } = await import("../../src/auth.ts");
  const env = { SITE_ORIGIN: "https://gizlet.io", SITE_DOMAINS: " gizlet.io, gizlet.xyz, https://Gizlet.Example/ " };
  const req = (url: string, forwarded?: string) => new Request(url, { headers: forwarded ? { "x-forwarded-host": forwarded } : {} });
  const via = (host: string) => linkOrigin(env, req("https://gizlet.io/api/v1/auth/sign-up/email", host));
  assert.deepEqual(siteDomains(env), ["gizlet.io", "gizlet.xyz", "gizlet.example"]);
  // Straight to the Worker: the request's own host.
  assert.equal(linkOrigin(env, req("https://gizlet.io/api/v1/auth/sign-in/email")), "https://gizlet.io");
  // Through a proxy: the host it names.
  assert.equal(via("gizlet.xyz"), "https://gizlet.xyz");
  assert.equal(via("API.gizlet.xyz"), "https://gizlet.xyz");
  assert.equal(via("www.gizlet.example"), "https://gizlet.example");
  assert.equal(via("gizlet.io"), "https://gizlet.io");
  for (const bad of ["evil.example", "gizlet.xyz.evil.example", "evilgizlet.xyz", "dl.evil.example", "x.gizlet.xyz"]) assert.equal(via(bad), "https://gizlet.io", bad);
  // Nothing listed: always the site.
  assert.equal(linkOrigin({ SITE_ORIGIN: "https://gizlet.io" }, req("https://gizlet.io/", "gizlet.xyz")), "https://gizlet.io");
  assert.equal(linkOrigin(env, undefined), "https://gizlet.io");
});

test("the verification link moves to the request's domain, token and all", async () => {
  const { authOptions } = await import("../../src/auth.ts");
  const sent: { text: string }[] = [];
  const env = { SITE_ORIGIN: "https://gizlet.io", GITHUB_API: "https://api.github.com", BETTER_AUTH_SECRET: "x", MAIL_FROM: "Gizlet <hello@gizlet.io>", SITE_DOMAINS: "gizlet.io,gizlet.xyz", MAIL: { send: async (m: { text: string }) => (sent.push(m), {}) } };
  const send = authOptions(env as never, {} as never).emailVerification!.sendVerificationEmail!;
  const url = "https://gizlet.io/api/v1/auth/verify-email?token=t&callbackURL=%2Flogin";
  await send({ user: { email: "p@example.com" } as never, url, token: "t" }, new Request("https://gizlet.io/", { headers: { "x-forwarded-host": "gizlet.xyz" } }));
  await send({ user: { email: "p@example.com" } as never, url, token: "t" }, new Request("https://gizlet.io/"));
  assert.match(sent[0]!.text, /https:\/\/gizlet\.xyz\/api\/v1\/auth\/verify-email\?token=t&callbackURL=%2Flogin/);
  assert.doesNotMatch(sent[0]!.text, /gizlet\.io/);
  assert.match(sent[1]!.text, /https:\/\/gizlet\.io\/api\/v1\/auth\/verify-email\?token=t/);
});

test("legacy X/Discord sign-in stays opt-in with disableSignUp, blocks new link-social, and guards unlink against disabled rows", async () => {
  const { betterAuth } = await import("better-auth");
  const { activeSignInProviders, authOptions, devGithubUrl } = await import("../../src/auth.ts");
  const { createTestPg } = await import("./pg-test.ts");

  // 1. Default deployment (no X/Discord credentials): only GitHub OAuth is registered.
  const baseEnv = {
    SITE_ORIGIN: "https://gizlet.io",
    GITHUB_API: "https://api.github.com",
    BETTER_AUTH_SECRET: "a-sufficiently-long-test-secret-0123456789",
    MAIL_FROM: "Gizlet <hello@gizlet.io>",
    GITHUB_CLIENT_ID: "gh-id",
    GITHUB_CLIENT_SECRET: "gh-secret",
  };
  const baseOpts = authOptions(baseEnv, {} as never);
  assert.equal(baseOpts.socialProviders?.twitter, undefined);
  assert.equal(baseOpts.socialProviders?.discord, undefined);
  assert.deepEqual(baseOpts.account?.accountLinking?.trustedProviders, ["github"]);
  assert.deepEqual(activeSignInProviders(baseEnv), ["credential", "github"]);
  assert.equal(
    devGithubUrl({ GITHUB_WEB: "http://localhost:1234", GITHUB_API: "http://localhost:1234", DEV_HOST_OVERRIDE: "1" }, "https://github.com/login/oauth/authorize"),
    "http://localhost:1234/login/oauth/authorize",
  );

  // 2. Deployment with legacy X/Discord credentials: existing-account sign-in works (`disableSignUp: true`),
  //    but new OAuth linking via `/link-social` is rejected.
  const legacyEnv = {
    ...baseEnv,
    X_CLIENT_ID: "x-id",
    X_CLIENT_SECRET: "x-secret",
    DISCORD_CLIENT_ID: "dc-id",
    DISCORD_CLIENT_SECRET: "dc-secret",
  };
  const legacyOpts = authOptions(legacyEnv, {} as never);
  assert.equal(legacyOpts.socialProviders?.twitter?.disableSignUp, true);
  assert.equal(legacyOpts.socialProviders?.discord?.disableSignUp, true);
  assert.deepEqual(activeSignInProviders(legacyEnv), ["credential", "github", "twitter", "discord"]);

  // 3. Live PGlite checks: disabled twitter/discord rows cannot satisfy last-account unlink checks,
  //    and /link-social blocks twitter/discord even when legacy credentials are set.
  const db = await createTestPg();
  try {
    const { pool } = db;
    const now = new Date();
    await pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", "githubLogin", "createdAt", "updatedAt")
       VALUES ('u-guard', 'Guard User', 'guard@example.test', true, 'guardgh', $1, $1)`,
      [now],
    );
    await pool.query(
      `INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
       VALUES ('acc-gh', '7001', 'github', 'u-guard', $1, $1),
              ('acc-tw', 'x-99', 'twitter', 'u-guard', $1, $1)`,
      [now],
    );
    await pool.query(
      `INSERT INTO session (id, token, "userId", "expiresAt", "createdAt", "updatedAt")
       VALUES ('sess-guard', 'guard-session-token-123456', 'u-guard', $1, $2, $2)`,
      [new Date(Date.now() + 86_400_000), now],
    );

    // Without X credentials, twitter is disabled: signInMethods omits it and unlinking GitHub is rejected.
    const { rows: activeRows } = await pool.query<{ providerId: string }>(
      `SELECT "providerId" FROM account WHERE "userId" = 'u-guard' AND "providerId" = ANY($1::text[])`,
      [activeSignInProviders(baseEnv)],
    );
    assert.deepEqual(activeRows.map((r) => r.providerId), ["github"]);

    const authNoLegacy = betterAuth(authOptions(baseEnv, pool));
    const unlinkDenied = await authNoLegacy.handler(
      new Request("https://gizlet.io/api/v1/auth/unlink-account", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://gizlet.io",
          authorization: "Bearer guard-session-token-123456",
        },
        body: JSON.stringify({ accountId: "acc-gh" }),
      }),
    );
    assert.equal(unlinkDenied.status, 400);
    const deniedBody = (await unlinkDenied.json()) as { code?: string };
    assert.equal(deniedBody.code, "FAILED_TO_UNLINK_LAST_ACCOUNT");

    // Even with legacy credentials enabled, /link-social refuses twitter and discord.
    const authWithLegacy = betterAuth(authOptions(legacyEnv, pool));
    for (const provider of ["twitter", "discord"]) {
      const linkDenied = await authWithLegacy.handler(
        new Request("https://gizlet.io/api/v1/auth/link-social", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            origin: "https://gizlet.io",
            authorization: "Bearer guard-session-token-123456",
          },
          body: JSON.stringify({ provider, callbackURL: "/account#security" }),
        }),
      );
      assert.equal(linkDenied.status, 400, provider);
      const body = (await linkDenied.json()) as { code?: string };
      assert.equal(body.code, "PROVIDER_NOT_FOUND", provider);
    }

    // Once the user adds a real active credential (email password), unlinking GitHub succeeds.
    await pool.query(
      `INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
       VALUES ('acc-pw', 'u-guard', 'credential', 'u-guard', 'hashed', $1, $1)`,
      [now],
    );
    const unlinkAllowed = await authNoLegacy.handler(
      new Request("https://gizlet.io/api/v1/auth/unlink-account", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://gizlet.io",
          authorization: "Bearer guard-session-token-123456",
        },
        body: JSON.stringify({ accountId: "acc-gh" }),
      }),
    );
    assert.equal(unlinkAllowed.status, 200);

    // 4. Callback-level regression test for legacy Discord sign-in (`identify` scope, no email returned):
    //    existing linked Discord account completes callback with session; unknown Discord user is rejected by disableSignUp.
    await pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
       VALUES ('u-dc-legacy', 'Legacy Discord', 'legacy-dc@example.test', true, $1, $1)`,
      [now],
    );
    await pool.query(
      `INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
       VALUES ('acc-dc-legacy', '123456789012345678', 'discord', 'u-dc-legacy', $1, $1)`,
      [now],
    );
    const prevFetch = globalThis.fetch;
    let mockDiscordId = "123456789012345678";
    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (url === "https://discord.com/api/oauth2/token") {
          return new Response(JSON.stringify({ access_token: "dc-access", token_type: "Bearer", expires_in: 3600, scope: "identify" }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        if (url === "https://discord.com/api/users/@me" || url === "https://discord.com/api/users/%40me") {
          // Discord `identify`-only response intentionally omits `email`.
          return new Response(JSON.stringify({ id: mockDiscordId, username: "legacy.dc", global_name: "Legacy Discord", discriminator: "0", avatar: null }), {
            status: 200,
            headers: { "content-type": "application/json" },
          });
        }
        throw new Error(`unexpected fetch: ${url}`);
      }) as typeof fetch;

      const runDiscordSignIn = async () => {
        const start = await authWithLegacy.handler(
          new Request("https://gizlet.io/api/v1/auth/sign-in/social", {
            method: "POST",
            headers: { "content-type": "application/json", origin: "https://gizlet.io" },
            body: JSON.stringify({ provider: "discord", callbackURL: "/account#security", errorCallbackURL: "/login" }),
          }),
        );
        assert.equal(start.status, 200);
        const startJson = (await start.json()) as { url: string };
        const state = new URL(startJson.url).searchParams.get("state")!;
        const stateCookie = start.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
        return authWithLegacy.handler(
          new Request(`https://gizlet.io/api/v1/auth/callback/discord?code=test-code&state=${encodeURIComponent(state)}`, {
            headers: { cookie: stateCookie },
          }),
        );
      };

      const existingRes = await runDiscordSignIn();
      assert.equal(existingRes.status, 302);
      assert.equal(existingRes.headers.get("location"), "/account#security");
      assert.ok(existingRes.headers.getSetCookie().some((c) => c.includes("session_token=")), "legacy Discord sign-in sets session cookie");

      // Unlinked Discord account cannot create a new account (`disableSignUp: true`).
      mockDiscordId = "987654321098765432";
      const unknownRes = await runDiscordSignIn();
      assert.equal(unknownRes.status, 302);
      assert.match(unknownRes.headers.get("location") ?? "", /error=signup_disabled/);
    } finally {
      globalThis.fetch = prevFetch;
    }
  } finally {
    await db.close();
  }
});

test("per-request auth skips runtime schema introspection and tracks background tasks", async () => {
  const { authOptions } = await import("../../src/auth.ts");
  const env = { SITE_ORIGIN: "https://gizlet.io", GITHUB_API: "https://api.github.com", BETTER_AUTH_SECRET: "x".repeat(32), MAIL_FROM: "Gizlet <hello@gizlet.io>" };
  const tracked: Promise<unknown>[] = [];
  const options = authOptions(env, {} as never, undefined, (p) => tracked.push(p));
  assert.equal(options.advanced?.database?.validateSchema, false);
  assert.equal(typeof options.advanced?.backgroundTasks?.handler, "function");
  const task = Promise.resolve("done");
  options.advanced!.backgroundTasks!.handler(task);
  assert.equal(tracked.length, 1);
  assert.equal(await tracked[0], "done");
  assert.equal(authOptions(env, {} as never).advanced?.backgroundTasks, undefined);
});

test("gizlet-publish sessions expire after 90 idle days on /get-session without refreshing updatedAt", async () => {
  const { authOptions, PUBLISH_CLIENT, PUBLISH_IDLE_MS } = await import("../../src/auth.ts");
  const env = { SITE_ORIGIN: "https://gizlet.io", GITHUB_API: "https://api.github.com", BETTER_AUTH_SECRET: "x".repeat(32), MAIL_FROM: "Gizlet <hello@gizlet.io>" };
  const queries: { sql: string; values: unknown[] }[] = [];
  const options = authOptions(env, {
    query: async (sql: string, values: unknown[]) => { queries.push({ sql, values }); },
  } as never);
  const after = options.hooks!.after!;

  const expiredCtx = {
    path: "/get-session",
    context: { returned: { session: { id: "s-expired", clientId: PUBLISH_CLIENT, updatedAt: new Date(Date.now() - PUBLISH_IDLE_MS - 60_000) } } },
  };
  await after(expiredCtx as never);
  assert.equal(expiredCtx.context.returned, null);
  assert.equal(queries.length, 1);
  assert.match(queries[0]!.sql, /DELETE FROM session/);
  assert.deepEqual(queries[0]!.values, ["s-expired"]);

  // An active publish session is kept, and /get-session itself does not bump its updatedAt.
  const activeCtx = {
    path: "/get-session",
    context: { returned: { session: { id: "s-active", clientId: PUBLISH_CLIENT, updatedAt: new Date(Date.now() - 3 * 86_400_000) } } },
  };
  await after(activeCtx as never);
  assert.ok(activeCtx.context.returned);
  assert.equal(queries.length, 1);

  // Regular console sessions still refresh updatedAt after a day.
  const consoleCtx = {
    path: "/get-session",
    context: { returned: { session: { id: "s-os", clientId: "gizlet-os", updatedAt: new Date(Date.now() - 3 * 86_400_000) } } },
  };
  await after(consoleCtx as never);
  assert.equal(queries.length, 2);
  assert.match(queries[1]!.sql, /UPDATE session SET "updatedAt"/);
});

test("browser auth call maps HTTP 429 rate-limit responses without an error code to TOO_MANY_REQUESTS", async () => {
  const prevFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ message: "Too many requests. Please try again later." }), {
        status: 429,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
    // @ts-expect-error: the browser module has no type declarations.
    const { call } = (await import("../../public/static/app/auth.js")) as { call: (path: string, body?: unknown) => Promise<unknown> };
    await assert.rejects(
      () => call("/request-password-reset", { email: "player@example.com", redirectTo: "/reset-password" }),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.equal((err as Error & { status?: number; code?: string | null }).status, 429);
        assert.equal((err as Error & { status?: number; code?: string | null }).code, "TOO_MANY_REQUESTS");
        return true;
      },
    );
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test("login and reset-password views render forgot-password link and all three reset states across locales", async () => {
  const { LOCALES, MESSAGES } = await import("../../src/i18n.ts");
  // @ts-expect-error: browser view modules have no type declarations.
  const loginView = await import("../../public/static/app/views/login.js");
  // @ts-expect-error: browser view modules have no type declarations.
  const resetView = await import("../../public/static/app/views/reset-password.js");

  for (const lang of LOCALES) {
    const t = MESSAGES[lang];
    const loginHtml = String(loginView.render({ github: true, forDevice: false, dashboardOrigin: "" }, { t, lang }));
    assert.match(loginHtml, /id="forgot-password" class="link signin-only" href="\/reset-password"/, lang);
    assert.ok(loginHtml.includes(t.login.forgotPassword), lang);

    const reqHtml = String(resetView.render({ hasToken: false, invalidToken: false, dashboardOrigin: "" }, { t, lang }));
    assert.match(reqHtml, /id="reset-request"/, lang);
    assert.doesNotMatch(reqHtml, /id="reset-confirm"/, lang);
    assert.match(reqHtml, /<p id="message" role="status"><\/p>/, lang);

    const errHtml = String(resetView.render({ hasToken: false, invalidToken: true, dashboardOrigin: "" }, { t, lang }));
    assert.match(errHtml, /id="reset-request"/, lang);
    assert.ok(errHtml.includes(`<p id="message" role="status">${t.resetPassword.invalidToken}</p>`), lang);

    const confirmHtml = String(resetView.render({ hasToken: true, invalidToken: false, dashboardOrigin: "https://dashboard.gizlet.io" }, { t, lang }));
    assert.match(confirmHtml, /id="reset-confirm"/, lang);
    assert.match(confirmHtml, /minlength="10" maxlength="128"/, lang);
    assert.match(confirmHtml, /id="reset-retry" class="link" href="\/reset-password" hidden/, lang);
    assert.match(confirmHtml, /data-dashboard-origin="https:\/\/dashboard\.gizlet\.io"/, lang);
    assert.doesNotMatch(confirmHtml, /id="reset-request"/, lang);
  }
});

test("device auth rate limits override plugin 5/15m on /device and allow full 15m polling on /device/token", async () => {
  const { betterAuth } = await import("better-auth");
  const { authOptions, DEVICE_RATE_LIMITS } = await import("../../src/auth.ts");
  const { createTestPg } = await import("./pg-test.ts");

  const env = {
    SITE_ORIGIN: "https://gizlet.io",
    GITHUB_API: "https://api.github.com",
    BETTER_AUTH_SECRET: "x".repeat(32),
    MAIL_FROM: "Gizlet <hello@gizlet.io>",
  };
  const opts = authOptions(env, {} as never);
  assert.deepEqual(opts.rateLimit?.customRules?.["/device"], DEVICE_RATE_LIMITS["/device"]);
  assert.deepEqual(opts.rateLimit?.customRules?.["/device/token"], DEVICE_RATE_LIMITS["/device/token"]);

  const db = await createTestPg();
  try {
    const auth = betterAuth(authOptions(env, db.pool));
    for (let i = 1; i <= DEVICE_RATE_LIMITS["/device"].max; i++) {
      const res = await auth.handler(
        new Request("https://gizlet.io/api/v1/auth/device?user_code=NOTACODE", {
          headers: { "x-gizlet-resolved-ip": "203.0.113.55" },
        }),
      );
      assert.equal(res.status, 400, `GET /device attempt ${i}`);
    }
    const blocked = await auth.handler(
      new Request("https://gizlet.io/api/v1/auth/device?user_code=NOTACODE", {
        headers: { "x-gizlet-resolved-ip": "203.0.113.55" },
      }),
    );
    assert.equal(blocked.status, 429);
    const retryAfter = Number(blocked.headers.get("x-retry-after"));
    assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= DEVICE_RATE_LIMITS["/device"].window, `retryAfter=${retryAfter}`);

    // Default Better Auth max is 100 per 10 s inactivity window; 5 s polling over 15 m needs 180+ without 429.
    for (let i = 1; i <= 105; i++) {
      const res = await auth.handler(
        new Request("https://gizlet.io/api/v1/auth/device/token", {
          method: "POST",
          headers: { "content-type": "application/json", "x-gizlet-resolved-ip": "203.0.113.56" },
          body: JSON.stringify({
            grant_type: "urn:ietf:params:oauth:grant-type:device_code",
            device_code: "missing-device-code",
            client_id: "gizlet-os",
          }),
        }),
      );
      assert.equal(res.status, 400, `POST /device/token poll ${i}`);
    }
  } finally {
    await db.close();
  }
});

test("retryAfterSeconds parses numeric seconds and HTTP-dates and ignores invalid values", async () => {
  // @ts-expect-error: the browser module has no type declarations.
  const { retryAfterSeconds } = (await import("../../public/static/app/auth.js")) as {
    retryAfterSeconds: (headers: Headers | null | undefined) => number | null;
  };
  assert.equal(retryAfterSeconds(new Headers({ "x-retry-after": "45" })), 45);
  assert.equal(retryAfterSeconds(new Headers({ "retry-after": " 120 " })), 120);
  assert.equal(retryAfterSeconds(new Headers({ "x-retry-after": "12", "retry-after": "90" })), 12);
  const futureDate = new Date(Date.now() + 90_000).toUTCString();
  const parsedDate = retryAfterSeconds(new Headers({ "retry-after": futureDate }));
  assert.ok(parsedDate !== null && parsedDate >= 85 && parsedDate <= 95, `parsedDate=${parsedDate}`);
  for (const bad of ["", "0", "-5", "abc", new Date(Date.now() - 5000).toUTCString()]) {
    assert.equal(retryAfterSeconds(new Headers({ "x-retry-after": bad })), null, bad);
  }
  assert.equal(retryAfterSeconds(new Headers()), null);
  assert.equal(retryAfterSeconds(null), null);
});

test("browser auth call formats HTTP 429 messages from X-Retry-After and Retry-After across locales", async () => {
  const { LOCALES, MESSAGES } = await import("../../src/i18n.ts");
  // @ts-expect-error: the browser module has no type declarations.
  const { call, t } = (await import("../../public/static/app/auth.js")) as {
    call: (path: string, body?: unknown) => Promise<unknown>;
    t: Record<string, unknown>;
  };
  const prevFetch = globalThis.fetch;
  const savedKeys = Object.entries(t);
  try {
    const cases: Array<{ headers: Record<string, string>; retryAfter?: number; check: (lang: string, msg: string) => void }> = [
      {
        headers: { "x-retry-after": "1" },
        retryAfter: 1,
        check: (lang, msg) => {
          if (lang === "en") assert.equal(msg, "Too many requests. Try again in 1 second.");
          else assert.match(msg, /1\s*(秒)/);
        },
      },
      {
        headers: { "x-retry-after": "45" },
        retryAfter: 45,
        check: (lang, msg) => {
          if (lang === "en") assert.equal(msg, "Too many requests. Try again in 45 seconds.");
          else assert.match(msg, /45\s*(秒)/);
        },
      },
      {
        headers: { "retry-after": "60" },
        retryAfter: 60,
        check: (lang, msg) => {
          if (lang === "en") assert.equal(msg, "Too many requests. Try again in 1 minute.");
          else assert.match(msg, /1\s*(分钟|分鐘|分)/);
        },
      },
      {
        headers: { "x-retry-after": "95" },
        retryAfter: 95,
        check: (lang, msg) => {
          if (lang === "en") assert.equal(msg, "Too many requests. Try again in 2 minutes.");
          else assert.match(msg, /2\s*(分钟|分鐘|分)/);
        },
      },
      {
        headers: { "x-retry-after": "900" },
        retryAfter: 900,
        check: (lang, msg) => {
          if (lang === "en") assert.equal(msg, "Too many requests. Try again in 15 minutes.");
          else assert.match(msg, /15\s*(分钟|分鐘|分)/);
        },
      },
      {
        headers: {},
        check: (lang, msg) => {
          assert.equal(msg, MESSAGES[lang as keyof typeof MESSAGES].js.errors.TOO_MANY_REQUESTS);
        },
      },
    ];

    for (const lang of LOCALES) {
      for (const k of Object.keys(t)) delete t[k];
      Object.assign(t, MESSAGES[lang].js);
      for (const tc of cases) {
        globalThis.fetch = (async () =>
          new Response(JSON.stringify({ message: "Too many requests. Please try again later." }), {
            status: 429,
            headers: { "content-type": "application/json", ...tc.headers },
          })) as typeof fetch;
        await assert.rejects(
          () => call("/device?user_code=ABCDEFGH"),
          (err: unknown) => {
            assert.ok(err instanceof Error);
            const e = err as Error & { status?: number; code?: string | null; retryAfter?: number };
            assert.equal(e.status, 429);
            assert.equal(e.code, "TOO_MANY_REQUESTS");
            assert.equal(e.retryAfter, tc.retryAfter);
            tc.check(lang, e.message);
            return true;
          },
        );
      }
    }
  } finally {
    globalThis.fetch = prevFetch;
    for (const k of Object.keys(t)) delete t[k];
    for (const [k, v] of savedKeys) t[k] = v;
  }
});
