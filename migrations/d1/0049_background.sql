-- gizlet.toml's `background` of the shown release (src/registry.ts): a JSON array, `["audio"]` for an
-- app that keeps playing from the home screen. Every release indexed before it declares none.
ALTER TABLE gizlets ADD COLUMN background TEXT NOT NULL DEFAULT '[]';
