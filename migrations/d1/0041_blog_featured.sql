-- The posts the blog's overview leads with, in order (src/blog.ts featuredPosts, setFeatured), as the
-- blog's editors pin them on the account page's Blog tab. Readers see only those published.
CREATE TABLE blog_featured (
  post_id INTEGER PRIMARY KEY REFERENCES blog_posts(id) ON DELETE CASCADE,
  position INTEGER NOT NULL
);

-- The first pins: making a first Gizlet, then installing the desktop app and writing a system card,
-- then which handhelds run Gizlet OS. Those not published here are left out.
INSERT INTO blog_featured (post_id, position)
SELECT id, CASE published_slug WHEN 'your-first-gizlet-in-one-sentence' THEN 0 WHEN 'flash-gizlet-os-r36s' THEN 1 ELSE 2 END
FROM blog_posts WHERE published_slug IN ('your-first-gizlet-in-one-sentence', 'flash-gizlet-os-r36s', 'handhelds');

-- /blog/map is the map of the blog's sections now (views/blog-map.js), so a post may not have that
-- address: one drafted or published at it moves aside as 0034 moved posts off the sections' addresses.
UPDATE blog_posts AS p SET slug = (
  WITH RECURSIVE n(i, suffix) AS (
    SELECT 0, '' UNION ALL SELECT i + 1, '-' || (i + 1) FROM n WHERE i < (SELECT 2 * count(*) FROM blog_posts)
  )
  SELECT p.slug || '-' || p.id || suffix FROM n
  WHERE NOT EXISTS (SELECT 1 FROM blog_posts o WHERE o.id != p.id
    AND (o.slug = p.slug || '-' || p.id || suffix OR o.published_slug = p.slug || '-' || p.id || suffix))
  ORDER BY i LIMIT 1
)
WHERE slug = 'map';

UPDATE blog_posts AS p SET published_slug = (
  WITH RECURSIVE n(i, suffix) AS (
    SELECT 0, '' UNION ALL SELECT i + 1, '-' || (i + 1) FROM n WHERE i < (SELECT 2 * count(*) FROM blog_posts)
  )
  SELECT p.published_slug || '-' || p.id || suffix FROM n
  WHERE NOT EXISTS (SELECT 1 FROM blog_posts o WHERE o.id != p.id
    AND (o.slug = p.published_slug || '-' || p.id || suffix OR o.published_slug = p.published_slug || '-' || p.id || suffix))
  ORDER BY i LIMIT 1
)
WHERE published_slug = 'map';
