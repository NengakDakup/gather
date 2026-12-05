-- Draft/published event status and database-level guard against draft registrations.
-- Applied with: wrangler d1 migrations apply gather (tracked, runs once).

ALTER TABLE events
  ADD COLUMN status TEXT NOT NULL DEFAULT 'published'
  CHECK (status IN ('draft', 'published'));

CREATE INDEX IF NOT EXISTS idx_events_status_date ON events (status, date);

-- Draft events can never accept registrations, even if a future code path forgets to check.
CREATE TRIGGER IF NOT EXISTS prevent_draft_registration
BEFORE INSERT ON registrations
WHEN (SELECT status FROM events WHERE id = NEW.event_id) != 'published'
BEGIN
  SELECT RAISE(ABORT, 'event_draft');
END;
