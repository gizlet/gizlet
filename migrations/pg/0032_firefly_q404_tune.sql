-- Tune Q404 (missing license) from 5 -> 10 so packages lacking license metadata separate
-- cleanly from complete A+ packages (95 -> 90 / A) upon zero-AI recomputation.
UPDATE firefly_rule_config
   SET deduction = 10,
       updated_at = now()
 WHERE rule = 'Q404' AND deduction = 5;

UPDATE firefly_scoring_config
   SET version = version + 1,
       updated_by = 'migration:0032',
       updated_at = now()
 WHERE id = 1
   AND EXISTS (SELECT 1 FROM firefly_rule_config WHERE rule = 'Q404' AND deduction = 10);
