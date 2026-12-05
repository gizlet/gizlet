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
-- drafted or published at one moves to <name>-<id>, or <name>-<id>-<n> with the first n that no other
-- post has as its draft or published address. Each other post holds at most two addresses, so one of
-- the 2 × (number of posts) + 1 candidates is always free. Drafts move first, so a post at a section's
-- address in both keeps one address for both.
UPDATE blog_posts AS p SET slug = (
  WITH RECURSIVE n(i, suffix) AS (
    SELECT 0, '' UNION ALL SELECT i + 1, '-' || (i + 1) FROM n WHERE i < (SELECT 2 * count(*) FROM blog_posts)
  )
  SELECT p.slug || '-' || p.id || suffix FROM n
  WHERE NOT EXISTS (SELECT 1 FROM blog_posts o WHERE o.id != p.id
    AND (o.slug = p.slug || '-' || p.id || suffix OR o.published_slug = p.slug || '-' || p.id || suffix))
  ORDER BY i LIMIT 1
)
WHERE slug IN ('news', 'users', 'developers', 'agents');

UPDATE blog_posts AS p SET published_slug = (
  WITH RECURSIVE n(i, suffix) AS (
    SELECT 0, '' UNION ALL SELECT i + 1, '-' || (i + 1) FROM n WHERE i < (SELECT 2 * count(*) FROM blog_posts)
  )
  SELECT p.published_slug || '-' || p.id || suffix FROM n
  WHERE NOT EXISTS (SELECT 1 FROM blog_posts o WHERE o.id != p.id
    AND (o.slug = p.published_slug || '-' || p.id || suffix OR o.published_slug = p.published_slug || '-' || p.id || suffix))
  ORDER BY i LIMIT 1
)
WHERE published_slug IN ('news', 'users', 'developers', 'agents');
