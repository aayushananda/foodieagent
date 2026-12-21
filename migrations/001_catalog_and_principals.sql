CREATE TABLE restaurants (
  id text PRIMARY KEY,
  name text NOT NULL,
  city text NOT NULL,
  rating double precision NOT NULL CHECK (rating BETWEEN 0 AND 5),
  distance_m integer NOT NULL CHECK (distance_m >= 0),
  always_open boolean NOT NULL,
  opens_at time,
  closes_at time,
  CHECK ((always_open AND opens_at IS NULL AND closes_at IS NULL) OR
         (NOT always_open AND opens_at IS NOT NULL AND closes_at IS NOT NULL AND opens_at <> closes_at))
);

CREATE TABLE dishes (
  id text PRIMARY KEY,
  restaurant_id text NOT NULL REFERENCES restaurants(id),
  name text NOT NULL,
  cuisine text NOT NULL,
  price_paise integer NOT NULL CHECK (price_paise >= 0),
  prep_minutes integer NOT NULL CHECK (prep_minutes >= 0),
  available boolean NOT NULL,
  diet text CHECK (diet IN ('veg', 'egg', 'nonveg')),
  jain boolean,
  contains text[] NOT NULL,
  free_from text[] NOT NULL
);

CREATE TABLE principals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_digest bytea NOT NULL UNIQUE CHECK (octet_length(token_digest) = 32),
  diet text NOT NULL CHECK (diet IN ('veg', 'jain', 'eggetarian', 'nonveg')),
  allergens text[] NOT NULL,
  city text NOT NULL,
  budget_paise integer NOT NULL CHECK (budget_paise >= 0),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
