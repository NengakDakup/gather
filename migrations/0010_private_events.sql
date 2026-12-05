-- Private events and guest-list admission.
-- Private events stay hidden from public listings, search, and direct public
-- registration, and are accessible only via a high-entropy invite link + email check.

ALTER TABLE events
  ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0
  CHECK (is_private IN (0, 1));

ALTER TABLE events
  ADD COLUMN invite_code TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_events_invite_code
  ON events (invite_code)
  WHERE invite_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_events_public_visibility
  ON events (status, is_private, date);

CREATE TABLE IF NOT EXISTS event_guests (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id   INTEGER NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  email      TEXT NOT NULL COLLATE NOCASE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (event_id, email)
);

CREATE INDEX IF NOT EXISTS idx_event_guests_event
  ON event_guests (event_id);
