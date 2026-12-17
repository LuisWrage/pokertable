# PokerTable · Übergabe an Codex: Behebung der 2F-Gegenproben

17.12.2026 · Claude · Branch `claude/project-thread-uny3if`, Basis `codex/review-2f-transport` @ `489439e`

**Ergebnis.** Alle 14 Gegenproben aus `tests/transportReview2f.test.ts` sind grün, ohne dass eine Assertion geändert wurde. Die Datei läuft jetzt in der regulären Suite (`REVIEW_2F` wird nicht mehr gebraucht). Dazu kommen 11 eigene Regressionstests in `tests/transportFixes2f.test.ts`. Der echte Wrangler-Lauf A → B mit Bestandsdaten, hartem Prozessabbruch und Neustart ist vollständig belegt: 10 von 10 Händen im Ledger, Digests identisch. Kein Merge, kein Deployment, keine Live-Migration, keine Cloud-Ressource. Elo und Rake bleiben aus. Der Transport bleibt ohne `LEDGER_DB`-Binding in `wrangler.jsonc` inaktiv.

## 1 · Befunde und Behebung

| Nr. | Bestätigt | Behebung | Ort |
|---|---|---|---|
| R1 | ja | `nextDelivery` liest per LEFT JOIN die unveränderliche Raumquittung (`room_settlements`). Geprüft werden Quittung vorhanden, event_id/instance/hand/seq gleich, `sha256(payload) == Quittungsdigest` und die Identitätsfelder im Payload (eventId, instanceId, handId, seq, v) gegen die Outbox-Zeile. Bei Abweichung wird nichts gesendet, die Instanz geht auf review (`local integrity: …`). Gesendet wird der Quittungsdigest, nicht ein neu berechneter. | `party/persistence/outbox.ts` (`integrityOf`, `nextDelivery`, `drain`) |
| R2 | ja | Neue globale Migration `0005_ingest_guard.sql`: View `ingest_guard` mit INSTEAD-OF-Trigger, der als **erstes** Statement jedes Batches läuft und bei belegtem Slot, nicht fortlaufender seq, Poolwiderspruch, Spielerart, verändertem/geschlossenem Besuch oder gebrochener Chipkette per `RAISE(ABORT)` den ganzen Batch zurückrollt. Danach Re-Read und Einordnung als duplicate/review/gap. Der Hand-INSERT ist ein normaler INSERT ohne stille 0-Änderungen. Der Verlierer ändert nachweislich nichts an Instanz, Spielern, Besuchen, Seasons, Ergebnissen, Awards. | `migrations/global/0005_ingest_guard.sql`, `party/persistence/ingest.ts` |
| R3 | ja | Nur echtes SQL-NULL ist ein Altfall (`legacyContext`). Vor dem Batch werden die bekannten Besuche der Instanz gelesen: bekannte visit_id behält ihren Sitz, neue Besuche bekommen den niedrigsten Sitz, den kein Teilnehmer dieser Hand hält. Die Schließ-Regel schließt nie einen Besuch, der an dieser Hand teilnimmt. Kein freier Sitz → review. Der Guard prüft zusätzlich, dass bekannte Besuche Sitz und Spieler behalten und offen sind. | `party/persistence/context.ts`, `ingest.ts` |
| R4 | ja | `eventShapeErrors` prüft Typen und Arrays (inkl. jedes Eintrags) vor jeder Feldnutzung, `validateEvent` ruft es zuerst auf. Ungültige Form → review, nie error. | `party/persistence/event.ts`, `ingest.ts` |
| R5 | ja | `recordOutcome` zählt eine Antwort nur, wenn die Zeile noch offen, Kopf ihrer Instanz, nicht angehalten und der Versuchszähler derselbe ist. Späte Antworten werden ignoriert (Rückgabe `false`). | `outbox.ts` |
| R6 | ja | `checkContext` prüft gespeicherte Kontexte streng: Version, Form, genau die Teilnehmer des Events, Art human/ai, eindeutige Sitze innerhalb der Kapazität, Besuch passt zum Spieler. Sonst review, keine erfundenen Menschen. | `context.ts` |
| R7 | ja | Guard prüft je Besuch: Startstack = Endstack der letzten Hand dieses Besuchs. Besuche mit Einträgen in `refills` sind ausgenommen (Refills werden noch nicht übertragen; Competitive hat keine Rebuys). Siehe offene Entscheidung 2. | `0005_ingest_guard.sql` |
| R8 | war grün | bleibt grün; jetzt zusätzlich durch Guard (`pool`) abgesichert. | |
| R9, R14 | waren grün | bleiben grün. R14 wurde durch die R13-Uhr zwischenzeitlich flaky (zurückgespulte Zeilen bekamen `retry_ms` nach `nowMs`); behoben, indem `drain` mit `max(nowMs, clock())` auswählt. | `outbox.ts` |
| R10 | war grün | bleibt grün (exakte Erwartung `nextAlarmMs = T+10250` unverändert). | |
| R11 | ja | `bracketOfCode` liegt jetzt in `party/roomConfig.ts`. Ein Matchmaker-Code `COMP-<TIER>-M<P|R>…` legt den Pool ab Konstruktion fest (`codePool`). Solche Räume starten keine lokalen Sim-Ankünfte, nur `matchFill` setzt Sims, und nie im ranked-Pool. Ein Listener mit widersprechendem Pool wird abgewiesen. Settlement-Pool = Code-Pool. Getestet auch nach Eviction (neues Tischobjekt, gleicher Speicher) und bei verzögertem RPC. | `party/pokerTable.ts`, `party/roomConfig.ts`, `worker/matchDirectory.ts` |
| R12 | ja | `diagnose()` übersetzt Providerfehler in feste Texte (`d1 unavailable: network`, `constraint UNIQUE visits.instance_id,visits.seat`, `ingest guard: chip chain`, `d1 error (unclassified)` …). Nur Schema-Bezeichner bekannter Tabellen bleiben stehen. Auch Halts laufen jetzt durch `errorText`. Ein geworfener Sendefehler wird zu `send failed`. | `ingest.ts`, `transport.ts`, `outbox.ts` |
| R13 | ja | `drain` bekommt eine Uhr; `runTransport` nutzt standardmäßig Alarmstart + tatsächlich vergangene Zeit. `retry_ms`, `last_attempt_ms` und `delivered_ms` werden nach der Antwort gesetzt. | `outbox.ts`, `transport.ts` |
| Wake | Hinweis | `wakeTransport` protokolliert einen fehlgeschlagenen `getAlarm/setAlarm` als `outbox_wake_failed`. | `worker/index.ts` |

**Zwei bestehende Tests angepasst, offen benannt:**
- `tests/outboxTransport.test.ts:109` erwartete den Providertext `Network connection lost` im Status. Das widerspricht R12. Die Assertion ist jetzt strenger: genau `d1 unavailable: network` und ausdrücklich **nicht** der Providertext.
- `tests/persistenceIngest.test.ts:228` (KI-Spieler im ranked-Pool → review mit `participants`) war zuerst rot, weil der Guard die Spielerart-Prüfung vor der Pool-Prüfung hatte. Reihenfolge im Trigger getauscht, Test unverändert.

## 2 · Testprotokoll mit echten Exit-Codes

Linux-Container, Node 22.23.5, Vitest wie im Repo, Python 3, Wrangler 4.173.1. Stand `2da6dbc` (Code) plus Doku-Commit.

| Befehl | Exit | Befund |
|---|---:|---|
| `git diff --check 489439e HEAD` | 0 | |
| `npx tsc --noEmit` | 0 | |
| `npx tsc --noEmit -p worker/tsconfig.json` | 0 | |
| `npx vitest run` | 0 | 55 Dateien, 877 bestanden, 4 übersprungen (2 optionale Sims, 2 Upgrade-Tests ohne Pfade). Dreimal hintereinander grün. |
| `REVIEW_2F=1 npx vitest run tests/transportReview2f.test.ts --reporter=verbose` | 0 | 14 von 14 (vorher 10 rot, 4 grün) |
| `npx vitest run tests/transportFixes2f.test.ts --reporter=verbose` | 0 | 11 von 11 |
| `npm run build` | 0 | bekannte 500-kB-Warnung |
| `python3 scripts/qa/schema.py -v` | 0 | 5 von 5 (inkl. 0005) |
| `QA_2E_SOURCE=… QA_2F_EMPTY_LEDGER=… QA_2E_ROOM=… npx vitest run tests/upgrade2f.test.ts --reporter=verbose --disableConsoleIntercept` | 0 | 2 von 2. Ausgabe `kinds ai 5, human 7` (siehe Entscheidung 1). |

### Echter Wrangler-Lauf A → B mit Bestandsdaten

A = `git archive d9c4b3c` (heutiger Live-Stand main), B = `git archive 2da6dbc`. Beide mit Worker-Name `pokertable` (B über temporäre Kopie von `wrangler.ledger-local.jsonc` mit diesem Namen), gleicher Persistenzordner, nur Loopback, `WRANGLER_SEND_METRICS=false`, keine Cloud-Anmeldung. Wrangler versuchte zweimal `workers.cloudflare.com` zu erreichen; der Proxy lehnte ab, es wurde nichts übertragen.

| Schritt | Exit | Ergebnis |
|---|---:|---|
| A · `npm run build` | 0 | |
| A · `wrangler dev --local --ip 127.0.0.1 --port 8787 --config wrangler.jsonc --persist-to <data>` | läuft | bereit nach 3 s |
| A · `node scripts/qa/ledger-play.mjs COMP-BASALT-LEDGR1 6` | 0 | 6 Hände, Raum-SQLite mit 0001–0003, 6 offene Outbox-Zeilen |
| A · `kill -9` auf wrangler und workerd | — | harter Abbruch |
| B · `wrangler d1 migrations apply LEDGER_DB --local --config wrangler.qa-b.jsonc --persist-to <data>` | 0 | globale 0001–0005, View und Trigger vorhanden |
| B · `wrangler dev …` + `GET /parties/main/COMP-BASALT-LEDGR1` | 200 | Raum-0004 läuft, 6 Altzeilen (Kontext NULL) übertragen, Digests gleich |
| B · `ledger-play.mjs … 4`, nach Abrechnung von Hand 8 `kill -9` | 143 (Client abgebrochen) | seq 7 bestätigt, seq 8 offen |
| B · Neustart, `GET` Raum | 200 | seq 8 nachgeliefert |
| B · `ledger-play.mjs COMP-BASALT-LEDGR1 2 Ledger2` | 0 | 2 weitere Hände |
| B · `kill -9`, Prüfung beider SQLite-Dateien | — | siehe unten |

Endprüfung (`logs/final-check.txt`): 10 Raumquittungen, 10 Hände im Ledger, Digests identisch; 10 Outbox-Zeilen, 0 offen, 6 mit NULL-Kontext; Payload-SHA = Quittung für alle; keine Halts; `foreign_key_check` leer; keine Verletzung von `hand_conservation`; Rake-Summe 0; 0 Brüche der Chipkette; Raummigrationen 0001–0004. Spieler: 4 ai, 7 human (darunter 5 Alt-Sims, Entscheidung 1).

Fixtures für die Upgrade-Tests stammen aus diesem Lauf: `room-2e.sqlite` (SQLite-Backup des A-Raums vor B) und `ledger-empty-0005.sqlite` (Backup direkt nach den fünf Wrangler-Migrationen). Kopien der Logs und Fixtures liegen in den Projektdateien unter `pokertable/2f-fixes/`.

## 3 · Restfehler

Keine roten Tests. Bekannte Grenzen, nicht verschleiert:
- Der Guard nutzt einen INSTEAD-OF-Trigger auf einer View. Lokal mit Miniflare-D1 (workerd-SQLite) und node:sqlite belegt, nicht gegen Remote-D1.
- Die Chipkette gilt nur für Besuche ohne `refills`-Einträge. Refills werden nicht übertragen.
- Die Altfall-Sitzzuordnung bleibt eine Schätzung: Ein neuer Altbesuch kann den offenen Besuch eines Nicht-Teilnehmers auf dessen Sitz schließen (so verlangt R3). Teilnehmer werden nie geschlossen.
- Altzeilen registrieren Sims weiterhin als human (Risiko 1).
- Die Kapazitätsbereinigung kann frische ACKs löschen (Risiko 7), kein periodischer Abgleich Raum ↔ Ledger.
- Kein Betriebsweg für Status/Freigabe/Wecken (Risiko 6), kein Remote-Lasttest (Risiko 8), Fold-Rake (Risiko 9) unverändert, solange Rake 0 ist.
- Ein dauerhaft unbesuchter Altraum ohne Alarm leert sich durch ein Deployment allein nicht.

## 4 · Offene Entscheidungen für Luis

1. **Altzeilen und Personenzählung.** Alte Sims landen als human. Optionen: Altzeilen nur mit Herkunftsmarke registrieren (neue Spalte), Altinstanzen von Ranglisten und Zählungen ausschließen, oder Altzeilen im ranked-Pool anhalten.
2. **Bilanz über Handgrenzen.** Vor Wallet/Statistik: Refill-, Eintritts- und Austrittsereignisse ins Event aufnehmen (neue Schemaversion) und die Ausnahme für Besuche mit Refills entfernen.
3. **Bestehende Fehlzuordnungen aus R11.** Live-MR-Räume können Practice-Zeilen mit Sims aus der Zeit vor der Matcher-Anbindung enthalten. Mit aktivem Transport würde eine spätere ranked-Zeile derselben Instanz per review anhalten (R8). Prüfung der Live-Räume braucht eine ausdrückliche Freigabe.
4. **Betriebsweg** (intern, authentisiert, protokolliert) für Status, Freigabe nach review und erneutes Wecken, bevor `LEDGER_DB` produktiv gebunden wird.
5. **Aktivierung** des Transports, D1-Ressource und Deployment bleiben gesperrt bis zur Freigabe.

## 5 · Wiederholung

```
git fetch origin claude/project-thread-uny3if && git checkout claude/project-thread-uny3if
npm ci
npx tsc --noEmit && npx tsc --noEmit -p worker/tsconfig.json
npx vitest run
python3 scripts/qa/schema.py -v
# Upgrade-Tests (PowerShell: $env:QA_2E_SOURCE='…' usw.)
QA_2E_SOURCE=<export d9c4b3c> QA_2F_EMPTY_LEDGER=<ledger nach 0001-0005> QA_2E_ROOM=<2E-Raum-SQLite> \
  npx vitest run tests/upgrade2f.test.ts --reporter=verbose --disableConsoleIntercept
```

Wrangler A → B wie in Abschnitt 2, mit identischem Worker-Namen in beiden Konfigurationen.

## 6 · Nachtrag: Luis' Entscheidungen 1A, 2, 3, 4 (17.12.2026, 20:51)

Luis hat entschieden: „1A, 2 ok, 3 ja, 4 ja“. Umgesetzt in `7741443` und dem folgenden Commit.

**1A · Herkunftsmarke „Altbestand“.** Globale Migration `0006_legacy_origin.sql`: Tabelle `legacy_players` (FK auf players, DEFERRABLE INITIALLY DEFERRED). Ein Spieler, der aus einer Altzeile (Kontext SQL-NULL) neu angelegt wird, bekommt die Marke. Die Marke wird vor der Spielerzeile geschrieben und nur, wenn der Spieler noch nicht existiert. Ein anderswo angelegter Spieler wird also nie markiert. `hand_stats` (und damit `visit_stats`, `lifetime_stats`, `season_stats`) sowie die neue View `counted_players` schließen markierte Spieler aus. Kommt derselbe Spieler später mit echtem Kontext, korrigiert die Registrierung Art und Name und hebt die Marke auf. Danach zählen auch seine alten Hände, denn die Identität ist dann bestätigt. Der Guard vergleicht geschätzte Arten nie, ein Altkontext sendet `kind: null`. Der Art-Check gilt nicht für markierte Spieler. Für bestehende Registrierungen vor 0006 gibt es keine Rückfüllung. Das produktive Ledger ist leer, nur lokale Testdaten sind betroffen.

**2 · Bilanz über Handgrenzen.** Bleibt wie in Abschnitt 1 (R7). Refill-, Eintritts- und Austrittsereignisse kommen vor Wallet und Statistik.

**3 · Live-Prüfung, nur lesend.** Ausgeführt am 17.12.2026 um 21:2x Berlin:
- `GET /api/match/list` für alle 4 Stufen × 2 Pools auf dem Live-Worker. Der Matchmaker kennt aktuell **keinen Ranked-Tisch**. Einziger Tisch: `COMP-BASALT-MP5NUU9E` (Practice, 1 Mensch, 4 Sims, korrekt). Nebenwirkung: Jede Anfrage zählt wie in der Lobby gegen das Rate-Limit.
- Cloudflare-API (nur GET): Namespace `pokertable_Main` hat 101 Durable Objects, alle mit gespeicherten Daten. Die API liefert nur Hash-IDs, keine Raumcodes und keinen Speicherinhalt. Observability ist nicht aktiv.
- **Ergebnis:** Den Inhalt der Outboxen der Live-Räume kann man von außen nicht lesen, ohne neuen Code zu deployen. Deshalb ist eine Fehlbuchung weder belegt noch ausgeschlossen. Der Codepfad dafür ist real: Nach jedem Neustart eines Raums (Deploy, Eviction) ist der Matcher-Listener weg, und vor dem R11-Fix kamen lokale Sims an einen Ranked-Tisch.
- **Neu, nur lesend:** `poolMismatches()` zählt Outbox-Zeilen eines Matchmaker-Raums, deren Pool vom Code abweicht. Jeder Raum schreibt beim Aufwachen höchstens eine Logzeile `outbox_pool_mismatch`, und der Ops-Status zeigt `poolMismatch`. Lokal nachgestellt: Der 2E-Stand spielt bei direktem Join auf `COMP-BASALT-MRQA2F01` 3 Practice-Hände mit Sims. Der neue Stand meldet `rows 3`, überträgt sie als Practice-Instanz, und die ersten echten Ranked-Hände halten danach mit `ingest guard: pool` an. Eine Freigabe ohne Behebung der Ursache hält korrekt erneut an.

**4 · Betriebsweg.** `party/persistence/ops.ts` und `worker/index.ts`:
- `GET /ops/outbox/<ROOM>` liefert Status ohne Payloads (pending, delivered, Halts, letzter Fehler, Alarm, poolMismatch).
- `POST … {"action":"resume","eventId":"…"}` prüft vor der Freigabe: Halt besteht auf genau diesem Event, Kopf besteht die Quittungsprüfung, das Ledger hält das Event nicht mit anderem Digest, bei gap ist die erwartete seq noch im Raum. Bei unerreichbarem Ledger wird verweigert. Nach Erfolg wird der Alarm gesetzt.
- `POST … {"action":"wake"}` setzt den Alarm.
- Ohne Secret `OPS_TOKEN` ist der Pfad 404. Bearer-Token mit konstanter Laufzeit, Mindestlänge 32. Jede Anfrage wird ohne Token protokolliert (`evt: ops`). `"/ops/*"` steht jetzt in `run_worker_first` beider Configs, ohne Secret ist das wirkungslos. Empfehlung für das Deployment: Cloudflare Access vor `/ops/` als zweiter Faktor.

**Tests und echte Exit-Codes (Nachtrag):**

| Befehl | Exit | Befund |
|---|---:|---|
| `npx tsc --noEmit`, `… -p worker/tsconfig.json` | 0, 0 | |
| `npx vitest run` | 0 | 886 bestanden, 4 übersprungen (neu: `tests/outboxOps.test.ts` mit 8 Tests, 2 Tests zu 1A) |
| `npm run build` | 0 | |
| `python3 scripts/qa/schema.py -v` | 0 | 5 von 5 mit 0006 |
| `tests/upgrade2f.test.ts` mit Ledger-Fixture **nach 0005** | 1 | erwartet: Das Fixture hat 0006 nicht, Altzeilen scheitern an fehlender `legacy_players`. Ein Ledger muss voll migriert sein. |
| `tests/upgrade2f.test.ts` mit Ledger-Fixture **nach 0006** (`wrangler d1 migrations apply`) | 0 | 2 von 2 |
| `wrangler d1 migrations apply` 0006 auf das befüllte Ledger aus Lauf A → B | 0 | 10 Hände, FK leer |
| Wrangler A2 (2E) → C (neu), neuer Ordner, `--var OPS_TOKEN:<zufällig>` | — | siehe `logs/C-ops.log`, `logs/C-final-check.txt`: 401 ohne/mit falschem Token, 400 bei falschem Raum, Status vor/nach Alarm (7 und 3 Zeilen übertragen), `not halted` 409, wake 200, Pool-Halt und Wiederhalt nach Freigabe. Ledger: alle 9 Altspieler markiert, `counted_players` 0, keine FK- oder Erhaltungsverletzung. |

**Neue offene Entscheidung für Luis:** Wie sollen Altzeilen mit falschem Pool in Matchmaker-Räumen behandelt werden, falls es sie live gibt? Vorschlag: Beim Aktivieren alle Räume mit `outbox_pool_mismatch` über den Ops-Status sichten. Die falsch gebuchten Practice-Zeilen bleiben Practice, für die Instanz endet die Übertragung mit einem kontrollierten review-Halt. Erst danach eine eigene Bereinigung festlegen.
