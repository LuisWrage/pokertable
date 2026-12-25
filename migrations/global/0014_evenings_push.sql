-- Planned poker evenings and push notifications (decision luis 25.12.2026), additive. `visitor` is 'a:<account>' or
-- 'g:<random id of the browser>' everywhere.
CREATE TABLE evenings (
  id TEXT PRIMARY KEY,
  -- Code of the private table that is already open.
  code TEXT NOT NULL,
  host TEXT NOT NULL,
  start_ms INTEGER NOT NULL,
  seats INTEGER NOT NULL,
  sb INTEGER NOT NULL,
  bb INTEGER NOT NULL,
  stack INTEGER NOT NULL,
  cancelled INTEGER NOT NULL DEFAULT 0,
  -- The reminder for this start went out.
  reminded INTEGER NOT NULL DEFAULT 0,
  created_ms INTEGER NOT NULL
) STRICT;
CREATE INDEX evenings_start ON evenings(start_ms);
CREATE INDEX evenings_host ON evenings(host);

CREATE TABLE evening_guests (
  evening_id TEXT NOT NULL REFERENCES evenings ON DELETE CASCADE,
  visitor TEXT NOT NULL,
  name TEXT NOT NULL,
  coming INTEGER NOT NULL CHECK(coming IN (0, 1)),
  at_ms INTEGER NOT NULL,
  PRIMARY KEY(evening_id, visitor)
) STRICT, WITHOUT ROWID;
CREATE INDEX evening_guests_visitor ON evening_guests(visitor);

-- One row per browser that allowed notifications, with what it wants to hear about.
CREATE TABLE push_subscriptions (
  endpoint TEXT PRIMARY KEY,
  visitor TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  invites INTEGER NOT NULL,
  evenings INTEGER NOT NULL,
  hands INTEGER NOT NULL,
  at_ms INTEGER NOT NULL
) STRICT, WITHOUT ROWID;
CREATE INDEX push_subscriptions_visitor ON push_subscriptions(visitor);

-- The key the push services know this site by. Made by the server when it is first needed.
CREATE TABLE push_key (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  public TEXT NOT NULL,
  private TEXT NOT NULL
) STRICT;

-- When the one who shared a hand last heard about an answer to it.
ALTER TABLE shared_hands ADD COLUMN told_ms INTEGER NOT NULL DEFAULT 0;
