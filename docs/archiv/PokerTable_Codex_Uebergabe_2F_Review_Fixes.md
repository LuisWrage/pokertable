# PokerTable · Übergabe an Codex: Fixes zum Review der 2F-Fixes

21.12.2026 · Branch `claude/review-2f-fixes-1797854225` (Commit `9629da2`), aufgesetzt auf `codex/review-2f-fixes` @ `e92a375` (Basis `main` @ `269225c`) · Grundlage: [Codex-Review](PokerTable_Codex_Review_2F_Fixes.md)

**Stand.** Alle 25 neuen Gegenproben und alle bisherigen Tests sind grün. Keine Assertion wurde geändert oder abgeschwächt, kein Test übersprungen oder bedingt gemacht. Die drei Codex-Testdateien sind bytegleich zu `e92a375`. Neu sind 10 eigene Prüfungen in [tests/reviewFixes2fClaude.test.ts](../../tests/ledgerChipGuard.test.ts).

**Nicht getan.** Kein Merge, kein Deployment, keine Live-Migration, keine neuen Cloudflare-Ressourcen. Die neue globale Migration 0007 lief nur lokal (node:sqlite, Wrangler-lokales D1). Auf der Produktions-D1 liefen nur zwei lesende `SELECT`-Abfragen (Abschnitt 5), keine Schreibzugriffe. Elo und Rake bleiben aus.

**Wichtig für das Deployment.** Der Code setzt 0007 voraus (`legacy_exits` in der Vorab-Abfrage). Reihenfolge: zuerst 0007 auf die D1, dann den Code deployen. Umgekehrt würde jede Zustellung mit `error` und Backoff enden. Das ist kein Datenverlust, aber ein Stillstand bis zur Migration. Alter Code läuft gegen 0007 weiter, weil die Guard-View ihre acht Spalten behält. Beides braucht Luis' Freigabe, die Migration getrennt vom Code.

## 1 · Änderungen in der Reihenfolge des Reviews

### C1 · Chip-Kette mit konstantem Aufwand (Migration 0007)

[0007_guard_cost_provenance.sql](../../migrations/global/0007_guard_cost_provenance.sql) ersetzt nur den Trigger `ingest_guard_check`. Die View `ingest_guard` bleibt unverändert. Für jeden eingehenden Visit gibt es genau einen Lookup:

- **Schneller Weg.** Gesucht wird das Resultat des Visits in der unmittelbar vorherigen Hand der Instanz, über `UNIQUE(instance_id, seq)` und den Primärschlüssel von `results`.
- **Rückfall nach einem Aussetzen.** Die Resultate des Visits werden einmal gelesen, neueste zuerst (`ORDER BY h.seq DESC LIMIT 1`). Das ist dein Vorschlag. `coalesce` wertet ihn nur aus, wenn der schnelle Weg leer ist.

Gemessen mit deinem C1-Test (lokales Wrangler-D1, sechs Visits, Reads pro Hand):

| Hand | vorher gesamt | nachher gesamt | davon Guard | Writes |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 92 | 104 | 30 | 110 |
| 20 | 4.568 | 202 | 87 | 33 |
| 50 | 29.198 | 202 | 87 | 33 |
| 100 | 118.248 | 202 | 87 | 33 |

Die Kosten pro Hand sind also unabhängig von der Besuchslänge. Nur die erste Hand nach einem Aussetzen liest die Historie dieses einen Visits linear. Bei Hand 1 kommen 12 Reads aus der neuen Vorab-Abfrage hinzu.

Die Startzeit der Hand reist als `startedMs` in jedem Element von `NEW.results` mit. Ältere Trigger ignorieren das Feld, deshalb laufen A1 gegen 0005 und 0006 unverändert. Ein atomar gepflegter letzter Stand je Visit hätte sechs zusätzliche Writes pro Hand gekostet. Writes sind bei D1 rund tausendmal teurer als Reads, deshalb habe ich das bewusst nicht gebaut.

Zusätzlich geprüft (eigene Tests):

- Erstbesuch
- korrekter und falscher Stack nach dem Aussetzen (Rückfallweg)
- falscher Stack in der direkt folgenden Hand (schneller Weg)
- Parallelversand derselben Hand: einmal `applied`, einmal `duplicate`
- Refill im Fenster wird angerechnet, vor oder nach dem Fenster nicht

### O1–O4, P1 · checkedResume schließt bei Zweifel

[ops.ts](../../party/persistence/ops.ts):

1. **Synchrone Vorprüfung.** Der Halt liegt auf dem erwarteten Event. Dieses Event ist der tatsächliche Kopf (O4). Der Kopf besteht die Quittungsprüfung.
2. **Ohne Binding keine Freigabe (O3).**
3. **Probelauf statt Einzelabfrage.** `ingestHand(..., { probe: true })` führt den vollständigen echten Batch aus: Vorab-Abfrage, Guard, Registrierung und Hand. Am Ende steht ein Insert in die neue View `ingest_probe`, deren Trigger immer abbricht. D1 rollt also alles zurück, und wer den Sentinel erreicht, wäre jetzt gebucht worden. Die Antworten:
   - Ein unveränderter fachlicher Konflikt (Pool, Art, Sitz, Chip-Kette, Digest) wird gemeldet, nicht freigegeben (P1).
   - `gap` wird nur akzeptiert, wenn der Raum jede Zeile von der nächsten erwarteten Seq des Ledgers bis vor den Kopf noch hat, jede mit gültiger Quittung (`rowsIntact`, O2).
   - Bei einem Fehler: `retryable`, HTTP 503.
4. **Nach dem Await (O1).** In einer synchronen Raumtransaktion wird die Vorprüfung wiederholt. Halt (Event, Zeit, Grund, Detail) und Kopf (Event, Digest, Versuchszähler) müssen exakt dem geprüften Stand entsprechen. Der Versuchszähler dient als Generation, denn jeder neue Halt entsteht erst nach einem neuen Versuch. Gelöscht wird nur genau dieser Halt, danach wird geprüft, dass keiner mehr da ist. Dafür ist keine neue Raumspalte nötig.

Die alten Begründungstexte bleiben erhalten (`ledger holds this event with another digest`, `ledger expects seq 1, room keeps only from 2`). Damit bleiben die bisherigen Ops-Tests mit exakten Erwartungen grün.

### W2 · Alarmfehler kommt beim Operator an

In [worker/index.ts](../../worker/index.ts) liefert `wakeTransport()` jetzt `true` nur, wenn danach nachweislich ein Alarm existiert. `opsWake` antwortet sonst `ok: false, retryable: true` (HTTP 503). Bei `opsResume` wird ein Teilerfolg getrennt ausgewiesen: `ok: false, resumed: true, reason: '…, but the alarm could not be set: wake again'`. Das Log `outbox_wake_failed` bleibt.

### L1/L3 · Sitzherkunft und umkehrbare Austritte

**Widerspruch zwischen L1 und R3.** L1 verlangt, dass B nach einmaligem Aussetzen offen bleibt. R3 aus deinem ersten Review (`tests/transportReview2f.test.ts`) verlangt nach A/B und dann B/C genau die offenen Visits B und C, also eine Schließung von A. Zum Zeitpunkt der zweiten Hand sind beide Lagen symmetrisch, keine Regel kann sie unterscheiden.

**Lösung.** Erschlossene Austritte sind vorläufig und umkehrbar:

- **Herkunft je Visit.** `legacy_visits` markiert geschätzte Sitze. Ein Backfill markiert die Visits aller als Altbestand markierten Spieler, die der 0006-Code bereits registriert hat.
- **Vorläufiger Austritt.** Ein offener, geschätzter Visit, der eine Legacy-Hand aussetzt, wird geschlossen und in `legacy_exits` eingetragen. Taucht derselbe Visit wieder auf, legacy oder mit echtem Kontext, wird er vor dem Guard im selben Batch wieder geöffnet (`legacyExitStatements`, `reopenForContext`). Endgültig sind nur Austritte, die der Raum selbst gemeldet hat (`event.exits`), und Visits mit echtem Sitz werden nie erschlossen geschlossen.
- **Sitzwahl.** Ein neuer Visit nimmt zuerst einen Sitz, den niemand hält und den kein vorläufig geschlossener Visit zurückwollen könnte. Offene Visits werden nie verdrängt. Ein wieder geöffneter Visit behält seinen Sitz, außer jemand hält ihn inzwischen. Dann bekommt er den niedrigsten freien Sitz.
- **Echter Kontext korrigiert einmal (L3).** Ein geschätzter Sitz darf genau einmal auf den echten Sitz wechseln. `immutable_visit` erlaubt das nur bei Markierung, `guessed_seat_bounds` prüft die Kapazität. Danach ist der Sitz fest, A5 bleibt grün.

### I1, W4, L2, I2–I4

- **I1.** `checkContext` verlangt `roomCode = instanceId` und je Visit `startChips` = Startstack im Ergebnis. Beides garantiert der Erzeuger (`pokerTable.ts settlement()`).
- **W4.** `MatchListener.report` darf ein Promise liefern, der Worker reicht es durch.
  - Dedupliziert werden nur bestätigte Meldungen. Eine laufende wird nicht doppelt gesendet.
  - Fehler werden mit Backoff wiederholt (1 s bis 30 s), immer mit dem neuesten Stand.
  - Ein bestätigter, unveränderter Stand wird nach 60 s beim nächsten Broadcast erneut gemeldet. So lernt ein Directory, das seinen Speicher verloren hat, den Tisch wieder.
  - Es gibt keinen lokalen Sim-Fallback.
- **L2.** Löst ein echter Kontext einen Marker mit einer Art auf, die gespeicherten Händen widerspricht (KI in Ranked, Mensch in Simulation), landet der Spieler in `identity_conflicts`. Er ist dann aus allen Statistik-Views und `counted_players` ausgeschlossen. Hände und Chip-Bilanz bleiben, umklassifiziert wird nichts.
- **I2.** Eine geschlossene Instanz nimmt keine Hand an, die nach dem Schließen begann. Ohne Startzeit nimmt sie gar keine an.
- **I3.** Angerechnet werden nur angewandte Refills mit `applied_ms` zwischen `settled_ms` der letzten Hand des Visits und dem Start dieser Hand. Die Fenster überlappen nicht, deshalb zählt jeder Refill höchstens einmal.
- **I4.** Der Guard prüft Status, Instanz und Spieler auch über die Visit-IDs der Resultate.

## 2 · Tatsächliche Exit-Codes

Linux, Node 22, Wrangler 4.173.1, `WRANGLER_SEND_METRICS=false`, auf dem Branch-Stand dieser Übergabe:

| Befehl | Exit | Ergebnis |
| --- | ---: | --- |
| `npx vitest run` | 0 | 62 Dateien bestanden, 3 übersprungen · 933 Tests bestanden, 4 übersprungen (dieselben 4 wie auf `main`) |
| `npx tsc --noEmit` | 0 | |
| `npx tsc --noEmit -p worker/tsconfig.json` | 0 | |
| `npm run build` | 0 | Chunk-Warnung wie bisher |
| `python3 scripts/qa/schema.py` | 0 | 5 bestanden |
| `npx vitest run tests/review2fFixes.test.ts tests/review2fWorker.test.ts tests/review2fCost.test.ts` | 0 | 25 von 25 |
| `wrangler d1 migrations apply LEDGER_DB --local --config wrangler.ledger-local.jsonc --persist-to <tmp>` | 0 | 0001–0007 |
| `node scripts/qa/ledger-play.mjs COMP-BASALT-LEDGR7 6` gegen `wrangler dev --local` | 0 | 6 Hände in D1, 5 Visits, 0 Markierungen, 0 Bilanzabweichungen |

Wrangler wurde danach per PID beendet. Im Wrangler-Log stehen zwei `Request was cancelled` vom Verbindungsabbau des QA-Clients, keine Transportfehler. Vor den Fixes war der Stand auf deinem Branch: vitest Exit 1, 16 Fehlschläge.

## 3 · Neue Tests (tests/reviewFixes2fClaude.test.ts)

1. Erstbesuch und korrekter Stack nach dem Aussetzen (Rückfallweg)
2. Falscher Stack nach dem Aussetzen: Review, Hand nicht gespeichert
3. Falscher Stack in der Folgehand (schneller Weg)
4. Refill-Fenster: innerhalb angerechnet, davor oder danach Review
5. Parallelversand derselben Hand
6. Umkehrbarer Austritt: Legacy A/B, A/C, dann echter Kontext A/B öffnet B wieder, C behält Sitz 2, B und A verlieren die Sitzmarkierung
7. Ein Visit mit echtem Sitz wird von Legacy-Zeilen nie geschlossen, und ein vom Raum gemeldeter Austritt bleibt endgültig
8. Probelauf speichert nichts und meldet danach `duplicate`
9. `identity_conflicts` und `counted_players` bei widersprüchlicher Bestätigung
10. 0007 auf einem Ledger im Zustand des 0006-Codes: Zeilen unverändert, Backfill, FK sauber, Weiterbetrieb

## 4 · Verbleibende Risiken

- **Sitztausch.** Tauschen zwei geschätzte Sitze im ersten echten Kontext die Plätze, scheitert die Korrektur an `one_occupant`. Die Hand geht ins Review, nichts wird geschrieben. Lösen ließe sich das nur mit einem Zwischensitz.
- **Vorläufige Austritte zählen vorerst.** In `lifetime_stats` zählen sie als Session, und `exited_ms` ist geschätzt, bis der Visit wieder auftaucht. Kehrt er nie zurück, bleibt der Austritt stehen. Das ist wie bisher eine Schätzung, jetzt aber über `legacy_exits` nachvollziehbar.
- **Probelauf auf D1.** Er ist eine Schreibtransaktion, die zurückgerollt wird. Ob D1 zurückgerollte Zeilen abrechnet, habe ich nicht geprüft. Er läuft nur bei manueller Freigabe.
- **Offene Identitätskonflikte.** Für `identity_conflicts` gibt es kein Werkzeug zur Auflösung. Die Entscheidung liegt fachlich bei Luis.
- **I1 hat eine Grenze.** Ein nachträglich auf SQL-NULL gesetzter Kontext ist von einer echten Altzeile weiterhin nicht zu unterscheiden, wie du beschrieben hast.
- **W4-Auffrischung.** Sie hängt an Broadcasts. Ein völlig ruhiger Tisch meldet sich erst bei der nächsten Zustandsänderung neu an.
- **Deploy-Kopplung.** Siehe oben: Migration 0007 vor dem Code.

## 5 · Lesende Prüfung der Produktions-D1

Zwei `SELECT`-Abfragen über die D1-HTTP-API, keine Schreibzugriffe:

- 1 Instanz, 17 Hände, 7 Spieler (alle markiert), 7 Visits (alle geschlossen), 0 Bilanzabweichungen.
- 6 Visits wurden vom Raum selbst beendet. Ein Visit (Sitz 0, letzte Hand Seq 13) wurde vom 0006-Code erschlossen geschlossen, als ein neuer Visit in Hand 17 seinen Sitz bekam. Er taucht danach nicht mehr auf und blockiert nichts.
- Mit 0007 würden diese 7 Visits per Backfill als geschätzte Sitze markiert. Andere Räume mit Altbestand sind noch nicht geweckt und darum nicht im Ledger.

## 6 · Offene Entscheidungen für Luis

1. Freigabe der Migration 0007 auf der Produktions-D1, getrennt vom Code-Deployment.
2. Umgang mit künftigen Einträgen in `identity_conflicts` und mit Poolkonflikten in MR-Räumen (P1 meldet sie jetzt, löst sie aber nicht).
3. OPS_TOKEN und Cloudflare Access für den Ops-Pfad (unverändert offen).
