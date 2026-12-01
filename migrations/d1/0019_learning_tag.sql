UPDATE gizlets
SET category = 'app',
    tags = json_insert((
      SELECT json_group_array(value) FROM json_each(gizlets.tags)
      WHERE value NOT IN ('education', 'learning')
        AND (gizlets.category <> 'learning' OR value NOT IN ('emulator', 'emulators', 'emulation', 'retroarch', 'libretro'))
    ), '$[#]', 'learning')
WHERE kind = 'app' AND (
  category = 'learning' OR (category = 'app' AND EXISTS (
    SELECT 1 FROM json_each(gizlets.tags) WHERE value = 'education'
  ))
);

UPDATE releases
SET spec_json = json_set(spec_json, '$.category', 'app', '$.tags', json_insert((
  SELECT json_group_array(value) FROM json_each(releases.spec_json, '$.tags')
  WHERE value NOT IN ('education', 'learning')
    AND (coalesce(json_extract(releases.spec_json, '$.category'), 'app') <> 'learning'
      OR value NOT IN ('emulator', 'emulators', 'emulation', 'retroarch', 'libretro'))
), '$[#]', 'learning'))
WHERE coalesce(json_extract(spec_json, '$.kind'), 'app') = 'app' AND (
  json_extract(spec_json, '$.category') = 'learning'
  OR (coalesce(json_extract(spec_json, '$.category'), 'app') = 'app' AND EXISTS (
    SELECT 1 FROM json_each(releases.spec_json, '$.tags') WHERE value = 'education'
  ))
);
