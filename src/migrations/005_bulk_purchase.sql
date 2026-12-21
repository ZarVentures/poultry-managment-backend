ALTER TABLE purchase_orders
  ADD COLUMN IF NOT EXISTS purchase_mode VARCHAR(20) NOT NULL DEFAULT 'cage';

ALTER TABLE purchase_orders
  ADD COLUMN IF NOT EXISTS total_birds INTEGER;

ALTER TABLE purchase_orders
  ADD COLUMN IF NOT EXISTS remaining_weight NUMERIC(10, 2);

ALTER TABLE purchase_orders
  ADD COLUMN IF NOT EXISTS remaining_birds INTEGER;

UPDATE purchase_orders
SET purchase_mode = 'cage'
WHERE purchase_mode IS NULL OR purchase_mode = '';
