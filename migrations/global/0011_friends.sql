-- Friends (decision luis 24.12.2026), additive. A row is what one account sees of somebody: two accounts that are
-- friends have one row each, a simulated player (party/social/persona.ts) has none of its own.
-- `other_key` is the account id of the other one, or 'sim:<name key>'. Simulated players answer by themselves: `answer`
-- is drawn when the request is sent and counts from `answer_ms` on (worker/friendBook.ts).
CREATE TABLE friends (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts,
  other_key TEXT NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('sent','received','friend','refused')),
  since_ms INTEGER NOT NULL,
  sim_name TEXT, sim_rp INTEGER,
  answer_ms INTEGER, answer INTEGER CHECK(answer IN (0,1)),
  CHECK((sim_name IS NOT NULL) = (other_key LIKE 'sim:%')),
  CHECK((answer_ms IS NULL) = (answer IS NULL)),
  UNIQUE(account_id, other_key)
) STRICT;
-- Whoever deletes an account takes it out of the lists of all others.
CREATE INDEX friends_other ON friends(other_key);
