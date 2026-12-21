ALTER TABLE sessions ADD COLUMN browser boolean NOT NULL DEFAULT false;
ALTER TABLE quotes ADD COLUMN genie boolean NOT NULL DEFAULT false;
CREATE TABLE conversations (
  owner uuid PRIMARY KEY REFERENCES principals(id),
  version integer NOT NULL DEFAULT 0,
  state jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE conversation_events (
  owner uuid NOT NULL REFERENCES conversations(owner),
  event_id uuid NOT NULL,
  version integer NOT NULL,
  PRIMARY KEY(owner, event_id),
  UNIQUE(owner, version)
);
CREATE TABLE genie_grants (
  digest bytea PRIMARY KEY,
  parent bytea NOT NULL REFERENCES sessions(token_digest) ON DELETE CASCADE,
  owner uuid NOT NULL REFERENCES conversations(owner),
  version integer NOT NULL,
  tool text NOT NULL,
  args jsonb NOT NULL,
  policy jsonb NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '30 seconds'
);
CREATE INDEX genie_grants_parent ON genie_grants(parent);
