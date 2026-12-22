-- Commit-serialized revision counter. Updating this singleton row acquires a row-level
-- lock held until COMMIT, so concurrent transactions cannot make a higher revision
-- visible while a lower revision is still uncommitted.
CREATE TABLE asset_rule_rev_counter (
  id smallint PRIMARY KEY CHECK (id = 1),
  rev bigint NOT NULL DEFAULT 0 CHECK (rev >= 0)
);

INSERT INTO asset_rule_rev_counter (id, rev) VALUES (1, 0)
ON CONFLICT (id) DO NOTHING;

-- Incremental revision-indexed local asset detection rules for Gizlet OS "My ROMs".
-- Keyed by `(repo, asset, platform)` so moving a rule to a new platform preserves a
-- removal tombstone on the previous platform (`deleted = true, platform_only = true`)
-- while unscoped global syncs read only the single canonical row per `(repo, asset)`
-- (`WHERE NOT platform_only`).
CREATE TABLE asset_rule_revisions (
  repo text NOT NULL,
  asset text NOT NULL,
  platform text NOT NULL DEFAULT 'native',
  rev bigint NOT NULL,
  deleted boolean NOT NULL DEFAULT false,
  platform_only boolean NOT NULL DEFAULT false,
  entry_json jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (repo, asset, platform),
  CHECK (deleted OR NOT platform_only)
);

-- At most one globally visible row (active rule or global tombstone) per `(repo, asset)`.
CREATE UNIQUE INDEX asset_rule_revisions_global_uidx
  ON asset_rule_revisions (repo, asset)
  WHERE NOT platform_only;

-- Unscoped sync index (`WHERE NOT platform_only AND rev > $since ORDER BY rev ASC`).
CREATE INDEX asset_rule_revisions_global_rev_idx
  ON asset_rule_revisions (rev ASC)
  WHERE NOT platform_only;

-- Scoped sync index (`WHERE platform = $1 AND rev > $2 ORDER BY rev ASC`).
CREATE INDEX asset_rule_revisions_platform_rev_idx
  ON asset_rule_revisions (platform, rev ASC);

CREATE OR REPLACE FUNCTION next_asset_rule_rev() RETURNS bigint LANGUAGE plpgsql AS $$
DECLARE
  v_rev bigint;
BEGIN
  UPDATE asset_rule_rev_counter
     SET rev = rev + 1
   WHERE id = 1
  RETURNING rev INTO v_rev;
  IF NOT FOUND THEN
    INSERT INTO asset_rule_rev_counter (id, rev)
    VALUES (1, 1)
    ON CONFLICT (id) DO UPDATE SET rev = asset_rule_rev_counter.rev + 1
    RETURNING rev INTO v_rev;
  END IF;
  RETURN v_rev;
END;
$$;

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
  pkg_assets text[] := '{}'::text[];
  pkg_has_embedded boolean := false;
  direct_ok boolean := false;
  art_rev text := NULL;
  rec record;
  other record;
  desired_assets text[] := '{}'::text[];
  existing record;
  desired_json jsonb;
  desired_platform text;
BEGIN
  IF p_repo IS NULL OR p_repo = '' THEN
    RETURN;
  END IF;

  -- Lock the parent gizlet row FOR NO KEY UPDATE first (matching sync_gizlet_discovery)
  -- before acquiring the per-repo advisory lock so concurrent gizlets updates (e.g. visibility
  -- takedowns) and child release/release_assets updates always acquire locks in the same order
  -- (`gizlets` -> `advisory('asset_rules:' || p_repo)` -> `asset_rule_rev_counter`), avoiding
  -- AB-BA deadlocks with `releases_sync_discovery`.
  SELECT * INTO g
    FROM gizlets
   WHERE repo = p_repo
     FOR NO KEY UPDATE;
  has_gizlet := FOUND;

  PERFORM pg_advisory_xact_lock(hashtextextended('asset_rules:' || p_repo, 0));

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
      FROM jsonb_array_elements(
        CASE WHEN jsonb_typeof(r.spec_json -> 'packages') = 'array'
             THEN r.spec_json -> 'packages'
             ELSE '[]'::jsonb
        END
      ) elem
     WHERE elem ->> 'target' = 'aarch64-unknown-linux-gnu'
     ORDER BY CASE WHEN elem ->> 'tier' = 'lite' THEN 0 ELSE 1 END
     LIMIT 1;

    IF pkg IS NOT NULL THEN
      pkg_runner := NULLIF(btrim(COALESCE(pkg ->> 'runner', '')), '');
      pkg_entry := NULLIF(btrim(COALESCE(pkg ->> 'entry', '')), '');
      IF jsonb_typeof(pkg -> 'args') = 'array' THEN
        pkg_args := pkg -> 'args';
      END IF;
      IF jsonb_typeof(pkg -> 'assets') = 'array' THEN
        SELECT COALESCE(array_agg(elem), '{}'::text[]) INTO pkg_assets
          FROM jsonb_array_elements_text(pkg -> 'assets') elem;
      END IF;
      pkg_has_embedded := (
        NULLIF(btrim(COALESCE(pkg ->> 'rootfs', '')), '') IS NOT NULL
        OR NULLIF(btrim(COALESCE(pkg ->> 'payload', '')), '') IS NOT NULL
        OR CASE WHEN jsonb_typeof(pkg -> 'runtimes') = 'array'
                THEN jsonb_array_length(pkg -> 'runtimes') > 0
                ELSE false
           END
      );
    END IF;

    -- Zero-code shared-runtime shell: runner is set, no embedded rootfs/payload or extra runtimes
    -- from the .gzl are required, entry points directly at a detected local asset mount referenced
    -- by the selected handheld package, and none of that package's referenced assets require a
    -- hosted .gzla pack download.
    direct_ok := (
      pkg_runner IS NOT NULL
      AND pkg_entry IS NOT NULL
      AND NOT pkg_has_embedded
      AND cardinality(pkg_assets) > 0
      AND EXISTS (
        SELECT 1
          FROM release_assets a2
         WHERE a2.repo = r.repo
           AND a2.tag = r.tag
           AND a2.revision = r.revision
           AND a2.name = ANY(pkg_assets)
           AND a2.detect_json IS NOT NULL
           AND a2.mount = pkg_entry
      )
      AND NOT EXISTS (
        SELECT 1
          FROM release_assets a3
         WHERE a3.repo = r.repo
           AND a3.tag = r.tag
           AND a3.revision = r.revision
           AND a3.name = ANY(pkg_assets)
           AND a3.required
           AND a3.download
      )
    );

    art_rev := r.revision::text || '.' || (EXTRACT(EPOCH FROM r.published_at) * 1000)::bigint::text;
    desired_platform := COALESCE(NULLIF(lower(btrim(g.platform)), ''), 'native');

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
        'can_direct_launch', (direct_ok AND rec.asset = ANY(pkg_assets) AND rec.mount = pkg_entry),
        'asset', rec.asset,
        'kind', rec.kind,
        'mount', rec.mount,
        'required', rec.required,
        'download', rec.download,
        'detect', rec.detect_json
      );

      -- 1. If this rule was previously active on another platform, emit a platform-scoped
      --    tombstone so `platform=<old>` clients remove it while unscoped syncs receive only
      --    the canonical upsert on `desired_platform`.
      FOR other IN
        SELECT platform
          FROM asset_rule_revisions
         WHERE repo = g.repo
           AND asset = rec.asset
           AND platform <> desired_platform
           AND NOT deleted
         ORDER BY platform ASC
      LOOP
        UPDATE asset_rule_revisions
           SET rev = next_asset_rule_rev(),
               deleted = true,
               platform_only = true,
               entry_json = NULL,
               updated_at = now()
         WHERE repo = g.repo
           AND asset = rec.asset
           AND platform = other.platform;
      END LOOP;

      -- 2. If a prior global tombstone existed on another platform (e.g. blocked on old platform,
      --    then re-listed on a new platform), demote it to platform-only without changing its rev:
      --    old-platform clients still observe the deletion while unscoped syncs observe only the
      --    active upsert on `desired_platform`.
      UPDATE asset_rule_revisions
         SET platform_only = true
       WHERE repo = g.repo
         AND asset = rec.asset
         AND platform <> desired_platform
         AND deleted
         AND NOT platform_only;

      -- 3. Upsert the rule on `desired_platform` only when it actually changed.
      SELECT deleted, platform_only, entry_json INTO existing
        FROM asset_rule_revisions
       WHERE repo = g.repo
         AND asset = rec.asset
         AND platform = desired_platform;

      IF NOT FOUND THEN
        INSERT INTO asset_rule_revisions (repo, asset, platform, rev, deleted, platform_only, entry_json, updated_at)
        VALUES (g.repo, rec.asset, desired_platform, next_asset_rule_rev(), false, false, desired_json, now());
      ELSIF existing.deleted
            OR existing.platform_only
            OR existing.entry_json IS DISTINCT FROM desired_json THEN
        UPDATE asset_rule_revisions
           SET rev = next_asset_rule_rev(),
               deleted = false,
               platform_only = false,
               entry_json = desired_json,
               updated_at = now()
         WHERE repo = g.repo
           AND asset = rec.asset
           AND platform = desired_platform;
      END IF;
    END LOOP;
  END IF;

  -- Tombstone any active rule rows for this repo that are no longer present or eligible.
  FOR rec IN
    SELECT asset, platform
      FROM asset_rule_revisions
     WHERE repo = p_repo
       AND NOT deleted
       AND NOT (asset = ANY(desired_assets))
     ORDER BY asset ASC, platform ASC
  LOOP
    UPDATE asset_rule_revisions
       SET rev = next_asset_rule_rev(),
           deleted = true,
           platform_only = false,
           entry_json = NULL,
           updated_at = now()
     WHERE repo = p_repo
       AND asset = rec.asset
       AND platform = rec.platform;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION trg_sync_asset_rule_revisions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM sync_asset_rule_revisions(OLD.repo);
  ELSE
    IF TG_OP = 'UPDATE' THEN
      IF OLD.repo IS DISTINCT FROM NEW.repo THEN
        PERFORM sync_asset_rule_revisions(OLD.repo);
      END IF;
    END IF;
    PERFORM sync_asset_rule_revisions(NEW.repo);
  END IF;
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
  AFTER INSERT OR UPDATE OF tag, status, revision, spec_json, published_at OR DELETE
  ON releases
  FOR EACH ROW EXECUTE FUNCTION trg_sync_asset_rule_revisions();

CREATE TRIGGER release_assets_sync_asset_rules
  AFTER INSERT OR UPDATE OF tag, revision, name, mount, kind, download, required, detect_json OR DELETE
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
