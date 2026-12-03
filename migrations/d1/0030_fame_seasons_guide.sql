-- The Fame guide (/blog/earn-fame) for seasons of Fame (0029_fame_seasons.sql): what earns Fame and
-- what does not, seasons and tiers, pages and cards, and the leaderboard. Only the article 0026 seeded
-- is rewritten, while staff have not edited or withdrawn it: an edited one stays as its editors left it.
-- Moving it to translation_key earn-fame-v2 drops its earn-fame-v1 translations (0017's trigger).
UPDATE blog_posts SET
  title = 'Earn Fame: seasons, cards and the contributor leaderboard',
  summary = 'Fame counts what people do on gizlets in the handheld Store, season by season. Here is what earns it, what does not, and how your card shows it.',
  body = 'Fame is Gizlet''s reputation for players and developers. It counts only what Gizlet''s servers can confirm, it starts again every season, and your card at gizlet.io/@your-handle shows this season''s.

# What earns Fame

Each action earns Fame for the person who does it and for the gizlet, whose Fame goes to its developer:

- **Download** a gizlet: you +1, the gizlet +1
- **Like** it: you +1, the gizlet +5
- **Comment** on it: you +2, the gizlet +10
- **Rate** it: you +1
- It **joins the handheld Store**: the gizlet +50
- Curators mark it **awesome**: the gizlet +100

Each kind of action counts **once a season** for each person and gizlet. Downloading the same gizlet ten times counts once, and so does liking it again after taking the like back. The next season counts it again. Joining the Store and the awesome mark count once per gizlet, ever.

For example, when someone downloads, likes and comments on your listed gizlet, they earn 1 + 1 + 2 = **4 Fame** and you earn 1 + 5 + 10 = **16 Fame**.

# What does not count

- Anything done on a gizlet before it joins the handheld Store. Once it is listed, what people did in the 30 days before counts.
- Anything a gizlet''s developers do on it: its GitHub owner, and the admins and maintainers of its repository.
- A handheld''s downloads while it is not signed in. Sign it in at [gizlet.io/device](/device) and its downloads of the last 30 days count for your account.
- Replies to comments, and playing, on a handheld or on the web.

Taking back a like or deleting a comment does not take away Fame already earned.

# Your Fame

Your Fame this season is what you earned yourself plus what the gizlets in your own GitHub repositories earned. Gizlets in an organization''s repositories stay with the organization. Link GitHub in [Account → Security](/account#security). Unlinking it removes your gizlets'' Fame from the current season.

# Seasons and tiers

Season 0 is running now. Later seasons last about a month. Your card''s finish follows your Fame this season: Graphite from 0, Bronze from 100, Silver from 300, Gold from 800, Platinum from 2,000, Black gold from 5,000 and Prism from 10,000. The thresholds may change for Season 1, based on Season 0.

When a season ends, its totals are kept for good, so its card stays on your page. A gizlet''s flame adds up every season.

Likes, comments, ratings, listings and awesome marks from before seasons began count in Season 0. Earlier downloads were only kept as a total, with nobody to credit, so they count in gizlets'' flames but in nobody''s Season 0.

# Your page and card

Choose your handle in [Account → Fame](/account#fame). With GitHub linked, your GitHub login is your handle by default, and the card says **GitHub verified** while they match. Your page at gizlet.io/@handle shows your card, your gizlets and what you did lately. Turn the card over to see how many games you collected this season and your gizlets'' downloads and likes. Download either side as a PNG to share it.

Account → Fame also lists everything Fame recorded for you in the last 30 days, and why anything did not count.

# The contributor leaderboard

The X, GitHub and Discord leaderboards rank the developers of public gizlets by this season''s Fame; switch to all time to add up every season. The official Gizlet account is listed as number **0** and never ranked. X and Discord list only people who linked that account and GitHub to the same Gizlet account.',
  tags = '["fame","seasons"]',
  translation_key = 'earn-fame-v2',
  published_title = 'Earn Fame: seasons, cards and the contributor leaderboard',
  published_summary = 'Fame counts what people do on gizlets in the handheld Store, season by season. Here is what earns it, what does not, and how your card shows it.',
  published_body = 'Fame is Gizlet''s reputation for players and developers. It counts only what Gizlet''s servers can confirm, it starts again every season, and your card at gizlet.io/@your-handle shows this season''s.

# What earns Fame

Each action earns Fame for the person who does it and for the gizlet, whose Fame goes to its developer:

- **Download** a gizlet: you +1, the gizlet +1
- **Like** it: you +1, the gizlet +5
- **Comment** on it: you +2, the gizlet +10
- **Rate** it: you +1
- It **joins the handheld Store**: the gizlet +50
- Curators mark it **awesome**: the gizlet +100

Each kind of action counts **once a season** for each person and gizlet. Downloading the same gizlet ten times counts once, and so does liking it again after taking the like back. The next season counts it again. Joining the Store and the awesome mark count once per gizlet, ever.

For example, when someone downloads, likes and comments on your listed gizlet, they earn 1 + 1 + 2 = **4 Fame** and you earn 1 + 5 + 10 = **16 Fame**.

# What does not count

- Anything done on a gizlet before it joins the handheld Store. Once it is listed, what people did in the 30 days before counts.
- Anything a gizlet''s developers do on it: its GitHub owner, and the admins and maintainers of its repository.
- A handheld''s downloads while it is not signed in. Sign it in at [gizlet.io/device](/device) and its downloads of the last 30 days count for your account.
- Replies to comments, and playing, on a handheld or on the web.

Taking back a like or deleting a comment does not take away Fame already earned.

# Your Fame

Your Fame this season is what you earned yourself plus what the gizlets in your own GitHub repositories earned. Gizlets in an organization''s repositories stay with the organization. Link GitHub in [Account → Security](/account#security). Unlinking it removes your gizlets'' Fame from the current season.

# Seasons and tiers

Season 0 is running now. Later seasons last about a month. Your card''s finish follows your Fame this season: Graphite from 0, Bronze from 100, Silver from 300, Gold from 800, Platinum from 2,000, Black gold from 5,000 and Prism from 10,000. The thresholds may change for Season 1, based on Season 0.

When a season ends, its totals are kept for good, so its card stays on your page. A gizlet''s flame adds up every season.

Likes, comments, ratings, listings and awesome marks from before seasons began count in Season 0. Earlier downloads were only kept as a total, with nobody to credit, so they count in gizlets'' flames but in nobody''s Season 0.

# Your page and card

Choose your handle in [Account → Fame](/account#fame). With GitHub linked, your GitHub login is your handle by default, and the card says **GitHub verified** while they match. Your page at gizlet.io/@handle shows your card, your gizlets and what you did lately. Turn the card over to see how many games you collected this season and your gizlets'' downloads and likes. Download either side as a PNG to share it.

Account → Fame also lists everything Fame recorded for you in the last 30 days, and why anything did not count.

# The contributor leaderboard

The X, GitHub and Discord leaderboards rank the developers of public gizlets by this season''s Fame; switch to all time to add up every season. The official Gizlet account is listed as number **0** and never ranked. X and Discord list only people who linked that account and GitHub to the same Gizlet account.',
  published_tags = '["fame","seasons"]',
  published_translation_key = 'earn-fame-v2',
  revision = revision + 1,
  revised_at = unixepoch() * 1000,
  updated_at = unixepoch() * 1000
WHERE slug = 'earn-fame' AND published_slug = 'earn-fame' AND created_by = 'system:fame-guide' AND updated_by = 'system:fame-guide'
  AND translation_key = 'earn-fame-v1' AND published_translation_key = 'earn-fame-v1';

WITH copies(locale, title, summary, body) AS (
  VALUES
    ('zh-CN', '获得 Fame：赛季、卡片和贡献榜', 'Fame 按赛季统计大家在掌机商店作品上的动作。这里说明哪些动作得分、哪些不算，以及卡片怎样显示你的 Fame。', 'Fame 是 Gizlet 上玩家和开发者的声望。它只统计 Gizlet 服务器能确认的动作，每个赛季重新计算。你在 gizlet.io/@用户名 的卡片显示本赛季的 Fame。

# 怎样获得 Fame

每个动作同时给做动作的人和作品加分，作品的分归它的开发者：

- **下载**作品：你 +1，作品 +1
- **点赞**：你 +1，作品 +5
- **评论**：你 +2，作品 +10
- **打星**：你 +1
- 作品**上架掌机商店**：作品 +50
- 作品被编辑**标为 Awesome**：作品 +100

同一个人对同一部作品的同一种动作，**每个赛季只算一次**。同一部作品下载十次只算一次，取消点赞后再点也只算一次，下个赛季可以再算。上架和 Awesome 每部作品只算一次。

例如，有人下载、点赞并评论了你已上架的作品，他得 1 + 1 + 2 = **4 Fame**，你得 1 + 5 + 10 = **16 Fame**。

# 哪些不计分

- 作品上架掌机商店之前的动作。上架时，之前 30 天的动作会补算。
- 作品开发者自己的动作，包括 GitHub 仓库主人以及仓库的 admin 和 maintainer。
- 掌机登录之前的下载。在 [gizlet.io/device](/device) 登录掌机后，它最近 30 天的下载会计入你的账号。
- 回复评论和游玩，包括网页试玩。

取消点赞或删除评论，不会扣掉已经得到的分。

# 你的 Fame

你本赛季的 Fame 是你自己动作得的分，加上你 GitHub 个人仓库里作品得的分。组织仓库的作品归组织。在[账号 → 安全](/account#security)关联 GitHub；解除关联后，作品的分会从本赛季移出。

# 赛季和等级

现在是第 0 赛季，之后每个赛季大约一个月。卡片的材质随本赛季 Fame 升级：石墨 0 起，青铜 100 起，白银 300 起，黄金 800 起，铂金 2,000 起，黑金 5,000 起，幻彩 10,000 起。第 1 赛季开始前，门槛可能按第 0 赛季的数据调整。

赛季结束后，成绩永久保存，那一季的卡片会一直留在你的主页上。作品的火焰累计所有赛季。

赛季开始前的点赞、评论、打星、上架和 Awesome 计入第 0 赛季。之前的下载只有总数，看不出是谁下载的，所以只计入作品的火焰，不计入任何人的第 0 赛季。

# 个人主页和卡片

在[账号 → Fame](/account#fame)设置用户名。关联了 GitHub 的话，默认用你的 GitHub 用户名；两者一致时，卡片显示 **GitHub 已验证**。你的主页 gizlet.io/@用户名 展示卡片、你的作品和最近动态。翻到卡片背面，可以看到本赛季收集了多少款游戏，以及你的作品被下载和被点赞的次数。正反面都能下载 PNG 分享。

账号 → Fame 还列出最近 30 天记下的每个动作，以及没有计分的原因。

# 贡献榜

X、GitHub 和 Discord 的贡献榜按本赛季 Fame 给公开作品的开发者排名，也可以切换到历史总榜。Gizlet 官方账号固定是 **0** 号，不参与排名。X 和 Discord 只列出把该账号和 GitHub 关联到同一个 Gizlet 账号的人。'),
    ('zh-TW', '獲得 Fame：賽季、卡片和貢獻榜', 'Fame 按賽季統計大家在掌機商店作品上的動作。這裡說明哪些動作得分、哪些不算，以及卡片怎樣顯示你的 Fame。', 'Fame 是 Gizlet 上玩家和開發者的聲望。它只統計 Gizlet 伺服器能確認的動作，每個賽季重新計算。你在 gizlet.io/@使用者名稱 的卡片顯示本賽季的 Fame。

# 怎樣獲得 Fame

每個動作同時為做動作的人和作品加分，作品的分歸它的開發者：

- **下載**作品：你 +1，作品 +1
- **按讚**：你 +1，作品 +5
- **留言**：你 +2，作品 +10
- **評分**：你 +1
- 作品**上架掌機商店**：作品 +50
- 作品被編輯**標為 Awesome**：作品 +100

同一個人對同一部作品的同一種動作，**每個賽季只算一次**。同一部作品下載十次只算一次，取消按讚後再按也只算一次，下個賽季可以再算。上架和 Awesome 每部作品只算一次。

例如，有人下載、按讚並留言給你已上架的作品，他得 1 + 1 + 2 = **4 Fame**，你得 1 + 5 + 10 = **16 Fame**。

# 哪些不計分

- 作品上架掌機商店之前的動作。上架時，之前 30 天的動作會補算。
- 作品開發者自己的動作，包括 GitHub 倉庫擁有者以及倉庫的 admin 和 maintainer。
- 掌機登入之前的下載。在 [gizlet.io/device](/device) 登入掌機後，它最近 30 天的下載會計入你的帳號。
- 回覆留言和遊玩，包括網頁試玩。

取消按讚或刪除留言，不會扣掉已經得到的分。

# 你的 Fame

你本賽季的 Fame 是你自己動作得的分，加上你 GitHub 個人倉庫裡作品得的分。組織倉庫的作品歸組織。在[帳號 → 安全性](/account#security)連結 GitHub；解除連結後，作品的分會從本賽季移出。

# 賽季和等級

現在是第 0 賽季，之後每個賽季大約一個月。卡片的材質隨本賽季 Fame 升級：石墨 0 起，青銅 100 起，白銀 300 起，黃金 800 起，鉑金 2,000 起，黑金 5,000 起，幻彩 10,000 起。第 1 賽季開始前，門檻可能依第 0 賽季的資料調整。

賽季結束後，成績永久保存，那一季的卡片會一直留在你的頁面上。作品的火焰累計所有賽季。

賽季開始前的按讚、留言、評分、上架和 Awesome 計入第 0 賽季。之前的下載只有總數，看不出是誰下載的，所以只計入作品的火焰，不計入任何人的第 0 賽季。

# 個人頁面和卡片

在[帳號 → Fame](/account#fame)設定使用者名稱。連結了 GitHub 的話，預設使用你的 GitHub 使用者名稱；兩者一致時，卡片顯示 **GitHub 已驗證**。你的頁面 gizlet.io/@使用者名稱 展示卡片、你的作品和最近動態。翻到卡片背面，可以看到本賽季收集了多少款遊戲，以及你的作品被下載和被按讚的次數。正反面都能下載 PNG 分享。

帳號 → Fame 還列出最近 30 天記下的每個動作，以及沒有計分的原因。

# 貢獻榜

X、GitHub 和 Discord 的貢獻榜按本賽季 Fame 為公開作品的開發者排名，也可以切換到歷史總榜。Gizlet 官方帳號固定是 **0** 號，不參與排名。X 和 Discord 只列出把該帳號和 GitHub 連結到同一個 Gizlet 帳號的人。'),
    ('ja', 'Fame を獲得する：シーズン、カード、貢献ランキング', 'Fame は携帯機ストアの gizlet へのアクションをシーズンごとに集計します。何が Fame になり、何がならないか、そしてカードでの表示を説明します。', 'Fame は Gizlet でのプレイヤーと開発者の評判です。Gizlet のサーバーが確認できるアクションだけを数え、シーズンごとにリセットされます。gizlet.io/@ハンドル のカードには今シーズンの Fame が表示されます。

# Fame を獲得するには

アクションごとに、した人と gizlet の両方に Fame が入ります。gizlet の Fame はその開発者のものです。

- gizlet を**ダウンロード**：あなた +1、gizlet +1
- **いいね**：あなた +1、gizlet +5
- **コメント**：あなた +2、gizlet +10
- **評価**：あなた +1
- gizlet が**携帯機ストアに掲載**：gizlet +50
- キュレーターが **Awesome に指定**：gizlet +100

同じ人が同じ gizlet に同じ種類のアクションをしても、**1 シーズンに 1 回**だけ数えます。同じ gizlet を 10 回ダウンロードしても、いいねを取り消してもう一度いいねしても 1 回です。次のシーズンにはまた数えます。掲載と Awesome は gizlet ごとに一度きりです。

たとえば、掲載中のあなたの gizlet を誰かがダウンロードし、いいねしてコメントすると、その人は 1 + 1 + 2 = **4 Fame**、あなたは 1 + 5 + 10 = **16 Fame** を獲得します。

# 数えないもの

- 携帯機ストアに掲載される前の gizlet へのアクション。掲載された時点で、その前 30 日間のアクションを数えます。
- gizlet の開発者自身のアクション。GitHub のリポジトリ所有者と、リポジトリの admin や maintainer を含みます。
- ログインしていない携帯機のダウンロード。[gizlet.io/device](/device) で携帯機をログインすると、直近 30 日のダウンロードがあなたのアカウントに計上されます。
- コメントへの返信と、携帯機やウェブでのプレイ。

いいねの取り消しやコメントの削除で、獲得済みの Fame が減ることはありません。

# あなたの Fame

今シーズンのあなたの Fame は、自分のアクションで獲得した分と、自分の GitHub 個人リポジトリにある gizlet が獲得した分の合計です。組織のリポジトリの gizlet は組織に帰属します。[アカウント → セキュリティ](/account#security)で GitHub を連携してください。連携を解除すると、gizlet の Fame は今シーズンから外れます。

# シーズンとランク

現在はシーズン 0 です。今後のシーズンはおよそ 1 か月ごとです。カードの仕上げは今シーズンの Fame で決まります：グラファイト 0 から、ブロンズ 100 から、シルバー 300 から、ゴールド 800 から、プラチナ 2,000 から、ブラックゴールド 5,000 から、プリズム 10,000 から。シーズン 1 の前に、シーズン 0 の実績をもとに基準を見直すことがあります。

シーズンが終わると集計は永久に保存され、そのシーズンのカードはあなたのページに残ります。gizlet の炎は全シーズンの合計です。

シーズン開始前のいいね、コメント、評価、掲載、Awesome はシーズン 0 に数えます。それ以前のダウンロードは合計しか残っておらず誰のものかわからないため、gizlet の炎にだけ含め、誰のシーズン 0 にも含めません。

# ページとカード

[アカウント → Fame](/account#fame) でハンドルを決めます。GitHub を連携していれば、GitHub のユーザー名が既定のハンドルになり、一致している間はカードに **GitHub 認証済み**と表示されます。gizlet.io/@ハンドル のページには、カード、あなたの gizlet、最近のアクティビティが表示されます。カードを裏返すと、今シーズンに集めたゲームの数と、あなたの gizlet のダウンロード数といいね数が見られます。表面も裏面も PNG でダウンロードして共有できます。

アカウント → Fame には、直近 30 日に記録されたすべてのアクションと、数えられなかった理由も表示されます。

# 貢献ランキング

X、GitHub、Discord の貢献ランキングは、公開 gizlet の開発者を今シーズンの Fame で並べます。通算に切り替えると全シーズンの合計で並びます。Gizlet の公式アカウントは常に **0 番**で、順位には入りません。X と Discord には、そのアカウントと GitHub を同じ Gizlet アカウントに連携した人だけが表示されます。')
)
INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT p.id, p.translation_key, copies.locale, copies.title, copies.summary, copies.body
FROM blog_posts p CROSS JOIN copies
WHERE p.slug = 'earn-fame' AND p.created_by = 'system:fame-guide' AND p.translation_key = 'earn-fame-v2';
