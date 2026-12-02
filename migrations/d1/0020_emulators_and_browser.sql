UPDATE gizlets
SET category = 'game', tags = '["emulator"]'
WHERE kind = 'app' AND category = 'app' AND EXISTS (
  SELECT 1 FROM json_each(gizlets.tags)
  WHERE value IN ('emulator', 'emulators', 'emulation', 'retroarch', 'libretro')
);

UPDATE releases
SET spec_json = json_set(spec_json, '$.category', 'game', '$.tags', json_array('emulator'))
WHERE coalesce(json_extract(spec_json, '$.kind'), 'app') = 'app'
  AND coalesce(json_extract(spec_json, '$.category'), 'app') = 'app' AND EXISTS (
    SELECT 1 FROM json_each(releases.spec_json, '$.tags')
    WHERE value IN ('emulator', 'emulators', 'emulation', 'retroarch', 'libretro')
  );

UPDATE gizlets
SET tags = '["productivity","learning"]'
WHERE repo = 'github.com/gizlet/browser' AND app_id = 'io.gizlet.browser'
  AND kind = 'app' AND category = 'app' AND version IN ('0.1.1', '0.1.2', '0.1.3')
  AND NOT EXISTS (
    SELECT 1 FROM json_each(gizlets.tags)
    WHERE value NOT IN ('web', 'gamepad', 'utility', 'utilities')
  );

UPDATE releases
SET spec_json = json_set(spec_json, '$.tags', json_array('productivity', 'learning'))
WHERE repo = 'github.com/gizlet/browser' AND json_extract(spec_json, '$.id') = 'io.gizlet.browser'
  AND coalesce(json_extract(spec_json, '$.kind'), 'app') = 'app'
  AND json_extract(spec_json, '$.category') = 'app'
  AND version IN ('0.1.1', '0.1.2', '0.1.3') AND NOT EXISTS (
    SELECT 1 FROM json_each(releases.spec_json, '$.tags')
    WHERE value NOT IN ('web', 'gamepad', 'utility', 'utilities')
  );
