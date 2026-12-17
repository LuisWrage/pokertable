/**
 * Room migrations embedded for the Worker bundle (no filesystem at runtime). Generated from migrations/room/*.sql;
 * tests/persistenceOutbox.test.ts fails if this copy and the files ever differ. Never edit an applied entry, add a
 * new file and entry instead.
 */
export interface Migration { name: string; sql: string }

export const ROOM_MIGRATIONS: readonly Migration[] = [
  { name: "0001_outbox.sql", sql: "-- Room-local SQLite only. Enqueue in the same commit as the durable settlement.\nCREATE TABLE settlement_outbox (\n  event_id TEXT PRIMARY KEY NOT NULL,\n  instance_id TEXT NOT NULL,\n  hand_id TEXT NOT NULL,\n  seq INTEGER NOT NULL CHECK(seq > 0),\n  schema_version INTEGER NOT NULL CHECK(schema_version > 0),\n  payload TEXT NOT NULL CHECK(json_valid(payload)),\n  created_ms INTEGER NOT NULL,\n  attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts >= 0),\n  retry_ms INTEGER NOT NULL,\n  delivered_ms INTEGER,\n  UNIQUE(instance_id, hand_id),\n  UNIQUE(instance_id, seq)\n) STRICT;\nCREATE INDEX outbox_due ON settlement_outbox(retry_ms, seq) WHERE delivered_ms IS NULL;\n" },
  { name: "0002_settlement.sql", sql: "-- Room-local SQLite only. The durable settlement of a finished hand. Written in the SAME transaction as its\n-- settlement_outbox row, so a crash can never leave one without the other. Never pruned: it also carries the\n-- per-instance sequence counter and the end stacks needed to restore the table after a restart.\nCREATE TABLE room_settlements (\n  instance_id TEXT NOT NULL,\n  hand_id TEXT NOT NULL,\n  seq INTEGER NOT NULL CHECK(seq > 0),\n  event_id TEXT NOT NULL UNIQUE,\n  digest TEXT NOT NULL CHECK(length(digest) = 64),\n  settled_ms INTEGER NOT NULL,\n  stacks TEXT NOT NULL CHECK(json_valid(stacks)),\n  PRIMARY KEY(instance_id, hand_id),\n  UNIQUE(instance_id, seq)\n) STRICT;\n-- Delivery of an instance stops here until an operator resolves it (digest conflict or unrecoverable gap).\nCREATE TABLE outbox_halts (\n  instance_id TEXT PRIMARY KEY NOT NULL,\n  event_id TEXT NOT NULL,\n  reason TEXT NOT NULL CHECK(reason IN ('review','gap')),\n  detail TEXT,\n  at_ms INTEGER NOT NULL\n) STRICT;\n" },
  { name: "0003_rake.sql", sql: "ALTER TABLE room_settlements ADD COLUMN rake INTEGER NOT NULL DEFAULT 0 CHECK(rake >= 0);\n" },
];
