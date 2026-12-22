# PokerTable · Übergabe an Claude Code · Schritt 2C

17.12.2026 · [LuisWrage/pokertable · codex/step-2c-casual](https://github.com/LuisWrage/pokertable/tree/codex/step-2c-casual) · Basis `main` bei `a4e15e927700ba0d1352dff36de1e6689f6e95d3`.

**Freigabestand** – Alle Änderungen liegen auf dem Arbeitsbranch. Kein Merge, kein Deployment, keine Live-Migration, kein D1, keine neuen Cloudflare-Ressourcen. Laut 2B-Nachtrag läuft das Matchmaking auf main bereits mit MatchDirectory. Die Live-Version wurde in 2C weder verändert noch separat abgefragt. Insbesondere das neue Rate-Limit schützt die laufende Version noch nicht. Bei einer separaten Freigabe den ersten Commit für das Limit priorisieren, zusammen mit der Behandlung von HTTP 429 im Client aus dem letzten Funktionscommit.

## GitHub-Commits

| Stand | Änderung |
|---|---|
| `e718d04` | Gleitendes IP-Budget, Schutz gegen rotierende IDs, SQLite-Tests |
| `c994ab8` | Competitive-Abrechnung, Outbox, Potanteile, Wiederholung, Bereinigung |
| `a214d27` | Drift-Studie mit drei Alternativen, ausschließlich im Simulator |
| `6ff49c7` | Handfolge, Zuschauer, Wartehinweis, Kartenrückgabe, Sticker |
| `9e29abc` | Casual-Auswahl, öffentlicher Serverpool, Tischwechsel, Training, öffentliche Projektion |
| `9967c44` | Spielstärke pro Besuch, serverseitige Zuordnung, Stichprobentests |
| `0cf2dbf` | HTTP 429 im Client, Auszahlungen nach Serverrolle, reproduzierbare Regressionstests |

Darauf folgt diese Dokumentation. Vor Arbeitsbeginn den vollständigen Branch holen, die Git-Historie und Abweichungen zu main prüfen und eigene Folgearbeiten in einem separaten Branch sichern. Kein Reset, kein Force-Push.

## 1 · Matchmaking

`worker/matchDirectory.ts` ruft `party/matchmaking/rateLimit.ts` vor dem JSON-Parsing auf. Der Schlüssel basiert auf dem Hash von CF-Connecting-IP. Fehlende Adressen teilen sich ein Budget. Es gibt keinen Rückgriff auf X-Forwarded-For. Der Hash ist ein kurzzeitig gespeichertes Pseudonym. Das Verzeichnis führt die synchronen Abfragen ohne await zwischen Lesen und Schreiben aus. Laufende Budgets überstehen den Neustart. Die Ablaufbereinigung teilt sich den Alarm mit dem Matchmaker.

Je gleitenden 60 Sekunden gelten 90 API-Aufrufe, zusätzlich 30 gültige Sitzanfragen und darin höchstens sechs unterschiedliche IDs pro IP. Die Lobby liest regulär zwölfmal pro Minute und fragt als Wartende zwanzigmal nach. Ein Hold je Spieler-ID bleibt bestehen. Abweisung mit 429, Retry-After und no-store. Der Client behandelt 429 als Pause und startet keinen eigenen Ersatztisch mit Buy-in. Grenzen sind konfigurierbar, noch ohne Auslastungsdaten für geteilte Netze. Die Grenze betrifft /api/match/*, nicht sämtliche WebSocket-Verbindungen. Auf der Testumgebung IP-Weitergabe am Worker-Eingang und die Rücksetzzeit zusätzlich prüfen.

## 2 · Abrechnung

`worker/index.ts` übergibt den vorhandenen SQLite-Speicher an `party/pokerRoom.ts` und `party/pokerTable.ts`. Nur bei einem Competitive-Code werden die Raum-Migrationen aus ROOM_MIGRATIONS angewendet. Private und öffentliche Casual-Tische erzeugen keine solchen Datensätze. Bei einem genehmigten Rollout würde die erste Initialisierung eines Competitive-Raums die lokalen Tabellen anlegen. Die D1-Migrationen bleiben unberührt.

- Der Raum hält den Anfangsstack und eine Besuchs-ID vor den Blinds fest. Das Deck und Hole Cards gehören nicht in die Outbox. `src/engine/pokerEngine.ts` meldet einzelne Gewinnanteile einschließlich ungerader Chips vor dem Zusammenfassen für die Anzeige.
- `completeHand` bildet Bruttoeinsatz, Rückgabe und Nettoauszahlung getrennt ab. Abrechnung und Outbox werden mit `settleHand` im selben transactionSync gespeichert. Endstände werden erst nach diesem Schritt gutgeschrieben. Ein fehlgeschlagener Versuch verwendet nach drei Sekunden dieselben Daten einschließlich Zeitstempel. Gleiches Ereignis nach verlorener Bestätigung ergibt genau eine Zeile. Tests simulieren beide Seiten der Commit-Grenze.
- `party/persistence/outbox.ts` hält bestätigte Nutzdaten sieben Tage vor, löscht je Lauf maximal 128 und schont angehaltene Instanzen. Abrechnungen, Sequenzen und unbestätigte Datensätze bleiben erhalten. Bereinigung alle 32 Hände und bei einem Wartungsalarm. Ohne Transport kein periodischer Versand und kein Wiederholungsalarm für unzugestellte Zeilen. Der Alarm-Einstieg ist vorbereitet. Später muss der Transport explizit angeschlossen und der erste Alarm nach dem Commit gesetzt werden.
- **Grenzen** – Die Warteschlange wächst bis zur Freigabe eines Abnehmers. Vor einem Rollout Aufbewahrungsbudget, Monitoring und Verhalten bei dauerhaftem Speicherfehler prüfen. Bei dauerhaftem Schreibfehler wartet die Hand auf die Wiederholung. Eine vollständige Wiederherstellung laufender Hände oder Sitzungen nach Prozessverlust ist nicht implementiert. Die Abrechnung verwendet die serverseitigen Sitz- und Besuchs-IDs. Keine globale Kontoauflösung, keine Synchronisierung mit RP. Nachträgliche Ausstiege nach dem Abrechnungszeitpunkt erfordern später einen getrennten Besuchsabschluss. Es gilt der bisherige Null-Rake-Modus.

## 3 · Wertung

Siehe [rating-drift-2C.md](rating-drift-2C.md) für Messwerte, Berechnung und Kriterien. `party/rating/drift.ts` verwendet ausschließlich im Testlauf eine abgeleitete RatingEngine. Der Standardlauf aus 2B bleibt reproduzierbar. Vergleich mit Seed 20270101 und identischen 270.000 Spielerhänden. Die Studie schließt zum Vergleich alle Restblöcke. Der unveränderte Standard aus 2B endet ohne diesen letzten Abschluss.

| Modell | Drift vor Reset | Nach Reset | SD | Korrelation mit Spielstärke |
|---|---:|---:|---:|---:|
| Referenz | −10,1662 | −5,0832 | 27,07 | 0,8681 |
| A · Mittelwert beim Reset korrigieren | −10,1662 | 0 | 27,07 | 0,8681 |
| B · +0,009 je Hand beim Blockabschluss | −0,0386 | −0,0193 | 27,07 | 0,8680 |
| C · paarweise Gegenbuchung | 0 | −0,000021 | 13,04 | 0,9219 |

C ist der Kandidat für weitere Tests. Er benötigt eine Kalibrierung der Ligagrenzen und eine Regel für Rundungsreste beim Reset. Keine Korrektur oder produktive Wertung aktivieren. Keine Änderung der Spielerkonten oder Hintergrundsimulation.

## 4 · Tisch und Sticker

- In `party/pokerTable.ts` verlangte canDeal einen spielbereiten Menschen in jeder Hand. Das blockierte die Folgehand trotz mehrerer aktiver Gegner. Nach Spielbeginn reichen zwei berechtigte Spieler mit Chips, solange jemand autorisiert zuschaut. Das gilt auch bei einem menschlichen Sitz mit null Chips. Ein beendeter Competitive-Besuch allein hält keinen Tisch offen. Ohne Publikum endet die laufende Hand, dann ruht der Tisch. Der private Tisch startet weiterhin erst nach seinem normalen Startsignal.
- `RoomShell.tsx` zählt spielbereite Plätze für den Wartehinweis. `MobilePortraitTable.tsx` schließt den Sticker-Bereich nicht mehr im Effekt zum eigenen Zug. Desktop-Mausbewegungen starten keine Schließfrist. Auswahl, Umschalten, Außenklick und Escape schließen weiterhin. In `Seat.tsx` entfällt der All-in-Rahmen bei zurückgezahltem Stack. Der Spielstatus bleibt für die Runout-Regeln unverändert.
- Gemischte Räume verwenden neutrale IDs. Die öffentliche Projektion in `src/engine/pokerEngine.ts` entfernt interne Rollen aus Sitzen und Ledger sowie die bisher nur von Systemprofilen gelieferten Rahmen. Private Übernahmen behalten isBot. Bot-Auszahlungen werden direkt anhand der internen Rolle abgefangen. Keine DB-Spalte für den Klassiktyp. Die Spielrolle bleibt im Raum. Der allgemeine Hinweis im öffentlichen Einstieg und beim Zuschauen erklärt, dass auch unmarkierte Plätze KI sein können. Kein Versprechen, dass Verhalten oder historische Testfunktionen keine Rückschlüsse erlauben.

## 5 · Casual und Spielstärke

- `CasualDock.tsx` bietet die beiden Wege privat und öffentlich. Codebeitritt, letzte Räume, Passwort, Optionen und markierte Trainingsbots befinden sich im privaten Bereich.
- POST /api/match/watch sucht über `party/matchmaking/casualPool.ts` im vorhandenen Verzeichnis einen laufenden Tisch mit freiem Platz. Nur Beobachterzahl, Belegung und laufende Hand werden gemeldet. Die Auswahl schließt den vorigen Code aus. Keine Sitzreservierung beim Zuschauen. Kurzfristig geteilte neue Tische, maximal 128 Einträge und Verfall nach 120 Sekunden ohne Meldung. Das Verzeichnis liegt im RAM. Die Rauminstanz entscheidet über den Sitz in ihrer Warteschlange. Falls ein anderer schneller ist, zeigt der Client einen vollen Tisch und bietet den Wechsel an.
- `CASUAL-XXXXXXXX` ist serverseitig fest auf sechs Plätze, 5/10, 1.000 Chips, 25 Sekunden, ohne Host eingestellt. Eine kalte Runde startet bei der ersten Verbindung mit zwei oder drei Gegnern. Bis zu 24 legale Bot-Aktionen führen auf dem tatsächlichen Deck zu einer zufälligen Zielstraße. Frühe Folds und Showdowns bleiben möglich. Der Raum sendet den echten erreichten Zustand. Keine permanent vorgewärmten Räume. Das laufende Spiel nutzt reguläre Timer, kein zweiter Nachfüllmechanismus. Nachrücken bis höchstens fünf belegte Plätze durch den Automatismus. Menschen dürfen den sechsten nutzen. Wer während der Hand einsteigt, erhält erst beim nächsten Deal Karten.
- Zweig `RoomShell.tsx` und `src/styles/publicCasual.css` mit Mitspielen und Nächster Tisch. Wechsel ist für Zuschauer vorgesehen. Sitzende verlassen vorher ihren Platz. Leerer Stack im öffentlichen Casual erlaubt nach Handende einen festen Nachkauf von 100 BB über das bestehende Spielgeldsystem. Das Host-Freigabefenster würde dort mangels Host hängen. Keine Änderung an der Ranked-Ökonomie. Der öffentliche Raum gibt Sitze nach einem Verbindungsabbruch spätestens nach der laufenden Hand frei. Kurze Netzunterbrechungen außerhalb einer Hand haben hier noch keine eigene Kulanzzeit.
- Private Füllbots tragen BOT und behalten die klassische Entscheidungslogik. Öffentlich ist bei 28 % der neu erzeugten Räume ein einzelner Platz für die klassische Variante vorgesehen. Diese reagiert nach 700–950 ms und sendet keine spontanen Emotes. Unmarkiert bedeutet ausdrücklich keine Garantie für einen menschlichen Spieler.
- In `party/config/balancing.config.ts` und `party/botSkill.ts` wird die Spielweise pro Besuch gezogen. Öffentliches Casual und Basalt nutzen 75 % lockere Profile, Aizome und Hinoki 36 %, Shogun 7 %. Künftige verifizierte Elo-Grenzen sind 1.300 und 1.650. Aktuell gibt es keine verifizierte Elo-Quelle, deshalb gilt die feste Tischstufe. Profil-RP aus dem Browser sind kein Skill-Nachweis. Der klassische private Modus behält seine Regeln. Die Engine verwendet nur eigene Karten, Board, Position, legale Aktionen und Einsätze. Schwächere Profile weichen bei günstigen Preisen öfter vom Fold ab, spielen unpassende Draws häufiger, bluffen und streuen ihre Größen. Danach folgt erneut die Legalitätsprüfung.
- Im Test mit Seed 72 und je 2.000 Profilen waren 1.513 / 705 / 148 locker. Mit 7♦ 2♣ in früher Position stiegen 727 / 96 / 2 ein. In der vorgegebenen River-Szene ohne Treffer zahlten 494 / 66 / 3. Das sind zwei konkrete Szenen, keine allgemeine VPIP oder gemessene Gewinnrate.

## 6 · Tests und Grenzen

Windows, Node 24.21.0. Lokale Befehle mit den vorhandenen Projektabhängigkeiten. Die zwei TypeScript-Befehle wurden über die lokalen Binärdateien ausgeführt.

| Prüfung | Ergebnis |
|---|---|
| `npx tsc --noEmit` und `npx tsc --noEmit -p worker/tsconfig.json` | beide erfolgreich |
| `npm test` | 823/823 in 49 Dateien |
| `npm run build` | erfolgreich, bekannte Vite-Warnung über 500 kB |
| `python scripts/qa/schema.py -v` | 5/5 mit lokalem SQLite |
| `npx vitest run tests/ratingDrift.test.ts --silent=false --reporter=verbose` | alle vier Tests bestanden, acht Messreihen |
| `node scripts/qa/match-e2e-local.mjs`, BASE auf Loopback-Port 8787 | Testclient erfolgreich mit dem Worker aus dem Casual-Zwischenstand vor Skill- und QA-Nachträgen, vor der zusätzlichen Wire-Assertion. Doppelklick, anderer Sitz, WebSocket, verbrauchter Hold, 3/6, Preflop und 0 isBot-Flags beobachtet. Siehe Einschränkung unten. |
| `node scripts/qa/lobby-match.mjs`, QA_DIST auf dist | Teillauf auf Zwischenstand. 93 erfolgreiche Einzelprüfungen im Log, keine protokollierte fehlgeschlagene Assertion. Auswahl und Textprüfung bei neun Größen sowie 404-Fallback. Reserviert und Warten nicht vollständig gelaufen. |
| `node --check` für casual-2c, lobby-casual, lobby und webkit | Syntax geprüft. Die neuen UI-Szenen wurden nicht im Browser abgenommen. |

Wrangler dev konnte beim lokalen Bundeln ein Windows-Elternverzeichnis nicht lesen. Für den separaten WebSocket-Test wurde der Worker mit Rolldown gebündelt und mit dem in Wrangler enthaltenen Miniflare auf 127.0.0.1 und zwei lokalen SQLite-DO-Klassen ausgeführt. Kein externer Worker und keine echten Spieler. Die automatische Sicherheitsprüfung stoppte den Browserlauf und später den lokalen Serverprozess wegen einer ausgehenden Telemetrieverbindung zu einem nicht freigegebenen Host. Der lokale WebSocket-Testclient war zuvor mit Exit 0 fertig. Kein abschließender vollständiger E2E-Test des letzten Commits, kein WebKit, kein echtes iOS und keine visuellen Nachweise für das neue Menü. Die neuen Casual-Abläufe sind durch Vitest mit der realen Tischklasse und virtueller Uhr abgedeckt. Der AFK-Test nutzt nun eine vom Bot-Zufall unabhängige reproduzierbare Kartenreihenfolge.

## 7 · Nächster konkreter Auftrag an Claude

1. Prüfe den vollständigen Diff zu a4e15e9. Untersuche besonders den ersten Schreibvorgang pro Raum, Wiederanlauf nach Eviction, Speicherwachstum ohne Versand, Test-AFK-Funktion und das Freigeben getrennter Casual-Sitze. Teste HTTP 429 mit Retry-After und kontrolliere, dass kein automatischer Buy-in folgt. Prüfe die Kosten des Vorlaufs und die echten Spielstatistiken je Stufe über viele Seeds.
2. Führe in einer geeigneten lokalen Testumgebung ohne externe Telemetrie die obigen Befehle erneut aus. Für den WebSocket-Lauf `npx wrangler dev --local --config wrangler.matchmaking-local.jsonc --port 8787` und `node scripts/qa/match-e2e-local.mjs`. Ergänze einen realen Wechsel zwischen zwei lokalen öffentlichen Räumen mit zwei Clients. Prüfe Abbruch beim Wechsel, Doppeltipp, Zurück, Netzabbruch, leeren Stack, Nachkauf und sechs menschliche Plätze.
3. Setze QA_DIST auf das gebaute dist. Starte `node scripts/qa/lobby-match.mjs`, `node scripts/qa/casual-2c.mjs` und `node scripts/qa/lobby-casual.mjs 375x667,667x375,393x852,852x393,402x874,874x402,440x956,956x440,1440x900`. Der neue Test verwendet eine simulierte WebSocket-Verbindung zum echten Tisch und prüft beim Wechsel nur die Route. Vergleiche zusätzlich in WebKit und auf echtem iOS. Achte auf Überlappungen der BOT-Markierung, Safe Areas, Querformat, aktiven Zug mit offenen Stickern und den leeren Stack. Korrigiere bestätigte Fehler im Folgebranch und dokumentiere die Nachweise.
4. Übergebe an Codex mit `docs/PokerTable_Codex_Uebergabe_2D.md`, GitHub-Link, SHA, tatsächlichen Testergebnissen und offenen Entscheidungen. Kein Merge, Deployment, keine neue Ressource oder Live-Migration ohne ausdrückliche Freigabe. Die Wertung bleibt isoliert.
