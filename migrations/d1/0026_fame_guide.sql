WITH article (title, summary, body) AS (
  VALUES (
    'Earn Fame and join the contributor leaderboard',
    'Share useful gizlets, earn Fame through downloads and feedback, and connect your accounts so people can find your work.',
    'Fame is the reputation your gizlets earn through use and feedback. It helps people discover creators whose work they may enjoy.

# Start with a useful gizlet

Publish a game, tool or service that someone can use. Keep its repository public, include a clear description and icon, and make an installable release. Once the release passes its checks and the gizlet can appear in [Explore](/explore), it can contribute to your Fame.

Clear installation instructions, useful screenshots, thoughtful updates and replies to feedback make it easier for people to try your work and keep using it. Sharing the project with interested users gives them a way to download it, like it and leave a comment.

# How Fame is calculated

Each eligible gizlet has this score:

**Fame = downloads + 10 × likes + 5 × comments**

For example, a gizlet with 100 recorded downloads, 8 likes and 3 comments has **195 Fame**: 100 + 80 + 15.

These are the counts recorded by Gizlet. GitHub stars, X followers and Discord member counts are not part of this formula. Linking a social account does not add points.

# Your works add up

The contributor score is the sum of Fame across eligible gizlets owned by the same GitHub account. The list also shows how many works contribute to that total.

Contributors are ordered by total Fame. Equal scores are ordered by work count, then account name. Each platform shows up to 20 contributors.

Contribution follows the repository owner. Works in an organization belong to the organization; membership or collaboration does not automatically credit all of them to an individual.

Private repositories, opted-out gizlets, unpublished or blocked entries, and releases that are not ready do not count. The list reads current statistics whenever it opens, so changes to eligibility and feedback can change the ranking.

# Connect the accounts people can follow

The GitHub list links to repository owners. To appear in the X or Discord list, link that platform and GitHub to the same Gizlet account through [Account → Security](/account#security). The account page shows which platforms are available to link.

Use the platform authorization screen to prove ownership. A name typed into a profile is not enough. Once linked, your eligible work participates in that platform ranking; an account in its top 20 can appear in the list.

Discord entries open personal profiles. The official Discord entry opens the Gizlet server invite instead. Unlinking a platform, or unlinking GitHub, removes the corresponding personal entry.

# Why the official entry is number 0

Number **0** is a fixed shortcut to the official Gizlet project or community. It is not a competing creator, so it has no work count or Fame score.

Contributor rankings begin at **1**. Make something useful, help people get it running, and let their downloads and feedback build its reputation.'
  )
)
INSERT INTO blog_posts (
  slug, title, summary, body, source_locale, translation_key, category, tags,
  published_slug, published_title, published_summary, published_body,
  published_source_locale, published_translation_key, published_category, published_tags,
  published_at, revised_at, created_by, updated_by, published_by, created_at, updated_at
)
SELECT
  'earn-fame', title, summary, body, 'en', 'earn-fame-v1', 'uncategorized', '["fame"]',
  'earn-fame', title, summary, body, 'en', 'earn-fame-v1', 'uncategorized', '["fame"]',
  unixepoch() * 1000, unixepoch() * 1000,
  'system:fame-guide', 'system:fame-guide', 'system:fame-guide', unixepoch() * 1000, unixepoch() * 1000
FROM article
WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = 'earn-fame' OR published_slug = 'earn-fame');

WITH copies(locale, title, summary, body) AS (
  VALUES (
    'zh-CN',
    '获得声望上榜：让你的 gizlet 被更多人看见',
    '分享有用的作品，通过下载、点赞和评论积累声望，再关联社交账号，让喜欢作品的人找到你。',
    '声望（Fame）来自作品被使用和获得的反馈。贡献榜希望帮助大家发现值得一试的 gizlet，也认识它们背后的开发者。

# 先分享一个有用的 gizlet

可以是游戏、工具，也可以是一项服务。保持仓库公开，写清楚作品能做什么，配上图标，发布可以安装的版本。作品通过发布检查、能够出现在[探索页](/explore)后，就可以参与声望统计。

清楚的安装说明、有帮助的截图、持续的改进，以及认真回应反馈，都能让更多人愿意尝试并继续使用作品。把项目分享给真正需要它的人，他们就有机会下载、点赞和留下评论。

# 声望怎么算

每个符合条件的 gizlet 都按同一个公式计算：

**Fame = 下载数 + 10 × 点赞数 + 5 × 评论数**

例如，一个作品有 100 次平台记录的下载、8 个赞和 3 条评论，声望就是 **195**：100 + 80 + 15。

这里使用的是 Gizlet 平台记录的数据，不是 GitHub 的星标数、X 的粉丝数或 Discord 的成员数。关联社交账号本身也不会增加分数。

# 你的作品会一起计分

贡献者的声望，是同一个 GitHub 账号名下所有符合条件的 gizlet 的声望之和。列表同时显示参与统计的作品数量。

先按声望总分排序；同分时，先看作品数量，再按账号名排序。每个平台最多显示 20 位贡献者。

贡献归属于仓库的所有者。组织名下的作品归组织，不会因为某个人加入了组织或参与协作，就把全部组织作品自动计入他的个人分数。

私有仓库、主动退出公开展示的作品、被下架或封禁的作品，以及尚未准备好的发布版本，都不会计分。每次打开榜单都会读取当前统计，因此作品是否符合展示条件，以及下载和反馈的变化，都会影响排名。

# 关联大家可以关注的账号

GitHub 榜单直接链接到仓库所有者。想出现在 X 或 Discord 榜单，需要在[账号 → 安全](/account#security)里，将对应平台与 GitHub 关联到同一个 Gizlet 账号。账号页会显示当前可关联的平台。

关联需要经过平台授权，证明账号属于你；只填写一个名字还不够。关联成功后，你的公开作品会参与对应平台的排名，进入前 20 名就可以出现在列表中。

Discord 贡献者链接打开的是个人主页，官方入口打开的则是 Gizlet 服务器邀请。解除某个平台的关联，或解除 GitHub 关联后，对应的个人条目就会从榜单移除。

# 为什么官方入口是 0 号

**0 号**是固定的官方项目或社区入口，方便大家找到 Gizlet。它不和开发者竞争排名，所以不显示作品数量和声望值。

贡献者从 **1 号**开始排名。做出有用的作品，帮助别人顺利使用，让下载和真实反馈慢慢积累它的声望。'
  ), (
    'zh-TW',
    '獲得聲望上榜：讓你的 gizlet 被更多人看見',
    '分享有用的作品，透過下載、喜歡和留言累積聲望，再連結社群帳號，讓喜歡作品的人找到你。',
    '聲望（Fame）來自作品被使用和獲得的回饋。貢獻榜希望幫助大家發現值得一試的 gizlet，也認識背後的開發者。

# 先分享一個有用的 gizlet

可以是遊戲、工具，也可以是一項服務。保持儲存庫公開，說明作品能做什麼，附上圖示，發布可以安裝的版本。作品通過發布檢查、能出現在[探索頁](/explore)後，就可以參與聲望統計。

清楚的安裝說明、有幫助的截圖、持續的改進，以及認真回應回饋，都能讓更多人願意嘗試並繼續使用作品。把專案分享給需要它的人，他們就有機會下載、按讚和留言。

# 聲望怎麼算

每個符合條件的 gizlet 都依同一個公式計算：

**Fame = 下載數 + 10 × 喜歡數 + 5 × 留言數**

例如，一個作品有 100 次平台記錄的下載、8 個喜歡和 3 則留言，聲望就是 **195**：100 + 80 + 15。

這裡使用的是 Gizlet 平台記錄的資料，不是 GitHub 的星標數、X 的追蹤者數或 Discord 的成員數。連結社群帳號本身也不會增加分數。

# 你的作品會一起計分

貢獻者的聲望，是同一個 GitHub 帳號名下所有符合條件的 gizlet 的聲望總和。清單也會顯示參與統計的作品數量。

先依聲望總分排序；同分時，先看作品數量，再依帳號名稱排序。每個平台最多顯示 20 位貢獻者。

貢獻歸屬於儲存庫的擁有者。組織名下的作品歸組織，不會因為某個人加入組織或參與協作，就把全部組織作品自動計入個人分數。

私有儲存庫、主動退出公開展示的作品、被下架或封鎖的作品，以及尚未準備好的發布版本，都不會計分。每次開啟榜單都會讀取目前的統計，因此作品是否符合展示條件，以及下載和回饋的變化，都會影響排名。

# 連結大家可以追蹤的帳號

GitHub 榜單直接連到儲存庫擁有者。想出現在 X 或 Discord 榜單，需要在[帳號 → 安全](/account#security)裡，將對應平台與 GitHub 連結到同一個 Gizlet 帳號。帳號頁會顯示目前可連結的平台。

連結需要經過平台授權，證明帳號屬於你；只填寫一個名字還不夠。連結成功後，你的公開作品會參與對應平台的排名，進入前 20 名就可以出現在清單中。

Discord 貢獻者連結開啟的是個人檔案，官方入口開啟的則是 Gizlet 伺服器邀請。解除某個平台的連結，或解除 GitHub 連結後，對應的個人項目就會從榜單移除。

# 為什麼官方入口是 0 號

**0 號**是固定的官方專案或社群入口，方便大家找到 Gizlet。它不與開發者競爭排名，因此不顯示作品數量和聲望值。

貢獻者從 **1 號**開始排名。做出有用的作品，幫助別人順利使用，讓下載和真實回饋慢慢累積聲望。'
  ), (
    'ja',
    'Fame を獲得して貢献ランキングに参加する',
    '役立つ gizlet を公開し、ダウンロードや反応を通じて Fame を獲得しましょう。アカウントを連携すると、作品の利用者があなたを見つけやすくなります。',
    'Fame は、gizlet が使われ、反応をもらうことで得られる評判です。ランキングは、試してみたい作品と、その開発者を見つけるためのものです。

# 役立つ gizlet を公開する

ゲーム、ツール、サービスなど、誰かが使える作品を公開しましょう。リポジトリを公開状態にし、説明とアイコンを用意して、インストールできるリリースを作成します。公開チェックを通過し、[探索ページ](/explore)に表示できる作品が集計対象です。

わかりやすい導入手順、役立つスクリーンショット、継続的な改善、フィードバックへの返答は、作品を試して使い続ける助けになります。必要としている人に作品を紹介すれば、ダウンロードやいいね、コメントにつながります。

# Fame の計算方法

対象となる gizlet は、すべて同じ式で計算します。

**Fame = ダウンロード数 + 10 × いいね数 + 5 × コメント数**

たとえば、記録されたダウンロードが 100 回、いいねが 8 件、コメントが 3 件なら、Fame は **195** です。100 + 80 + 15 となります。

使うのは Gizlet に記録された数値です。GitHub のスター、X のフォロワー、Discord のメンバー数は含まれません。アカウントを連携するだけでも点数は増えません。

# 所有する作品を合計する

貢献者の Fame は、同じ GitHub アカウントが所有する対象作品の Fame 合計です。リストには集計対象の作品数も表示されます。

合計 Fame の高い順に並び、同点なら作品数、さらにアカウント名の順で決まります。各プラットフォームでは最大 20 人を表示します。

貢献はリポジトリの所有者に帰属します。組織の作品は組織に帰属し、所属しているだけ、または共同作業をしているだけで全作品が個人の点数に加算されることはありません。

非公開リポジトリ、公開表示を辞退した作品、取り下げられた作品、ブロックされた作品、準備が完了していないリリースは対象外です。ランキングを開くたびに現在の統計を読み込むため、公開状態や利用者の反応が変わると順位も変わります。

# フォローできるアカウントを連携する

GitHub のリストはリポジトリ所有者に直接リンクします。X や Discord に表示するには、[アカウント → セキュリティ](/account#security)で、そのプラットフォームと GitHub を同じ Gizlet アカウントに連携します。連携できるプラットフォームはアカウント画面に表示されます。

連携にはプラットフォームの認可画面を使い、本人のアカウントであることを確認します。プロフィールに名前を書くだけでは連携されません。連携後は対象作品の Fame がそのプラットフォームのランキングに使われ、上位 20 位に入ると表示できます。

Discord の貢献者リンクは個人プロフィールを開きます。公式リンクは Gizlet サーバーへの招待です。プラットフォームまたは GitHub の連携を解除すると、対応する個人の項目はリストから外れます。

# 公式が 0 番である理由

**0 番**は、公式プロジェクトやコミュニティへの固定リンクです。開発者と順位を競う項目ではないため、作品数や Fame は表示しません。

貢献者の順位は **1 番**から始まります。役立つ作品を作り、使い始める人を手助けし、ダウンロードや実際の反応を通じて評判を育てましょう。'
  )
)
INSERT OR IGNORE INTO blog_translations (post_id, translation_key, locale, title, summary, body)
SELECT p.id, p.translation_key, copies.locale, copies.title, copies.summary, copies.body
FROM blog_posts p CROSS JOIN copies
WHERE p.slug = 'earn-fame' AND p.created_by = 'system:fame-guide' AND p.translation_key = 'earn-fame-v1';
