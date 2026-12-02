UPDATE blog_posts SET published_slug = slug, published_title = title, published_summary = summary,
  published_body = body, published_source_locale = source_locale, published_category = category,
  published_tags = tags, published_translation_key = translation_key, published_by = 'gizlet-release',
  published_at = unixepoch() * 1000, revised_at = unixepoch() * 1000
WHERE slug = 'publish-a-playable-gizlet' AND published_slug IS NULL AND revision = 1
  AND created_at = 1796196742220 AND updated_at = created_at
  AND title = '把同一款 Gizlet 游戏发布到网页、电脑和掌机';

WITH sample(markdown) AS (VALUES ('

## 试玩《自助大胃王》

在转转寿司店选一位主角，走到传送带旁按确认键拿一盘寿司。浏览器支持方向键和回车，手机上有十字键和 A/B。

- [在 Gizlet Store 点卡带试玩或安装](https://gizlet.io/github.com/idy/overeaten)
- [直接打开网页版](https://idy.github.io/overeaten/)
- [下载 Mac 版，支持 Apple Silicon 和 Intel](https://github.com/idy/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-macOS-universal.dmg)
- [下载 Windows x64 安装程序](https://github.com/idy/overeaten/releases/download/v0.3.0/Overeaten-0.3.0-Windows-x64.exe)
- [查看样板仓库和发布工作流](https://github.com/idy/overeaten)

这个版本的 Mac 安装包使用临时签名，Windows 安装程序未签名。系统可能会显示发行者验证提示。'))
UPDATE blog_posts SET
  body = CASE WHEN instr(body, 'https://idy.github.io/overeaten/') = 0 THEN body || (SELECT markdown FROM sample) ELSE body END,
  published_body = published_body || (SELECT markdown FROM sample),
  revision = revision + 1, updated_at = unixepoch() * 1000, revised_at = unixepoch() * 1000
WHERE slug = 'publish-a-playable-gizlet' AND published_slug = slug
  AND instr(published_body, 'https://idy.github.io/overeaten/') = 0;
