-- Schritt 2F. Additive. The rake of a hand (0 while rake is disabled), so per-hand chip conservation can be
-- checked in the ledger itself: sum(committed - returned) = sum(awards) + rake.
ALTER TABLE hands ADD COLUMN rake INTEGER NOT NULL DEFAULT 0 CHECK(rake >= 0);
CREATE VIEW hand_conservation AS
 SELECT h.event_id, h.instance_id, h.seq, h.rake,
  (SELECT coalesce(sum(r.committed - r.returned), 0) FROM results r WHERE r.event_id = h.event_id) AS in_pot,
  (SELECT coalesce(sum(a.chips), 0) FROM awards a WHERE a.event_id = h.event_id) AS paid,
  (SELECT coalesce(sum(r.end_chips - r.start_chips), 0) FROM results r WHERE r.event_id = h.event_id) AS net
 FROM hands h;
