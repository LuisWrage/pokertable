-- Codex re-review of the 2F fixes (21.12.2026): C1, L2, L3, I2, I3, I4. Additive: two new tables, the guard view and
-- the guard trigger, one visit trigger and the stats views are replaced. No existing row is rewritten. Applied
-- migrations 0001-0006 stay unchanged. The ingest_guard view keeps its eight columns, so the same code runs against
-- 0005, 0006 and 0007. The hand's start time travels inside each element of NEW.results ($.startedMs, ignored by
-- the older triggers); a caller that omits it only gets the stricter refill and late-delivery rules.

-- L3: seat provenance per visit. A visit registered from a legacy row (context SQL NULL) has a GUESSED seat. Only
-- such a visit may later take the seat a real context reports; a seat that came from a real context stays
-- immutable (A5). The marker is independent of legacy_players (a known player can get a new guessed visit).
-- Deferred FK: the marker is written before the visit row in the same batch, only when that visit is new.
CREATE TABLE legacy_visits (
  visit_id TEXT PRIMARY KEY REFERENCES visits DEFERRABLE INITIALLY DEFERRED, first_event_id TEXT NOT NULL,
  marked_ms INTEGER NOT NULL
) STRICT;

-- Visits the old 0006 code registered from legacy rows carry no marker. Their players are marked "Altbestand", so
-- their seats are guesses too: mark those visits (derived rows only, nothing existing changes).
INSERT INTO legacy_visits(visit_id, first_event_id, marked_ms)
 SELECT v.id, l.first_event_id, l.marked_ms FROM visits v JOIN legacy_players l ON l.player_id = v.player_id;

-- L1 with R3 of the first review: a legacy row is the only evidence of presence. An open guessed visit that sits a
-- legacy hand out is closed PROVISIONALLY and listed here. If the same visit takes part again (legacy or real
-- context), it is reopened and its row here disappears. Only exits the room itself recorded are final.
CREATE TABLE legacy_exits (
  visit_id TEXT PRIMARY KEY REFERENCES visits, event_id TEXT NOT NULL, marked_ms INTEGER NOT NULL
) STRICT;

-- L2: a later real context resolved a legacy marker with a kind that contradicts hands already stored for that
-- player (an AI in a ranked hand, a human in a simulation hand). The hands and the chip balance stay; the player
-- is excluded from all stats views and person counts until somebody decides (no automatic reclassification).
CREATE TABLE identity_conflicts (
  player_id TEXT PRIMARY KEY REFERENCES players, event_id TEXT NOT NULL, confirmed_kind TEXT NOT NULL
    CHECK(confirmed_kind IN ('human','ai')), detected_ms INTEGER NOT NULL
) STRICT;

-- L3: the seat of a guessed visit may change once, to a seat the instance has. Everything else stays immutable.
DROP TRIGGER immutable_visit;
CREATE TRIGGER immutable_visit BEFORE UPDATE OF instance_id,seat,player_id ON visits
WHEN NEW.instance_id IS NOT OLD.instance_id OR NEW.player_id IS NOT OLD.player_id
  OR (NEW.seat IS NOT OLD.seat AND NOT EXISTS (SELECT 1 FROM legacy_visits l WHERE l.visit_id = OLD.id))
BEGIN
  SELECT RAISE(ABORT,'close visit before reseating');
END;
CREATE TRIGGER guessed_seat_bounds BEFORE UPDATE OF seat ON visits WHEN NEW.seat IS NOT OLD.seat BEGIN
  SELECT RAISE(ABORT,'invalid seat or pool') WHERE NOT EXISTS (SELECT 1 FROM table_instances t
    WHERE t.id = NEW.instance_id AND NEW.seat < t.capacity AND t.closed_ms IS NULL);
END;

DROP VIEW lifetime_stats;
DROP VIEW visit_stats;
DROP VIEW hand_stats;
DROP VIEW counted_players;
CREATE VIEW hand_stats AS
 SELECT r.event_id,r.player_id,r.visit_id,h.pool,h.started_ms,r.showdown,
 r.end_chips-r.start_chips AS net_chips,
 CAST(round((r.end_chips-r.start_chips)*1000000.0/h.bb) AS INTEGER) AS net_microbb,
 EXISTS(SELECT 1 FROM awards a WHERE a.event_id=r.event_id AND a.player_id=r.player_id) AS won
 FROM results r JOIN hands h USING(event_id)
 WHERE NOT EXISTS (SELECT 1 FROM legacy_players l WHERE l.player_id=r.player_id)
   AND NOT EXISTS (SELECT 1 FROM identity_conflicts c WHERE c.player_id=r.player_id);
CREATE VIEW visit_stats AS
 SELECT visit_id, player_id, pool, count(*) AS hands, sum(net_chips) AS net_chips,
 sum(net_microbb) AS net_microbb, sum(showdown) AS showdowns, sum(showdown*won) AS showdown_wins
 FROM hand_stats GROUP BY visit_id,player_id,pool;
CREATE VIEW lifetime_stats AS
 SELECT s.player_id,s.pool,sum(s.hands) AS hands,sum(s.net_chips) AS net_chips,
 sum(s.net_microbb) AS net_microbb,sum(s.showdowns) AS showdowns,sum(s.showdown_wins) AS showdown_wins,
 count(v.exited_ms) AS sessions,sum(v.exited_ms IS NOT NULL AND s.net_chips>0) AS profitable
 FROM visit_stats s JOIN visits v ON s.visit_id=v.id GROUP BY s.player_id,s.pool;
CREATE VIEW counted_players AS
 SELECT p.* FROM players p WHERE NOT EXISTS (SELECT 1 FROM legacy_players l WHERE l.player_id=p.id)
   AND NOT EXISTS (SELECT 1 FROM identity_conflicts c WHERE c.player_id=p.id);

DROP TRIGGER ingest_guard_check;
CREATE TRIGGER ingest_guard_check INSTEAD OF INSERT ON ingest_guard BEGIN
  SELECT RAISE(ABORT, 'ingest guard: event stored') WHERE EXISTS (SELECT 1 FROM hands WHERE event_id = NEW.event_id);
  SELECT RAISE(ABORT, 'ingest guard: slot taken') WHERE EXISTS (SELECT 1 FROM hands
    WHERE instance_id = NEW.instance_id AND (seq = NEW.seq OR hand_id = NEW.hand_id));
  SELECT RAISE(ABORT, 'ingest guard: seq') WHERE
    (SELECT coalesce(max(seq), 0) FROM hands WHERE instance_id = NEW.instance_id) <> NEW.seq - 1;
  SELECT RAISE(ABORT, 'ingest guard: pool') WHERE EXISTS (SELECT 1 FROM table_instances
    WHERE id = NEW.instance_id AND pool <> NEW.pool);
  -- I2: a closed instance takes no hand that started after it closed (and none at all without a start time).
  SELECT RAISE(ABORT, 'ingest guard: instance closed') WHERE EXISTS (SELECT 1 FROM table_instances
    WHERE id = NEW.instance_id AND closed_ms IS NOT NULL AND coalesce((SELECT json_extract(value, '$.startedMs') FROM json_each(NEW.results) LIMIT 1) > closed_ms, 1));
  SELECT RAISE(ABORT, 'ingest guard: participants') WHERE EXISTS (
    SELECT 1 FROM json_each(NEW.players) j WHERE
      (NEW.pool = 'ranked' AND json_extract(j.value, '$.kind') <> 'human') OR
      (NEW.pool = 'simulation' AND json_extract(j.value, '$.kind') <> 'ai')
    UNION ALL
    SELECT 1 FROM json_each(NEW.results) j JOIN players p ON p.id = json_extract(j.value, '$.playerId') WHERE
      (NEW.pool = 'ranked' AND p.kind <> 'human') OR (NEW.pool = 'simulation' AND p.kind <> 'ai'));
  -- Stored kinds win over the context, except for a player marked "Altbestand" (guessed kind, decision 1A).
  SELECT RAISE(ABORT, 'ingest guard: player kind') WHERE EXISTS (SELECT 1 FROM json_each(NEW.players) j
    JOIN players p ON p.id = json_extract(j.value, '$.id') WHERE p.kind <> json_extract(j.value, '$.kind')
      AND NOT EXISTS (SELECT 1 FROM legacy_players l WHERE l.player_id = p.id));
  -- A known visit keeps its instance and player and must still be open. Its seat is binding unless it was
  -- guessed from a legacy row (L3). I4: the visits named by the RESULTS are checked too, so a direct caller
  -- without a context can neither reuse a closed visit nor borrow a visit of another instance or player.
  SELECT RAISE(ABORT, 'ingest guard: visit') WHERE EXISTS (SELECT 1 FROM json_each(NEW.visits) j
    JOIN visits v ON v.id = json_extract(j.value, '$.id') WHERE v.instance_id <> NEW.instance_id
      OR v.player_id <> json_extract(j.value, '$.playerId') OR v.exited_ms IS NOT NULL
      OR (v.seat <> json_extract(j.value, '$.seat')
          AND NOT EXISTS (SELECT 1 FROM legacy_visits l WHERE l.visit_id = v.id))
    UNION ALL
    SELECT 1 FROM json_each(NEW.results) j JOIN visits v ON v.id = json_extract(j.value, '$.visitId')
    WHERE v.instance_id <> NEW.instance_id OR v.player_id <> json_extract(j.value, '$.playerId')
      OR v.exited_ms IS NOT NULL);
  -- C1: chip chain with ONE lookup per incoming visit instead of a max(seq) per earlier result. Fast path: the
  -- visit's result in the instance's previous hand (unique (instance, seq) and the results key). Only after a
  -- sit-out does the fallback read the visit's results once, newest first. I3: the start may exceed the last end
  -- only by refills that were actually applied between that hand and this one (each refill falls into exactly
  -- one such window). Without a start time no refill counts.
  SELECT RAISE(ABORT, 'ingest guard: chip chain') WHERE EXISTS (
    SELECT 1 FROM (
      SELECT json_extract(j.value, '$.visitId') AS vid, json_extract(j.value, '$.playerId') AS pid,
        json_extract(j.value, '$.startChips') AS start_chips,
        coalesce(
          (SELECT h.event_id FROM hands h JOIN results r ON r.event_id = h.event_id
             AND r.player_id = json_extract(j.value, '$.playerId')
           WHERE h.instance_id = NEW.instance_id AND h.seq = NEW.seq - 1
             AND r.visit_id = json_extract(j.value, '$.visitId')),
          (SELECT r.event_id FROM results r JOIN hands h ON h.event_id = r.event_id
           WHERE r.visit_id = json_extract(j.value, '$.visitId') ORDER BY h.seq DESC LIMIT 1)) AS last_event
      FROM json_each(NEW.results) j) x
    JOIN results r ON r.event_id = x.last_event AND r.player_id = x.pid AND r.visit_id = x.vid
    JOIN hands h ON h.event_id = r.event_id
    WHERE r.end_chips + coalesce((SELECT sum(f.chips) FROM refills f WHERE f.visit_id = x.vid
        AND f.applied_ms IS NOT NULL AND f.applied_ms > h.settled_ms AND f.applied_ms <= (SELECT json_extract(value, '$.startedMs') FROM json_each(NEW.results) LIMIT 1)), 0)
      <> x.start_chips);
END;

-- O1-O4, P1: a dry run for the operator resume. The probe batch is guard + registration + hand statements and ends
-- with this insert, which always aborts: the batch rolls back completely and nothing is stored. Reaching the
-- sentinel proves that every earlier statement would have passed against the current ledger.
CREATE VIEW ingest_probe AS SELECT NULL AS event_id WHERE 0;
CREATE TRIGGER ingest_probe_rollback INSTEAD OF INSERT ON ingest_probe BEGIN
  SELECT RAISE(ABORT, 'ingest probe: rollback');
END;
