-- Schritt 2F follow-up (Codex review R2, R3, R6, R7, R8). Additive: no table changes, no data rewrite.
-- ingest_guard is a write-only view. Inserting one row into it runs the checks below and stores nothing.
-- It is the FIRST statement of every ingest batch: any conflict aborts the whole batch with an SQL error, so a
-- refused delivery can never leave a registered instance, player, closed visit, season or result behind.
-- results: [{playerId, visitId, startChips}], players: [{id, kind}], visits: [{id, playerId, seat}] (JSON).
CREATE VIEW ingest_guard AS
 SELECT NULL AS event_id, NULL AS instance_id, NULL AS hand_id, NULL AS seq, NULL AS pool,
  NULL AS results, NULL AS players, NULL AS visits WHERE 0;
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
  SELECT RAISE(ABORT, 'ingest guard: player kind') WHERE EXISTS (SELECT 1 FROM json_each(NEW.players) j
    JOIN players p ON p.id = json_extract(j.value, '$.id') WHERE p.kind <> json_extract(j.value, '$.kind'));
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
