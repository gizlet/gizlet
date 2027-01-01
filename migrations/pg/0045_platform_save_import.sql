-- Add declarative ROMset filename stem preservation and battery-save import policies to `platforms`.
-- Served by `GET /api/v1/platforms` and shared with the `gizlet-rom` Rust crate (`spec/platforms.json`).

ALTER TABLE platforms
  ADD COLUMN IF NOT EXISTS preserves_rom_stem boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS save_import jsonb;

UPDATE platforms
   SET preserves_rom_stem = true,
       updated_at = now()
 WHERE id IN ('fbneo', 'neogeo', 'mame', 'naomi', 'atomiswave');

-- GB / GBC / GBA: raw SRAM (.srm / .sav) + optional real-time clock (.rtc).
UPDATE platforms
   SET save_import = '{"extensions":[".srm",".sav"],"companion_extensions":[".rtc"],"target_ext":".srm","max_bytes":16777216}'::jsonb,
       updated_at = now()
 WHERE id IN ('gb', 'gba');

-- Other runtime-rag cartridge/handheld cores and runtime-nds (melonDS raw .sav compatible; DraStic .dsv excluded).
UPDATE platforms
   SET save_import = '{"extensions":[".srm",".sav"],"companion_extensions":[],"target_ext":".srm","max_bytes":16777216}'::jsonb,
       updated_at = now()
 WHERE id IN (
   'nes', 'snes', 'pce', 'wswan', 'md', 'sms', 'gg', 'segacd', 'sega32x',
   'atari2600', 'ngp', 'lynx', 'vb', 'gw', 'msx', 'pico8', 'nds'
 );

-- PSX, N64 (standalone .eep/.fla/.sra/.sav are NOT 296 KiB libretro .srm), and FBNeo/NeoGeo/MAME: .srm only.
UPDATE platforms
   SET save_import = '{"extensions":[".srm"],"companion_extensions":[],"target_ext":".srm","max_bytes":16777216}'::jsonb,
       updated_at = now()
 WHERE id IN ('psx', 'n64', 'fbneo', 'neogeo', 'mame');
