-- Per-user cap for the combined compressed .gzl packages in one app release.
-- Existing releases are left untouched. New uploads use this value when they are checked.
ALTER TABLE "user"
  ADD COLUMN "appPackageLimitBytes" bigint NOT NULL DEFAULT 104857600
  CHECK ("appPackageLimitBytes" > 0 AND "appPackageLimitBytes" <= 68719476736);
