-- Composite index to speed up per-event registrations-over-time analytics queries.
CREATE INDEX IF NOT EXISTS idx_registrations_event_created
  ON registrations (event_id, created_at);
