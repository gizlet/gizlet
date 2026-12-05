-- The blog's four sections (public/static/app/blog-categories.js): every post's category, drafted
-- and published, becomes news, users, developers or agents. The posts on gizlet.io go by their
-- address; any other post by its old category: development to developers, guides to users, and
-- anything else to news. A post never published keeps a NULL published_category.
UPDATE blog_posts SET category = CASE
    WHEN slug IN ('gizlet-os', 'flash-gizlet-os-r36s') THEN 'users'
    WHEN slug IN ('earn-fame', 'publish-a-playable-gizlet', 'your-first-gizlet-in-one-sentence') THEN 'developers'
    WHEN slug = 'skill-for-agents' THEN 'agents'
    WHEN category IN ('开发', 'Development') THEN 'developers'
    WHEN category = 'Guides' THEN 'users'
    ELSE 'news'
  END;

UPDATE blog_posts SET published_category = CASE
    WHEN published_slug IN ('gizlet-os', 'flash-gizlet-os-r36s') THEN 'users'
    WHEN published_slug IN ('earn-fame', 'publish-a-playable-gizlet', 'your-first-gizlet-in-one-sentence') THEN 'developers'
    WHEN published_slug = 'skill-for-agents' THEN 'agents'
    WHEN published_category IN ('开发', 'Development') THEN 'developers'
    WHEN published_category = 'Guides' THEN 'users'
    ELSE 'news'
  END
  WHERE published_category IS NOT NULL;

-- A section's name is its page's address now (/blog/<category>), so a post may not have it: any post
-- drafted or published at one moves to <name>-<id>, which no other post can have taken, being one
-- that the post's own id makes unique and that editors could only have chosen by hand.
UPDATE blog_posts SET slug = slug || '-' || id WHERE slug IN ('news', 'users', 'developers', 'agents');
UPDATE blog_posts SET published_slug = published_slug || '-' || id WHERE published_slug IN ('news', 'users', 'developers', 'agents');
