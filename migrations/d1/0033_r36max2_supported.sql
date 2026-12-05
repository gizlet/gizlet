-- Gizlet OS supports the R36MAX2 (src/devices.ts), whose catalog entry was wiki:R36MAX_2 and is now
-- r36max2. Wants move to the new id, so the people who voted for it see it as supported on their
-- account page; a port state it had no longer applies, as a supported handheld is released.
UPDATE OR IGNORE wants SET handheld = 'r36max2' WHERE handheld = 'wiki:R36MAX_2';
DELETE FROM wants WHERE handheld = 'wiki:R36MAX_2';
DELETE FROM handheld_ports WHERE handheld IN ('wiki:R36MAX_2', 'r36max2');
