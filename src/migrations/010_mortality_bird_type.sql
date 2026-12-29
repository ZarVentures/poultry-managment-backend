ALTER TABLE mortalities
  ADD COLUMN IF NOT EXISTS bird_type VARCHAR(30) NOT NULL DEFAULT 'broiler';

ALTER TABLE godown_mortality
  ADD COLUMN IF NOT EXISTS bird_type VARCHAR(30) NOT NULL DEFAULT 'broiler';

UPDATE mortalities m
SET bird_type = po.bird_type
FROM purchase_orders po
WHERE m.purchase_order_id = po.id
  AND po.bird_type IS NOT NULL
  AND TRIM(po.bird_type) <> '';

UPDATE mortalities m
SET bird_type = po.bird_type
FROM purchase_orders po
WHERE LOWER(TRIM(m.purchase_invoice_no)) = LOWER(TRIM(po.order_number))
  AND po.bird_type IS NOT NULL
  AND TRIM(po.bird_type) <> ''
  AND po.bird_type <> 'broiler'
  AND (m.bird_type IS NULL OR m.bird_type = '' OR m.bird_type = 'broiler');

UPDATE godown_mortality gm
SET bird_type = m.bird_type
FROM mortalities m
WHERE m.godown_mortality_id = gm.id
  AND m.bird_type IS NOT NULL
  AND TRIM(m.bird_type) <> '';
