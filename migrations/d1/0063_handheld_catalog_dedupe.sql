-- Consolidate six exact-duplicate wiki:* handheld catalog entries into their canonical IDs
-- (src/handheld-catalog.json). Existing wants and port progress records move to the canonical ID
-- without losing user votes, and conflicts keep the canonical row.

-- wiki:SJGAM_M18_/_R43_Pro_/_Xiaobawang_Q7 -> m18-r43-pro
UPDATE OR IGNORE wants SET handheld = 'm18-r43-pro' WHERE handheld = 'wiki:SJGAM_M18_/_R43_Pro_/_Xiaobawang_Q7';
DELETE FROM wants WHERE handheld = 'wiki:SJGAM_M18_/_R43_Pro_/_Xiaobawang_Q7';
UPDATE OR IGNORE handheld_ports SET handheld = 'm18-r43-pro' WHERE handheld = 'wiki:SJGAM_M18_/_R43_Pro_/_Xiaobawang_Q7';
DELETE FROM handheld_ports WHERE handheld = 'wiki:SJGAM_M18_/_R43_Pro_/_Xiaobawang_Q7';

-- wiki:GameForce_Chi -> gameforce
UPDATE OR IGNORE wants SET handheld = 'gameforce' WHERE handheld = 'wiki:GameForce_Chi';
DELETE FROM wants WHERE handheld = 'wiki:GameForce_Chi';
UPDATE OR IGNORE handheld_ports SET handheld = 'gameforce' WHERE handheld = 'wiki:GameForce_Chi';
DELETE FROM handheld_ports WHERE handheld = 'wiki:GameForce_Chi';

-- wiki:My_Mini_Game_Console -> game-console-my-mini
UPDATE OR IGNORE wants SET handheld = 'game-console-my-mini' WHERE handheld = 'wiki:My_Mini_Game_Console';
DELETE FROM wants WHERE handheld = 'wiki:My_Mini_Game_Console';
UPDATE OR IGNORE handheld_ports SET handheld = 'game-console-my-mini' WHERE handheld = 'wiki:My_Mini_Game_Console';
DELETE FROM handheld_ports WHERE handheld = 'wiki:My_Mini_Game_Console';

-- wiki:BOYHOM_M17 -> sjgam-m17
UPDATE OR IGNORE wants SET handheld = 'sjgam-m17' WHERE handheld = 'wiki:BOYHOM_M17';
DELETE FROM wants WHERE handheld = 'wiki:BOYHOM_M17';
UPDATE OR IGNORE handheld_ports SET handheld = 'sjgam-m17' WHERE handheld = 'wiki:BOYHOM_M17';
DELETE FROM handheld_ports WHERE handheld = 'wiki:BOYHOM_M17';

-- wiki:Miyoo_Flip_V2 -> miyoo-355-flip
UPDATE OR IGNORE wants SET handheld = 'miyoo-355-flip' WHERE handheld = 'wiki:Miyoo_Flip_V2';
DELETE FROM wants WHERE handheld = 'wiki:Miyoo_Flip_V2';
UPDATE OR IGNORE handheld_ports SET handheld = 'miyoo-355-flip' WHERE handheld = 'wiki:Miyoo_Flip_V2';
DELETE FROM handheld_ports WHERE handheld = 'wiki:Miyoo_Flip_V2';

-- wiki:Anbernic_RG_ARC -> rg-arc-s
UPDATE OR IGNORE wants SET handheld = 'rg-arc-s' WHERE handheld = 'wiki:Anbernic_RG_ARC';
DELETE FROM wants WHERE handheld = 'wiki:Anbernic_RG_ARC';
UPDATE OR IGNORE handheld_ports SET handheld = 'rg-arc-s' WHERE handheld = 'wiki:Anbernic_RG_ARC';
DELETE FROM handheld_ports WHERE handheld = 'wiki:Anbernic_RG_ARC';
