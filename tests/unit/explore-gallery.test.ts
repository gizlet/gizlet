import assert from "node:assert/strict";
import { test } from "node:test";
import { LOCALES, MESSAGES } from "../../src/i18n.ts";
import { href, render, styles } from "../../public/static/app/views/explore.js";
import { viewSheets } from "../../public/static/app/layout.js";

const game = {
  repo: "gizlet.io/owner/blue",
  color: "#907abd",
  name: 'Blue & "sky"', names: { "zh-CN": "蓝天" },
  kind: "app", category: "game", platform: "gb", version: "1.0.0",
  genres: ["Racing"], description: '<img src="unsafe">',
  cover_url: "https://gizlet.io/assets/cover.webp?rev=2.77", icon_url: "https://gizlet.io/assets/icon.webp",
  screenshots: ["https://gizlet.io/assets/screenshot-1.webp"],
  play_url: "/play/gizlet.io/owner/blue", awesome: true,
};
const other = { ...game, repo: "github.com/someone/green", color: "#12734a", cover_url: null, icon_url: null };
const page = {
  f: { kind: "app", category: "game", platform: "gb", sort: "default", picks: false },
  counts: { all: 10, games: 7, apps: 1, services: 1, launchers: 1, shown: 1 },
  platforms: [{ id: "native", n: 6 }, { id: "gb", n: 1 }],
  filters: { tags: [], totals: {} }, genres: { game: [], app: [], service: [] },
  hasPlatforms: true, featured: [game], gizlets: [game],
};

for (const lang of LOCALES) {
  const t = MESSAGES[lang];
  test(`Explore keeps its platform, notice, featured information and all results in order in ${lang}`, () => {
    const source = String(render(page, { t, lang }));
    const parts = ["data-platform-selector", 'class="launcher-note"', 'id="featured"', 'id="all-gizlets"', 'class="carts"'].map((key) => source.indexOf(key));
    assert.ok(parts.every((at, i) => at >= 0 && (!i || at > parts[i - 1]!)));
    const shelf = source.slice(parts[2], parts[3]);
    assert.match(shelf, /gallery-spotlight/);
    assert.match(shelf, /GB \/ GBC/);
    assert.match(shelf, /href="\/owner\/blue" data-sheet="gizlet.io\/owner\/blue"/);
    assert.match(shelf, /class="gallery-cover"><img [^>]+cover.webp\?rev=2\.77/);
    assert.match(shelf, /class="gallery-loose" hidden><span><img [^>]+icon.webp/);
    assert.match(shelf, /&lt;img src=&quot;unsafe&quot;&gt;/);
    assert.match(shelf, /data-model="\{&quot;repo&quot;/);
    assert.doesNotMatch(shelf, /<img src="unsafe"|\sstyle=|\/play\/|\/install|\.gzl\b|undefined|\{group\}/);
    assert.equal(source.match(/data-bookmark="gizlet.io\/owner\/blue"/g)?.length, 2);
    assert.match(source, /data-saved-scope/);
    assert.match(source, /data-saved-signin href="\/login"/);
    assert.match(source, /role="alert" data-saved-alert hidden/);
    for (const mode of ["covers", "boxes", "loose"]) assert.ok(shelf.includes(`data-mode="${mode}"`));
    if (lang === "zh-CN") assert.ok(shelf.includes("蓝天"));
    if (lang === "en") assert.ok(shelf.includes("Blue &amp; &quot;sky&quot;"));
  });
}

test("expanded featured pagination keeps the platform, genre and device, independent of the ordinary cursor", () => {
  const ctx = { t: MESSAGES.en, lang: "en" };
  const f = { ...page.f, device: "handheld", genre: "racing", sort: "likes" };
  assert.equal(href(f), "/explore?kind=app&category=game&platform=gb&genre=racing&device=handheld&sort=likes");
  const data = { ...page, f, moreFeatured: true, featured: [other, game] };
  const preview = String(render(data, ctx));
  assert.ok(preview.includes("&amp;awesome=1&amp;sort=likes#featured"));
  assert.match(preview, /href="\/github.com\/someone\/green"/);
  assert.doesNotMatch(preview, /gallery-spotlight/);
  assert.ok(styles(data).some((style: string) => style.includes("12734a")));
  const expanded = String(render({ ...data, onlyFeatured: true, featureCursor: "next/title", gizlets: [] }, ctx));
  assert.match(expanded, /awesome=1&amp;sort=likes&amp;cursor=next%2Ftitle#featured/);
  assert.doesNotMatch(expanded, /id="all-gizlets"|class="carts"/);
  assert.match(expanded, /Back to all/);
  assert.deepEqual(viewSheets("home", "123"), []);
  assert.ok(viewSheets("explore", "123").includes("/static/v-123/game-box.css"));
});

test("a search stays compact, and a root platform link takes the user into games", () => {
  const ctx = { t: MESSAGES.en, lang: "en" };
  const root = { ...page, f: { sort: "default", picks: false }, gamePlatforms: page.platforms };
  assert.match(String(render(root, ctx)), /href="\/explore\?kind=app&amp;category=game&amp;platform=gb" data-platform="gb" data-total="1"/);
  const search = String(render({ ...root, f: { ...root.f, q: "blue" }, featured: [] }, ctx));
  assert.doesNotMatch(search, /data-platform-selector|id="featured"|launcher-note/);
  assert.match(search, /class="carts"/);
});
