-- A dish whose allergens nobody filled in. An empty list only means that nothing is listed.
ALTER TABLE dishes ALTER COLUMN allergens DROP NOT NULL;
