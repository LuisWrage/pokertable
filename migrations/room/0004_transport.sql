-- Room-local SQLite only (Schritt 2F). Additive: existing rows keep their bytes, digests and order.
-- context: registration data the global ledger needs before it can store the hand (instance, players, visits).
--   Frozen with the settlement, never part of the event digest. NULL for rows settled before 2F.
-- last_error / last_attempt_ms: the most recent failed delivery, for operators. Never contains the payload.
ALTER TABLE settlement_outbox ADD COLUMN context TEXT CHECK(context IS NULL OR json_valid(context));
ALTER TABLE settlement_outbox ADD COLUMN last_error TEXT;
ALTER TABLE settlement_outbox ADD COLUMN last_attempt_ms INTEGER;
