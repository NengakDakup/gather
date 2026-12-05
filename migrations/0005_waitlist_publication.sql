-- Pause promotions while a published event is hidden; fill available seats on republish.
DROP TRIGGER promote_after_seat_release;
DROP TRIGGER promote_after_capacity_increase;

CREATE TRIGGER promote_after_seat_release AFTER DELETE ON registrations
WHEN EXISTS (SELECT 1 FROM events WHERE id = OLD.event_id AND status = 'published'
             AND date >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
BEGIN
  INSERT INTO registrations (event_id, name, email)
  SELECT event_id, name, email FROM event_waitlist
   WHERE event_id = OLD.event_id AND registration_id IS NULL
   ORDER BY id LIMIT 1;
END;

CREATE TRIGGER promote_after_capacity_increase AFTER UPDATE OF capacity, date, status ON events
WHEN NEW.status = 'published' AND NEW.date >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
 AND (NEW.capacity > OLD.capacity OR NEW.date <> OLD.date OR OLD.status = 'draft')
BEGIN
  INSERT INTO registrations (event_id, name, email)
  SELECT event_id, name, email FROM event_waitlist
   WHERE event_id = NEW.id AND registration_id IS NULL
   ORDER BY id LIMIT (NEW.capacity - (SELECT COUNT(*) FROM registrations WHERE event_id = NEW.id));
END;
