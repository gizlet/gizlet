import assert from "node:assert/strict";
import { test } from "node:test";
import {
  contributorRanking,
  officialProfile,
  userFameRanking,
  type Account,
  type FameParts,
  type FameUserAccount,
  type GitHubOwner,
} from "../../src/contributor-ranking.ts";
import { DEFAULT_THRESHOLDS } from "../../src/fame-rules.ts";
import { EDITABLE_SOCIAL_PLATFORMS, type EditableSocialPlatform } from "../../src/social-profiles.ts";

const owner = (login: string, gizlets = 1, github_id: number | null = null, name: string | null = null): GitHubOwner => ({ login, name, github_id, gizlets });
const account = (user_id: string, fields: Partial<Account> = {}): Account => ({
  user_id,
  name: null,
  handle: null,
  github_login: null,
  github_id: null,
  avatar_url: null,
  socials: {},
  hosted: 0,
  ...fields,
});
const fame = (byLogin: Record<string, number> = {}, byAccount: Record<string, number> = {}): FameParts => ({
  byLogin: new Map(Object.entries(byLogin)),
  byAccount: new Map(Object.entries(byAccount)),
});
const brief = (entries: { login: string; fame: number; gizlets: number; page: string }[]) =>
  entries.map(({ login, fame, gizlets, page }) => ({ login, fame, gizlets, page }));

test("GitHub logins rank by Fame, then gizlets and login, respecting limit (default 20, up to 100)", () => {
  const owners = [owner("zed", 2), owner("amy", 2), owner("many", 30), owner("best", 1)];
  const board = contributorRanking("github", owners, [], fame({ zed: 10, amy: 10, many: 9, best: 20 }));
  assert.deepEqual(board.map(({ rank, login, mention, fame, gizlets, verified }) => ({ rank, login, mention, fame, gizlets, verified })), [
    { rank: 1, login: "best", mention: "@best", fame: 20, gizlets: 1, verified: true },
    { rank: 2, login: "amy", mention: "@amy", fame: 10, gizlets: 2, verified: true },
    { rank: 3, login: "zed", mention: "@zed", fame: 10, gizlets: 2, verified: true },
    { rank: 4, login: "many", mention: "@many", fame: 9, gizlets: 30, verified: true },
  ]);
  assert.equal(board[0]!.url, "https://github.com/best");
  const manyOwners = Array.from({ length: 35 }, (_, i) => owner(`owner-${String(i).padStart(2, "0")}`));
  assert.equal(contributorRanking("github", manyOwners, [], fame()).length, 20);
  assert.equal(contributorRanking("github", manyOwners, [], fame(), [], 100).length, 35);
});

test("a GitHub login linked to an account shows the account's Fame and page; one linked to none, its gizlets'", () => {
  const owners = [owner("yan", 1, 100, "Yan"), owner("org", 3)];
  const accounts = [account("u-yan", { github_login: "Yan", github_id: "100", handle: "yan-card" })];
  assert.deepEqual(brief(contributorRanking("github", owners, accounts, fame({ yan: 10, org: 5 }, { "u-yan": 30 }))), [
    { login: "yan", fame: 40, gizlets: 1, page: "/@yan-card" },
    { login: "org", fame: 5, gizlets: 3, page: "/github.com/org" },
  ]);
});

test("the GitHub board has only GitHub accounts: hosted gizlets count under the owner's linked GitHub", () => {
  const owners = [owner("prof-gh", 1, 7, "圆教授")];
  const accounts = [
    account("u-prof", { name: "Prof", github_login: "prof-gh", github_id: "7", handle: "neon-almanac", hosted: 1 }),
    account("u-host", { name: "Host", github_login: "Host-GH", github_id: "9", handle: "host-card", hosted: 2 }),
    account("u-mail", { name: "Mail", handle: "mailonly", hosted: 4 }),
    account("u-idle", { github_login: "idle", github_id: "11", handle: "idle" }),
  ];
  const board = contributorRanking("github", owners, accounts, fame({ "prof-gh": 172, "host-gh": 0 }, { "u-prof": 20, "u-host": 5, "u-mail": 99 }));
  assert.deepEqual(board.map(({ login, name, url, page, fame, gizlets }) => ({ login, name, url, page, fame, gizlets })), [
    { login: "prof-gh", name: "圆教授", url: "https://github.com/prof-gh", page: "/@neon-almanac", fame: 192, gizlets: 2 },
    { login: "host-gh", name: "Host", url: "https://github.com/host-gh", page: "/@host-card", fame: 5, gizlets: 2 },
  ]);
});

test("a GitHub login renamed and claimed again stands for the developer's account, matched by GitHub id", () => {
  const owners = [owner("renamed", 1, 100)];
  const claimer = account("u-claimer", {
    github_login: "renamed",
    github_id: "999",
    handle: "claimer",
    socials: { x: { handle: "claimer_x", url: "https://x.com/claimer_x" }, bilibili: { handle: "抢注号", url: "https://space.bilibili.com/999" } },
  });
  const developer = account("u-dev", {
    github_login: "renamed",
    github_id: "100",
    handle: "dev-card",
    socials: { x: { handle: "dev_x", url: "https://x.com/dev_x" }, bilibili: { handle: "原作者UP", url: "https://space.bilibili.com/100" } },
  });
  for (const accounts of [[claimer, developer], [developer, claimer]]) {
    const parts = fame({ renamed: 50 }, { "u-claimer": 1000, "u-dev": 7 });
    assert.deepEqual(brief(contributorRanking("github", owners, accounts, parts)), [{ login: "renamed", fame: 57, gizlets: 1, page: "/@dev-card" }]);
    assert.deepEqual(brief(contributorRanking("x", owners, accounts, parts)), [{ login: "dev_x", fame: 57, gizlets: 1, page: "/@dev-card" }]);
    assert.deepEqual(brief(contributorRanking("bilibili", owners, accounts, parts)), [{ login: "原作者UP", fame: 57, gizlets: 1, page: "/@dev-card" }]);
  }
});

test("all 9 profile-managed platforms rank creators with listed gizlets, emit formatted mentions, support handle-only entries, and dedupe by user_id", () => {
  const sampleUrls: Record<EditableSocialPlatform, { handle: string; url: string }> = {
    bilibili: { handle: "圆教授UP", url: "" },
    xiaohongshu: { handle: "掌机笔记君", url: "https://www.xiaohongshu.com/user/profile/5f1234567890abcdef123456" },
    douyin: { handle: "像素抖音王", url: "" },
    qq: { handle: "123456789", url: "https://wpa.qq.com/msgrd?v=3&uin=123456789&site=qq&menu=yes" },
    x: { handle: "creator_x", url: "https://x.com/creator_x" },
    youtube: { handle: "PocketDevYT", url: "https://www.youtube.com/@PocketDevYT" },
    tiktok: { handle: "pocket_tt", url: "https://www.tiktok.com/@pocket_tt" },
    discord: { handle: "creator.dc", url: "" },
    weibo: { handle: "掌机微博客", url: "https://weibo.com/u/1234567890" },
  };
  const owners = [owner("first", 2, 100, "First Creator")];
  const accounts = [
    account("u-first", { github_login: "first", github_id: "100", handle: "first-card", socials: sampleUrls }),
    // Same handle/URL entered by another user with hosted gizlets still ranks under its own user_id (anti-squatting).
    account("u-mail", { name: "Hosted Maker", handle: "hosted-maker", hosted: 1, socials: sampleUrls }),
    // No listed gizlets -> excluded even with high Fame.
    account("u-idle", { name: "Idle", handle: "idle", socials: sampleUrls }),
    // Non-https URL -> ignored defensively.
    account("u-bad", { name: "Bad", handle: "bad", hosted: 1, socials: { x: { handle: "bad", url: "javascript:alert(1)" } } }),
  ];
  const parts = fame({ first: 15 }, { "u-first": 5, "u-mail": 3, "u-idle": 900, "u-bad": 50 });

  for (const platform of EDITABLE_SOCIAL_PLATFORMS as readonly EditableSocialPlatform[]) {
    const expectedMention = platform === "qq" ? `QQ ${sampleUrls[platform].handle}` : `@${sampleUrls[platform].handle}`;
    const board = contributorRanking(platform, owners, accounts, parts);
    assert.equal(board.length, 2, platform);
    assert.deepEqual(
      board.map(({ rank, login, mention, url, page, fame, gizlets, verified }) => ({ rank, login, mention, url, page, fame, gizlets, verified })),
      [
        {
          rank: 1,
          login: sampleUrls[platform].handle,
          mention: expectedMention,
          url: sampleUrls[platform].url,
          page: "/@first-card",
          fame: 20,
          gizlets: 2,
          verified: false,
        },
        {
          rank: 2,
          login: sampleUrls[platform].handle,
          mention: expectedMention,
          url: sampleUrls[platform].url,
          page: "/@hosted-maker",
          fame: 3,
          gizlets: 1,
          verified: false,
        },
      ],
      platform,
    );
  }
});

test("official entries stay separate from ranked contributors without reducing the limit", () => {
  const owners = [owner("gizlet", 5), ...Array.from({ length: 25 }, (_, i) => owner(`creator-${i}`))];
  const official = officialProfile("github")!;
  assert.deepEqual(official, { rank: 0, official: true, name: "Gizlet", login: "gizlet", url: "https://github.com/gizlet", page: "/github.com/gizlet" });
  const others = contributorRanking("github", owners, [], fame(Object.fromEntries(owners.map((o, i) => [o.login, 100 - i]))), [official.url]);
  assert.equal(others.length, 20);
  assert.equal(others[0]!.rank, 1);
  assert.ok(others.every((entry) => entry.login !== "gizlet"));
  assert.match(officialProfile("discord")!.url, /^https:\/\/discord\.gg\//);
  assert.equal(officialProfile("discord")!.page, "/github.com/gizlet");
});

test("official profiles for X and other platforms must be explicitly configured as valid HTTPS profile URLs", () => {
  assert.equal(officialProfile("x"), null);
  assert.equal(officialProfile("bilibili"), null);
  for (const url of [
    "https://x.com.evil.test/gizlet",
    "https://evil.test/gizlet",
    "http://x.com/gizlet",
    "https://x.com/gizlet/status/1",
    "https://user@x.com/gizlet",
    "https://x.com/gizlet?other=1",
  ]) {
    assert.equal(officialProfile("x", url), null, url);
  }
  assert.equal(officialProfile("x", "https://twitter.com/gizlet/")!.url, "https://x.com/gizlet");
  assert.equal(officialProfile("x", { GIZLET_X_URL: "https://x.com/gizlet" })!.page, "/github.com/gizlet");
  assert.equal(officialProfile("bilibili", { GIZLET_BILIBILI_URL: "https://space.bilibili.com/999888" })!.url, "https://space.bilibili.com/999888");
  assert.equal(officialProfile("bilibili", { GIZLET_BILIBILI_URL: "https://www.bilibili.com/video/BV1xx411c7mD" }), null);

  const owners = [owner("owner")];
  const accounts = [account("u", { github_login: "owner", github_id: "1", socials: { x: { handle: "official", url: "https://x.com/official" } } })];
  assert.deepEqual(contributorRanking("x", owners, accounts, fame({ owner: 50 }), ["https://x.com/official"]), []);
});

const fameUser = (user_id: string, fields: Partial<FameUserAccount> = {}): FameUserAccount => ({
  user_id,
  name: null,
  handle: null,
  github_login: null,
  github_id: null,
  hosted: 0,
  ...fields,
});

test("userFameRanking ranks players, hosted-only creators and GitHub creators with public handles", () => {
  const owners = [owner("dev-gh", 2, 100, "Dev GitHub"), owner("unregistered-org", 5, 200, "Gizlet")];
  const users = [
    fameUser("u-dev", { name: "Dev", handle: "Dev-GH", github_login: "dev-gh", github_id: "100", hosted: 1 }),
    fameUser("u-host", { name: "Mochi", handle: "mochi", hosted: 1 }),
    fameUser("u-player", { name: "Player One", handle: "player-one" }),
    fameUser("u-nohandle", { name: "Secret Email", handle: null }),
    fameUser("u-zero", { name: "Zero", handle: "zero-user" }),
  ];
  const parts = fame({ "dev-gh": 700, "unregistered-org": 9999 }, { "u-dev": 120, "u-host": 150, "u-player": 45, "u-nohandle": 500, "u-zero": 0 });
  assert.deepEqual(userFameRanking(owners, users, parts, DEFAULT_THRESHOLDS), [
    { rank: 1, handle: "Dev-GH", name: "Dev", page: "/@Dev-GH", fame: 820, tier: "gold", gizlets: 3, verified: true },
    { rank: 2, handle: "mochi", name: "Mochi", page: "/@mochi", fame: 150, tier: "bronze", gizlets: 1, verified: false },
    { rank: 3, handle: "player-one", name: "Player One", page: "/@player-one", fame: 45, tier: "graphite", gizlets: 0, verified: false },
  ]);
  assert.deepEqual(
    userFameRanking(owners, users, parts, null).map(({ rank, handle, fame, tier }) => ({ rank, handle, fame, tier })),
    [
      { rank: 1, handle: "Dev-GH", fame: 820, tier: null },
      { rank: 2, handle: "mochi", fame: 150, tier: null },
      { rank: 3, handle: "player-one", fame: 45, tier: null },
    ],
  );
});

test("userFameRanking guards renamed GitHub logins, breaks ties deterministically, and respects custom limit", () => {
  const owners = [owner("renamed", 1, 100)];
  const claimer = fameUser("u-claimer", { name: "Claimer", handle: "claimer", github_login: "renamed", github_id: "999" });
  const developer = fameUser("u-dev", { name: "Original", handle: "orig", github_login: "renamed", github_id: "100" });
  const parts = fame({ renamed: 300 }, { "u-claimer": 10, "u-dev": 20 });
  assert.deepEqual(
    userFameRanking(owners, [claimer, developer], parts, DEFAULT_THRESHOLDS).map(({ rank, handle, fame, gizlets, tier, verified }) => ({ rank, handle, fame, gizlets, tier, verified })),
    [
      { rank: 1, handle: "orig", fame: 320, gizlets: 1, tier: "silver", verified: false },
      { rank: 2, handle: "claimer", fame: 10, gizlets: 0, tier: "graphite", verified: false },
    ],
  );
  const noHandleDev = fameUser("u-dev", { name: "Original", handle: null, github_login: "renamed", github_id: "100" });
  assert.deepEqual(
    userFameRanking([], [noHandleDev, claimer], parts, DEFAULT_THRESHOLDS).map(({ handle, fame }) => ({ handle, fame })),
    [{ handle: "claimer", fame: 10 }],
  );

  const tied = [
    fameUser("u1", { name: " ", handle: "zeta" }),
    fameUser("u2", { name: "Alpha", handle: "alpha" }),
    fameUser("u3", { name: "Maker", handle: "maker", hosted: 2 }),
  ];
  assert.deepEqual(
    userFameRanking([], tied, fame({}, { u1: 50, u2: 50, u3: 50 }), DEFAULT_THRESHOLDS).map(({ rank, handle, name, gizlets }) => ({ rank, handle, name, gizlets })),
    [
      { rank: 1, handle: "maker", name: "Maker", gizlets: 2 },
      { rank: 2, handle: "alpha", name: "Alpha", gizlets: 0 },
      { rank: 3, handle: "zeta", name: "zeta", gizlets: 0 },
    ],
  );
  const crowd = Array.from({ length: 25 }, (_, i) => fameUser(`u-${i}`, { name: `User ${i}`, handle: `user-${String(i).padStart(2, "0")}` }));
  const scores = Object.fromEntries(crowd.map((u, i) => [u.user_id, 100 - i]));
  assert.equal(userFameRanking([], crowd, fame({}, scores), DEFAULT_THRESHOLDS).length, 20);
  assert.equal(userFameRanking([], crowd, fame({}, scores), DEFAULT_THRESHOLDS, 100).length, 25);
});
