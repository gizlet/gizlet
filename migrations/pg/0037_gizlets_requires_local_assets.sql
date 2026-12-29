-- Separate Store (download-and-play) from My ROMs (requires user-supplied local assets) using a
-- derived column on `gizlets` backfilled strictly from existing `releases.spec_json` (without
-- touching `releases` or `packages`, so zero scan jobs or asset-rule revisions are triggered).
ALTER TABLE gizlets
  ADD COLUMN IF NOT EXISTS requires_local_assets boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION sync_gizlet_discovery(p_repo text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  g record;
  latest_ready boolean := false;
  latest_clean boolean := false;
  stable_ready boolean := false;
  stable_clean boolean := false;
  web_elig boolean := false;
  store_elig boolean := false;
BEGIN
  SELECT repo, visibility, publish, private, kind, requires_local_assets, latest_tag, stable_tag
    INTO g
    FROM gizlets
   WHERE repo = p_repo
     FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  IF g.latest_tag IS NOT NULL THEN
    SELECT true, (warnings = '[]'::jsonb)
      INTO latest_ready, latest_clean
      FROM releases
     WHERE repo = g.repo AND tag = g.latest_tag AND status = 'ready';
    latest_ready := COALESCE(latest_ready, false);
    latest_clean := COALESCE(latest_clean, false);
  END IF;

  IF g.stable_tag IS NOT NULL THEN
    SELECT true, (warnings = '[]'::jsonb)
      INTO stable_ready, stable_clean
      FROM releases
     WHERE repo = g.repo AND tag = g.stable_tag AND status = 'ready';
    stable_ready := COALESCE(stable_ready, false);
    stable_clean := COALESCE(stable_clean, false);
  END IF;

  store_elig := (g.visibility = 'listed' AND g.publish AND g.kind <> 'runtime' AND NOT g.requires_local_assets);
  web_elig   := ((g.visibility = 'listed' OR (g.visibility = 'published' AND NOT g.private)) AND g.publish AND g.kind <> 'runtime');

  UPDATE gizlets
     SET discover_store      = (store_elig AND stable_ready),
         discover_store_dev  = (store_elig AND latest_ready),
         discover_web        = (web_elig AND latest_ready AND (g.visibility = 'listed' OR latest_clean)),
         discover_web_stable = (web_elig AND stable_ready AND (g.visibility = 'listed' OR stable_clean)),
         install_matrix      = gizlet_compute_install_matrix(g.repo, g.latest_tag, g.stable_tag)
   WHERE repo = g.repo;
END;
$$;

CREATE OR REPLACE FUNCTION trg_gizlets_before_write() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  latest_ready boolean := false;
  latest_clean boolean := false;
  stable_ready boolean := false;
  stable_clean boolean := false;
  web_elig boolean := false;
  store_elig boolean := false;
BEGIN
  IF TG_OP = 'INSERT'
     OR NEW.name IS DISTINCT FROM OLD.name
     OR NEW.names IS DISTINCT FROM OLD.names
     OR NEW.description IS DISTINCT FROM OLD.description
     OR NEW.descriptions IS DISTINCT FROM OLD.descriptions
     OR NEW.tags IS DISTINCT FROM OLD.tags
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.category IS DISTINCT FROM OLD.category
     OR NEW.version IS DISTINCT FROM OLD.version
     OR NEW.app_id IS DISTINCT FROM OLD.app_id THEN
    NEW.search_text := gizlet_build_search_text(
      NEW.repo, NEW.app_id, NEW.version, NEW.kind, NEW.category,
      NEW.name, NEW.names, NEW.description, NEW.descriptions, NEW.tags
    );
  END IF;

  IF TG_OP = 'INSERT'
     OR NEW.flame IS DISTINCT FROM OLD.flame
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.updated_at IS DISTINCT FROM OLD.updated_at THEN
    NEW.rank_score := gizlet_rank_score(NEW.flame, NEW.created_at, NEW.updated_at, now());
  END IF;

  IF TG_OP = 'INSERT'
     OR NEW.visibility IS DISTINCT FROM OLD.visibility
     OR NEW.publish IS DISTINCT FROM OLD.publish
     OR NEW.private IS DISTINCT FROM OLD.private
     OR NEW.kind IS DISTINCT FROM OLD.kind
     OR NEW.requires_local_assets IS DISTINCT FROM OLD.requires_local_assets
     OR NEW.latest_tag IS DISTINCT FROM OLD.latest_tag
     OR NEW.stable_tag IS DISTINCT FROM OLD.stable_tag THEN
    IF NEW.latest_tag IS NOT NULL THEN
      SELECT true, (warnings = '[]'::jsonb)
        INTO latest_ready, latest_clean
        FROM releases
       WHERE repo = NEW.repo AND tag = NEW.latest_tag AND status = 'ready';
      latest_ready := COALESCE(latest_ready, false);
      latest_clean := COALESCE(latest_clean, false);
    END IF;
    IF NEW.stable_tag IS NOT NULL THEN
      SELECT true, (warnings = '[]'::jsonb)
        INTO stable_ready, stable_clean
        FROM releases
       WHERE repo = NEW.repo AND tag = NEW.stable_tag AND status = 'ready';
      stable_ready := COALESCE(stable_ready, false);
      stable_clean := COALESCE(stable_clean, false);
    END IF;
    store_elig := (NEW.visibility = 'listed' AND NEW.publish AND NEW.kind <> 'runtime' AND NOT NEW.requires_local_assets);
    web_elig   := ((NEW.visibility = 'listed' OR (NEW.visibility = 'published' AND NOT NEW.private)) AND NEW.publish AND NEW.kind <> 'runtime');
    NEW.discover_store      := (store_elig AND stable_ready);
    NEW.discover_store_dev  := (store_elig AND latest_ready);
    NEW.discover_web        := (web_elig AND latest_ready AND (NEW.visibility = 'listed' OR latest_clean));
    NEW.discover_web_stable := (web_elig AND stable_ready AND (NEW.visibility = 'listed' OR stable_clean));
    NEW.install_matrix      := gizlet_compute_install_matrix(NEW.repo, NEW.latest_tag, NEW.stable_tag);
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS gizlets_before_write ON gizlets;
CREATE TRIGGER gizlets_before_write
  BEFORE INSERT OR UPDATE OF
    visibility, publish, private, kind, category, requires_local_assets, latest_tag, stable_tag,
    flame, created_at, updated_at, name, names, description, descriptions, tags, version, app_id
  ON gizlets
  FOR EACH ROW EXECUTE FUNCTION trg_gizlets_before_write();

-- Backfill `requires_local_assets` from each gizlet's shown release (`stable_tag` when ready, else
-- `latest_tag`) and clear Store curation flags (`awesome`, `hero`) on local-asset shells.
-- The BEFORE UPDATE trigger recomputes `discover_store` and `discover_store_dev` in place.
UPDATE gizlets g
   SET requires_local_assets = true,
       awesome = false,
       hero = false
  FROM releases r
 WHERE r.repo = g.repo
   AND r.tag = COALESCE(
         CASE WHEN g.stable_tag IS NOT NULL AND EXISTS (
           SELECT 1 FROM releases sr
            WHERE sr.repo = g.repo AND sr.tag = g.stable_tag AND sr.status = 'ready'
         ) THEN g.stable_tag END,
         g.latest_tag
       )
   AND jsonb_typeof(r.spec_json->'assets') = 'array'
   AND EXISTS (
     SELECT 1
       FROM jsonb_array_elements(r.spec_json->'assets') AS a
      WHERE (a->>'download') = 'false'
        AND COALESCE(a->>'required', 'true') <> 'false'
   );

-- Keep Web Explore `listed_count` ("Store Picks" toggle) aligned with `discover_store_dev`,
-- excluding gizlets that require user-supplied local assets.
DROP MATERIALIZED VIEW IF EXISTS mv_explore_facets;

CREATE MATERIALIZED VIEW mv_explore_facets AS
WITH genre_map(gkind, gcat, raw_tag, genre_id) AS (
  VALUES
    ('app','game','action','action'),('app','game','fighting','action'),('app','game','beat-em-up','action'),('app','game','hack-and-slash','action'),
    ('app','game','adventure','adventure'),('app','game','story','adventure'),('app','game','exploration','adventure'),('app','game','narrative','adventure'),
    ('app','game','arcade','arcade'),('app','game','retro','arcade'),('app','game','classic','arcade'),('app','game','highscore','arcade'),
    ('app','game','puzzle','puzzle'),('app','game','logic','puzzle'),('app','game','match-3','puzzle'),('app','game','word','puzzle'),
    ('app','game','platformer','platformer'),('app','game','platform','platformer'),('app','game','jump','platformer'),
    ('app','game','rpg','rpg'),('app','game','role-playing','rpg'),('app','game','roguelike','rpg'),('app','game','roguelite','rpg'),('app','game','dungeon','rpg'),
    ('app','game','racing','racing'),('app','game','driving','racing'),('app','game','cars','racing'),('app','game','kart','racing'),
    ('app','game','shooter','shooter'),('app','game','shmup','shooter'),('app','game','shoot-em-up','shooter'),('app','game','fps','shooter'),('app','game','bullet-hell','shooter'),
    ('app','game','strategy','strategy'),('app','game','tactics','strategy'),('app','game','tower-defense','strategy'),('app','game','card','strategy'),('app','game','board','strategy'),
    ('app','game','sports','sports'),('app','game','football','sports'),('app','game','soccer','sports'),('app','game','golf','sports'),('app','game','tennis','sports'),
    ('app','game','simulation','simulation'),('app','game','sim','simulation'),('app','game','management','simulation'),('app','game','farming','simulation'),('app','game','sandbox','simulation'),
    ('app','game','casual','casual'),('app','game','party','casual'),('app','game','relaxing','casual'),('app','game','idle','casual'),('app','game','kids','casual'),
    ('app','game','emulator','emulator'),('app','game','emulators','emulator'),('app','game','emulation','emulator'),('app','game','retroarch','emulator'),('app','game','libretro','emulator'),
    ('app','app','media','media'),('app','app','music','media'),('app','app','video','media'),('app','app','audio','media'),('app','app','player','media'),('app','app','podcast','media'),('app','app','photo','media'),
    ('app','app','reading','reading'),('app','app','books','reading'),('app','app','ebook','reading'),('app','app','comics','reading'),('app','app','manga','reading'),('app','app','news','reading'),('app','app','rss','reading'),
    ('app','app','productivity','productivity'),('app','app','notes','productivity'),('app','app','calendar','productivity'),('app','app','todo','productivity'),('app','app','office','productivity'),
    ('app','app','learning','learning'),('app','app','education','learning'),('app','app','language','learning'),('app','app','math','learning'),('app','app','science','learning'),
    ('app','app','utility','utility'),('app','app','utilities','utility'),('app','app','tool','utility'),('app','app','tools','utility'),('app','app','files','utility'),('app','app','system','utility'),('app','app','settings','utility'),
    ('app','app','developer','developer'),('app','app','development','developer'),('app','app','programming','developer'),('app','app','terminal','developer'),('app','app','code','developer'),('app','app','shell','developer'),
    ('app','app','launcher','launcher'),('app','app','launchers','launcher'),('app','app','home-screen','launcher'),
    ('app','app','installer','installer'),('app','app','installers','installer'),
    ('service','','network','network'),('service','','vpn','network'),('service','','networking','network'),('service','','proxy','network'),('service','','dns','network'),('service','','remote','network'),
    ('service','','sync','sync'),('service','','backup','sync'),('service','','cloud','sync'),('service','','saves','sync'),('service','','syncing','sync'),
    ('service','','server','server'),('service','','web','server'),('service','','http','server'),('service','','media-server','server'),('service','','streaming','server')
),
canon AS (
  SELECT
    repo,
    kind,
    platform,
    visibility,
    requires_local_assets,
    CASE WHEN kind = 'app' THEN gizlet_canonical_category(kind, category, tags) ELSE '' END AS ccat,
    gizlet_canonical_tags(repo, app_id, version, kind, category, tags) AS ctags
  FROM gizlets
  WHERE discover_web
),
flagged AS (
  SELECT *,
    (kind = 'app' AND ccat = 'app' AND ctags && ARRAY['launcher','launchers','home-screen']::text[]) AS launcher,
    (kind = 'app' AND ccat = 'app' AND ctags && ARRAY['installer','installers']::text[]) AS installer
  FROM canon
),
base AS (
  SELECT
    repo,
    kind,
    CASE WHEN launcher THEN 'launcher' ELSE ccat END AS category,
    CASE WHEN kind = 'app' AND NOT launcher THEN COALESCE(platform, 'native') ELSE '' END AS platform,
    (visibility = 'listed' AND NOT requires_local_assets) AS listed,
    ctags
  FROM flagged
  WHERE NOT (installer AND NOT launcher)
)
SELECT
  kind,
  category,
  platform,
  ''::text AS tag,
  COUNT(*)::bigint AS total_count,
  COUNT(*) FILTER (WHERE listed)::bigint AS listed_count
FROM base
GROUP BY kind, category, platform
UNION ALL
SELECT
  b.kind,
  b.category,
  b.platform,
  g.genre_id AS tag,
  COUNT(*)::bigint AS total_count,
  COUNT(*) FILTER (WHERE b.listed)::bigint AS listed_count
FROM base b
CROSS JOIN LATERAL (
  SELECT DISTINCT m.genre_id
    FROM unnest(b.ctags) AS u(tag_val)
    JOIN genre_map m ON m.gkind = b.kind AND m.gcat = b.category AND m.raw_tag = lower(u.tag_val)
) g
GROUP BY b.kind, b.category, b.platform, g.genre_id;

CREATE UNIQUE INDEX mv_explore_facets_uidx ON mv_explore_facets (kind, category, platform, tag);
