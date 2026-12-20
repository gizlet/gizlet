import assert from "node:assert/strict";
import { test } from "node:test";
import { DMCA_EMAIL } from "../../src/dmca.ts";
import { LOCALES, MESSAGES } from "../../src/i18n.ts";
import { GAME_PLATFORMS } from "../../src/schema.ts";
import { render, sheet } from "../../public/static/app/views/gizlet.js";
import { launcherNotice } from "../../public/static/app/views/launcher-notice.js";

test("launcher notice covers every emulator platform, including the GBC variant", () => {
  const excluded = ["native", "port", "portmaster"];
  for (const platform of [...GAME_PLATFORMS, "gbc"]) {
    if (excluded.includes(platform)) continue;
    assert.match(String(launcherNotice(platform, MESSAGES.en, "en")), /role="note"/, platform);
  }
  for (const platform of [...excluded, "app", "all", "launcher", "unknown", "", null, undefined]) {
    assert.equal(launcherNotice(platform, MESSAGES.en, "en"), "", String(platform));
  }
});

const copy = {
  en: [
    "Only launcher information is shown. No downloads are available.",
    "May include ROMs uploaded by users.",
    "request that a listing be hidden or submit a DMCA takedown notice",
  ],
  "zh-CN": [
    "仅展示启动器信息，不提供下载。",
    "可能包含用户上传的 ROM。",
    "申请停止展示或提交 DMCA 下架通知",
  ],
  "zh-TW": [
    "僅顯示啟動器資訊，不提供下載。",
    "可能包含使用者上傳的 ROM。",
    "申請停止展示或提交 DMCA 下架通知",
  ],
  ja: [
    "ランチャーの情報のみを掲載しています。ダウンロードはできません。",
    "ユーザーがアップロードした ROM が含まれる場合があります。",
    "掲載停止を依頼するか、DMCA に基づく削除通知を提出できます",
  ],
} as const;

for (const lang of LOCALES) {
  const t = MESSAGES[lang];
  test(`launcher notice distinguishes both rows and keeps both contact options in ${lang}`, () => {
    const notice = String(launcherNotice("nes", t, lang));
    const [featured, all, rights] = copy[lang];
    assert.ok(notice.includes(`<strong>${t.home.sections.featured}</strong>${featured}`));
    assert.ok(notice.includes(`<strong>${t.community.explore.all}</strong>${all}`));
    assert.ok(notice.includes(`href="mailto:${DMCA_EMAIL}">${DMCA_EMAIL}</a>`));
    assert.ok(notice.includes(`href="/dmca?lang=${lang}#copyright-contact"`));
    for (const variant of ["note-wide", "note-small"]) {
      const segments = notice.matchAll(new RegExp(`<span class="${variant}">([^<]*)</span>`, "g"));
      assert.ok(Array.from(segments, (m) => m[1]).some((text) => text.includes(rights)), variant);
    }
    assert.doesNotMatch(notice, /\{email\}|\sstyle=/);
  });
}

test("launcher notice escapes labels and uses only a supported locale in the policy link", () => {
  const t = { ...MESSAGES.en, home: { sections: { featured: "<img>" } } };
  const notice = String(launcherNotice("gb", t, 'invalid" onclick="bad'));
  assert.match(notice, /<strong>&lt;img&gt;<\/strong>/);
  assert.match(notice, /href="\/dmca\?lang=en#copyright-contact"/);
  assert.doesNotMatch(notice, /<img>|onclick/);
});

const game = {
  repo: "github.com/owner/repo",
  name: "test",
  names: {},
  descriptions: {},
  kind: "app",
  category: "game",
  platform: "dc",
  publish: true,
  visibility: "listed",
  developer: { login: "owner", followers: null },
  likes: 0,
  comments: 0,
  thread: { comments: [] },
  updated_at: "2026-01-01T00:00:00Z",
  links: [],
  screenshots: [],
  controls: [],
  tags: [],
  packages: [],
  more: [],
};

test("detail and quick sheet each render one notice and retain the existing actions and compatibility badge", () => {
  for (const lang of LOCALES) {
    const context = { t: MESSAGES[lang], lang };
    const page = String(render({ ...game, requires_local_assets: true }, context));
    const quick = String(sheet({ ...game, play_url: `/play/${game.repo}` }, context));
    for (const view of [page, quick]) {
      assert.equal(view.match(/class="launcher-note"/g)?.length, 1, lang);
      assert.ok(view.includes(`href="/dmca?lang=${lang}#copyright-contact"`));
      assert.match(view, /class="cmd gz-get"/);
    }
    assert.ok(page.includes(`href="/dmca#game-compatibility">${context.t.share.localAssetsRequired}</a>`));
    assert.match(quick, /class="sheet-scroll"[\s\S]*class="launcher-note"[\s\S]*class="sheet-actions"/);
    assert.ok(quick.includes(`class="btn small sheet-open" href="/${game.repo}"`));
    assert.ok(quick.includes(`href="/play/${game.repo}" data-player-window`));
  }
});

test("other platforms and non-game entries keep their existing detail and sheet", () => {
  for (const fields of [{ platform: "native" }, { platform: "portmaster" }, { category: "app" }, { kind: "runtime" }]) {
    for (const view of [render, sheet]) {
      const result = String(view({ ...game, ...fields }, { t: MESSAGES.en, lang: "en" }));
      assert.doesNotMatch(result, /launcher-note|#copyright-contact/);
    }
  }
});
