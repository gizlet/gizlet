-- Optional per-gizlet override for the combined compressed .gzl packages in one app release.
-- NULL falls back to the publishing user's configured limit (or the 100 MiB service default).
ALTER TABLE gizlets
  ADD COLUMN app_package_limit_bytes bigint
  CHECK (app_package_limit_bytes IS NULL OR (app_package_limit_bytes > 0 AND app_package_limit_bytes <= 68719476736));
