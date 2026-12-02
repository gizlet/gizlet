WITH guide(slug, title, summary, body) AS (VALUES (
  'publish-a-playable-gizlet',
  '把同一款 Gizlet 游戏发布到网页、电脑和掌机',
  '用 gizlet-dev 为新游戏或已有仓库添加网页试玩、Mac 和 Windows 安装程序，以及掌机商店包。',
  '## 让朋友先玩一局

新建游戏时，可以告诉开发助手：“用 gizlet-dev 创建游戏。我要一个发给朋友就能玩的网页、可以单独安装的 Mac 和 Windows 版，也要发布到 Gizlet Store。”已经有游戏的话，在游戏仓库里提出同样的要求即可。

## 网页试玩

让助手把同一款游戏构建为网页版，支持键盘和触屏。在 GitHub 仓库的 Settings → Pages 里选择 GitHub Actions 作为发布源。每次更新 main，Pages 工作流都会构建网页、运行浏览器测试并部署。试着从部署结果里的网址打开游戏，玩完一局。

对于公开仓库，在发行版 gizlet.toml 顶层加入 `web_play = true`。官网会在卡带弹窗中打开这个仓库的 GitHub Pages，读者可以留在商店里试玩。

## 桌面下载和 Store 安装

准备正式发布时，更新 gizlet.toml 的版本号。同一份 GitHub Release 可以提供 Mac 的 DMG、Windows 安装程序和各平台的 .gzl。前两种下载适合想独立运行游戏的玩家。已经安装 Gizlet Launcher 的玩家可以在 Store 里获取自己设备对应的包。

打开 [跨平台发布指南与工作流模板](https://github.com/gizlet/skill/blob/main/skills/gizlet-dev/references/distribution.md)，可以看到仓库要实现的构建命令和验证方式。发布后，从 Release 下载安装程序并进入游戏，再从 Launcher 的 Store 各安装一次。'
))
INSERT INTO blog_posts (slug, title, summary, body, source_locale, category, tags,
  published_slug, published_title, published_summary, published_body, published_source_locale,
  published_category, published_tags, published_translation_key, published_at, revised_at,
  created_by, updated_by, published_by, created_at, updated_at)
SELECT slug, title, summary, body, 'zh-CN', 'Development', '["Gizlet","GitHub Pages","GitHub Actions"]',
  slug, title, summary, body, 'zh-CN', 'Development', '["Gizlet","GitHub Pages","GitHub Actions"]', '',
  unixepoch() * 1000, unixepoch() * 1000, 'gizlet', 'gizlet', 'gizlet', unixepoch() * 1000, unixepoch() * 1000
FROM guide WHERE NOT EXISTS (SELECT 1 FROM blog_posts WHERE slug = guide.slug OR published_slug = guide.slug);
