import { EMULATOR, genrePlace, type Genre } from "./categories.ts";

type Bind = (value: unknown) => string;

const oldEmulator = `(kind = 'app' AND category = 'app' AND EXISTS (
  SELECT 1 FROM json_each(gizlets.tags) WHERE value IN (SELECT value FROM json_each('${JSON.stringify(EMULATOR.tags)}'))
))`;
const oldBrowser = `(repo = 'github.com/gizlet/browser' AND app_id = 'io.gizlet.browser' AND kind = 'app' AND category = 'app'
  AND version IN ('0.1.1', '0.1.2', '0.1.3') AND NOT EXISTS (
    SELECT 1 FROM json_each(gizlets.tags) WHERE value NOT IN ('web', 'gamepad', 'utility', 'utilities')
  ))`;
const categorySql = `(CASE WHEN category = 'learning' THEN 'app' WHEN ${oldEmulator} THEN 'game' ELSE category END)`;
export const tagSql = `(CASE WHEN category = 'learning' AND kind = 'app' THEN json_insert(gizlets.tags, '$[#]', 'learning')
  WHEN ${oldEmulator} THEN '["emulator"]' WHEN ${oldBrowser} THEN '["productivity","learning"]' ELSE gizlets.tags END)`;

export function appCategoryCondition(category: string, bind: Bind): string {
  return `kind = 'app' AND ${categorySql} = ${bind(category)}`;
}

export function genreCondition(genre: Genre, bind: Bind): string {
  const { kind, category } = genrePlace(genre);
  const place = category ? appCategoryCondition(category, bind) : `kind = ${bind(kind)}`;
  const tags = bind(JSON.stringify(genre.tags));
  return `(${place} AND EXISTS (SELECT 1 FROM json_each(${tagSql}) WHERE value IN (SELECT value FROM json_each(${tags}))))`;
}
