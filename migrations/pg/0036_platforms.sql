-- Database-configured runtime platforms (`kind = "app"`), replacing hardcoded platform lists
-- across gizlet.toml validation, Explore, handheld/desktop Stores, and My ROMs folder hints.
CREATE TABLE IF NOT EXISTS platforms (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9_-]{0,31}$'),
  name text NOT NULL CHECK (btrim(name) <> ''),
  names jsonb NOT NULL DEFAULT '{}'::jsonb,
  color text NOT NULL CHECK (color ~ '^#[0-9a-fA-F]{6}$'),
  aliases text[] NOT NULL DEFAULT '{}'::text[],
  folder_hints text[] NOT NULL DEFAULT '{}'::text[],
  sort_order integer NOT NULL DEFAULT 100,
  enabled boolean NOT NULL DEFAULT true,
  system boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS platforms_order_idx ON platforms (sort_order ASC, id ASC);

INSERT INTO platforms (id, name, names, color, aliases, folder_hints, sort_order, enabled, system)
VALUES
  ('native', 'Native', '{"en":"Native","zh-CN":"原生","zh-TW":"原生","ja":"ネイティブ"}'::jsonb, '#16a2a0', ARRAY[]::text[], ARRAY[]::text[], 10, true, true),
  ('port', 'Port', '{"en":"Port","zh-CN":"移植","zh-TW":"移植","ja":"移植"}'::jsonb, '#8b5294', ARRAY['ports'], ARRAY[]::text[], 20, true, true),
  ('portmaster', 'PortMaster', '{}'::jsonb, '#6e6e6e', ARRAY[]::text[], ARRAY[]::text[], 30, false, false),
  ('nes', 'NES', '{}'::jsonb, '#d9484d', ARRAY['fc','famicom','红白机','紅白機'], ARRAY['nes','fc','famicom'], 40, true, false),
  ('snes', 'SNES', '{}'::jsonb, '#5b5fe0', ARRAY['sfc','超任'], ARRAY['snes','sfc','super'], 50, true, false),
  ('gb', 'GB', '{}'::jsonb, '#5f8f2b', ARRAY['gbc','gameboy','gameboycolor'], ARRAY['/gb/','gbc','gameboy'], 60, true, false),
  ('gba', 'GBA', '{}'::jsonb, '#4b42c9', ARRAY['gameboyadvance'], ARRAY['gba'], 70, true, false),
  ('pce', 'PCE', '{}'::jsonb, '#d63b72', ARRAY['pcengine','pc-engine'], ARRAY['pce','pcengine','tg16'], 80, true, false),
  ('wswan', 'WSwan', '{}'::jsonb, '#1ca3d8', ARRAY['wonderswan','wsc','wonderswancolor'], ARRAY['wswan','wonderswan','/ws/'], 90, true, false),
  ('psp', 'PSP', '{}'::jsonb, '#2a66c9', ARRAY['playstationportable'], ARRAY['psp'], 100, true, false),
  ('dc', 'DC', '{}'::jsonb, '#e86f1c', ARRAY['dreamcast'], ARRAY['dc','dreamcast'], 110, true, false),
  ('naomi', 'NAOMI', '{}'::jsonb, '#4a628a', ARRAY['naomi2'], ARRAY['naomi'], 120, true, false),
  ('atomiswave', 'Atomiswave', '{}'::jsonb, '#e09a14', ARRAY[]::text[], ARRAY['atomiswave'], 130, true, false),
  ('fbneo', 'FBNeo', '{}'::jsonb, '#d9534f', ARRAY['cps1','cps2','cps3','arcade','varcade','fba','fbalpha','finalburn','finalburnneo'], ARRAY['fbneo','fba','fbalpha','finalburn','/cps/','cps1','cps2','cps3','arcade'], 140, true, false),
  ('neogeo', 'Neo Geo', '{}'::jsonb, '#c89b2b', ARRAY['neo-geo','neogeoaes','neogeomvs'], ARRAY['neogeo','neo-geo','neogeomvs','neogeoaes','arcade','fbneo','fba'], 150, true, false),
  ('mame', 'MAME', '{}'::jsonb, '#2b85c9', ARRAY['mame2003','mame2003plus','mame2003-plus'], ARRAY['mame','arcade'], 160, true, false),
  ('md', 'MD', '{}'::jsonb, '#2f5ec4', ARRAY['megadrive','mega-drive','genesis','sega-genesis','gen'], ARRAY['/md/','megadrive','mega-drive','genesis','/gen/','/smd/'], 170, true, false),
  ('sms', 'SMS', '{}'::jsonb, '#c43c3c', ARRAY['mastersystem','master-system'], ARRAY['sms','mastersystem','master-system'], 180, true, false),
  ('gg', 'GG', '{}'::jsonb, '#3b72b8', ARRAY['gamegear','game-gear'], ARRAY['/gg/','gamegear','game-gear'], 190, true, false),
  ('sega32x', '32X', '{}'::jsonb, '#a8385c', ARRAY['32x','sega-32x'], ARRAY['sega32x','32x','sega-32x'], 200, true, false),
  ('segacd', 'Sega CD', '{}'::jsonb, '#3668a8', ARRAY['megacd','mega-cd','sega-cd'], ARRAY['segacd','sega-cd','megacd','mega-cd','/scd/'], 210, true, false),
  ('saturn', 'Saturn', '{}'::jsonb, '#5c6f9c', ARRAY['segasaturn','sega-saturn'], ARRAY['saturn'], 220, true, false),
  ('psx', 'PSX', '{}'::jsonb, '#4568c7', ARRAY['ps1','ps','psone','playstation'], ARRAY['psx','ps1','psone','playstation'], 230, true, false),
  ('n64', 'N64', '{}'::jsonb, '#2b9158', ARRAY['nintendo64','nintendo-64'], ARRAY['n64','nintendo64','nintendo-64'], 240, true, false),
  ('nds', 'NDS', '{}'::jsonb, '#6b7c93', ARRAY['ds','nintendods','nintendo-ds'], ARRAY['nds','/ds/','nintendods','nintendo-ds'], 250, true, false),
  ('atari2600', 'Atari 2600', '{}'::jsonb, '#c76d2b', ARRAY['atari-2600','a2600','2600'], ARRAY['atari2600','atari-2600','a2600','2600'], 260, true, false),
  ('lynx', 'Lynx', '{}'::jsonb, '#c25438', ARRAY['atarilynx','atari-lynx'], ARRAY['lynx','atarilynx','atari-lynx'], 270, true, false),
  ('ngp', 'NGP', '{}'::jsonb, '#2e88a6', ARRAY['ngpc','neogeopocket','neogeo-pocket'], ARRAY['ngp','ngpc','neogeopocket','neogeo-pocket'], 280, true, false),
  ('msx', 'MSX', '{}'::jsonb, '#4c78a8', ARRAY['msx1','msx2','msx2+'], ARRAY['msx'], 290, true, false),
  ('vb', 'VB', '{}'::jsonb, '#c92a35', ARRAY['virtualboy','virtual-boy'], ARRAY['/vb/','virtualboy','virtual-boy'], 300, true, false),
  ('gw', 'G&W', '{}'::jsonb, '#9c7a3c', ARRAY['gameandwatch','game-and-watch','gamewatch'], ARRAY['/gw/','gameandwatch','game-and-watch','gamewatch'], 310, true, false),
  ('pico8', 'PICO-8', '{}'::jsonb, '#d9387a', ARRAY['pico-8'], ARRAY['pico8','pico-8','/pico/'], 320, true, false),
  ('dos', 'DOS', '{}'::jsonb, '#526e8c', ARRAY['dosbox','msdos','ms-dos'], ARRAY['/dos/','dosbox','msdos','ms-dos','/pc/'], 330, true, false),
  ('j2me', 'J2ME', '{}'::jsonb, '#d46a28', ARRAY['java','java2me','freej2me'], ARRAY['j2me','java2me','freej2me','/java/'], 340, true, false),
  ('openbor', 'OpenBOR', '{}'::jsonb, '#8c4ab8', ARRAY['open-bor'], ARRAY['openbor','open-bor','/bor/'], 350, true, false),
  ('easyrpg', 'EasyRPG', '{}'::jsonb, '#36966b', ARRAY['easy-rpg','rpgmaker','rpg2000','rpg2003'], ARRAY['easyrpg','easy-rpg','rpgmaker','rpg2000','rpg2003'], 360, true, false)
ON CONFLICT (id) DO NOTHING;
