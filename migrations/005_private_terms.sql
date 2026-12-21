-- No backfill from today's profile. Earlier developer quotes lacked a delivery snapshot.
ALTER TABLE quotes ADD COLUMN profile_snapshot jsonb;
ALTER TABLE quotes ADD CONSTRAINT quote_private_terms CHECK
  (profile_snapshot IS NOT NULL AND jsonb_typeof(profile_snapshot) = 'object') NOT VALID;
