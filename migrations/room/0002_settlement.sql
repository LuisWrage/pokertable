-- Room-local SQLite only. The durable settlement of a finished hand. Written in the SAME transaction as its
-- settlement_outbox row, so a crash can never leave one without the other. Never pruned: it also carries the
-- per-instance sequence counter and the end stacks needed to restore the table after a restart.
CREATE TABLE room_settlements (
  instance_id TEXT NOT NULL,
  hand_id TEXT NOT NULL,
  seq INTEGER NOT NULL CHECK(seq > 0),
  event_id TEXT NOT NULL UNIQUE,
  digest TEXT NOT NULL CHECK(length(digest) = 64),
  settled_ms INTEGER NOT NULL,
  stacks TEXT NOT NULL CHECK(json_valid(stacks)),
  PRIMARY KEY(instance_id, hand_id),
  UNIQUE(instance_id, seq)
) STRICT;
-- Delivery of an instance stops here until an operator resolves it (digest conflict or unrecoverable gap).
CREATE TABLE outbox_halts (
  instance_id TEXT PRIMARY KEY NOT NULL,
  event_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK(reason IN ('review','gap')),
  detail TEXT,
  at_ms INTEGER NOT NULL
) STRICT;
