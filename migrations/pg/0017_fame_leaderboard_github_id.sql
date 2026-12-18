-- Rebuild mv_fame_leaderboard so `canonical_gh` matches `developers.github_id` (mirroring
-- `userFameRanking()` in `src/contributor-ranking.ts`) when a GitHub login is renamed and
-- reclaimed by a different account.
DROP MATERIALIZED VIEW IF EXISTS mv_fame_leaderboard;

CREATE MATERIALIZED VIEW mv_fame_leaderboard AS
WITH cur_season AS (
  SELECT number, tiers
    FROM seasons
   WHERE started_at <= now()
   ORDER BY number DESC
   LIMIT 1
),
linked_users AS (
  SELECT
    u.id AS user_id,
    u.name,
    u.handle,
    u."createdAt" AS created_at,
    CASE WHEN NULLIF(gh."accountId", '') IS NOT NULL THEN NULLIF(lower(u."githubLogin"), '') END AS github_login,
    NULLIF(gh."accountId", '') AS github_id
  FROM "user" u
  LEFT JOIN LATERAL (
    SELECT a."accountId"
      FROM account a
     WHERE a."userId" = u.id AND a."providerId" = 'github'
     ORDER BY a."updatedAt" DESC
     LIMIT 1
  ) gh ON true
  WHERE u.handle IS NOT NULL
     OR (NULLIF(gh."accountId", '') IS NOT NULL AND NULLIF(u."githubLogin", '') IS NOT NULL)
),
hosted_counts AS (
  SELECT h.owner_user_id AS user_id, COUNT(*)::integer AS n
    FROM gizlets g
    JOIN hosted_gizlets h ON h.repo = g.repo AND h.deleted_at IS NULL
   WHERE NOT g.private AND g.discover_web AND h.owner_user_id IS NOT NULL
   GROUP BY h.owner_user_id
),
gh_counts AS (
  SELECT lower(g.owner) AS login, COUNT(*)::integer AS n
    FROM gizlets g
   WHERE NOT g.private AND g.repo LIKE 'github.com/%' AND g.discover_web
   GROUP BY lower(g.owner)
),
gh_owners AS (
  SELECT lower(d.login) AS login, d.github_id, d.name
    FROM developers d
  UNION ALL
  SELECT gc.login, NULL::bigint AS github_id, NULL::text AS name
    FROM gh_counts gc
   WHERE NOT EXISTS (SELECT 1 FROM developers d WHERE lower(d.login) = gc.login)
),
-- Keep only the canonical account per GitHub login (matches userFameRanking() in
-- src/contributor-ranking.ts, including handle-less accounts that still hold the login):
--   - when an owner entry exists in `developers` (or listed GitHub gizlets), pick the earliest
--     linked account whose GitHub account id equals `developers.github_id` (or the earliest
--     linked account if `github_id` is NULL; if none match, no account receives the login);
--   - otherwise prefer the earliest linked account with a handle and hosted gizlets, else earliest.
canonical_gh AS (
  SELECT DISTINCT ON (u.github_login) u.user_id, u.github_login
    FROM linked_users u
    LEFT JOIN gh_owners o ON o.login = u.github_login
    LEFT JOIN hosted_counts hc ON hc.user_id = u.user_id
   WHERE u.github_login IS NOT NULL
     AND (o.login IS NULL OR o.github_id IS NULL OR o.github_id::text = u.github_id)
   ORDER BY
     u.github_login,
     CASE WHEN o.login IS NULL THEN (u.handle IS NOT NULL AND COALESCE(hc.n, 0) > 0) ELSE true END DESC,
     u.created_at ASC,
     u.user_id ASC
),
own_season AS (
  SELECT fr.user_id, SUM(fr.user_points)::bigint AS pts
    FROM fame_records fr, cur_season cs
   WHERE fr.season = cs.number AND fr.user_id IS NOT NULL
   GROUP BY fr.user_id
),
hosted_season AS (
  SELECT h.owner_user_id AS user_id, SUM(fr.gizlet_points)::bigint AS pts
    FROM fame_records fr
    JOIN hosted_gizlets h ON h.repo = fr.repo
    CROSS JOIN cur_season cs
   WHERE fr.season = cs.number AND h.owner_user_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM gizlets shown WHERE shown.repo = fr.repo AND shown.visibility NOT IN ('unpublished', 'blocked') AND shown.kind <> 'runtime')
   GROUP BY h.owner_user_id
),
gh_season AS (
  SELECT lower(fr.owner) AS login, SUM(fr.gizlet_points)::bigint AS pts
    FROM fame_records fr, cur_season cs
   WHERE fr.season = cs.number AND fr.repo LIKE 'github.com/%'
     AND EXISTS (SELECT 1 FROM gizlets shown WHERE shown.repo = fr.repo AND shown.visibility NOT IN ('unpublished', 'blocked') AND shown.kind <> 'runtime')
   GROUP BY lower(fr.owner)
),
own_all AS (
  SELECT user_id, SUM(pts)::bigint AS pts FROM (
    SELECT fr.user_id, SUM(fr.user_points)::bigint AS pts
      FROM fame_records fr JOIN seasons s ON s.number = fr.season
     WHERE s.settled_at IS NULL AND fr.user_id IS NOT NULL
     GROUP BY fr.user_id
    UNION ALL
    SELECT fsu.user_id, SUM(fsu.own)::bigint AS pts
      FROM fame_season_users fsu JOIN seasons s ON s.number = fsu.season
     WHERE s.settled_at IS NOT NULL
     GROUP BY fsu.user_id
  ) t GROUP BY user_id
),
hosted_all AS (
  SELECT user_id, SUM(pts)::bigint AS pts FROM (
    SELECT h.owner_user_id AS user_id, SUM(fr.gizlet_points)::bigint AS pts
      FROM fame_records fr JOIN seasons s ON s.number = fr.season
      JOIN hosted_gizlets h ON h.repo = fr.repo
     WHERE s.settled_at IS NULL AND h.owner_user_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM gizlets shown WHERE shown.repo = fr.repo AND shown.visibility NOT IN ('unpublished', 'blocked') AND shown.kind <> 'runtime')
     GROUP BY h.owner_user_id
    UNION ALL
    SELECT h.owner_user_id AS user_id, SUM(sg.fame)::bigint AS pts
      FROM fame_season_gizlets sg JOIN seasons s ON s.number = sg.season
      JOIN hosted_gizlets h ON h.repo = sg.repo
     WHERE s.settled_at IS NOT NULL AND h.owner_user_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM gizlets shown WHERE shown.repo = sg.repo AND shown.visibility NOT IN ('unpublished', 'blocked') AND shown.kind <> 'runtime')
     GROUP BY h.owner_user_id
  ) t GROUP BY user_id
),
gh_all AS (
  SELECT login, SUM(pts)::bigint AS pts FROM (
    SELECT lower(fr.owner) AS login, SUM(fr.gizlet_points)::bigint AS pts
      FROM fame_records fr JOIN seasons s ON s.number = fr.season
     WHERE s.settled_at IS NULL AND fr.repo LIKE 'github.com/%'
       AND EXISTS (SELECT 1 FROM gizlets shown WHERE shown.repo = fr.repo AND shown.visibility NOT IN ('unpublished', 'blocked') AND shown.kind <> 'runtime')
     GROUP BY lower(fr.owner)
    UNION ALL
    SELECT lower(sg.owner) AS login, SUM(sg.fame)::bigint AS pts
      FROM fame_season_gizlets sg JOIN seasons s ON s.number = sg.season
     WHERE s.settled_at IS NOT NULL AND sg.repo LIKE 'github.com/%'
       AND EXISTS (SELECT 1 FROM gizlets shown WHERE shown.repo = sg.repo AND shown.visibility NOT IN ('unpublished', 'blocked') AND shown.kind <> 'runtime')
     GROUP BY lower(sg.owner)
  ) t GROUP BY login
),
scored AS (
  SELECT
    'season'::text AS scope,
    u.user_id,
    u.handle,
    COALESCE(NULLIF(btrim(u.name), ''), NULLIF(btrim(o.name), '')) AS name,
    u.github_login,
    (COALESCE(os.pts, 0) + COALESCE(hs.pts, 0) + COALESCE(gs.pts, 0))::bigint AS fame,
    (COALESCE(hc.n, 0) + COALESCE(gc.n, 0))::integer AS gizlets,
    u.created_at
  FROM linked_users u
  LEFT JOIN canonical_gh cg ON cg.user_id = u.user_id
  LEFT JOIN gh_owners o ON o.login = cg.github_login
  LEFT JOIN own_season os ON os.user_id = u.user_id
  LEFT JOIN hosted_season hs ON hs.user_id = u.user_id
  LEFT JOIN gh_season gs ON gs.login = cg.github_login
  LEFT JOIN hosted_counts hc ON hc.user_id = u.user_id
  LEFT JOIN gh_counts gc ON gc.login = cg.github_login
  WHERE u.handle IS NOT NULL
    AND (COALESCE(os.pts, 0) + COALESCE(hs.pts, 0) + COALESCE(gs.pts, 0)) > 0
  UNION ALL
  SELECT
    'all'::text AS scope,
    u.user_id,
    u.handle,
    COALESCE(NULLIF(btrim(u.name), ''), NULLIF(btrim(o.name), '')) AS name,
    u.github_login,
    (COALESCE(oa.pts, 0) + COALESCE(ha.pts, 0) + COALESCE(ga.pts, 0))::bigint AS fame,
    (COALESCE(hc.n, 0) + COALESCE(gc.n, 0))::integer AS gizlets,
    u.created_at
  FROM linked_users u
  LEFT JOIN canonical_gh cg ON cg.user_id = u.user_id
  LEFT JOIN gh_owners o ON o.login = cg.github_login
  LEFT JOIN own_all oa ON oa.user_id = u.user_id
  LEFT JOIN hosted_all ha ON ha.user_id = u.user_id
  LEFT JOIN gh_all ga ON ga.login = cg.github_login
  LEFT JOIN hosted_counts hc ON hc.user_id = u.user_id
  LEFT JOIN gh_counts gc ON gc.login = cg.github_login
  WHERE u.handle IS NOT NULL
    AND (COALESCE(oa.pts, 0) + COALESCE(ha.pts, 0) + COALESCE(ga.pts, 0)) > 0
)
SELECT scope, user_id, handle, name, github_login, fame, gizlets, created_at
FROM scored;

CREATE UNIQUE INDEX mv_fame_leaderboard_uidx ON mv_fame_leaderboard (scope, user_id);
CREATE INDEX mv_fame_leaderboard_rank_idx ON mv_fame_leaderboard (scope, fame DESC, gizlets DESC, created_at ASC, user_id ASC);
