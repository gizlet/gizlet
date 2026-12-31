-- Track My ROMs compatibility (`requires_local_assets = true`) counts inside `mv_explore_facets`
-- so Web Explore can cleanly separate download-and-play Store items from My ROMs compatibility
-- entries in O(1) without extra table scans.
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
    (kind = 'app' AND ccat = 'app' AND ctags && ARRAY['launcher','launchers','home-screen']::text[]) AS launcher
  FROM canon
),
base AS (
  SELECT
    repo,
    kind,
    CASE WHEN launcher THEN 'launcher' ELSE ccat END AS category,
    CASE WHEN kind = 'app' AND NOT launcher THEN COALESCE(platform, 'native') ELSE '' END AS platform,
    (visibility = 'listed' AND NOT requires_local_assets) AS listed,
    requires_local_assets,
    ctags
  FROM flagged
)
SELECT
  kind,
  category,
  platform,
  ''::text AS tag,
  COUNT(*)::bigint AS total_count,
  COUNT(*) FILTER (WHERE listed)::bigint AS listed_count,
  COUNT(*) FILTER (WHERE requires_local_assets)::bigint AS local_assets_count
FROM base
GROUP BY kind, category, platform
UNION ALL
SELECT
  b.kind,
  b.category,
  b.platform,
  g.genre_id AS tag,
  COUNT(*)::bigint AS total_count,
  COUNT(*) FILTER (WHERE b.listed)::bigint AS listed_count,
  COUNT(*) FILTER (WHERE b.requires_local_assets)::bigint AS local_assets_count
FROM base b
CROSS JOIN LATERAL (
  SELECT DISTINCT m.genre_id
    FROM unnest(b.ctags) AS u(tag_val)
    JOIN genre_map m ON m.gkind = b.kind AND m.gcat = b.category AND m.raw_tag = lower(u.tag_val)
) g
GROUP BY b.kind, b.category, b.platform, g.genre_id;

CREATE UNIQUE INDEX mv_explore_facets_uidx ON mv_explore_facets (kind, category, platform, tag);
