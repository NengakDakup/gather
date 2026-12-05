-- Confirmed seats stay in registrations, including all pre-migration bookings.
CREATE TABLE event_waitlist (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id        INTEGER NOT NULL REFERENCES events (id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  email           TEXT NOT NULL,
  receipt_hash    TEXT NOT NULL UNIQUE,
  registration_id INTEGER UNIQUE REFERENCES registrations (id) ON DELETE CASCADE,
  created_at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (event_id, email)
);

CREATE INDEX waitlist_fifo ON event_waitlist (event_id, id)
  WHERE registration_id IS NULL;

-- Retain the private receipt so the guest can see their promotion on return.
CREATE TRIGGER confirm_waitlist_entry AFTER INSERT ON registrations
BEGIN
  UPDATE event_waitlist SET registration_id = NEW.id
   WHERE event_id = NEW.event_id AND email = NEW.email AND registration_id IS NULL;
END;

CREATE TRIGGER promote_after_seat_release AFTER DELETE ON registrations
WHEN EXISTS (SELECT 1 FROM events WHERE id = OLD.event_id
             AND date >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
BEGIN
  INSERT INTO registrations (event_id, name, email)
  SELECT event_id, name, email FROM event_waitlist
   WHERE event_id = OLD.event_id AND registration_id IS NULL
   ORDER BY id LIMIT 1;
END;

CREATE TRIGGER promote_after_capacity_increase AFTER UPDATE OF capacity, date ON events
WHEN NEW.date >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 AND (NEW.capacity > OLD.capacity OR NEW.date <> OLD.date)
BEGIN
  INSERT INTO registrations (event_id, name, email)
  SELECT event_id, name, email FROM event_waitlist
   WHERE event_id = NEW.id AND registration_id IS NULL
   ORDER BY id LIMIT (NEW.capacity - (SELECT COUNT(*) FROM registrations WHERE event_id = NEW.id));
END;
