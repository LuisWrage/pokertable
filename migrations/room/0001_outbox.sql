-- Room-local SQLite only. Enqueue in the same commit as the durable settlement.
CREATE TABLE settlement_outbox (
  event_id TEXT PRIMARY KEY NOT NULL,
  instance_id TEXT NOT NULL,
  hand_id TEXT NOT NULL,
  seq INTEGER NOT NULL CHECK(seq > 0),
  schema_version INTEGER NOT NULL CHECK(schema_version > 0),
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  created_ms INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),
  retry_ms INTEGER NOT NULL,
  delivered_ms INTEGER,
  UNIQUE(instance_id, hand_id),
  UNIQUE(instance_id, seq)
) STRICT;
CREATE INDEX outbox_due ON settlement_outbox(retry_ms, seq) WHERE delivered_ms IS NULL;
