-- Gizlet OS is 质子 OS in Simplified Chinese and 質子 OS in Traditional Chinese; English and Japanese
-- keep Gizlet OS. Rename it in the Chinese copy of every post, drafts and published copies alike,
-- in place, so whatever editors changed on the Blog tab since a post was seeded is kept. Tags are
-- shared by every language and stay as they are, so /blog?tag= links keep working.
--
-- Chinese prose put a space before the Latin name ("原来的 Gizlet OS 卡"); after the characters that
-- precede it in the posts (的 在 新 等) the space goes, since the new name starts with a Chinese one.
--
-- Translation rows keep their translation_key: the draft and the published copy share them, and
-- the next save on the Blog tab files the renamed copy under a new key as usual. A draft that
-- changes gets a new revision, so an editor who had it open is told it is stale instead of saving
-- the old name back.

UPDATE blog_posts SET revision = revision + 1, updated_at = unixepoch() * 1000
WHERE (source_locale IN ('zh-CN', 'zh-TW') AND (instr(title, 'Gizlet OS') > 0 OR instr(summary, 'Gizlet OS') > 0 OR instr(body, 'Gizlet OS') > 0))
  OR EXISTS (SELECT 1 FROM blog_translations t
    WHERE t.post_id = blog_posts.id AND t.translation_key = blog_posts.translation_key AND t.locale IN ('zh-CN', 'zh-TW')
      AND (instr(t.title, 'Gizlet OS') > 0 OR instr(t.summary, 'Gizlet OS') > 0 OR instr(t.body, 'Gizlet OS') > 0));

UPDATE blog_translations SET
  title = replace(replace(replace(replace(replace(title, '的 Gizlet OS', '的Gizlet OS'), '在 Gizlet OS', '在Gizlet OS'), '新 Gizlet OS', '新Gizlet OS'), '等 Gizlet OS', '等Gizlet OS'),
    'Gizlet OS', CASE locale WHEN 'zh-TW' THEN '質子 OS' ELSE '质子 OS' END),
  summary = replace(replace(replace(replace(replace(summary, '的 Gizlet OS', '的Gizlet OS'), '在 Gizlet OS', '在Gizlet OS'), '新 Gizlet OS', '新Gizlet OS'), '等 Gizlet OS', '等Gizlet OS'),
    'Gizlet OS', CASE locale WHEN 'zh-TW' THEN '質子 OS' ELSE '质子 OS' END),
  body = replace(replace(replace(replace(replace(body, '的 Gizlet OS', '的Gizlet OS'), '在 Gizlet OS', '在Gizlet OS'), '新 Gizlet OS', '新Gizlet OS'), '等 Gizlet OS', '等Gizlet OS'),
    'Gizlet OS', CASE locale WHEN 'zh-TW' THEN '質子 OS' ELSE '质子 OS' END)
WHERE locale IN ('zh-CN', 'zh-TW');

UPDATE blog_posts SET
  title = replace(replace(replace(replace(replace(title, '的 Gizlet OS', '的Gizlet OS'), '在 Gizlet OS', '在Gizlet OS'), '新 Gizlet OS', '新Gizlet OS'), '等 Gizlet OS', '等Gizlet OS'),
    'Gizlet OS', CASE source_locale WHEN 'zh-TW' THEN '質子 OS' ELSE '质子 OS' END),
  summary = replace(replace(replace(replace(replace(summary, '的 Gizlet OS', '的Gizlet OS'), '在 Gizlet OS', '在Gizlet OS'), '新 Gizlet OS', '新Gizlet OS'), '等 Gizlet OS', '等Gizlet OS'),
    'Gizlet OS', CASE source_locale WHEN 'zh-TW' THEN '質子 OS' ELSE '质子 OS' END),
  body = replace(replace(replace(replace(replace(body, '的 Gizlet OS', '的Gizlet OS'), '在 Gizlet OS', '在Gizlet OS'), '新 Gizlet OS', '新Gizlet OS'), '等 Gizlet OS', '等Gizlet OS'),
    'Gizlet OS', CASE source_locale WHEN 'zh-TW' THEN '質子 OS' ELSE '质子 OS' END)
WHERE source_locale IN ('zh-CN', 'zh-TW');

UPDATE blog_posts SET
  published_title = replace(replace(replace(replace(replace(published_title, '的 Gizlet OS', '的Gizlet OS'), '在 Gizlet OS', '在Gizlet OS'), '新 Gizlet OS', '新Gizlet OS'), '等 Gizlet OS', '等Gizlet OS'),
    'Gizlet OS', CASE published_source_locale WHEN 'zh-TW' THEN '質子 OS' ELSE '质子 OS' END),
  published_summary = replace(replace(replace(replace(replace(published_summary, '的 Gizlet OS', '的Gizlet OS'), '在 Gizlet OS', '在Gizlet OS'), '新 Gizlet OS', '新Gizlet OS'), '等 Gizlet OS', '等Gizlet OS'),
    'Gizlet OS', CASE published_source_locale WHEN 'zh-TW' THEN '質子 OS' ELSE '质子 OS' END),
  published_body = replace(replace(replace(replace(replace(published_body, '的 Gizlet OS', '的Gizlet OS'), '在 Gizlet OS', '在Gizlet OS'), '新 Gizlet OS', '新Gizlet OS'), '等 Gizlet OS', '等Gizlet OS'),
    'Gizlet OS', CASE published_source_locale WHEN 'zh-TW' THEN '質子 OS' ELSE '质子 OS' END)
WHERE published_source_locale IN ('zh-CN', 'zh-TW');

-- The Gizlet OS page (/os) introduces the Chinese name next to the English one it is downloaded as.
UPDATE blog_translations SET summary = replace(replace(summary,
    '质子 OS 从 microSD', '质子 OS（Gizlet OS）从 microSD'), '質子 OS 從 microSD', '質子 OS（Gizlet OS）從 microSD')
WHERE locale IN ('zh-CN', 'zh-TW') AND post_id IN (SELECT id FROM blog_posts WHERE slug = 'gizlet-os' OR published_slug = 'gizlet-os');

UPDATE blog_posts SET
  summary = replace(replace(summary, '质子 OS 从 microSD', '质子 OS（Gizlet OS）从 microSD'), '質子 OS 從 microSD', '質子 OS（Gizlet OS）從 microSD'),
  published_summary = replace(replace(published_summary, '质子 OS 从 microSD', '质子 OS（Gizlet OS）从 microSD'), '質子 OS 從 microSD', '質子 OS（Gizlet OS）從 microSD')
WHERE slug = 'gizlet-os' OR published_slug = 'gizlet-os';
