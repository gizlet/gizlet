# Rolling out the learning tag

1. Deploy the Store readers and writers that accept both generations of metadata. Check that the old Explore URLs with `category=learning` and `genre=education` show the same repositories as `genre=learning`. On the device API compare `category=learning`, `tag=education` and `tag=learning`, using the same scope, target and tier. Install and update responses for learning apps should say `category: "app"`.
2. Apply `0019_learning_tag.sql` and `0020_emulators_and_browser.sql` after that Worker serves traffic. The deployment workflow applies pending D1 migrations before deploying the bundled Worker, so ship the compatibility code in the first deployment and the SQL files in the second. Check each learning app and its releases for `category = 'app'` and one `learning` tag. Verify the emulator listings under Games and Gizlet Browser under Productivity and Learning.
3. Publish the developer catalog and the updated app manifests in each project's normal release cycle. Check `math-puzzle`, `my-pocket-library` and `my-pocket-vocabulary` against the Store parser. Existing release packages continue to install by the same URL and checksum. Use the old Math Puzzle House `v0.3.4` release to exercise re-indexing a repository that still declares the former category.
4. Release the Launcher through its normal update channel. On an existing installation, open Apps, find the previously installed learning app and launch it with the Store offline. Repeat with a newly installed copy and with a sideloaded older package. Games and services use their own grids.

Run these read-only inventory queries before applying the migration. Retain the returned repository and release keys for the post-migration comparison.

```sql
SELECT repo, category, tags
FROM gizlets
WHERE kind = 'app' AND (category = 'learning' OR
  (category = 'app' AND EXISTS (
    SELECT 1 FROM json_each(gizlets.tags) WHERE value IN ('learning', 'education')
  )))
ORDER BY repo;

SELECT repo, tag, json_extract(spec_json, '$.category') AS category,
  json_extract(spec_json, '$.tags') AS tags
FROM releases
WHERE coalesce(json_extract(spec_json, '$.kind'), 'app') = 'app'
  AND (json_extract(spec_json, '$.category') = 'learning' OR
    (coalesce(json_extract(spec_json, '$.category'), 'app') = 'app' AND EXISTS (
      SELECT 1 FROM json_each(releases.spec_json, '$.tags') WHERE value IN ('learning', 'education')
    )))
ORDER BY repo, tag;
```
