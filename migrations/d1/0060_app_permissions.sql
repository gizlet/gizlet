-- gizlet.toml's `permissions` of the shown release (src/registry.ts): a JSON array of what the app may
-- ask of Gizlet OS once a profile grants it, such as `["apps.read", "apps.launch"]` for a custom
-- launcher. Every release indexed before it declares none.
ALTER TABLE gizlets ADD COLUMN permissions TEXT NOT NULL DEFAULT '[]';
