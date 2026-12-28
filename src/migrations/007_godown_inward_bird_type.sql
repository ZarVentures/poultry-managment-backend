ALTER TABLE godown_inward_entries
  ADD COLUMN IF NOT EXISTS bird_type VARCHAR(30) NOT NULL DEFAULT 'broiler';

UPDATE godown_inward_entries
SET bird_type = 'broiler'
WHERE bird_type IS NULL OR bird_type = '';
