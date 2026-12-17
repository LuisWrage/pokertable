# PokerTable · Übergabe an Claude · Schritt 2C

Stand 17.12.2026 · [codex/step-2c-core](https://github.com/LuisWrage/pokertable/tree/codex/step-2c-core) · Basis [main bei a4e15e9](https://github.com/LuisWrage/pokertable/commit/a4e15e927700ba0d1352dff36de1e6689f6e95d3) · letzter Funktions- und Teststand `da71045`.

## Umfang und Freigabe

Dieser Branch enthält ausschließlich den Auftrag zu Matchmaking, lokaler Abrechnung und Ratingvergleich. Die ersten drei Commits stammen direkt von a4e15e9 und sind mit dem früheren Branch `codex/step-2c-casual` identisch. Dessen Casual-, Bot- und Sticker-Änderungen sind hier ausgeklammert. Bitte den Branch beim Öffnen dieser Datei prüfen. Beide Branches enthalten eine eigene Übergabe unter demselben Pfad. Die gemeinsame Historie einmal integrieren und die späteren Änderungen vor einer Zusammenführung vergleichen.

Der Nachtrag in der 2B-Übergabe ist maßgeblich. MatchDirectory ist bereits in main gebunden und /api/match/* laut Übergabe live. Keine Abfrage oder Änderung des Produktionssystems in diesem Durchlauf. Keine Freigabe für Merge, Deployment, Live-Migration, neue Ressourcen, D1-Versand oder Aktivierung der Wertung. Insbesondere das neue Rate-Limit wirkt noch nicht auf der laufenden Version.

## Commitfolge

| GitHub | Änderung |
|---|---|
| [e718d04](https://github.com/LuisWrage/pokertable/commit/e718d04) | Rate-Limit in MatchDirectory und SQLite-Tests |
| [c994ab8](https://github.com/LuisWrage/pokertable/commit/c994ab8) | Competitive-Abrechnung, Outbox, Potanteile, Wiederholung und Bereinigung |
| [a214d27](https://github.com/LuisWrage/pokertable/commit/a214d27) | Isolierter Vergleich der drei Ratingkorrekturen |
| [6d33829](https://github.com/LuisWrage/pokertable/commit/6d33829) | Behandlung von HTTP 429 in der Lobby, Tests des Worker-Handlers und zwei Browserfälle |
| [da71045](https://github.com/LuisWrage/pokertable/commit/da71045) | Drei ungleiche All-ins bis SQLite, Pruning-Grenzen, reproduzierbare Kartenausgabe in Competitive-Tests |

Darauf folgt nur der Commit dieser Datei. Für eine getrennt freigegebene Absicherung des Matchmakings gehören e718d04 und 6d33829 zusammen.

## 1 · Schutz des Matchmakings

`worker/matchDirectory.ts` belastet vor der Body-Auswertung ein gemeinsames Budget für alle Match-Routen. `party/matchmaking/rateLimit.ts` führt pro Hash von CF-Connecting-IP ein gleitendes 60-Sekunden-Fenster im SQLite-Speicher des vorhandenen Verzeichnisses. Lesevorgang und Belastung liegen ohne await hintereinander. Fehlende Adressen teilen einen eigenen Schlüssel. X-Forwarded-For ist keine Ausweichquelle. Ein Hash ist ein Pseudonym. Der Verzeichnisalarm entfernt abgelaufene Budgets in begrenzten Läufen.

Gewählte Startwerte pro Minute und IP sind 90 Anfragen insgesamt, 30 gültige Platzanfragen und darin höchstens sechs verschiedene Spieler-IDs. Ein Hold je Spieler-ID bleibt bestehen. Listenabrufe alle fünf Sekunden und Warteschlangenabrufe alle drei Sekunden passen unter diese Grenzen. Gemeinsame IPs können früher an die Grenze kommen. Vor einer breiten Freigabe anhand realer Last überprüfen.

Bei Überschreitung antwortet der Worker mit 429, RATE_LIMITED, Retry-After und no-store. `src/competitive/matchClient.ts` und `src/components/competitive/CompetitiveLobby.tsx` sperren den Start während der Pause. Eine 429 löst keinen lokalen Ersatzraum und keinen Buy-in aus. Bei ausgeschaltetem Matchmaking bleibt der bisherige 404-Ablauf bestehen. Direkte WebSocket-Routen sind nicht Bestandteil dieses HTTP-Budgets.

## 2 · Abrechnung und Outbox

- `worker/index.ts` reicht den Raum-Speicher über `party/pokerRoom.ts` an `party/pokerTable.ts` weiter. Nur Competitive initialisiert die bestehenden ROOM_MIGRATIONS. Ein freigegebener Rollout würde die Tabellen beim ersten Öffnen dieser Räume lokal anlegen. Es wurden keine produktiven Migrationen ausgeführt.
- Vor den Blinds werden Startstack und Besuchs-ID erfasst. `src/engine/pokerEngine.ts` meldet die Gewinnanteile je Pot vor dem Zusammenfassen für die Anzeige. Eine Rückgabe wird separat vom Bruttoeinsatz und den Gewinnen erfasst.
- In completeHand schreibt settleHand aus `party/persistence/outbox.ts` Abrechnungszeile und Outbox-Zeile in einem transactionSync. Erst nach Erfolg werden Gewinne im Raum gutgeschrieben. Ein fehlgeschlagener Versuch verwendet nach drei Sekunden dieselben Daten einschließlich Abschlusszeit. Idempotenz über Instanz, Hand und Digest. Die Ausfalltests decken Rollback vor Commit und eine verlorene Bestätigung nach Commit ab.
- Die neue Dreierhand mit 2.000, 1.500 und 1.000 Chips ergibt 3.000 Hauptpot, 1.000 Nebenpot und 500 Rückgabe. Die gespeicherten und sichtbaren Endstände ergeben zusammen 4.500. Die Rückgabe ist kein Gewinn.
- Bestätigte Outbox-Zeilen bleiben sieben Tage verfügbar. Pro Durchlauf verschwinden maximal 128. Angehaltene Instanzen und unbestätigte Zeilen bleiben erhalten. Abrechnungen, Sequenz und Dublettenerkennung überleben das Pruning. Die Bereinigung läuft alle 32 Hände und bei einem Wartungsalarm. Der Alarm-Einstieg ist vorhanden. Es ist kein Transport registriert und es werden für ausstehende Nachrichten keine Versandalarme erzeugt. Bei späterer Aktivierung muss der erste Versandalarm explizit nach dem Commit gesetzt werden.

**Betriebsgrenzen** – Ohne Empfänger wächst der Bestand unzugestellter Zeilen. Vor Freigabe Speicherbedarf, Überwachung und Eskalation bei dauerhaftem Schreibfehler planen. Die Hand wartet bei anhaltendem Speicherfehler auf eine erfolgreiche Wiederholung. Eine vollständige Wiederherstellung laufender Hände und Sitzungen nach Prozessverlust ist nicht enthalten. Die Tests simulieren Transaktionsfehler und verlorene Bestätigungen. Identitäten sind raumlokal. Das System arbeitet mit dem bisherigen Null-Rake-Modell.

## 3 · Entscheidung zur Drift

[Details und Modellgrenzen](rating-drift-2C.md). Seed 20270101, 240 Personen, 30 Tische, 45.000 Tischhände und 270.000 Spielerhände je Lauf. Gleiche Zufallsfolge je Ausstiegsquote. Alle Restblöcke werden am Messende geschlossen, wodurch die Referenz geringfügig vom ursprünglichen 2B-Lauf abweicht. Die Chipbilanz war in allen acht Simulationen null.

| Modell | Drift vor Reset | Nach Reset | Standardabweichung vor Reset | Korrelation mit Spielstärke | Drift vor Reset bei 10 % Ausstiegen |
|---|---:|---:|---:|---:|---:|
| Referenz | −10,1662 | −5,0832 | 27,07 | 0,8681 | −11,7176 |
| A · Mittelwertkorrektur beim Reset | −10,1662 | 0 | 27,07 | 0,8681 | −11,7176 |
| B · +0,009 je Hand beim Blockabschluss | −0,0386 | −0,0193 | 27,07 | 0,8680 | −1,5914 |
| C · paarweise Gegenbuchung | 0 | −0,000021 | 13,04 | 0,9219 | 0 |

Drift in Punkten je Person gegenüber 1.200. Standardquote 2 %. A korrigiert erst am Saisonende. B reagiert empfindlicher auf viele Ausstiege. Bei C bucht jedes Paar exakt gegenläufige Milli-Punkte. Sichtbar werden die Änderungen beim jeweiligen Blockabschluss. Der separate Soft-Reset hinterlässt im Standardlauf insgesamt fünf Milli-Punkte Rundungsdifferenz. C ist der aussichtsreichste Kandidat für weitere Simulationen. Vor einer Entscheidung zusätzliche Seeds, mehrere Saisons, unterschiedlich hohe K-Werte und die deutlich geringere Streuung an den Ligagrenzen prüfen. Keine Alternative aktiviert.

## 4 · Befehle und tatsächliche Ergebnisse

Windows, Node 24.21.0, lokale Projektabhängigkeiten. Die npx-Befehle wurden über die bereits installierten Programme unter node_modules/.bin ausgeführt.

| Befehl | Ergebnis auf diesem Branch |
|---|---|
| `npx tsc --noEmit` | Exit 0 |
| `npx tsc --noEmit -p worker/tsconfig.json` | Exit 0 |
| `npm test` | 820 von 820 Tests in 48 Dateien |
| `npm run build` | Exit 0, Vite meldet den bekannten Chunk über 500 kB |
| `python scripts/qa/schema.py -v` | 5 von 5 bestanden |
| `npx vitest run tests/ratingDrift.test.ts --reporter=verbose --silent=false` | Vier Tests bestanden, acht Messreihen reproduziert |
| `node --check scripts/qa/lobby-match.mjs` und `node --check scripts/qa/match-e2e-local.mjs` | Syntax in beiden Fällen gültig. Vollständige Browser- und WebSocket-Abnahme dieses Branches ausstehend. |

`tests/matchDirectory.test.ts` führt den echten HTTP-Handler mit lokalem SQLite, simulierter Hostumgebung und simulierten Raumaufrufen aus. Getestet sind gemeinsames Budget, Ablauf, zweite IP, Neustart, 429-Header, Doppelklick, Abbruch und Identitätswechsel. `tests/matchmakingRoom.test.ts` prüft das Zusammenspiel mit der echten Raumklasse im Prozess.

**Browsergrenze** – Die automatische Sicherheitsprüfung stoppte beim früheren Lauf die Browserprüfung und später den lokalen Serverprozess wegen einer ausgehenden Telemetrieverbindung zu einem nicht freigegebenen Host. Auf dem früheren Casual-Zwischenstand protokollierte die Competitive-Lobby 93 erfolgreiche Einzelprüfungen einschließlich der neun Größen und des 404-Falls. Der damalige WebSocket-Testclient war unter Miniflare erfolgreich. Diese Ergebnisse gelten nicht als Abnahme des separaten Core-Branches. Die neuen 429-Browserfälle sind noch offen.

## 5 · Nächste Prüfung für Claude

1. Prüfe den Diff ab a4e15e9, insbesondere die Übergabe von CF-Connecting-IP, das Zurücksetzen des Fensters, die Raum-Initialisierung und die Ausfallbehandlung. Bei einer separaten Übernahme der Schutzmaßnahmen die beiden dazugehörigen Commits gemeinsam testen.
2. In einer isolierten Umgebung ohne externe Telemetrie den Build erstellen, QA_DIST auf den absoluten dist-Pfad setzen und `node scripts/qa/lobby-match.mjs` ausführen. Die Szenen für Reservierung, Warten, Abbruch und 429 bei Liste und Platzanfrage ausdrücklich prüfen. Anschließend lokal `npx wrangler dev --local --config wrangler.matchmaking-local.jsonc --port 8787` und in einem zweiten Terminal `node scripts/qa/match-e2e-local.mjs`. Keine Produktionsdaten verwenden.
3. Vor einer produktiven Freigabe das Speicherwachstum ohne D1-Empfänger bewerten. Die Ratingentscheidung bleibt bei Luis. Keine Änderung an der Live-Umgebung ohne ausdrückliche Freigabe.
