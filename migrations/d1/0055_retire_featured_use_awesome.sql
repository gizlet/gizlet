-- Retire static FEATURED_JSON & legacy collections tables; migrate active featured gizlets to awesome.

-- 1. Mark active featured gizlets (plus any live D1 collection_items) as awesome.
--    Idempotent; empty test databases are a no-op.
INSERT OR IGNORE INTO marks (repo, mark, note, created_at)
SELECT g.repo, 'awesome', 'migrated from FEATURED_JSON', CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM gizlets g
WHERE (
  g.repo IN (
    'github.com/gizlet/overeaten',
    'github.com/gizlet/browser',
    'github.com/gizlet/tailscale',
    'github.com/li3g/little-prince'
  )
  OR g.repo IN (SELECT repo FROM collection_items)
)
  AND NOT EXISTS (SELECT 1 FROM deleted_gizlets d WHERE d.repo = g.repo);

-- 2. Sync denormalized gizlets.marks and add +10 awesome score points for migrated rows newly gaining awesome.
UPDATE gizlets
SET
  score = min(100, score + 10),
  marks = CASE
    WHEN marks LIKE '%"scanned"%' THEN '["awesome","scanned"]'
    ELSE '["awesome"]'
  END
WHERE (
  repo IN (
    'github.com/gizlet/overeaten',
    'github.com/gizlet/browser',
    'github.com/gizlet/tailscale',
    'github.com/li3g/little-prince'
  )
  OR repo IN (SELECT repo FROM collection_items)
)
  AND EXISTS (SELECT 1 FROM marks m WHERE m.repo = gizlets.repo AND m.mark = 'awesome')
  AND marks NOT LIKE '%"awesome"%';

-- 3. Grant the one-time awesome Fame (+100) for listed migrated gizlets missing a record.
INSERT OR IGNORE INTO fame_records (
  key, season, kind, repo, owner, user_id, user_points, gizlet_points, event_id, day, created_at
)
SELECT
  g.repo || ':awesome',
  coalesce((SELECT max(number) FROM seasons WHERE settled_at IS NULL), 0),
  'awesome',
  g.repo,
  lower(g.owner),
  NULL,
  0,
  100,
  NULL,
  strftime('%Y-%m-%d', 'now'),
  CAST(strftime('%s', 'now') AS INTEGER) * 1000
FROM gizlets g
WHERE (
  g.repo IN (
    'github.com/gizlet/overeaten',
    'github.com/gizlet/browser',
    'github.com/gizlet/tailscale',
    'github.com/li3g/little-prince'
  )
  OR g.repo IN (SELECT repo FROM collection_items)
)
  AND EXISTS (SELECT 1 FROM marks m WHERE m.repo = g.repo AND m.mark = 'awesome')
  AND g.visibility = 'listed'
  AND g.publish = 1
  AND g.kind != 'runtime';

-- 4. Recount gizlets.flame for migrated gizlets using the exact FLAME expression from src/fame.ts.
UPDATE gizlets
SET flame = fame_base
  + coalesce((SELECT sum(sg.fame) FROM fame_season_gizlets sg JOIN seasons s ON s.number = sg.season WHERE sg.repo = gizlets.repo AND s.settled_at IS NOT NULL), 0)
  + coalesce((SELECT sum(r.gizlet_points) FROM fame_records r JOIN seasons s ON s.number = r.season WHERE r.repo = gizlets.repo AND s.settled_at IS NULL), 0)
WHERE (
  repo IN (
    'github.com/gizlet/overeaten',
    'github.com/gizlet/browser',
    'github.com/gizlet/tailscale',
    'github.com/li3g/little-prince'
  )
  OR repo IN (SELECT repo FROM collection_items)
)
  AND EXISTS (SELECT 1 FROM marks m WHERE m.repo = gizlets.repo AND m.mark = 'awesome');

-- 5. Rebuild remove_gizlet trigger without collection_items, then drop legacy featured tables.
--    blog_featured (0041_blog_featured.sql) pins blog posts on /blog and is intentionally kept.
DROP TRIGGER IF EXISTS remove_gizlet;
CREATE TRIGGER remove_gizlet AFTER INSERT ON deleted_gizlets BEGIN
  DELETE FROM links WHERE gizlet = 'repo:' || NEW.repo OR
    (repository_id = (SELECT repository_id FROM gizlets WHERE repo = NEW.repo)
     AND NOT EXISTS (SELECT 1 FROM gizlets WHERE repo != NEW.repo AND repository_id = links.repository_id));
  DELETE FROM packages WHERE repo = NEW.repo;
  DELETE FROM releases WHERE repo = NEW.repo;
  DELETE FROM marks WHERE repo = NEW.repo;
  DELETE FROM ratings WHERE repo = NEW.repo;
  DELETE FROM likes WHERE repo = NEW.repo;
  DELETE FROM comments WHERE repo = NEW.repo;
  DELETE FROM misses WHERE repo = NEW.repo;
  DELETE FROM gizlets WHERE repo = NEW.repo;
END;

DROP TABLE IF EXISTS collection_items;
DROP TABLE IF EXISTS collections;
