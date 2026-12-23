-- Ranking Points and challenges belong to the account (decision luis 23.12.2026), additive.
-- One row per account and season; the rows of past seasons stay and hold the lifetime totals. `progress` is the JSON of
-- src/challenges/progress.ts (wins, challenge of the day and the week, last bookings), written only by the server.
-- `version` lets two tables of one account write at the same time: whoever read an older one reads and counts again.
CREATE TABLE account_seasons (
  account_id TEXT NOT NULL REFERENCES accounts, season TEXT NOT NULL,
  rp INTEGER NOT NULL CHECK(rp >= 0), progress TEXT NOT NULL CHECK(json_valid(progress)),
  version INTEGER NOT NULL CHECK(version > 0), updated_ms INTEGER NOT NULL,
  PRIMARY KEY(account_id, season)
) STRICT;
