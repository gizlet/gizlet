import assert from "node:assert/strict";
import { test } from "node:test";
import { contributorRanking, officialProfile, type Contribution, type LinkedHandle, type LinkedSocialAccount } from "../../src/contributor-ranking.ts";

const contribution = (login: string, fame: number, gizlets = 1): Contribution => ({ login, fame, gizlets, name: null, github_id: null });
const linked = (github_login: string, social_login: string, social_id = social_login, handle: string | null = null, user_id = `user-${github_login}`): LinkedSocialAccount => ({ user_id, github_login, github_id: "100", social_login, social_id, handle });

test("contributors rank by total Fame, then work count and login", () => {
  const rows = [contribution("zed", 10, 2), contribution("amy", 10, 2), contribution("many", 9, 30), contribution("best", 20)];
  assert.deepEqual(contributorRanking(rows, "github").map(({ rank, login, fame, gizlets }) => ({ rank, login, fame, gizlets })), [
    { rank: 1, login: "best", fame: 20, gizlets: 1 },
    { rank: 2, login: "amy", fame: 10, gizlets: 2 },
    { rank: 3, login: "zed", fame: 10, gizlets: 2 },
    { rank: 4, login: "many", fame: 9, gizlets: 30 },
  ]);
  assert.equal(contributorRanking(rows, "github")[0]!.url, "https://github.com/best");
});

test("X ranks verified bindings before applying the leaderboard limit", () => {
  const rows = Array.from({ length: 25 }, (_, index) => contribution(`owner-${index}`, 100 - index));
  rows.push(contribution("creator", 5, 2));
  const board = contributorRanking(rows, "x", [linked("Creator", "creator_x")]);
  assert.equal(board.length, 1);
  assert.deepEqual(board[0], { rank: 1, login: "creator_x", name: "creator", url: "https://x.com/creator_x", page: "/github.com/creator", fame: 5, gizlets: 2 });
  assert.equal(contributorRanking(rows, "github").length, 20);
});

test("X bindings cannot inherit a different GitHub identity or another owner's work", () => {
  const rows = [
    { ...contribution("reused", 1000), github_id: 200 },
    contribution("organization", 500),
    contribution("member", 10),
    contribution("bad-handle", 100),
  ];
  const accounts = [linked("reused", "reused_x"), linked("member", "member_x"), linked("bad-handle", "evil.example/")];
  assert.deepEqual(contributorRanking(rows, "x", accounts).map(({ login, fame }) => ({ login, fame })), [{ login: "member_x", fame: 10 }]);
  assert.deepEqual(contributorRanking(rows, "x"), []);
});

test("one X identity has one ranked row with combined verified contributions", () => {
  const rows = [contribution("first", 15, 2), contribution("second", 20, 1)];
  const board = contributorRanking(rows, "x", [linked("first", "creator", "200"), linked("second", "creator", "200")]);
  assert.equal(board.length, 1);
  assert.equal(board[0]!.fame, 35);
  assert.equal(board[0]!.gizlets, 3);
});

test("official entries stay separate from ranked contributors without reducing the limit", () => {
  const rows = [contribution("gizlet", 1, 5), ...Array.from({ length: 25 }, (_, index) => contribution(`creator-${index}`, 100 - index))];
  const official = officialProfile("github")!;
  assert.deepEqual(official, { rank: 0, official: true, name: "Gizlet", login: "gizlet", url: "https://github.com/gizlet", page: "/github.com/gizlet" });
  const others = contributorRanking(rows, "github", [], [official.url]);
  assert.equal(others.length, 20);
  assert.equal(others[0]!.rank, 1);
  assert.ok(others.every((entry) => entry.login !== "gizlet"));
  assert.match(officialProfile("discord")!.url, /^https:\/\/discord\.gg\//);
});

test("the official X profile must be explicitly configured as a valid profile", () => {
  assert.equal(officialProfile("x"), null);
  for (const url of ["https://x.com.evil.test/gizlet", "https://evil.test/gizlet", "http://x.com/gizlet", "https://x.com/gizlet/status/1", "https://user@x.com/gizlet", "https://x.com/gizlet?other=1"]) {
    assert.equal(officialProfile("x", url), null, url);
  }
  assert.equal(officialProfile("x", "https://twitter.com/gizlet/")!.url, "https://x.com/gizlet");
  assert.deepEqual(contributorRanking([contribution("owner", 50)], "x", [linked("owner", "official")], ["https://x.com/official"]), []);
});

test("Discord profiles use the verified stable id and follow the same Fame ranking", () => {
  const accounts = [linked("first", "first.discord", "123456789012345678"), linked("second", "second", "223456789012345678"), linked("invalid", "unsafe", "../escape")];
  const result = contributorRanking([contribution("first", 20), contribution("second", 40), contribution("invalid", 1000)], "discord", accounts);
  assert.deepEqual(result.map((entry) => [entry.login, entry.fame, entry.url]), [
    ["second", 40, "https://discord.com/users/223456789012345678"],
    ["first.discord", 20, "https://discord.com/users/123456789012345678"],
  ]);
  assert.deepEqual(contributorRanking([contribution("first", 20)], "discord"), []);
});

test("each entry opens its person page on the site, or its developer page without a verified account", () => {
  const rows = [{ ...contribution("Yan", 30), github_id: 100 }, { ...contribution("renamed", 20), github_id: 200 }, contribution("org", 10)];
  const handles: LinkedHandle[] = [
    { github_login: "yan", github_id: "100", handle: "yan-card" },
    // A later owner of a renamed login does not get its developer's entry.
    { github_login: "renamed", github_id: "999", handle: "impostor" },
  ];
  assert.deepEqual(contributorRanking(rows, "github", [], [], handles).map(({ login, url, page }) => ({ login, url, page })), [
    { login: "Yan", url: "https://github.com/Yan", page: "/@yan-card" },
    { login: "renamed", url: "https://github.com/renamed", page: "/github.com/renamed" },
    { login: "org", url: "https://github.com/org", page: "/github.com/org" },
  ]);
  const x = contributorRanking([contribution("first", 20), contribution("second", 10)], "x", [linked("first", "first_x", "1", "first-card"), linked("second", "second_x", "2")]);
  assert.deepEqual(x.map(({ url, page }) => ({ url, page })), [
    { url: "https://x.com/first_x", page: "/@first-card" },
    { url: "https://x.com/second_x", page: "/github.com/second" },
  ]);
  assert.equal(officialProfile("x", "https://x.com/gizlet")!.page, "/github.com/gizlet");
  assert.equal(officialProfile("discord")!.page, "/github.com/gizlet");
});

test("a hosted owner's entry is its account's: its page, name and linked GitHub, found by account and not by handle", () => {
  const prof = { user_id: "user-prof-gh", name: "Prof", handle: "almanac-new", github_login: "prof-gh" };
  const rows: Contribution[] = [
    { ...contribution("almanac", 56), hosted: prof },
    { ...contribution("emailonly", 40), hosted: { user_id: "user-mail", name: "Mail Dev", handle: "EmailOnly", github_login: null } },
    // Created under the handle the account had then.
    { ...contribution("almanac-old", 30), hosted: prof },
  ];
  // Another account's GitHub login that happens to be the handle gets nothing of it.
  const handles: LinkedHandle[] = [{ github_login: "almanac", github_id: "100", handle: "someone-else" }];
  assert.deepEqual(contributorRanking(rows, "github", [], [], handles).map(({ login, name, url, page }) => ({ login, name, url, page })), [
    { login: "almanac", name: "Prof", url: "https://github.com/prof-gh", page: "/@almanac-new" },
    { login: "emailonly", name: "Mail Dev", url: null, page: "/@EmailOnly" },
    { login: "almanac-old", name: "Prof", url: "https://github.com/prof-gh", page: "/@almanac-new" },
  ]);
  const accounts = [linked("prof-gh", "prof_x", "7", "almanac-new"), linked("almanac", "impostor_x", "8", "someone-else")];
  const x = contributorRanking([...rows, contribution("prof-gh", 100)], "x", accounts);
  assert.deepEqual(x.map(({ login, name, url, page, fame, gizlets }) => ({ login, name, url, page, fame, gizlets })), [
    { login: "prof_x", name: "Prof", url: "https://x.com/prof_x", page: "/@almanac-new", fame: 186, gizlets: 3 },
  ]);
});

test("a hosted owner's X and Discord profiles are its account's, even when another account holds its GitHub login", () => {
  const owner = { user_id: "owner", name: "Owner", handle: "owner-card", github_login: "renamed" };
  const rows: Contribution[] = [{ ...contribution("owner-card", 30), hosted: owner }, { ...contribution("mailonly", 20), hosted: { user_id: "mail", name: "Mail", handle: "mailonly", github_login: null } }];
  const accounts: LinkedSocialAccount[] = [
    // A later owner of the renamed GitHub login, with its own X and the same githubLogin.
    { user_id: "claimer", github_login: "renamed", github_id: "999", social_login: "claimer_x", social_id: "1", handle: "claimer" },
    { user_id: "owner", github_login: "renamed", github_id: "100", social_login: "owner_x", social_id: "2", handle: "owner-card" },
    // Without GitHub linked, a hosted owner's X still counts.
    { user_id: "mail", github_login: null, github_id: null, social_login: "mail_x", social_id: "3", handle: "mailonly" },
  ];
  for (const order of [accounts, [...accounts].reverse()]) {
    assert.deepEqual(contributorRanking(rows, "x", order).map(({ login, page, fame }) => ({ login, page, fame })), [
      { login: "owner_x", page: "/@owner-card", fame: 30 },
      { login: "mail_x", page: "/@mailonly", fame: 20 },
    ]);
  }
  // A GitHub owner's row takes the account whose GitHub id is the developer's, whichever comes first.
  const github = [{ ...contribution("renamed", 50), github_id: 100 }];
  for (const order of [accounts, [...accounts].reverse()]) {
    assert.deepEqual(contributorRanking(github, "x", order).map(({ login }) => login), ["owner_x"]);
  }
});
