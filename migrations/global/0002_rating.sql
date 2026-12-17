CREATE TABLE seasons (
  id TEXT PRIMARY KEY, start_ms INTEGER NOT NULL UNIQUE, end_ms INTEGER NOT NULL UNIQUE,
  frozen_ms INTEGER, CHECK(end_ms-start_ms=2592000000)
) STRICT;
CREATE TRIGGER season_window BEFORE INSERT ON seasons BEGIN
 SELECT RAISE(ABORT,'season overlap') WHERE EXISTS(
   SELECT 1 FROM seasons WHERE NEW.start_ms<end_ms AND NEW.end_ms>start_ms);
END;
CREATE TRIGGER immutable_window BEFORE UPDATE OF start_ms,end_ms ON seasons BEGIN
 SELECT RAISE(ABORT,'immutable season boundaries');
END;
CREATE VIEW season_stats AS
 SELECT t.id AS season_id,h.player_id,h.pool,count(*) AS hands,sum(net_chips) AS net_chips,
 sum(net_microbb) AS net_microbb,sum(showdown) AS showdowns,sum(showdown*won) AS showdown_wins
 FROM hand_stats h JOIN seasons t ON h.started_ms>=t.start_ms AND h.started_ms<t.end_ms
 GROUP BY t.id,h.player_id,h.pool;
CREATE TABLE rating_blocks (
  id TEXT PRIMARY KEY, player_id TEXT NOT NULL REFERENCES players, season_id TEXT NOT NULL REFERENCES seasons,
  pool TEXT NOT NULL REFERENCES pools CHECK(pool<>'private'), formula TEXT NOT NULL,
  initial_milli INTEGER NOT NULL, k INTEGER NOT NULL CHECK(k>0),
  reason TEXT CHECK(reason IN ('full','exit','season','provisional')), posted_ms INTEGER,
  CHECK((reason IS NULL)=(posted_ms IS NULL)), UNIQUE(id,player_id,pool)
) STRICT;
CREATE UNIQUE INDEX one_open_block ON rating_blocks(player_id,pool) WHERE posted_ms IS NULL;
CREATE TABLE block_members (
  block_id TEXT NOT NULL, player_id TEXT NOT NULL, pool TEXT NOT NULL,
  event_id TEXT NOT NULL, ordinal INTEGER NOT NULL CHECK(ordinal BETWEEN 1 AND 10),
  opponents_milli INTEGER NOT NULL, self_milli INTEGER NOT NULL,
  PRIMARY KEY(event_id,player_id), UNIQUE(block_id,ordinal),
  FOREIGN KEY(block_id,player_id,pool) REFERENCES rating_blocks(id,player_id,pool),
  FOREIGN KEY(event_id,pool) REFERENCES hands(event_id,pool),
  FOREIGN KEY(event_id,player_id) REFERENCES results(event_id,player_id)
) STRICT;
CREATE TRIGGER block_window BEFORE INSERT ON block_members BEGIN
 SELECT RAISE(ABORT,'invalid block') WHERE NOT EXISTS(
  SELECT 1 FROM rating_blocks b JOIN seasons s ON s.id=b.season_id JOIN hands h ON h.event_id=NEW.event_id
  WHERE b.id=NEW.block_id AND b.posted_ms IS NULL AND h.started_ms>=s.start_ms AND h.started_ms<s.end_ms);
END;
CREATE TABLE rating_history (
  id TEXT PRIMARY KEY, player_id TEXT NOT NULL REFERENCES players, season_id TEXT NOT NULL REFERENCES seasons,
  pool TEXT NOT NULL REFERENCES pools CHECK(pool<>'private'), kind TEXT NOT NULL CHECK(kind IN ('block','decay','reset')),
  block_id TEXT UNIQUE, day_utc INTEGER, before_milli INTEGER NOT NULL, after_milli INTEGER NOT NULL,
  at_ms INTEGER NOT NULL, CHECK((kind='block')=(block_id IS NOT NULL)), CHECK((kind='decay')=(day_utc IS NOT NULL)),
  FOREIGN KEY(block_id,player_id,pool) REFERENCES rating_blocks(id,player_id,pool)
) STRICT;
CREATE UNIQUE INDEX decay_once ON rating_history(player_id,pool,day_utc) WHERE kind='decay';
CREATE UNIQUE INDEX reset_once ON rating_history(player_id,pool,season_id) WHERE kind='reset';
CREATE INDEX player_rating ON rating_history(player_id,pool,at_ms);
CREATE TABLE final_ranks (
  season_id TEXT NOT NULL REFERENCES seasons, pool TEXT NOT NULL REFERENCES pools, player_id TEXT NOT NULL REFERENCES players,
  rank_no INTEGER NOT NULL CHECK(rank_no>0), rating_milli INTEGER NOT NULL,
  PRIMARY KEY(season_id,pool,player_id)
) STRICT;
CREATE INDEX standings ON final_ranks(season_id,pool,rank_no);
