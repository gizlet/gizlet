-- A post's format, the same for all its languages (src/blog.ts): Markdown, rendered by the site
-- (src/markdown.ts), or HTML with its own scripts, shown only in a sandboxed frame (src/blog-frame.ts).
-- Publishing copies the draft's format with its text.
ALTER TABLE blog_posts ADD COLUMN format TEXT NOT NULL DEFAULT 'markdown' CHECK (format IN ('markdown', 'html'));
ALTER TABLE blog_posts ADD COLUMN published_format TEXT NOT NULL DEFAULT 'markdown' CHECK (published_format IN ('markdown', 'html'));
