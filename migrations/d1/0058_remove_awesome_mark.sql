-- Retire manual `awesome` curation marks.
-- Note: the `marks` table is kept empty during this rollout (and dropped only after both
-- gizlet and gizlet-dashboard stop reading it) so concurrent deployments stay zero-downtime.
-- Historical `fame_records` with kind = 'awesome' are preserved per Fame immutability rules.

-- 1. Remove any remaining `awesome` rows from `marks`.
DELETE FROM marks WHERE mark = 'awesome';

-- 2. Rebalance gizlets.score (ratings weight 40 -> 50, awesome 10 -> 0) and strip "awesome"
--    from the denormalized gizlets.marks JSON array.
UPDATE gizlets
SET
  score = CAST(round(min(100, max(0,
    score
    + 10.0 * ((15.0 + rating_sum) / (5.0 + rating_count) - 1.0) / 4.0
    - CASE WHEN marks LIKE '%"awesome"%' THEN 10.0 ELSE 0.0 END
  ))) AS INTEGER),
  marks = CASE
    WHEN marks LIKE '%"awesome"%' AND marks LIKE '%"scanned"%' THEN '["scanned"]'
    WHEN marks LIKE '%"awesome"%' THEN '[]'
    ELSE marks
  END;
