-- Hands somebody shared by link (decision luis 25.12.2026), additive. `replay` is a HandReplay (shared/replay/handReplay.ts):
-- what lay open at the table and, if they wanted it, the cards of the one who shared it.
CREATE TABLE shared_hands (
  id TEXT PRIMARY KEY,
  -- NULL: a guest. Then `key_hash` lets them delete it, and it goes by itself at `expires_ms`.
  account_id TEXT REFERENCES accounts,
  key_hash TEXT,
  replay TEXT NOT NULL CHECK(json_valid(replay)),
  pot_bb REAL NOT NULL,
  shared_ms INTEGER NOT NULL,
  expires_ms INTEGER,
  CHECK((account_id IS NULL) = (key_hash IS NOT NULL)),
  CHECK((account_id IS NULL) = (expires_ms IS NOT NULL))
) STRICT;
CREATE INDEX shared_hands_account ON shared_hands(account_id, shared_ms);
CREATE INDEX shared_hands_expires ON shared_hands(expires_ms) WHERE expires_ms IS NOT NULL;

-- Friends of the one who shared it, by seat of the replay. Their name is looked up when the hand is watched and only while
-- both are friends; everybody else is "Spieler 2" in the replay itself.
CREATE TABLE shared_hand_friends (
  hand_id TEXT NOT NULL REFERENCES shared_hands ON DELETE CASCADE,
  seat INTEGER NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts,
  PRIMARY KEY(hand_id, seat)
) STRICT, WITHOUT ROWID;
CREATE INDEX shared_hand_friends_account ON shared_hand_friends(account_id);

-- One sticker per visitor: 'a:<account>' or 'g:<random id of the browser>'.
CREATE TABLE shared_hand_stickers (
  hand_id TEXT NOT NULL REFERENCES shared_hands ON DELETE CASCADE,
  visitor TEXT NOT NULL,
  sticker TEXT NOT NULL,
  put_ms INTEGER NOT NULL,
  PRIMARY KEY(hand_id, visitor)
) STRICT, WITHOUT ROWID;
CREATE INDEX shared_hand_stickers_visitor ON shared_hand_stickers(visitor);
