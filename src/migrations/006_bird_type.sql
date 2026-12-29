ALTER TABLE purchase_orders
  ADD COLUMN IF NOT EXISTS bird_type VARCHAR(30) NOT NULL DEFAULT 'broiler';

ALTER TABLE sales
  ADD COLUMN IF NOT EXISTS bird_type VARCHAR(30) NOT NULL DEFAULT 'broiler';

UPDATE purchase_orders
SET bird_type = 'broiler'
WHERE bird_type IS NULL OR bird_type = '';

UPDATE sales
SET bird_type = 'broiler'
WHERE bird_type IS NULL OR bird_type = '';
