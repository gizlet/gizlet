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

const owner = (login: string, gizlets = 1, github_id: number | null = null, name: string | null = null): GitHubOwner => ({ login, name, github_id, gizlets });
const account = (user_id: string, fields: Partial<Account> = {}): Account => ({
  user_id, name: null, handle: null, github_login: null, github_id: null, x_login: null, x_id: null, discord_username: null, discord_id: null, hosted: 0, ...fields,
});
const fame = (byLogin: Record<string, number> = {}, byAccount: Record<string, number> = {}): FameParts => ({ byLogin: new Map(Object.entries(byLogin)), byAccount: new Map(Object.entries(byAccount)) });
const brief = (entries: { login: string; fame: number; gizlets: number; page: string }[]) => entries.map(({ login, fame, gizlets, page }) => ({ login, fame, gizlets, page }));

test("GitHub logins rank by Fame, then gizlets and login, the top 20", () => {
  const owners = [owner("zed", 2), owner("amy", 2), owner("many", 30), owner("best", 1)];
  const board = contributorRanking("github", owners, [], fame({ zed: 10, amy: 10, many: 9, best: 20 }));
  assert.deepEqual(board.map(({ rank, login, fame, gizlets }) => ({ rank, login, fame, gizlets })), [
    { rank: 1, login: "best", fame: 20, gizlets: 1 },
    { rank: 2, login: "amy", fame: 10, gizlets: 2 },
    { rank: 3, login: "zed", fame: 10, gizlets: 2 },
    { rank: 4, login: "many", fame: 9, gizlets: 30 },
  ]);
  assert.equal(board[0]!.url, "https://github.com/best");
  assert.equal(contributorRanking("github", Array.from({ length: 25 }, (_, i) => owner(`owner-${i}`)), [], fame()).length, 20);
});

test("a GitHub login linked to an account shows the account's Fame and page; one linked to none, its gizlets'", () => {
  const owners = [owner("yan", 1, 100, "Yan"), owner("org", 3)];
  const accounts = [account("u-yan", { github_login: "Yan", github_id: "100", handle: "yan-card" })];
  // The account's card: its own 30 and the 10 of the gizlets under its GitHub login.
  assert.deepEqual(brief(contributorRanking("github", owners, accounts, fame({ yan: 10, org: 5 }, { "u-yan": 30 }))), [
    { login: "yan", fame: 40, gizlets: 1, page: "/@yan-card" },
    { login: "org", fame: 5, gizlets: 3, page: "/github.com/org" },
  ]);
});

test("the GitHub board has only GitHub accounts: hosted gizlets count under the owner's linked GitHub", () => {
  const owners = [owner("prof-gh", 1, 7, "圆教授")];
  const accounts = [
    // Gizlets on GitHub and one hosted under its handle: one row, its GitHub's.
    account("u-prof", { name: "Prof", github_login: "prof-gh", github_id: "7", handle: "neon-almanac", hosted: 1 }),
    // Hosted gizlets only, with GitHub linked: a row for that GitHub account.
    account("u-host", { name: "Host", github_login: "Host-GH", github_id: "9", handle: "host-card", hosted: 2 }),
    // Hosted gizlets without GitHub: on no GitHub row.
    account("u-mail", { name: "Mail", handle: "mailonly", hosted: 4 }),
    // GitHub linked but no listed gizlets.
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
  const claimer = account("u-claimer", { github_login: "renamed", github_id: "999", handle: "claimer", x_login: "claimer_x", x_id: "1" });
  const developer = account("u-dev", { github_login: "renamed", github_id: "100", handle: "dev-card", x_login: "dev_x", x_id: "2" });
  for (const accounts of [[claimer, developer], [developer, claimer]]) {
    const parts = fame({ renamed: 50 }, { "u-claimer": 1000, "u-dev": 7 });
    assert.deepEqual(brief(contributorRanking("github", owners, accounts, parts)), [{ login: "renamed", fame: 57, gizlets: 1, page: "/@dev-card" }]);
    assert.deepEqual(brief(contributorRanking("x", owners, accounts, parts)), [{ login: "dev_x", fame: 57, gizlets: 1, page: "/@dev-card" }]);
  }
});

test("X ranks the X accounts linked to accounts with listed gizlets, by those accounts' Fame", () => {
  const owners = [owner("first", 2, null, "First"), owner("unlinked", 5)];
  const accounts = [
    account("u-first", { github_login: "first", github_id: "100", x_login: "first_x", x_id: "1" }),
    account("u-mail", { name: "Mail", handle: "mailonly", hosted: 1, x_login: "mail_x", x_id: "3" }),
    account("u-bad", { name: "Bad", handle: "bad", hosted: 1, x_login: "evil.example/", x_id: "4" }),
    account("u-idle", { handle: "idle", x_login: "idle_x", x_id: "5" }),
  ];
  const board = contributorRanking("x", owners, accounts, fame({ first: 15, unlinked: 500 }, { "u-first": 5, "u-mail": 3, "u-idle": 900 }));
  assert.deepEqual(board.map(({ login, name, url, page, fame, gizlets }) => ({ login, name, url, page, fame, gizlets })), [
    { login: "first_x", name: "First", url: "https://x.com/first_x", page: "/github.com/first", fame: 20, gizlets: 2 },
    { login: "mail_x", name: "Mail", url: "https://x.com/mail_x", page: "/@mailonly", fame: 3, gizlets: 1 },
  ]);
  assert.deepEqual(contributorRanking("x", owners, [], fame({ first: 15 })), []);
});

test("Discord uses the verified stable id and the same Fame ranking", () => {
  const owners = [owner("first"), owner("second"), owner("invalid")];
  const accounts = [
    account("u-1", { github_login: "first", github_id: "1", discord_username: "first.discord", discord_id: "123456789012345678" }),
    account("u-2", { github_login: "second", github_id: "2", discord_username: "second", discord_id: "223456789012345678" }),
    account("u-3", { github_login: "invalid", github_id: "3", discord_username: "unsafe", discord_id: "../escape" }),
  ];
  const board = contributorRanking("discord", owners, accounts, fame({ first: 20, second: 40, invalid: 1000 }));
  assert.deepEqual(board.map((entry) => [entry.login, entry.fame, entry.url]), [
    ["second", 40, "https://discord.com/users/223456789012345678"],
    ["first.discord", 20, "https://discord.com/users/123456789012345678"],
  ]);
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

test("the official X profile must be explicitly configured as a valid profile", () => {
  assert.equal(officialProfile("x"), null);
  for (const url of ["https://x.com.evil.test/gizlet", "https://evil.test/gizlet", "http://x.com/gizlet", "https://x.com/gizlet/status/1", "https://user@x.com/gizlet", "https://x.com/gizlet?other=1"]) {
    assert.equal(officialProfile("x", url), null, url);
  }
  assert.equal(officialProfile("x", "https://twitter.com/gizlet/")!.url, "https://x.com/gizlet");
  assert.equal(officialProfile("x", "https://x.com/gizlet")!.page, "/github.com/gizlet");
  const owners = [owner("owner")];
  const accounts = [account("u", { github_login: "owner", github_id: "1", x_login: "official", x_id: "1" })];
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
  // All-time scope passes null thresholds and omits season tiers.
  assert.deepEqual(
    userFameRanking(owners, users, parts, null).map(({ rank, handle, fame, tier }) => ({ rank, handle, fame, tier })),
    [
      { rank: 1, handle: "Dev-GH", fame: 820, tier: null },
      { rank: 2, handle: "mochi", fame: 150, tier: null },
      { rank: 3, handle: "player-one", fame: 45, tier: null },
    ],
  );
});

test("userFameRanking guards renamed GitHub logins, breaks ties deterministically, and caps at 20", () => {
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
  // Even if the original developer has no handle (excluded from the board), the claimer still cannot steal their login's Fame.
  const noHandleDev = fameUser("u-dev", { name: "Original", handle: null, github_login: "renamed", github_id: "100" });
  assert.deepEqual(
    userFameRanking([], [noHandleDev, claimer], parts, DEFAULT_THRESHOLDS).map(({ handle, fame }) => ({ handle, fame })),
    [{ handle: "claimer", fame: 10 }],
  );

  // Tie-breakers: fame DESC, gizlets DESC, handle ASC (case-insensitive), top 20.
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
  const board = userFameRanking([], crowd, fame({}, scores), DEFAULT_THRESHOLDS);
  assert.equal(board.length, 20);
  assert.equal(board[0]!.rank, 1);
  assert.equal(board[19]!.rank, 20);
});
