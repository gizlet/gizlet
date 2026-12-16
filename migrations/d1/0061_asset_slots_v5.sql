-- Schema 5 asset slots: DLC (required = 0), unhosted local assets (download = 0),
-- single-file slots (kind = 'file'), display titles, and declarative detect rules.
-- Builds on 0059_split_assets.sql (where size / sha256 / object are already nullable)
-- and 0060_app_permissions.sql.
--
-- packages.split capability levels:
--   0 = single package (Schema 1-3)
--   1 = required hosted split .gzla packs (Schema 4)
--   2 = Schema 5 slots / optional DLC / local unhosted assets / detect rules
ALTER TABLE release_assets ADD COLUMN kind        TEXT    NOT NULL DEFAULT 'dir';
ALTER TABLE release_assets ADD COLUMN download    INTEGER NOT NULL DEFAULT 1;
ALTER TABLE release_assets ADD COLUMN required    INTEGER NOT NULL DEFAULT 1;
ALTER TABLE release_assets ADD COLUMN title       TEXT;
ALTER TABLE release_assets ADD COLUMN titles_json TEXT;
ALTER TABLE release_assets ADD COLUMN detect_json TEXT;

CREATE INDEX idx_release_assets_detect ON release_assets (repo, tag, revision)
  WHERE detect_json IS NOT NULL;
