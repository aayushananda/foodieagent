CREATE TABLE quotes (
  confirmation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner uuid NOT NULL REFERENCES principals(id),
  cart_id uuid NOT NULL,
  revision integer NOT NULL,
  terms jsonb NOT NULL,
  constraints_json jsonb NOT NULL,
  expires_at timestamptz NOT NULL,
  challenge_id uuid UNIQUE,
  UNIQUE (owner, confirmation_id, cart_id, revision)
);
CREATE TABLE orders (
  order_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner uuid NOT NULL REFERENCES principals(id),
  confirmation_id uuid NOT NULL UNIQUE,
  cart_id uuid NOT NULL,
  revision integer NOT NULL,
  terms jsonb NOT NULL,
  placed_at timestamptz NOT NULL,
  cancelled_at timestamptz,
  FOREIGN KEY (owner, confirmation_id, cart_id, revision)
    REFERENCES quotes(owner, confirmation_id, cart_id, revision),
  UNIQUE (cart_id, revision),
  CHECK (cancelled_at IS NULL OR cancelled_at >= placed_at)
);
CREATE INDEX orders_owner ON orders(owner, placed_at);
