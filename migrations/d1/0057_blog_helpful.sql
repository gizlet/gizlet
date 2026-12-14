-- Readers who found a published blog post helpful (src/blog.ts): one mark per account and post.
ALTER TABLE blog_posts ADD COLUMN helpful_count INTEGER NOT NULL DEFAULT 0;

CREATE TABLE blog_helpful (
  post_id INTEGER NOT NULL REFERENCES blog_posts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE INDEX blog_helpful_user ON blog_helpful (user_id, created_at DESC);
