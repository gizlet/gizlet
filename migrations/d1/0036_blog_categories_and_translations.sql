-- Recategorize gizlet-os (to news) and earn-fame (to users), and add missing en/zh-TW/ja translations to publish-a-playable-gizlet.

-- Move gizlet-os from users to news (both draft and published copy).
UPDATE blog_posts
SET category = CASE WHEN slug = 'gizlet-os' AND category = 'users' THEN 'news' ELSE category END,
    published_category = CASE WHEN published_slug = 'gizlet-os' AND published_category = 'users' THEN 'news' ELSE published_category END,
    revision = revision + 1,
    updated_at = unixepoch() * 1000,
    revised_at = CASE WHEN published_slug = 'gizlet-os' AND published_category = 'users' THEN unixepoch() * 1000 ELSE revised_at END
WHERE (slug = 'gizlet-os' AND category = 'users') OR (published_slug = 'gizlet-os' AND published_category = 'users');

-- Move earn-fame from developers to users (both draft and published copy).
UPDATE blog_posts
SET category = CASE WHEN slug = 'earn-fame' AND category = 'developers' THEN 'users' ELSE category END,
    published_category = CASE WHEN published_slug = 'earn-fame' AND published_category = 'developers' THEN 'users' ELSE published_category END,
    revision = revision + 1,
    updated_at = unixepoch() * 1000,
    revised_at = CASE WHEN published_slug = 'earn-fame' AND published_category = 'developers' THEN unixepoch() * 1000 ELSE revised_at END
WHERE (slug = 'earn-fame' AND category = 'developers') OR (published_slug = 'earn-fame' AND published_category = 'developers');

-- Add en, zh-TW and ja translations to publish-a-playable-gizlet while keeping its zh-CN copy intact.
UPDATE blog_posts
SET translation_key = '670f822eb1649a5ca16b213cbca0cd55a7ee24a5f9ac5c7c540ac1ec45296c7c',
    published_translation_key = CASE WHEN published_slug = 'publish-a-playable-gizlet' AND published_translation_key = '' THEN '670f822eb1649a5ca16b213cbca0cd55a7ee24a5f9ac5c7c540ac1ec45296c7c' ELSE published_translation_key END,
    revision = revision + 1,
    updated_at = unixepoch() * 1000,
    revised_at = CASE WHEN published_slug = 'publish-a-playable-gizlet' AND published_translation_key = '' THEN unixepoch() * 1000 ELSE revised_at END
WHERE slug = 'publish-a-playable-gizlet' AND source_locale = 'zh-CN' AND translation_key = '';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'en',
  'Publish one Gizlet game to the web, desktop and handhelds',
  'Use gizlet-dev to give a new game or an existing repository a playable web build, Mac and Windows installers, and handheld Store packages.',
  '## Let a friend play a round first

When starting a new game, tell your coding assistant: "Use https://github.com/gizlet/skill to build a game. I want a web page I can send to friends to play right away, standalone Mac and Windows builds, and a release on the Gizlet Store." If you already have a game repository, give the same publishing request inside it.

## Play on the web

Have your assistant build a browser version from the same game rules, with keyboard and touch support. In your GitHub repository, set **Settings → Pages → Source** to **GitHub Actions**. Each push to `main` builds the web game, plays through a round in a browser test, and deploys it. Share the deployed URL with friends so they can open it and play immediately.

## Desktop downloads and the Gizlet Store

When you are ready for a stable release, bump `version` in `gizlet.toml`. Mac players can download a DMG from GitHub Releases, and Windows players can download an installer. Players using the Gizlet Launcher can install the right package for their device straight from the Store. Handhelds, Apple Silicon Macs, Intel Macs, and Windows x64 PCs each have their own `.gzl` package.

## Walk through the release yourself first

Finish a full round in the browser build. Download the new files from the Release, install and launch the game on both desktop platforms, and install it once through the Launcher. Open the cartridge in the Store and verify that both **Play online** and local installation point to your release.

[View the workflow templates and distribution guide](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/distribution.md)

## Try Overeaten

Pick a character in a conveyor-belt sushi bar, walk up to the belt, and press confirm to grab a plate. Click **Play online** in the cartridge details to open the handheld player window. The controls and keyboard mapping sit below the screen, so you can play with arrow keys, Enter, or touch.

- [Open the official cartridge to play online or install](https://gizlet.io/github.com/gizlet/overeaten)
- [Open the web version directly](https://gizlet.github.io/overeaten/)
- [Download for Mac (Apple Silicon and Intel)](https://github.com/gizlet/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-macOS-universal.dmg)
- [Download the Windows x64 installer](https://github.com/gizlet/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-Windows-x64.exe)
- [View the template repository and release workflow](https://github.com/idy/overeaten)

This release''s Mac package is ad-hoc signed and the Windows installer is unsigned, so your operating system may display a publisher warning.'
FROM blog_posts
WHERE slug = 'publish-a-playable-gizlet' AND translation_key = '670f822eb1649a5ca16b213cbca0cd55a7ee24a5f9ac5c7c540ac1ec45296c7c';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'zh-TW',
  '把同一款 Gizlet 遊戲發佈到網頁、電腦和掌機',
  '用 gizlet-dev 為新遊戲或現有倉庫加上網頁試玩、Mac 與 Windows 安裝程式，以及掌機商店套件。',
  '## 讓朋友先玩一局

新建遊戲時，告訴開發助手：「使用 https://github.com/gizlet/skill 建立遊戲。我要一個傳給朋友就能直接玩的網頁、可以單獨安裝的 Mac 和 Windows 版，也要發佈到 Gizlet Store。」如果已經有遊戲倉庫，直接在倉庫裡提出同樣的發佈需求即可。

## 網頁試玩

先讓助手用同一套遊戲規則做出瀏覽器版本，支援鍵盤和觸控。把 GitHub 倉庫的 **Settings → Pages → Source** 設為 **GitHub Actions**。Pages 工作流程會在 `main` 更新時建置遊戲、在瀏覽器裡跑通一局，再自動部署。把部署後的網址傳給朋友，點開就能玩。

## 桌面下載與 Gizlet Store

發佈正式版時，更新 `gizlet.toml` 裡的版本號。Mac 玩家從 GitHub Release 下載 DMG，Windows 玩家下載安裝程式。使用 Gizlet Launcher 的玩家可以直接從 Store 安裝適合自己裝置的遊戲套件。掌機、Apple Silicon Mac、Intel Mac 和 Windows x64 分別需要對應的 `.gzl`。

## 發佈前自己走一遍

在網頁版實際完成一局。從 Release 下載剛發佈的檔案，在兩種系統上分別安裝並進入遊戲，再從 Launcher 安裝一次。打開商店裡的卡帶，確認線上試玩和本機安裝都指向自己的作品。

[查看工作流程範本與發佈指南](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/distribution.md)

## 試玩《自助大胃王》

在迴轉壽司店選一位主角，走到輸送帶旁按確認鍵拿一盤壽司。點擊詳情裡的「線上玩」開啟掌機視窗。螢幕下方有按鍵和鍵盤對應，可以用方向鍵、Enter 或觸控遊玩。

- [開啟官方卡帶，選擇「線上玩」或安裝](https://gizlet.io/github.com/gizlet/overeaten)
- [直接開啟網頁版](https://gizlet.github.io/overeaten/)
- [下載 Mac 版，支援 Apple Silicon 和 Intel](https://github.com/gizlet/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-macOS-universal.dmg)
- [下載 Windows x64 安裝程式](https://github.com/gizlet/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-Windows-x64.exe)
- [查看範本倉庫與發佈工作流程](https://github.com/idy/overeaten)

這個版本的 Mac 安裝套件使用臨時簽署，Windows 安裝程式未簽署。系統可能會顯示發行者驗證提示。'
FROM blog_posts
WHERE slug = 'publish-a-playable-gizlet' AND translation_key = '670f822eb1649a5ca16b213cbca0cd55a7ee24a5f9ac5c7c540ac1ec45296c7c';

INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT id, translation_key, 'ja',
  'ひとつの Gizlet ゲームを Web・PC・携帯機へ同時に公開する',
  'gizlet-dev を使って、新しいゲームや既存のリポジトリに Web 試遊版、Mac・Windows インストーラー、携帯機向け Store パッケージをまとめて用意する方法です。',
  '## まずは友だちに 1 プレイ遊んでもらう

新しくゲームを作るときは、開発アシスタントにこう伝えてください。「https://github.com/gizlet/skill を使ってゲームを作って。友だちに送ってすぐ遊べる Web 版、単体でインストールできる Mac・Windows 版、そして Gizlet Store への公開まで対応して。」すでにリポジトリがある場合は、そのリポジトリの中で同じように頼めば大丈夫です。

## Web で試遊できるようにする

同じゲームロジックから、キーボードとタッチ操作に対応したブラウザ版を作ってもらいます。GitHub リポジトリの **Settings → Pages → Source** を **GitHub Actions** に設定すると、`main` が更新されるたびに Pages ワークフローがゲームをビルドし、ブラウザで 1 プレイ通してテストしたうえでデプロイします。公開された URL を友だちに送れば、開くだけですぐ遊べます。

## デスクトップ版ダウンロードと Gizlet Store

正式版を公開するときは、`gizlet.toml` のバージョン番号を更新します。Mac ユーザーは GitHub Release から DMG を、Windows ユーザーはインストーラーをダウンロードできます。Gizlet Launcher を入れている人は、Store から自分の端末に合ったパッケージをそのままインストールできます。携帯機、Apple Silicon Mac、Intel Mac、Windows x64 には、それぞれ対応する `.gzl` パッケージが必要です。

## 公開前にひと通り自分で確認する

Web 版で最後まで 1 プレイ遊んでみます。Release から公開したファイルを取り、Mac と Windows の両方でインストールして起動し、さらに Launcher からも 1 回インストールして確かめます。Store のカートリッジを開き、オンラインプレイとローカルインストールがどちらも自分の作品に向いていることを確認してください。

[ワークフローテンプレートと配布ガイドを見る](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/distribution.md)

## 『Overeaten（自助大胃王）』を遊んでみる

回転寿司のお店で主人公を選び、レーンのそばで決定ボタンを押してお皿を取ります。詳細画面の「オンラインで遊ぶ」をクリックすると携帯機ウィンドウが開きます。画面の下にボタンとキーボード割り当てが表示されるので、矢印キー・Enter・タッチ操作で遊べます。

- [公式カートリッジを開いて「オンラインで遊ぶ」またはインストール](https://gizlet.io/github.com/gizlet/overeaten)
- [Web 版を直接開く](https://gizlet.github.io/overeaten/)
- [Mac 版をダウンロード（Apple Silicon / Intel 対応）](https://github.com/gizlet/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-macOS-universal.dmg)
- [Windows x64 インストーラーをダウンロード](https://github.com/gizlet/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-Windows-x64.exe)
- [テンプレートリポジトリと公開ワークフローを見る](https://github.com/idy/overeaten)

このバージョンの Mac パッケージはアドホック署名、Windows インストーラーは未署名のため、OS によっては発行元の確認メッセージが表示されることがあります。'
FROM blog_posts
WHERE slug = 'publish-a-playable-gizlet' AND translation_key = '670f822eb1649a5ca16b213cbca0cd55a7ee24a5f9ac5c7c540ac1ec45296c7c';
