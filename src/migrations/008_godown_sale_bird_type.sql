ALTER TABLE godown_sales
  ADD COLUMN IF NOT EXISTS bird_type VARCHAR(30) NOT NULL DEFAULT 'broiler';

UPDATE godown_sales
SET bird_type = 'broiler'
WHERE bird_type IS NULL OR bird_type = '';
