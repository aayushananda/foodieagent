CREATE TABLE principals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text UNIQUE,
  password_salt bytea,
  password_hash bytea,
  CHECK ((email IS NULL AND password_salt IS NULL AND password_hash IS NULL)
      OR (email IS NOT NULL AND password_salt IS NOT NULL AND password_hash IS NOT NULL)),
  diet text NOT NULL CHECK (diet IN ('veg','jain','eggetarian','nonveg')),
  allergens text[] NOT NULL,
  city text NOT NULL,
  address text,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  budget_paise integer NOT NULL CHECK (budget_paise >= 0),
  profile_revision integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE sessions (
  token_digest bytea PRIMARY KEY CHECK (octet_length(token_digest) = 32),
  principal_id uuid NOT NULL REFERENCES principals(id),
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '24 hours'
);
CREATE INDEX sessions_owner ON sessions(principal_id);
