-- Shared SQLite / D1. All timestamps UTC epoch ms. No account-wide playable balance.
CREATE TABLE players (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('human','ai')),
  guest_id TEXT UNIQUE, display_name TEXT NOT NULL, name_key TEXT NOT NULL,
  created_ms INTEGER NOT NULL, archived_ms INTEGER,
  CHECK(kind='human' OR guest_id IS NULL),
  UNIQUE(id,kind)
) STRICT;
CREATE UNIQUE INDEX live_names ON players(name_key) WHERE archived_ms IS NULL;
CREATE TABLE reserved_names (
  name_key TEXT PRIMARY KEY, previous_id TEXT NOT NULL REFERENCES players,
  reserved_ms INTEGER NOT NULL, until_ms INTEGER,
  CHECK(until_ms IS NULL OR until_ms-reserved_ms >= 7776000000)
) STRICT;
CREATE TABLE accounts (
  player_id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'human' CHECK(kind='human'),
  linked_ms INTEGER NOT NULL, FOREIGN KEY(player_id,kind) REFERENCES players(id,kind)
) STRICT;
CREATE TABLE identities (
  provider TEXT NOT NULL CHECK(provider IN ('apple','google','email')),
  subject_key TEXT NOT NULL, account_id TEXT NOT NULL REFERENCES accounts, verified_ms INTEGER NOT NULL,
  PRIMARY KEY(provider,subject_key)
) STRICT;
CREATE INDEX account_identities ON identities(account_id);
CREATE TABLE link_history (
  request_id TEXT PRIMARY KEY, guest_player TEXT NOT NULL REFERENCES players,
  account_id TEXT REFERENCES accounts, decision TEXT NOT NULL CHECK(decision IN ('linked','conflict','rejected')),
  at_ms INTEGER NOT NULL
) STRICT;
CREATE TABLE sessions (
  token_hash BLOB PRIMARY KEY CHECK(length(token_hash)=32), player_id TEXT NOT NULL REFERENCES players,
  issued_ms INTEGER NOT NULL, expires_ms INTEGER NOT NULL, revoked_ms INTEGER, CHECK(expires_ms>issued_ms)
) STRICT;
CREATE INDEX sessions_player ON sessions(player_id,expires_ms);
CREATE TABLE ai_profiles (
  player_id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'ai' CHECK(kind='ai'),
  archetype TEXT NOT NULL CHECK(archetype IN ('nit','tag','lag','casual')),
  bucket INTEGER NOT NULL CHECK(bucket BETWEEN 1 AND 4),
  inventory_tier INTEGER NOT NULL CHECK(inventory_tier BETWEEN 0 AND 3),
  state TEXT NOT NULL CHECK(state IN ('idle','live','simulating','retired')),
  expires_ms INTEGER NOT NULL, hand_limit INTEGER NOT NULL CHECK(hand_limit>0),
  hands_done INTEGER NOT NULL DEFAULT 0 CHECK(hands_done>=0), simulated_until_ms INTEGER,
  session_limit INTEGER CHECK(session_limit BETWEEN 18 AND 65), next_active_ms INTEGER,
  FOREIGN KEY(player_id,kind) REFERENCES players(id,kind)
) STRICT;
CREATE INDEX available_profiles ON ai_profiles(state,next_active_ms);
CREATE TABLE pools (
  id TEXT PRIMARY KEY CHECK(id IN ('private','ranked','practice','simulation'))
) STRICT;
INSERT INTO pools VALUES ('private'),('ranked'),('practice'),('simulation');
CREATE TABLE table_instances (
  id TEXT PRIMARY KEY, room_code TEXT NOT NULL, pool TEXT NOT NULL REFERENCES pools,
  tier TEXT, capacity INTEGER NOT NULL CHECK(capacity BETWEEN 2 AND 9),
  opened_ms INTEGER NOT NULL, closed_ms INTEGER, CHECK(pool='private' OR capacity=6),
  UNIQUE(id,pool)
) STRICT;
CREATE UNIQUE INDEX live_room ON table_instances(room_code) WHERE closed_ms IS NULL;
CREATE INDEX table_pool ON table_instances(pool,tier,closed_ms);
CREATE TABLE visits (
  id TEXT PRIMARY KEY, instance_id TEXT NOT NULL REFERENCES table_instances,
  player_id TEXT NOT NULL REFERENCES players, seat INTEGER NOT NULL CHECK(seat BETWEEN 0 AND 8),
  status TEXT NOT NULL CHECK(status IN ('reserved','playing','closed')),
  joined_ms INTEGER NOT NULL, reserved_until_ms INTEGER, exited_ms INTEGER,
  start_chips INTEGER NOT NULL CHECK(start_chips>=0), entry_bb INTEGER NOT NULL CHECK(entry_bb>0),
  end_chips INTEGER CHECK(end_chips>=0), return_until_ms INTEGER, restored_by TEXT UNIQUE REFERENCES visits,
  CHECK((status='closed')=(exited_ms IS NOT NULL)), CHECK(exited_ms IS NULL OR exited_ms>=joined_ms),
  CHECK(status<>'reserved' OR reserved_until_ms IS NOT NULL),
  UNIQUE(id,instance_id,player_id)
) STRICT;
CREATE UNIQUE INDEX one_occupant ON visits(instance_id,seat) WHERE exited_ms IS NULL;
CREATE UNIQUE INDEX one_seat ON visits(instance_id,player_id) WHERE exited_ms IS NULL;
CREATE INDEX visit_history ON visits(player_id,instance_id,exited_ms);
CREATE TRIGGER check_visit BEFORE INSERT ON visits BEGIN
  SELECT RAISE(ABORT,'invalid seat or pool') WHERE NOT EXISTS (
    SELECT 1 FROM table_instances t JOIN players p ON p.id=NEW.player_id
    WHERE t.id=NEW.instance_id AND NEW.seat<t.capacity AND t.closed_ms IS NULL
    AND (t.pool<>'ranked' OR p.kind='human') AND (t.pool<>'simulation' OR p.kind='ai'));
END;
CREATE TRIGGER immutable_visit BEFORE UPDATE OF instance_id,seat,player_id ON visits BEGIN
  SELECT RAISE(ABORT,'close visit before reseating');
END;
CREATE TABLE refills (
  request_id TEXT PRIMARY KEY, visit_id TEXT NOT NULL REFERENCES visits,
  reason TEXT NOT NULL CHECK(reason IN ('bust','manual','auto')), requested_ms INTEGER NOT NULL,
  allowed_ms INTEGER NOT NULL, applied_ms INTEGER, chips INTEGER NOT NULL CHECK(chips>0),
  CHECK(allowed_ms>=requested_ms AND (applied_ms IS NULL OR applied_ms>=allowed_ms))
) STRICT;
CREATE INDEX refill_window ON refills(visit_id,reason,applied_ms);
-- The immutable hand row is also the inbox receipt. Insert and project in one transaction.
CREATE TABLE hands (
  event_id TEXT PRIMARY KEY, instance_id TEXT NOT NULL, hand_id TEXT NOT NULL,
  pool TEXT NOT NULL, seq INTEGER NOT NULL CHECK(seq>0), bb INTEGER NOT NULL CHECK(bb>0),
  started_ms INTEGER NOT NULL, settled_ms INTEGER NOT NULL CHECK(settled_ms>=started_ms),
  digest TEXT NOT NULL, UNIQUE(instance_id,hand_id), UNIQUE(instance_id,seq),
  UNIQUE(event_id,instance_id), UNIQUE(event_id,pool),
  FOREIGN KEY(instance_id,pool) REFERENCES table_instances(id,pool)
) STRICT;
CREATE INDEX pool_hands ON hands(pool,started_ms);
CREATE TABLE results (
  event_id TEXT NOT NULL, instance_id TEXT NOT NULL, player_id TEXT NOT NULL, visit_id TEXT NOT NULL,
  start_chips INTEGER NOT NULL CHECK(start_chips>=0), committed INTEGER NOT NULL CHECK(committed BETWEEN 0 AND start_chips),
  returned INTEGER NOT NULL CHECK(returned BETWEEN 0 AND committed), end_chips INTEGER NOT NULL CHECK(end_chips>=0),
  showdown INTEGER NOT NULL CHECK(showdown IN (0,1)),
  PRIMARY KEY(event_id,player_id),
  FOREIGN KEY(event_id,instance_id) REFERENCES hands(event_id,instance_id),
  FOREIGN KEY(visit_id,instance_id,player_id) REFERENCES visits(id,instance_id,player_id)
) STRICT;
CREATE INDEX result_visits ON results(visit_id);
CREATE INDEX result_player ON results(player_id,event_id);
CREATE TABLE awards (
  event_id TEXT NOT NULL, pot_no INTEGER NOT NULL CHECK(pot_no>=0), player_id TEXT NOT NULL,
  chips INTEGER NOT NULL CHECK(chips>0), PRIMARY KEY(event_id,pot_no,player_id),
  FOREIGN KEY(event_id,player_id) REFERENCES results(event_id,player_id)
) STRICT;
CREATE VIEW hand_stats AS
 SELECT r.event_id,r.player_id,r.visit_id,h.pool,h.started_ms,r.showdown,
 r.end_chips-r.start_chips AS net_chips,
 CAST(round((r.end_chips-r.start_chips)*1000000.0/h.bb) AS INTEGER) AS net_microbb,
 EXISTS(SELECT 1 FROM awards a WHERE a.event_id=r.event_id AND a.player_id=r.player_id) AS won
 FROM results r JOIN hands h USING(event_id);
CREATE VIEW visit_stats AS
 SELECT visit_id, player_id, pool, count(*) AS hands, sum(net_chips) AS net_chips,
 sum(net_microbb) AS net_microbb, sum(showdown) AS showdowns, sum(showdown*won) AS showdown_wins
 FROM hand_stats GROUP BY visit_id,player_id,pool;
CREATE VIEW lifetime_stats AS
 SELECT s.player_id,s.pool,sum(s.hands) AS hands,sum(s.net_chips) AS net_chips,
 sum(s.net_microbb) AS net_microbb,sum(s.showdowns) AS showdowns,sum(s.showdown_wins) AS showdown_wins,
 count(v.exited_ms) AS sessions,sum(v.exited_ms IS NOT NULL AND s.net_chips>0) AS profitable
 FROM visit_stats s JOIN visits v ON s.visit_id=v.id GROUP BY s.player_id,s.pool;
