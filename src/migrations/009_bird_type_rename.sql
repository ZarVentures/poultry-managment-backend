-- Map retired chicken-type slugs onto the current list.
UPDATE purchase_orders SET bird_type = 'desi' WHERE LOWER(TRIM(bird_type)) IN ('country', 'country chicken', 'country chicken (desi)');
UPDATE sales SET bird_type = 'desi' WHERE LOWER(TRIM(bird_type)) IN ('country', 'country chicken', 'country chicken (desi)');
UPDATE godown_inward_entries SET bird_type = 'desi' WHERE LOWER(TRIM(bird_type)) IN ('country', 'country chicken', 'country chicken (desi)');
UPDATE godown_sales SET bird_type = 'desi' WHERE LOWER(TRIM(bird_type)) IN ('country', 'country chicken', 'country chicken (desi)');

UPDATE purchase_orders SET bird_type = 'cockrail' WHERE LOWER(TRIM(bird_type)) IN ('cockerel');
UPDATE sales SET bird_type = 'cockrail' WHERE LOWER(TRIM(bird_type)) IN ('cockerel');
UPDATE godown_inward_entries SET bird_type = 'cockrail' WHERE LOWER(TRIM(bird_type)) IN ('cockerel');
UPDATE godown_sales SET bird_type = 'cockrail' WHERE LOWER(TRIM(bird_type)) IN ('cockerel');
