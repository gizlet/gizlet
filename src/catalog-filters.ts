import { EMULATOR, genrePlace, type Genre } from "./categories.ts";

type Bind = (value: unknown) => string;

const EMULATOR_ARRAY_SQL = `ARRAY[${EMULATOR.tags.map((t) => `'${t}'`).join(",")}]::text[]`;

const oldEmulator = `(kind = 'app' AND category = 'app' AND gizlets.tags && ${EMULATOR_ARRAY_SQL})`;
const oldBrowser = `(repo = 'github.com/gizlet/browser' AND app_id = 'io.gizlet.browser' AND kind = 'app' AND category = 'app'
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
