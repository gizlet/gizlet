import assert from "node:assert/strict";
import { test } from "node:test";
import type { Env } from "../../src/env.ts";
import {
  buildPublicSocials,
  canonicalGithubAccount,
  deleteUserSocialLink,
  hostedCreatorAccount,
  listUserSocialLinks,
  loadSocialLinksByUsers,
  normalizeSocialInput,
  upsertUserSocialLink,
} from "../../src/social-profiles.ts";
import { LOCALES, MESSAGES } from "../../src/i18n.ts";
import { SOCIAL_PLATFORMS, socialActionTarget } from "../../public/static/app/social-platforms.js";
// @ts-expect-error: browser view module has no type declarations.
import * as accountView from "../../public/static/app/views/account.js";
// @ts-expect-error: browser view module has no type declarations.
import * as leaderboardView from "../../public/static/app/views/leaderboard.js";
import { createTestPg, seedUser, testEnv } from "./pg-test.ts";

test("normalizeSocialInput validates, strips tracking params, supports QQ and handle-only entries across all 9 platforms", () => {
  // Bilibili: nickname-only (no web URL required), bare numeric UID, and share text URL
  assert.deepEqual(
    normalizeSocialInput("bilibili", { handle: "毛毛多了就是草原" }),
    { ok: true, platform: "bilibili", handle: "毛毛多了就是草原", mention: "@毛毛多了就是草原", url: "" },
  );
  assert.deepEqual(
    normalizeSocialInput("bilibili", { url: "12345678", handle: "毛毛多了就是草原" }),
    { ok: true, platform: "bilibili", handle: "毛毛多了就是草原", mention: "@毛毛多了就是草原", url: "https://space.bilibili.com/12345678" },
  );
  assert.deepEqual(
    normalizeSocialInput("bilibili", {
      url: "快来关注UP主 https://space.bilibili.com/12345678/dynamic?spm_id_from=333.999.0.0",
      handle: " @圆教授UP ",
    }),
    { ok: true, platform: "bilibili", handle: "圆教授UP", mention: "@圆教授UP", url: "https://space.bilibili.com/12345678" },
  );
  assert.deepEqual(
    normalizeSocialInput("bilibili", { url: "https://m.bilibili.com/space/987654", handle: "B站玩家" }),
    { ok: true, platform: "bilibili", handle: "B站玩家", mention: "@B站玩家", url: "https://space.bilibili.com/987654" },
  );

  // Xiaohongshu: nickname-only + canonical profile URL
  assert.deepEqual(
    normalizeSocialInput("xiaohongshu", { handle: "掌机种草姬" }),
    { ok: true, platform: "xiaohongshu", handle: "掌机种草姬", mention: "@掌机种草姬", url: "" },
  );
  assert.deepEqual(
    normalizeSocialInput("xiaohongshu", {
      url: "https://www.xiaohongshu.com/user/profile/5f1234567890abcdef123456?xsec_token=abc&app_platform=ios",
      handle: "掌机种草姬",
    }),
    {
      ok: true,
      platform: "xiaohongshu",
      handle: "掌机种草姬",
      mention: "@掌机种草姬",
      url: "https://www.xiaohongshu.com/user/profile/5f1234567890abcdef123456",
    },
  );

  // Douyin: nickname-only + desktop & mobile iesdouyin share
  assert.deepEqual(
    normalizeSocialInput("douyin", { handle: "掌机大玩家" }),
    { ok: true, platform: "douyin", handle: "掌机大玩家", mention: "@掌机大玩家", url: "" },
  );
  assert.deepEqual(
    normalizeSocialInput("douyin", {
      url: "复制此链接打开抖音 https://www.iesdouyin.com/share/user/MS4wLjABAAAA12345678?sec_uid=xyz",
      handle: "掌机大玩家",
    }),
    { ok: true, platform: "douyin", handle: "掌机大玩家", mention: "@掌机大玩家", url: "https://www.douyin.com/user/MS4wLjABAAAA12345678" },
  );

  // QQ: 5-12 digits (bare, prefixed, or official wpa.qq.com add-friend URL)
  assert.deepEqual(
    normalizeSocialInput("qq", { handle: "123456789" }),
    {
      ok: true,
      platform: "qq",
      handle: "123456789",
      mention: "QQ 123456789",
      url: "https://wpa.qq.com/msgrd?v=3&uin=123456789&site=qq&menu=yes",
    },
  );
  assert.deepEqual(
    normalizeSocialInput("qq", { url: "QQ：987654321" }),
    {
      ok: true,
      platform: "qq",
      handle: "987654321",
      mention: "QQ 987654321",
      url: "https://wpa.qq.com/msgrd?v=3&uin=987654321&site=qq&menu=yes",
    },
  );
  assert.deepEqual(
    normalizeSocialInput("qq", { url: "https://wpa.qq.com/msgrd?v=3&uin=10001&site=qq&menu=yes" }),
    {
      ok: true,
      platform: "qq",
      handle: "10001",
      mention: "QQ 10001",
      url: "https://wpa.qq.com/msgrd?v=3&uin=10001&site=qq&menu=yes",
    },
  );

  // X (handle-only in handle or url, bare domain, twitter.com URL)
  assert.deepEqual(
    normalizeSocialInput("x", { url: "@idy0013" }),
    { ok: true, platform: "x", handle: "idy0013", mention: "@idy0013", url: "https://x.com/idy0013" },
  );
  assert.deepEqual(
    normalizeSocialInput("x", { handle: "x.com/idy0013" }),
    { ok: true, platform: "x", handle: "idy0013", mention: "@idy0013", url: "https://x.com/idy0013" },
  );
  assert.deepEqual(
    normalizeSocialInput("x", { url: "https://twitter.com/GizletDev/?s=20" }),
    { ok: true, platform: "x", handle: "GizletDev", mention: "@GizletDev", url: "https://x.com/GizletDev" },
  );

  // YouTube (@handle auto-derived from handle or URL, plain channel name without URL, plus /c/ & /channel/UC...)
  assert.deepEqual(
    normalizeSocialInput("youtube", { handle: "@GizletChannel" }),
    { ok: true, platform: "youtube", handle: "GizletChannel", mention: "@GizletChannel", url: "https://www.youtube.com/@GizletChannel" },
  );
  // Display name without leading '@' stays handle-only so it never points to another creator's @handle.
  assert.deepEqual(
    normalizeSocialInput("youtube", { handle: "PocketLab" }),
    { ok: true, platform: "youtube", handle: "PocketLab", mention: "@PocketLab", url: "" },
  );
  assert.deepEqual(
    normalizeSocialInput("youtube", { handle: "Retro Pocket Lab" }),
    { ok: true, platform: "youtube", handle: "Retro Pocket Lab", mention: "@Retro Pocket Lab", url: "" },
  );
  assert.deepEqual(
    normalizeSocialInput("youtube", { url: "https://youtube.com/@GizletChannel/?si=abc" }),
    { ok: true, platform: "youtube", handle: "GizletChannel", mention: "@GizletChannel", url: "https://www.youtube.com/@GizletChannel" },
  );
  assert.deepEqual(
    normalizeSocialInput("youtube", { url: "https://www.youtube.com/@掌机游戏" }),
    {
      ok: true,
      platform: "youtube",
      handle: "掌机游戏",
      mention: "@掌机游戏",
      url: "https://www.youtube.com/@%E6%8E%8C%E6%9C%BA%E6%B8%B8%E6%88%8F",
    },
  );
  assert.deepEqual(
    normalizeSocialInput("youtube", { url: "https://www.youtube.com/@%E6%8E%8C%E6%9C%BA%E6%B8%B8%E6%88%8F?si=xyz" }),
    {
      ok: true,
      platform: "youtube",
      handle: "掌机游戏",
      mention: "@掌机游戏",
      url: "https://www.youtube.com/@%E6%8E%8C%E6%9C%BA%E6%B8%B8%E6%88%8F",
    },
  );
  assert.deepEqual(
    normalizeSocialInput("youtube", { url: "https://www.youtube.com/@ポケットゲーム", handle: "ポケットゲーム" }),
    {
      ok: true,
      platform: "youtube",
      handle: "ポケットゲーム",
      mention: "@ポケットゲーム",
      url: "https://www.youtube.com/@%E3%83%9D%E3%82%B1%E3%83%83%E3%83%88%E3%82%B2%E3%83%BC%E3%83%A0",
    },
  );
  assert.deepEqual(
    normalizeSocialInput("youtube", { url: "https://www.youtube.com/c/质子掌机" }),
    {
      ok: true,
      platform: "youtube",
      handle: "质子掌机",
      mention: "@质子掌机",
      url: "https://www.youtube.com/c/%E8%B4%A8%E5%AD%90%E6%8E%8C%E6%9C%BA",
    },
  );
  const ytNoHandle = normalizeSocialInput("youtube", { url: "https://www.youtube.com/channel/UC1234567890123456789012" });
  assert.equal(ytNoHandle.ok, false);
  assert.equal(ytNoHandle.problem, "missing_handle");
  assert.deepEqual(
    normalizeSocialInput("youtube", { url: "https://www.youtube.com/channel/UC1234567890123456789012", handle: "Channel Name" }),
    { ok: true, platform: "youtube", handle: "Channel Name", mention: "@Channel Name", url: "https://www.youtube.com/channel/UC1234567890123456789012" },
  );

  // TikTok (bare handle + full URL + >80-char tracking URL via single-field handle or url)
  assert.deepEqual(
    normalizeSocialInput("tiktok", { handle: "@pocket_coder" }),
    { ok: true, platform: "tiktok", handle: "pocket_coder", mention: "@pocket_coder", url: "https://www.tiktok.com/@pocket_coder" },
  );
  assert.deepEqual(
    normalizeSocialInput("tiktok", { url: "https://www.tiktok.com/@pocket_coder?lang=en" }),
    { ok: true, platform: "tiktok", handle: "pocket_coder", mention: "@pocket_coder", url: "https://www.tiktok.com/@pocket_coder" },
  );
  const longTiktokUrl = "https://www.tiktok.com/@pocket_coder?is_from_webapp=1&sender_device=pc&utm_source=copy&utm_medium=social_share_profile_2027";
  assert.ok(longTiktokUrl.length > 80);
  assert.deepEqual(
    normalizeSocialInput("tiktok", { handle: longTiktokUrl }),
    { ok: true, platform: "tiktok", handle: "pocket_coder", mention: "@pocket_coder", url: "https://www.tiktok.com/@pocket_coder" },
  );
  const longXUrl = "https://x.com/GizletDev?s=21&t=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
  assert.ok(longXUrl.length > 80);
  assert.deepEqual(
    normalizeSocialInput("x", { handle: longXUrl }),
    { ok: true, platform: "x", handle: "GizletDev", mention: "@GizletDev", url: "https://x.com/GizletDev" },
  );

  // Discord (username-only, bare Snowflake ID, user URL, and invite)
  assert.deepEqual(
    normalizeSocialInput("discord", { handle: "maker.dc" }),
    { ok: true, platform: "discord", handle: "maker.dc", mention: "@maker.dc", url: "" },
  );
  assert.deepEqual(
    normalizeSocialInput("discord", { url: "123456789012345678", handle: "maker.dc" }),
    { ok: true, platform: "discord", handle: "maker.dc", mention: "@maker.dc", url: "https://discord.com/users/123456789012345678" },
  );
  assert.deepEqual(
    normalizeSocialInput("discord", { url: "https://discord.com/users/123456789012345678", handle: "maker.dc" }),
    { ok: true, platform: "discord", handle: "maker.dc", mention: "@maker.dc", url: "https://discord.com/users/123456789012345678" },
  );
  assert.deepEqual(
    normalizeSocialInput("discord", { url: "https://discord.com/invite/gizlet-club", handle: "Gizlet Club" }),
    { ok: true, platform: "discord", handle: "Gizlet Club", mention: "@Gizlet Club", url: "https://discord.gg/gizlet-club" },
  );

  // Weibo (nickname-only auto URL, bare numeric UID, and mobile URL)
  assert.deepEqual(
    normalizeSocialInput("weibo", { handle: "质子掌机" }),
    { ok: true, platform: "weibo", handle: "质子掌机", mention: "@质子掌机", url: "https://weibo.com/n/%E8%B4%A8%E5%AD%90%E6%8E%8C%E6%9C%BA" },
  );
  assert.deepEqual(
    normalizeSocialInput("weibo", { url: "1234567890", handle: "质子掌机" }),
    { ok: true, platform: "weibo", handle: "质子掌机", mention: "@质子掌机", url: "https://weibo.com/u/1234567890" },
  );
  assert.deepEqual(
    normalizeSocialInput("weibo", { url: "https://m.weibo.cn/u/1234567890?from=1", handle: "质子掌机" }),
    { ok: true, platform: "weibo", handle: "质子掌机", mention: "@质子掌机", url: "https://weibo.com/u/1234567890" },
  );
  // Long CJK YouTube (@handle) & Weibo handles round-trip cleanly through generated URLs without failing re-save.
  const longCjkYt = "掌机开源游戏实机测试与复古开发记录频道二十五个字";
  assert.equal([...longCjkYt].length, 24);
  const ytGen = normalizeSocialInput("youtube", { handle: `@${longCjkYt}` });
  assert.equal(ytGen.ok, true);
  if (ytGen.ok) {
    assert.ok(ytGen.url.startsWith("https://www.youtube.com/@"));
    assert.deepEqual(normalizeSocialInput("youtube", { handle: ytGen.handle, url: ytGen.url }), ytGen);
  }
  const longCjkWeibo = "开源掌机复古游戏制作与实机开发分享站二十个汉字";
  const wbGen = normalizeSocialInput("weibo", { handle: longCjkWeibo });
  assert.equal(wbGen.ok, true);
  if (wbGen.ok) {
    assert.ok(wbGen.url.startsWith("https://weibo.com/n/"));
    assert.deepEqual(normalizeSocialInput("weibo", { handle: wbGen.handle, url: wbGen.url }), wbGen);
  }
  // Overlong CJK Weibo handle (>300 encoded URL) gracefully falls back to handle-only instead of a broken URL.
  const hugeWeibo = "掌".repeat(40);
  assert.deepEqual(
    normalizeSocialInput("weibo", { handle: hugeWeibo }),
    { ok: true, platform: "weibo", handle: hugeWeibo, mention: `@${hugeWeibo}`, url: "" },
  );
});

test("normalizeSocialInput strictly rejects spoofed domains, unsafe schemes, non-profile URLs, and bad handles", () => {
  const badCases: Array<[string, { url?: string; handle?: string }, string]> = [
    ["github", { url: "https://github.com/u", handle: "u" }, "bad_platform"],
    ["bilibili", { url: "javascript:alert(1)", handle: "up" }, "bad_url"],
    ["bilibili", { url: "https://space.bilibili.com.evil.test/123", handle: "up" }, "bad_url"],
    ["bilibili", { url: "https://www.bilibili.com/video/BV1xx411c7mD", handle: "up" }, "bad_url"],
    ["bilibili", { url: "https://space.bilibili.com/123", handle: "" }, "missing_handle"],
    ["xiaohongshu", { url: "https://www.xiaohongshu.com/explore/123456", handle: "u" }, "bad_url"],
    ["douyin", { url: "https://www.douyin.com/video/123456", handle: "u" }, "bad_url"],
    ["qq", { handle: "012345" }, "bad_url"],
    ["qq", { handle: "1234" }, "bad_url"],
    ["qq", { handle: "1234567890123" }, "bad_url"],
    ["qq", { url: "https://evil.test/msgrd?uin=123456789" }, "bad_url"],
    ["qq", { url: "123456789", handle: "987654321" }, "bad_handle"],
    ["x", { url: "https://x.com/home" }, "bad_url"],
    ["x", { url: "https://x.com/user/status/12345" }, "bad_url"],
    ["x", { url: "https://user:pass@x.com/abc" }, "bad_url"],
    ["x", { url: "https://x.com:8443/abc" }, "bad_url"],
    ["youtube", { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", handle: "yt" }, "bad_url"],
    ["youtube", { url: "https://www.youtube.com/@ab" }, "bad_url"],
    ["youtube", { url: "https://www.youtube.com/@%E0%A4%A" }, "bad_url"],
    ["youtube", { url: "https://www.youtube.com/@.leadingdot" }, "bad_url"],
    ["youtube", { url: "https://www.youtube.com/@two..dots" }, "bad_url"],
    ["youtube", { url: "https://www.youtube.com/@---" }, "bad_url"],
    ["youtube", { url: "https://www.youtube.com/@掌机%20游戏" }, "bad_url"],
    ["tiktok", { url: "https://www.tiktok.com/@u/video/12345" }, "bad_url"],
    ["discord", { url: "https://discord.com/users/123", handle: "short" }, "bad_url"],
    ["weibo", { url: "https://weibo.com/login", handle: "wb" }, "bad_url"],
    ["weibo", { url: "https://weibo.com/u/12345678", handle: "bad\nline" }, "bad_handle"],
    ["weibo", { url: "https://weibo.com/u/12345678", handle: "a".repeat(81) }, "bad_handle"],
  ];
  for (const [platform, input, problem] of badCases) {
    const res = normalizeSocialInput(platform, input);
    assert.equal(res.ok, false, `${platform}: ${JSON.stringify(input)}`);
    if (!res.ok) assert.equal(res.problem, problem, `${platform}: ${JSON.stringify(input)}`);
  }
});

test("Postgres CRUD, canonicalGithubAccount github_id guard, and hostedCreatorAccount work end-to-end", async () => {
  const db = await createTestPg();
  try {
    const { pool } = db;
    const env = testEnv(pool) as unknown as Env;
    await seedUser(pool, { id: "u-claimer", name: "Claimer", handle: "claimer", githubLogin: "renamed", githubId: "999", createdAt: 10 });
    await seedUser(pool, { id: "u-real", name: "Real Dev", handle: "real-dev", githubLogin: "renamed", githubId: "100", createdAt: 20 });
    await seedUser(pool, { id: "u-hosted", name: "Hosted Author", handle: "hosted-author", createdAt: 30 });

    const savedBili = await upsertUserSocialLink(pool, "u-real", "bilibili", {
      url: "https://space.bilibili.com/777777",
      handle: "真作者UP",
    });
    assert.equal(savedBili.ok, true);
    await upsertUserSocialLink(pool, "u-claimer", "bilibili", {
      url: "https://space.bilibili.com/999999",
      handle: "抢注者",
    });
    await upsertUserSocialLink(pool, "u-hosted", "xiaohongshu", {
      url: "https://www.xiaohongshu.com/user/profile/5f1234567890abcdef123456",
      handle: "小红书托管作者",
    });
    await upsertUserSocialLink(pool, "u-hosted", "douyin", {
      url: "https://www.douyin.com/user/MS4wLjABAAAAhosted99",
      handle: "抖音托管作者",
    });

    // Updating overwrites cleanly in place.
    const updatedBili = await upsertUserSocialLink(pool, "u-real", "bilibili", {
      url: "https://space.bilibili.com/888888",
      handle: "真作者新名",
    });
    assert.equal(updatedBili.ok, true);
    const list = await listUserSocialLinks(pool, "u-real");
    assert.equal(list.length, 1);
    assert.equal(list[0]!.handle, "真作者新名");
    assert.equal(list[0]!.url, "https://space.bilibili.com/888888");

    // Batched loader fetches multiple users in one query.
    const map = await loadSocialLinksByUsers(pool, ["u-real", "u-hosted"]);
    assert.equal(map.get("u-real")?.length, 1);
    assert.equal(map.get("u-hosted")?.length, 2);

    // canonicalGithubAccount enforces developers.github_id so the earlier claimer cannot steal socials.
    const resolved = await canonicalGithubAccount(env, "renamed", 100);
    assert.equal(resolved?.user.id, "u-real");
    assert.deepEqual(
      resolved?.socials.map((s) => [s.platform, s.mention, s.verified]),
      [
        ["github", "@renamed", true],
        ["bilibili", "@真作者新名", false],
      ],
    );
    assert.equal(await canonicalGithubAccount(env, "renamed", 555), null);

    // hostedCreatorAccount loads the owning account and its socials.
    await pool.query(
      `INSERT INTO hosted_gizlets (repo, owner_user_id, owner, slug, app_id, name, repository_id, version, created_at)
       VALUES ('gizlet.io/hosted-author/pixel-box', 'u-hosted', 'hosted-author', 'pixel-box', 'io.gizlet.pixel-box', 'Pixel Box', 1000042, '1.0.0', now())`,
    );
    const hosted = await hostedCreatorAccount(env, "gizlet.io/hosted-author/pixel-box");
    assert.equal(hosted?.user?.handle, "hosted-author");
    assert.deepEqual(
      hosted?.socials.map((s) => [s.platform, s.mention]),
      [
        ["xiaohongshu", "@小红书托管作者"],
        ["douyin", "@抖音托管作者"],
      ],
    );

    // Deletion is idempotent.
    assert.equal(await deleteUserSocialLink(pool, "u-real", "bilibili"), true);
    assert.equal(await deleteUserSocialLink(pool, "u-real", "bilibili"), false);
    assert.deepEqual(buildPublicSocials("renamed", await listUserSocialLinks(pool, "u-real")), [
      { platform: "github", handle: "renamed", mention: "@renamed", url: "https://github.com/renamed", verified: true },
    ]);
  } finally {
    await db.close();
  }
});

test("leaderboard view renders all 9 social themes and the overall /fame hub across all locales without inline styles", () => {
  const sampleContributor = {
    rank: 1,
    login: "creator_one",
    mention: "@creator_one",
    name: "Creator One",
    url: "https://space.bilibili.com/12345",
    page: "/@creator_one",
    avatar_url: null,
    verified: false,
    gizlets: 3,
    fame: 420,
  };
  for (const lang of LOCALES) {
    const t = MESSAGES[lang];
    const allHtml = String(
      leaderboardView.render(
        {
          platform: "all",
          scope: "season",
          season: 0,
          official: null,
          users: [
            {
              rank: 1,
              handle: "alice",
              name: "Alice",
              page: "/@alice",
              fame: 500,
              tier: "gold",
              gizlets: 2,
              verified: true,
              avatar_url: null,
              socials: [{ platform: "bilibili", handle: "AliceUP", mention: "@AliceUP", url: "https://space.bilibili.com/12345", verified: false }],
            },
          ],
          contributors: [],
        },
        { t, lang },
      ),
    );
    assert.match(allHtml, /lb-theme-all/, lang);
    assert.doesNotMatch(allHtml, /\bstyle="/i, `${lang} all view must not use inline styles`);
    for (const p of SOCIAL_PLATFORMS) {
      assert.ok(allHtml.includes(`href="/fame/${p}"`), `${lang} /fame portal missing ${p}`);
      const html = String(
        leaderboardView.render(
          {
            platform: p,
            scope: "season",
            season: 0,
            official: p === "github" ? { rank: 0, official: true, name: "Gizlet", login: "gizlet", url: "https://github.com/gizlet", page: "/github.com/gizlet" } : null,
            users: [],
            contributors: [{ ...sampleContributor, verified: p === "github" }],
          },
          { t, lang },
        ),
      );
      assert.ok(html.includes(`lb-theme-${p}`), `${lang} missing theme class for ${p}`);
      assert.doesNotMatch(html, /\bstyle="/i, `${lang} ${p} view must not use inline styles`);
      assert.ok(html.includes("@creator_one"), `${lang} ${p} view missing creator mention`);
    }
  }
});

test("0043_user_social_links.sql backfills legacy xLogin and discordUsername without clobbering manual rows", async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../../migrations/pg/0043_user_social_links.sql", import.meta.url), "utf8");
  const db = await createTestPg();
  try {
    const { pool } = db;
    const now = new Date();
    await pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", "xLogin", "discordUsername", "createdAt", "updatedAt")
       VALUES ('u-legacy', 'Legacy Creator', 'legacy@example.test', true, 'legacyX_99', 'legacy.dc', $1, $1)`,
      [now],
    );
    await pool.query(
      `INSERT INTO account (id, "accountId", "providerId", "userId", "createdAt", "updatedAt")
       VALUES ('acc-dc', '123456789012345678', 'discord', 'u-legacy', $1, $1)`,
      [now],
    );
    await db.pglite.exec(sql);
    const rows = await listUserSocialLinks(pool, "u-legacy");
    assert.deepEqual(
      rows.map((r) => [r.platform, r.handle, r.url]),
      [
        ["x", "legacyX_99", "https://x.com/legacyX_99"],
        ["discord", "legacy.dc", "https://discord.com/users/123456789012345678"],
      ],
    );
    // Manual update is preserved if migration SQL is re-applied.
    await upsertUserSocialLink(pool, "u-legacy", "x", { url: "https://x.com/updatedX" });
    await db.pglite.exec(sql);
    const after = await listUserSocialLinks(pool, "u-legacy");
    assert.equal(after.find((r) => r.platform === "x")?.handle, "updatedX");
  } finally {
    await db.close();
  }
});

test("fameLeaderboard MV hydration respects live GitHub unlink instead of restoring stale MV github_login", async () => {
  const { fameLeaderboard } = await import("../../src/contributors.ts");
  const { refreshFameLeaderboardView } = await import("../../src/pg.ts");
  const db = await createTestPg();
  try {
    const { pool } = db;
    const env = testEnv(pool, { DEV_HOST_OVERRIDE: "0" }) as unknown as Env;
    await seedUser(pool, { id: "u-unlinked", name: "Ex GitHub", handle: "exgh", githubLogin: "exgh", githubId: "777", createdAt: 10 });
    await upsertUserSocialLink(pool, "u-unlinked", "bilibili", { url: "https://space.bilibili.com/777", handle: "ExBili" });
    await pool.query(
      `INSERT INTO gizlets (
         repo, owner, name_repo, app_id, name, kind, category, tags,
         latest_tag, stable_tag, version, visibility, publish,
         created_at, updated_at, checked_at
       ) VALUES (
         'github.com/exgh/demo', 'exgh', 'demo', 'dev.exgh.demo', 'Demo', 'app', 'game', ARRAY[]::text[],
         'v1.0.0', 'v1.0.0', '1.0.0', 'listed', true,
         now(), now(), now()
       )`,
    );
    await pool.query(
      `INSERT INTO fame_records (key, season, kind, repo, owner, user_id, user_points, gizlet_points, day, created_at)
       VALUES ('r-mv-unlink', 0, 'list', 'github.com/exgh/demo', 'exgh', NULL, 0, 80, '2026-12-18', now())`,
    );
    await refreshFameLeaderboardView(env);

    // Before unlinking: MV path shows verified GitHub + Bilibili.
    const before = await fameLeaderboard(env, pool, "season");
    const rowBefore = before.users.find((u) => u.handle === "exgh");
    assert.ok(rowBefore);
    assert.equal(rowBefore.verified, true);
    assert.deepEqual(rowBefore.socials?.map((s) => s.platform), ["github", "bilibili"]);

    // Unlink GitHub WITHOUT refreshing mv_fame_leaderboard: live row's null github_login is authoritative!
    await pool.query(`DELETE FROM account WHERE "userId" = 'u-unlinked' AND "providerId" = 'github'`);
    await pool.query(`UPDATE "user" SET "githubLogin" = NULL WHERE id = 'u-unlinked'`);

    const after = await fameLeaderboard(env, pool, "season");
    const rowAfter = after.users.find((u) => u.handle === "exgh");
    assert.ok(rowAfter);
    assert.equal(rowAfter.verified, false);
    assert.deepEqual(rowAfter.socials?.map((s) => s.platform), ["bilibili"]);
  } finally {
    await db.close();
  }
});

test("accountView preserves saved canonical URL on single-field X/TikTok records whose display handle differs from URL username", () => {
  const html = String(accountView.render({
    user: { id: "u1", name: "Maker", email: "m@example.test", emailVerified: true, image: null, createdAt: "2027-01-01T00:00:00Z" },
    methods: [{ provider: "email", subject: "m@example.test" }],
    mine: { gizlets: [], github_login: null },
    socials: [
      { platform: "tiktok", handle: "Maker", url: "https://www.tiktok.com/@pocket_coder" },
      { platform: "x", handle: "idy0013", url: "https://x.com/idy0013" },
      { platform: "qq", handle: "123456789", url: "https://wpa.qq.com/msgrd?v=3&uin=123456789&site=qq&menu=yes" },
    ],
    devices: [],
    wants: [],
    fame: { handle: "maker", next_change_at: null, card: { fame: 0, season: 0, tier: { key: "graphite" }, next: null }, history: { events: [] } },
    contribution: { gizlets: 0, fame: 0 },
    cloud: { used_bytes: 0, quota_bytes: 1024, keep_revisions: 5, max_profiles: 3, profiles: [] },
    gateways: { gateways: [], invites: [], applications: [] },
    host: "gizlet.io",
    githubEnabled: false,
    openrouter: false,
    keys: [],
    shortLinks: [],
    sessions: [],
    isStaff: false,
  }, { t: MESSAGES.en, lang: "en" }));
  assert.match(html, /data-platform="tiktok"[\s\S]*?name="handle"[^>]*value="https:\/\/www\.tiktok\.com\/@pocket_coder"/);
  assert.match(html, /data-platform="x"[\s\S]*?name="handle"[^>]*value="idy0013"/);
  assert.match(html, /data-platform="qq"[\s\S]*?name="handle"[^>]*value="123456789"/);
});

test("socialActionTarget returns exact profile URLs when present and official user-search URLs for handle-only entries", () => {
  assert.deepEqual(
    socialActionTarget("bilibili", "毛毛多了就是草原", ""),
    { href: "https://search.bilibili.com/upuser?keyword=%E6%AF%9B%E6%AF%9B%E5%A4%9A%E4%BA%86%E5%B0%B1%E6%98%AF%E8%8D%89%E5%8E%9F", isSearch: true },
  );
  assert.deepEqual(
    socialActionTarget("bilibili", "毛毛多了就是草原", "https://space.bilibili.com/123456"),
    { href: "https://space.bilibili.com/123456", isSearch: false },
  );
  assert.deepEqual(
    socialActionTarget("xiaohongshu", "掌机种草姬", ""),
    { href: "https://www.xiaohongshu.com/search_result/?keyword=%E6%8E%8C%E6%9C%BA%E7%A7%8D%E8%8D%89%E5%A7%AC&type=51", isSearch: true },
  );
  assert.deepEqual(
    socialActionTarget("douyin", "抖音掌机君", ""),
    { href: "https://www.douyin.com/search/%E6%8A%96%E9%9F%B3%E6%8E%8C%E6%9C%BA%E5%90%9B?type=user", isSearch: true },
  );
  assert.deepEqual(
    socialActionTarget("youtube", "PocketLab", ""),
    { href: "https://www.youtube.com/results?search_query=PocketLab&sp=EgIQAg%3D%3D", isSearch: true },
  );
  assert.deepEqual(
    socialActionTarget("discord", "maker.dc", ""),
    { href: "", isSearch: false },
  );
});
