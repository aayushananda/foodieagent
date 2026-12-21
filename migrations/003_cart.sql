-- A principal always has one current cart, even before the first edit.
ALTER TABLE principals
  ADD COLUMN cart_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  ADD COLUMN cart_revision integer NOT NULL DEFAULT 0 CHECK (cart_revision >= 0);

CREATE TABLE cart_lines (
  line_id uuid PRIMARY KEY,
  owner uuid NOT NULL REFERENCES principals(id),
  dish_id text NOT NULL REFERENCES dishes(id),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 99),
  UNIQUE (owner, dish_id)
);
CREATE TABLE cart_edits (
  owner uuid NOT NULL REFERENCES principals(id),
  cart_id uuid NOT NULL,
  revision integer NOT NULL,
  operation_id text,
  request jsonb NOT NULL,
  result jsonb NOT NULL,
  committed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (cart_id, revision),
  UNIQUE (owner, operation_id)
);
