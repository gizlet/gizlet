-- Migrate active featured gizlets (and any legacy D1 collection_items) to awesome marks.
-- Note: dropping `collection_items` / `collections` and rebuilding `remove_gizlet` is deferred
-- to the next migration after this Worker deploys, because the previous Worker queries those
-- tables in loadFeaturedCollections() during the migration-before-deploy window.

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

-- 3. Grant the one-time awesome Fame (+100) for listed migrated gizlets in the active started season.
INSERT OR IGNORE INTO fame_records (
  key, season, kind, repo, owner, user_id, user_points, gizlet_points, event_id, day, created_at
)
SELECT
  g.repo || ':awesome',
  coalesce(
    (SELECT max(number) FROM seasons WHERE settled_at IS NULL AND started_at <= CAST(strftime('%s', 'now') AS INTEGER) * 1000),
    0
  ),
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
