import { EMULATOR, genrePlace, LAUNCHER, type Genre } from "./categories.ts";

type Bind = (value: unknown) => string;

const EMULATOR_ARRAY_SQL = `ARRAY[${EMULATOR.tags.map((t) => `'${t}'`).join(",")}]::text[]`;

const oldEmulator = `(kind = 'app' AND category = 'app' AND gizlets.tags && ${EMULATOR_ARRAY_SQL})`;
const oldBrowser = `(gizlets.repo = 'github.com/gizlet/browser' AND app_id = 'io.gizlet.browser' AND kind = 'app' AND category = 'app'
  AND version IN ('0.1.1', '0.1.2', '0.1.3') AND gizlets.tags <@ ARRAY['web','gamepad','utility','utilities']::text[])`;
const categorySql = `(CASE WHEN category = 'learning' THEN 'app' WHEN ${oldEmulator} THEN 'game' ELSE category END)`;
export const tagSql = `(CASE WHEN category = 'learning' AND kind = 'app' THEN array_append(gizlets.tags, 'learning')
  WHEN ${oldEmulator} THEN ARRAY['emulator']::text[] WHEN ${oldBrowser} THEN ARRAY['productivity','learning']::text[] ELSE gizlets.tags END)`;

export function appCategoryCondition(category: string, bind: Bind): string {
  return `kind = 'app' AND ${categorySql} = ${bind(category)}`;
}

export function genreCondition(genre: Genre, bind: Bind): string {
  const { kind, category } = genrePlace(genre);
  const place = category ? appCategoryCondition(category, bind) : `kind = ${bind(kind)}`;
  const tags = bind([...genre.tags]);
  return `(${place} AND (${tagSql}) && ${tags}::text[])`;
}

/** Rows outside a genre, including rows whose tags are NULL (where `genreCondition` is NULL, not false). */
export function notGenreCondition(genre: Genre, bind: Bind): string {
  return `NOT COALESCE(${genreCondition(genre, bind)}, false)`;
}

/**
 * A runtime platform's apps (`platform=` filters). Launchers have a shelf of their own
 * (categories.ts LAUNCHER), so no platform lists them: the platform buckets, the launcher shelf
 * and services stay disjoint and add up to everything (db.ts `platform_awesome_counts`).
 */
export function platformCondition(platform: string, bind: Bind): string {
  const on = platform === "native" ? `(gizlets.platform = 'native' OR gizlets.platform IS NULL)` : `gizlets.platform = ${bind(platform)}`;
  return `(gizlets.kind = 'app' AND ${on} AND ${notGenreCondition(LAUNCHER, bind)})`;
}
