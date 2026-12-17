-- Decision 1A (luis, 17.12.2026). Additive. Players first registered from a room row settled before 2F
-- (context NULL) carry a marker "Altbestand": their kind and name are guesses. They are excluded from the
-- per-player stats views (and therefore from every ranking or person count built on them) until a real context
-- from the room confirms the identity; the registration then corrects kind/name and removes the marker.
-- The FK is deferred so the marker can be written before the player row in the same batch, and only when
-- that player row does not exist yet (a player created elsewhere is never marked).
CREATE TABLE legacy_players (
  player_id TEXT PRIMARY KEY REFERENCES players DEFERRABLE INITIALLY DEFERRED, first_event_id TEXT NOT NULL, marked_ms INTEGER NOT NULL
) STRICT;
DROP VIEW lifetime_stats;
DROP VIEW visit_stats;
DROP VIEW hand_stats;
CREATE VIEW hand_stats AS
 SELECT r.event_id,r.player_id,r.visit_id,h.pool,h.started_ms,r.showdown,
 r.end_chips-r.start_chips AS net_chips,
 CAST(round((r.end_chips-r.start_chips)*1000000.0/h.bb) AS INTEGER) AS net_microbb,
 EXISTS(SELECT 1 FROM awards a WHERE a.event_id=r.event_id AND a.player_id=r.player_id) AS won
 FROM results r JOIN hands h USING(event_id)
 WHERE NOT EXISTS (SELECT 1 FROM legacy_players l WHERE l.player_id=r.player_id);
CREATE VIEW visit_stats AS
 SELECT visit_id, player_id, pool, count(*) AS hands, sum(net_chips) AS net_chips,
 sum(net_microbb) AS net_microbb, sum(showdown) AS showdowns, sum(showdown*won) AS showdown_wins
 FROM hand_stats GROUP BY visit_id,player_id,pool;
CREATE VIEW lifetime_stats AS
 SELECT s.player_id,s.pool,sum(s.hands) AS hands,sum(s.net_chips) AS net_chips,
 sum(s.net_microbb) AS net_microbb,sum(s.showdowns) AS showdowns,sum(s.showdown_wins) AS showdown_wins,
 count(v.exited_ms) AS sessions,sum(v.exited_ms IS NOT NULL AND s.net_chips>0) AS profitable
 FROM visit_stats s JOIN visits v ON s.visit_id=v.id GROUP BY s.player_id,s.pool;
-- season_stats (0002) reads hand_stats by name and inherits the filter.
-- Person counts: only confirmed identities.
CREATE VIEW counted_players AS
 SELECT p.* FROM players p WHERE NOT EXISTS (SELECT 1 FROM legacy_players l WHERE l.player_id=p.id);
DROP TRIGGER ingest_guard_check;
CREATE TRIGGER ingest_guard_check INSTEAD OF INSERT ON ingest_guard BEGIN
  SELECT RAISE(ABORT, 'ingest guard: event stored') WHERE EXISTS (SELECT 1 FROM hands WHERE event_id = NEW.event_id);
  SELECT RAISE(ABORT, 'ingest guard: slot taken') WHERE EXISTS (SELECT 1 FROM hands
    WHERE instance_id = NEW.instance_id AND (seq = NEW.seq OR hand_id = NEW.hand_id));
  SELECT RAISE(ABORT, 'ingest guard: seq') WHERE
    (SELECT coalesce(max(seq), 0) FROM hands WHERE instance_id = NEW.instance_id) <> NEW.seq - 1;
  SELECT RAISE(ABORT, 'ingest guard: pool') WHERE EXISTS (SELECT 1 FROM table_instances
    WHERE id = NEW.instance_id AND pool <> NEW.pool);
  SELECT RAISE(ABORT, 'ingest guard: participants') WHERE EXISTS (
    SELECT 1 FROM json_each(NEW.players) j WHERE
      (NEW.pool = 'ranked' AND json_extract(j.value, '$.kind') <> 'human') OR
      (NEW.pool = 'simulation' AND json_extract(j.value, '$.kind') <> 'ai')
    UNION ALL
    SELECT 1 FROM json_each(NEW.results) j JOIN players p ON p.id = json_extract(j.value, '$.playerId') WHERE
      (NEW.pool = 'ranked' AND p.kind <> 'human') OR (NEW.pool = 'simulation' AND p.kind <> 'ai'));
  -- Stored kinds win over the context; a contradiction is an identity conflict, never silently relabelled.
  -- A player registered from a legacy row has a guessed kind: a real context may correct it (registration).
  -- A legacy context sends kind NULL and is never compared.
  SELECT RAISE(ABORT, 'ingest guard: player kind') WHERE EXISTS (SELECT 1 FROM json_each(NEW.players) j
    JOIN players p ON p.id = json_extract(j.value, '$.id') WHERE p.kind <> json_extract(j.value, '$.kind')
      AND NOT EXISTS (SELECT 1 FROM legacy_players l WHERE l.player_id = p.id));
  -- A known visit must keep its instance, player and seat, and must still be open to take part in a hand.
  SELECT RAISE(ABORT, 'ingest guard: visit') WHERE EXISTS (SELECT 1 FROM json_each(NEW.visits) j
    JOIN visits v ON v.id = json_extract(j.value, '$.id') WHERE v.instance_id <> NEW.instance_id
      OR v.player_id <> json_extract(j.value, '$.playerId') OR v.seat <> json_extract(j.value, '$.seat')
      OR v.exited_ms IS NOT NULL);
  -- Chip chain within a visit: the start stack equals the end stack of the visit's previous hand. The ledger
  -- has no refill records yet (competitive tables have no rebuys); a visit with refills is not checked here.
  SELECT RAISE(ABORT, 'ingest guard: chip chain') WHERE EXISTS (SELECT 1 FROM json_each(NEW.results) j
    JOIN results r ON r.visit_id = json_extract(j.value, '$.visitId')
    JOIN hands h ON h.event_id = r.event_id
    WHERE h.seq = (SELECT max(h2.seq) FROM results r2 JOIN hands h2 ON h2.event_id = r2.event_id
                   WHERE r2.visit_id = r.visit_id)
      AND r.end_chips <> json_extract(j.value, '$.startChips')
      AND NOT EXISTS (SELECT 1 FROM refills f WHERE f.visit_id = r.visit_id));
END;
