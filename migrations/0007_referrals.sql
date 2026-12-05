-- Attendee invitation links: track which registration referred a new attendee.
-- Applied with: wrangler d1 migrations apply gather (tracked, runs once).

ALTER TABLE registrations
  ADD COLUMN referred_by_registration_id INTEGER REFERENCES registrations (id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_registrations_referrer
  ON registrations (referred_by_registration_id);
