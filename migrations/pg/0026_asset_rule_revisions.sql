-- Incremental revision-indexed local asset detection rules for Gizlet OS "My ROMs".
-- Each `(repo, asset)` occupies at most one row whose monotonic `rev` advances only when
-- the rule payload actually changes or the entry is tombstoned (`deleted = true`).
-- Clients sync from any historical revision in one watermark query: `WHERE rev > $since`.

CREATE SEQUENCE IF NOT EXISTS asset_rule_rev_seq AS bigint START WITH 1 INCREMENT BY 1;

CREATE TABLE asset_rule_revisions (
  repo text NOT NULL,
  asset text NOT NULL,
  rev bigint NOT NULL,
  deleted boolean NOT NULL DEFAULT false,
  platform text NOT NULL DEFAULT 'native',
  entry_json jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (repo, asset)
);

CREATE INDEX asset_rule_revisions_rev_idx ON asset_rule_revisions (rev ASC);
CREATE INDEX asset_rule_revisions_platform_rev_idx ON asset_rule_revisions (platform, rev ASC);

CREATE OR REPLACE FUNCTION sync_asset_rule_revisions(p_repo text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  g gizlets%ROWTYPE;
  r releases%ROWTYPE;
  has_gizlet boolean := false;
  has_release boolean := false;
  pkg jsonb := NULL;
  pkg_runner text := NULL;
  pkg_args jsonb := '[]'::jsonb;
  pkg_entry text := NULL;
  direct_ok boolean := false;
  art_rev text := NULL;
  rec record;
  desired_assets text[] := '{}'::text[];
  existing record;
  desired_json jsonb;
  desired_platform text;
BEGIN
  IF p_repo IS NULL OR p_repo = '' THEN
    RETURN;
  END IF;

  SELECT * INTO g FROM gizlets WHERE repo = p_repo;
  has_gizlet := FOUND;

  IF has_gizlet
     AND g.visibility = 'listed'
     AND g.publish
     AND NOT g.private
     AND g.kind <> 'runtime' THEN
    IF g.stable_tag IS NOT NULL THEN
      SELECT * INTO r
        FROM releases
       WHERE repo = g.repo AND tag = g.stable_tag AND status = 'ready'
       LIMIT 1;
      has_release := FOUND;
    END IF;
    IF NOT has_release AND g.latest_tag IS NOT NULL THEN
      SELECT * INTO r
        FROM releases
       WHERE repo = g.repo AND tag = g.latest_tag AND status = 'ready'
       LIMIT 1;
      has_release := FOUND;
    END IF;
  END IF;

  IF has_release THEN
    -- Prefer aarch64-unknown-linux-gnu lite package spec for handheld runner/entry metadata.
    SELECT elem INTO pkg
      FROM jsonb_array_elements(COALESCE(r.spec_json -> 'packages', '[]'::jsonb)) elem
     WHERE elem ->> 'target' = 'aarch64-unknown-linux-gnu'
     ORDER BY CASE WHEN elem ->> 'tier' = 'lite' THEN 0 ELSE 1 END
     LIMIT 1;

    IF pkg IS NOT NULL THEN
      pkg_runner := NULLIF(btrim(COALESCE(pkg ->> 'runner', '')), '');
      pkg_entry := NULLIF(btrim(COALESCE(pkg ->> 'entry', '')), '');
      IF jsonb_typeof(pkg -> 'args') = 'array' THEN
        pkg_args := pkg -> 'args';
      END IF;
    END IF;

    -- Zero-code shared-runtime shell: runner is set, entry points directly at a detected
    -- local asset mount, and no required slot depends on a hosted .gzla pack download.
    direct_ok := (
      pkg_runner IS NOT NULL
      AND pkg_entry IS NOT NULL
      AND EXISTS (
        SELECT 1
          FROM release_assets a2
         WHERE a2.repo = r.repo
           AND a2.tag = r.tag
           AND a2.revision = r.revision
           AND a2.detect_json IS NOT NULL
           AND a2.mount = pkg_entry
      )
      AND NOT EXISTS (
        SELECT 1
          FROM release_assets a3
         WHERE a3.repo = r.repo
           AND a3.tag = r.tag
           AND a3.revision = r.revision
           AND a3.required
           AND a3.download
      )
    );

    art_rev := r.revision::text || '.' || (EXTRACT(EPOCH FROM r.published_at) * 1000)::bigint::text;
    desired_platform := COALESCE(NULLIF(g.platform, ''), 'native');

    FOR rec IN
      SELECT a.name AS asset, a.kind, a.mount, a.required, a.download, a.detect_json
        FROM release_assets a
       WHERE a.repo = r.repo
         AND a.tag = r.tag
         AND a.revision = r.revision
         AND a.detect_json IS NOT NULL
       ORDER BY a.name ASC
    LOOP
      desired_assets := array_append(desired_assets, rec.asset);
      desired_json := jsonb_build_object(
        'repo', g.repo,
        'id', g.app_id,
        'platform', desired_platform,
        'name', g.name,
        'names', COALESCE(g.names, '{}'::jsonb),
        'color', g.color,
        'tag', r.tag,
        'has_icon', (g.icon IS NOT NULL AND g.icon <> ''),
        'art_revision', art_rev,
        'runner', pkg_runner,
        'args', pkg_args,
        'entry', pkg_entry,
        'can_direct_launch', direct_ok,
        'asset', rec.asset,
        'kind', rec.kind,
        'mount', rec.mount,
        'required', rec.required,
        'download', rec.download,
        'detect', rec.detect_json
      );

      SELECT deleted, platform, entry_json INTO existing
        FROM asset_rule_revisions
       WHERE repo = g.repo AND asset = rec.asset;

      IF NOT FOUND THEN
        INSERT INTO asset_rule_revisions (repo, asset, rev, deleted, platform, entry_json, updated_at)
        VALUES (g.repo, rec.asset, nextval('asset_rule_rev_seq'), false, desired_platform, desired_json, now());
      ELSIF existing.deleted
            OR existing.platform IS DISTINCT FROM desired_platform
            OR existing.entry_json IS DISTINCT FROM desired_json THEN
        UPDATE asset_rule_revisions
           SET rev = nextval('asset_rule_rev_seq'),
               deleted = false,
               platform = desired_platform,
               entry_json = desired_json,
               updated_at = now()
         WHERE repo = g.repo AND asset = rec.asset;
      END IF;
    END LOOP;
  END IF;

  -- Tombstone any active rule rows for this repo that are no longer present or eligible.
  FOR rec IN
    SELECT asset
      FROM asset_rule_revisions
     WHERE repo = p_repo
       AND NOT deleted
       AND NOT (asset = ANY(desired_assets))
     ORDER BY asset ASC
  LOOP
    UPDATE asset_rule_revisions
       SET rev = nextval('asset_rule_rev_seq'),
           deleted = true,
           entry_json = NULL,
           updated_at = now()
     WHERE repo = p_repo AND asset = rec.asset;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION trg_sync_asset_rule_revisions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM sync_asset_rule_revisions(COALESCE(NEW.repo, OLD.repo));
  RETURN NULL;
END;
$$;

CREATE TRIGGER gizlets_sync_asset_rules
  AFTER INSERT OR UPDATE OF
    app_id, name, names, color, icon, platform, visibility, publish, private, kind, latest_tag, stable_tag
    OR DELETE
  ON gizlets
  FOR EACH ROW EXECUTE FUNCTION trg_sync_asset_rule_revisions();

CREATE TRIGGER releases_sync_asset_rules
  AFTER INSERT OR UPDATE OF status, revision, spec_json, published_at OR DELETE
  ON releases
  FOR EACH ROW EXECUTE FUNCTION trg_sync_asset_rule_revisions();

CREATE TRIGGER release_assets_sync_asset_rules
  AFTER INSERT OR UPDATE OF mount, kind, download, required, detect_json OR DELETE
  ON release_assets
  FOR EACH ROW EXECUTE FUNCTION trg_sync_asset_rule_revisions();

-- Backfill all existing eligible repos with declarative local detect rules.
DO $$
DECLARE
  rec record;
BEGIN
  FOR rec IN
    SELECT DISTINCT repo
      FROM release_assets
     WHERE detect_json IS NOT NULL
     ORDER BY repo ASC
  LOOP
    PERFORM sync_asset_rule_revisions(rec.repo);
  END LOOP;
END;
$$;
