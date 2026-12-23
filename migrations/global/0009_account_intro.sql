-- How far an account is with learning the game (src/croupier/intro.ts), additive. A missing row means: not begun.
-- Both values only ever grow; worker/accounts.ts takes the higher one when a device reports.
CREATE TABLE account_intro (
  account_id TEXT PRIMARY KEY REFERENCES accounts,
  hands INTEGER NOT NULL CHECK(hands >= 0),
  understood INTEGER NOT NULL CHECK(understood IN (0,1)),
  updated_ms INTEGER NOT NULL
) STRICT;
