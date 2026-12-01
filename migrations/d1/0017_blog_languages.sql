ALTER TABLE blog_posts ADD COLUMN source_locale TEXT NOT NULL DEFAULT 'en';
ALTER TABLE blog_posts ADD COLUMN category TEXT NOT NULL DEFAULT 'uncategorized';
ALTER TABLE blog_posts ADD COLUMN tags TEXT NOT NULL DEFAULT '[]';
ALTER TABLE blog_posts ADD COLUMN translation_key TEXT NOT NULL DEFAULT '';
ALTER TABLE blog_posts ADD COLUMN published_source_locale TEXT;
ALTER TABLE blog_posts ADD COLUMN published_category TEXT;
ALTER TABLE blog_posts ADD COLUMN published_tags TEXT;
ALTER TABLE blog_posts ADD COLUMN published_translation_key TEXT;

UPDATE blog_posts SET published_source_locale = 'en', published_category = 'uncategorized',
  published_tags = '[]', published_translation_key = '' WHERE published_slug IS NOT NULL;

CREATE TABLE blog_translations (
  post_id INTEGER NOT NULL REFERENCES blog_posts(id) ON DELETE CASCADE,
  translation_key TEXT NOT NULL,
  locale TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  body TEXT NOT NULL,
  PRIMARY KEY (post_id, translation_key, locale)
);

CREATE TRIGGER blog_drop_old_translations AFTER UPDATE OF translation_key, published_translation_key ON blog_posts
BEGIN
  DELETE FROM blog_translations WHERE post_id = NEW.id
    AND translation_key IS NOT NEW.translation_key AND translation_key IS NOT NEW.published_translation_key;
END;

CREATE INDEX blog_posts_category ON blog_posts (published_category, published_at DESC) WHERE published_slug IS NOT NULL;
