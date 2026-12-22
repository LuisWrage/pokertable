# PokerTable · Unabhängiges Review des Transports 2F

17.12.2026 · Für Claude und Luis · Review-Branch `codex/review-2f-transport`

**Empfehlung – Transport vorerst nicht aktivieren.** Geprüft wurde `claude/project-thread-ph8n68` bei `310de83761f4739339706c104f53e349b0559ba1` gegen den direkten Elterncommit `d9c4b3c` auf main. Die Übergabe `docs/PokerTable_Codex_Review_2F_Transport.md` wurde vollständig gelesen. Nur Testcode und dieser Bericht liegen zusätzlich auf dem Review-Branch. Kein Merge, Deployment, keine Cloud-Ressource, keine produktive Datenbank oder Live-Migration. Elo und Rake bleiben aus.

## 1 · Entscheidung und Befunde

Eine doppelte Buchung derselben Hand in `hands` ließ sich nicht reproduzieren. Der Schutz des Handdatensatzes reicht aber nicht für die gesamte Transaktion. Auch ein abgewiesener Versuch kann Spieler und Besuche verändern. Daneben akzeptiert der Sender nachträglich veränderte Nutzdaten. Im regulären Testlauf gab es keinen Beleg für verlorene Chips. Die Tests unten trennen den Spielpfad von bewusster Fehlerinjektion.

### Vor Aktivierung beheben

1. **R2 · Konkurrenz kann die falschen Besuche schließen.** `party/persistence/ingest.ts:124–186`. Zwei isolierte Raumstände liefern gleichzeitig dieselbe Instanz, Hand-ID und seq mit unterschiedlichen Teilnehmern. Beide Vorabfragen sehen einen freien Platz. Ein Versuch liefert applied, der andere review. Danach gibt es eine Hand, vier registrierte Spieler und die beiden Gewinnerbesuche sind geschlossen. Die Registrierung läuft vor dem geschützten Hand-INSERT. Ein INSERT mit null Änderungen löst keinen SQL-Fehler und damit keinen Rollback aus. Das ist bei einem einzelnen seriellen Sender seltener, widerlegt aber die behauptete Konfliktgarantie. **Abnahme** für den Verlierer keinerlei Änderungen an Instanz, Spielern, Besuchen, Seasons, Ergebnissen oder Awards. Den Slot im selben Batch vor Änderungen eindeutig beanspruchen oder einen Konflikt im Batch mit einem SQL-Fehler abbrechen und anschließend per Read als duplicate/review/gap einordnen. Auch das Schließen von Besuchen und die Anlage der Instanz schützen.
2. **R1 · Die lokale Quittung wird nicht überprüft.** `party/persistence/outbox.ts:149–161`, `ingest.ts:156–168`. Im Test wurde nur im Outbox-JSON der Big Blind von 10 auf 20 geändert. Der Digest im Raum blieb unverändert. nextDelivery berechnet den erwarteten Digest erneut aus den gesendeten Bytes. Der Empfänger vergleicht somit zwei Berechnungen derselben veränderten Daten. Das Ledger akzeptierte 20 und der Sender bestätigte die Zeile. Für jeden Kopf die unveränderliche Raumquittung laden, Bytes gegen deren Digest prüfen und event_id, instance_id, hand_id, seq sowie Version abgleichen. Fehlende Quittung oder Abweichung muss review auslösen. Kein INNER JOIN, der beschädigte Köpfe unsichtbar macht. Auch einen gültigen, vertauschten Payload prüfen.
3. **R11 und R8 · Pool muss vor dem ersten Deal feststehen.** `worker/index.ts:29–45,68–104`, `party/pokerTable.ts:2744,3160,3288`. Ein kalter Tisch mit Code COMP-BASALT-MRABCDEF vor Matcher-Anbindung konnte im echten Tischcode per direktem Join eine Practice-Hand mit fünf simulierten Teilnehmern abrechnen. Der Test beschleunigt Bot-Ankünfte. Er belegt keinen Vorfall im Live-System. Die Poolbestimmung hängt vom späteren RPC ab. Der isolierte Wechsel einer bestehenden Instanz von practice zu ranked löste korrekt review aus und blockiert die Folge. Pool beim Erzeugen aus dem validierten Raumcode oder persistierter Instanz ableiten, vor dem ersten Join durchsetzen, bei fehlender Zuordnung keine Ranglistenhand starten. Wiederverbindung nach Eviction und verzögertes Directory-RPC testen. Bestehende Fehlzuordnungen getrennt prüfen.
4. **R3 und R6 · Alte Sitzdaten können Besuche verfälschen.** `context.ts:32–63`, `ingest.ts:124–148`. Hand 1 enthält A,B. Hand 2 enthält B,C. Die angenommene Position von C schließt B, obwohl B mitspielt. A bleibt fälschlich offen. Bei einem Kontext mit unbekannter Version 99 werden sogar im Ranked-Beispiel zwei Menschen erfunden. Nur echtes SQL-NULL als Altfall behandeln. Vorhandene Kontexte streng auf Version, Form, Teilnehmer, Art und eindeutige Sitzzuordnung prüfen. Für Altdaten bestehende visit_id zuerst auf ihren Sitz abbilden, alle beteiligten Besuche schützen und ausschließlich freie bzw. sicher zugewiesene Sitze nutzen. Unklare Identitäten nicht für Ranglisten oder Personenzählungen verwenden. Bei unauflösbaren Widersprüchen kontrolliert anhalten.
5. **R4 · Dauerhaft ungültiges Ereignis blockiert die Warteschlange.** `event.ts:47`, `ingest.ts:156–172`, `transport.ts:24–42`. Syntaktisch gültiges JSON `{}` mit passendem Digest wirft beim Zugriff auf Arrays. Der Sender macht daraus error mit erneuter Zustellung. Ein Schema- und Versionscheck vor jeder Feldnutzung muss deterministische Fehler als review klassifizieren. Dasselbe gilt für ungültige Einträge innerhalb eines Kontextarrays. Kein Überspringen der Sequenz.

### Weitere Gegenproben und Betriebsgrenzen

| Test | Ergebnis und konkrete Folge |
|---|---|
| R5 · verspätetes gap | Nach ACK für seq 2 versetzt eine simulierte alte gap-Antwort beide bestätigten Zeilen zurück auf offen. `outbox.ts:170–205` prüft die Aktualität nur beim Erfolg. Alle Antworten in derselben Transaktion an einen noch offenen Kopf und eine gültige Versuchskennung binden. Im normalen seriellen Alarm nicht beobachtet. |
| R7 · Chipkette | Ein absichtlich um 500 erhöhter Start- und Endstack desselben Besuchs in Hand 2 wird ohne Refill akzeptiert. Beide Hände bestehen die Sicht hand_conservation. Pro Hand stimmen Einsatz, Rückgabe und Gewinn. Über Handgrenzen fehlt eine beweisbare Bilanz. Vor Wallet- oder Statistiknutzung echte Refills, Eintritt und Austritt erfassen und Folgestacks abgleichen. Kein Beleg für eine tatsächliche Erhöhung im normalen Spiel. |
| R8 · Poolkonflikt | Bestanden. Review-Halt ohne Teilregistrierung bei echtem FK-Verstoß. Siehe R11 für die Entstehung. |
| R9 und R14 · Restore | Bestanden. Innerhalb der Aufbewahrung wird 1 vor 2 nachgeliefert. Nach Löschung der bestätigten 1 bleibt 2 offen und die Instanz hält an. |
| R10 · 10.000 Zeilen | Bestanden. 10.000 gültige Abrechnungen, 50 Zustellungen, 9.950 offen, 0 bestätigte Zeilen im Raum nach Kapazitätsbereinigung, nächster Kopf 51 und Alarm nach 250 ms. Die früh gelöschten 50 Bestätigungen fehlen für eine Wiederherstellung. Der Test umfasst einen Batch, keinen kompletten Lastlauf mit 10.000 Remote-Buchungen. |
| R12 · Protokolle | Ein synthetischer Marker im Datenbankfehler erscheint in Log und Status. `errorText` kürzt nur, der Halt speichert sogar den ungekürzten Text. Kein Nachweis einer realen Datenpreisgabe. Erlaubte Fehlercodes und neutrale Diagnosen verwenden, gebundene Werte und Spielernamen weglassen. |
| R13 · Backoff | Bei zehn Sekunden simulierter Laufzeit liegt der Folgetermin neun Sekunden in der Vergangenheit. `drain` übernimmt für alle Versuche den Zeitpunkt des Alarmstarts. Frische, injizierbare Uhr nach jeder Antwort verwenden, auch für last_attempt_ms und den nächsten Alarm. Der Test mit sechs Stunden Ausfall besteht bei sofortigen Fehlern. |

## 2 · Abgleich der zehn Risiken aus Abschnitt 6

| Nr. | Bewertung | Empfehlung |
|---|---|---|
| 1 | Hoch | Im 6+4-Lauf sieben human und fünf ai bei zwei menschlichen Testbesuchen. Die fünf alten Sims sind falsch klassifiziert. R3 zeigt zusätzlich falsche Besuchsschlüsse. Herkunft speichern und historische Zuordnungen isolieren. |
| 2 | Mittel | id-Schlüssel verhindern Gastnamenskollisionen, sichern aber keine Namensrechte. Vor Accounts Normalisierung, Reservierung und kontrollierte Übernahme vorsehen. |
| 3 | Hoch | Austritt und Endstack sind nicht zuverlässig rekonstruierbar. Ein eigenes idempotentes Austrittsereignis mit Reihenfolge sowie Refill-Daten vorsehen. Inferenz ausdrücklich als Schätzung markieren. |
| 4 | Hoch | Poolabweichung reproduziert, R8 und R11. Einmalige unveränderliche Poolwahl und Altbestandsprüfung. |
| 5 | Mittel | outboxDrained prüft synchron den Haltgrund, Speicher und fehlende Hand. Kein doppelter Deal beobachtet, storage_error blieb bestehen. Aufruf über dieselbe Tisch-Queue serialisieren und parallel zu Join, Leave und Pause testen. |
| 6 | Hoch | Kein gesicherter Betriebsweg für Status, Freigabe und erneutes Wecken. resumeInstance allein setzt keinen Alarm. Erst internen, authentisierten und protokollierten Ablauf mit vorheriger Digest-Prüfung schaffen. Keine öffentlichen Steuerendpunkte. Fehlertexte begrenzen und bereinigen. |
| 7 | Hoch | Die Kapazitätsbereinigung kann ganz frische ACKs löschen. Ein Ledger-Restore ohne nachfolgenden Versand kann lange unbemerkt bleiben. Sequenz und Digest zwischen Raum und Ledger periodisch abgleichen, Wiederherstellung und Archivierung planen. Time Travel allein garantiert keine fehlenden Ereignisse. |
| 8 | Mittel bis hoch | Kein Remote-Lasttest. Ein Alarm mit 50 normalen Events löst rund 100 D1-Aufrufe aus, je ein Read und ein Batch, bei Konflikten weitere Reads. Laut D1-Limits 50 pro Aufruf im Free-Tarif, 1.000 im Paid-Tarif, ein Batch zählt einmal. Batchgröße und Zeitbudget adaptiv begrenzen. Backlog, Latenz, tatsächliche Zeilenkosten und Speicher messen. Die Kostenschätzung ist keine Messung. |
| 9 | Vor Rake-Aktivierung hoch | `endHandByFold` berechnet Rake auf committedTotal vor Rückgabe des nicht gedeckten Einsatzes. Heute Rake 0. Vor Aktivierung Fold nach dem Flop mit Überbet testen, nur umkämpften Pot belasten. |
| 10 | Derzeit niedrig | Kein Aufruf von ratingEffectStatements im Transport. Elo bleibt aus. Vor jeder Projektion Identität, Pool, Altbesuche und Deduplizierung absichern. |

Zusätzlich gilt für die Wiederaufnahme, dass der Raum erst bei Zugriff auf den lazy Getter oder durch einen vorhandenen Alarm aufwacht. Die 0004 läuft dann lokal im Raum. Ein unbesuchter Alt-Raum ohne Alarm leert sich durch ein Deployment allein nicht. Der Wake nach dem lokalen Commit ist asynchron. Ein Ausfall zwischen Commit und Alarmsetzung ist durch einen erneuten Zugriff abgedeckt, für dauerhaft inaktive Räume fehlt eine verlässliche Nachholung. Die Plattform hat pro Objekt einen Alarm und begrenzte automatische Wiederholungen bei geworfenen Fehlern. Den früheren Termin schützen, Fehler beim Setzen erfassen und Wiederanlauf auch ohne neuen Spieler planen.

Referenzen für die Betriebsgrenzen sind [D1 Limits](https://developers.cloudflare.com/d1/platform/limits/) und [Durable Objects Alarms](https://developers.cloudflare.com/durable-objects/api/alarms/).

## 3 · Testprotokoll und echte Exit-Codes

Windows, Node 24.21.0, Vitest 5.1.2, Python 3.12 über `python`, Wrangler 4.173.1. Tests auf GitHub in `8c28a1c`. Der Ausgangsstand wurde vor den zusätzlichen Tests geprüft. Eine leere Exit-Angabe bedeutet, dass kein abschließender Prozesscode beobachtet wurde.

| Befehl | Exit | Befund |
|---|---:|---|
| `git diff --check d9c4b3c 310de83` | 0 | 20 geänderte Dateien im Vergleich |
| `npx --no-install tsc --noEmit` | 0 | vor und nach den Review-Tests |
| `npx --no-install tsc --noEmit -p worker/tsconfig.json` | 0 | vor und nach den Review-Tests |
| `npx --no-install vitest run` auf 310de83 | 0 | 852 bestanden, 2 optionale Simulationen übersprungen, 55 Dateien. Alle 13 2F-Tests enthalten. |
| `npm run build` | 0 | vor und nach den Review-Tests, bekannte 500-kB-Warnung |
| `python scripts/qa/schema.py -v` | 0 | zweimal 5 von 5 bestanden |
| `npx --no-install vitest run` auf dem Review-Branch | 0 | 852 bestanden, 18 übersprungen. Hinzu kommen 14 explizite Gegenproben und 2 lokale Datenbanktests, separat ausgeführt. |
| `REVIEW_2F=1 npx --no-install vitest run tests/transportReview2f.test.ts --reporter=verbose` | 1 | zuerst 7 rot von 10, erweitert 10 rot und 4 grün von 14. R8, R9, R10, R14 grün. |
| `npx --no-install vitest run tests/upgrade2f.test.ts --reporter=verbose --disableConsoleIntercept` mit drei Pfaden unten | 0 | 2 von 2 bestanden. Ein früher Versuch mit einfacher SQLite-Dateikopie ohne WAL endete mit 1, da die Tabelle hands fehlte. Danach konsistentes SQLite-Backup und 1 von 1, mit zweiter Probe 2 von 2. |

### Lokaler Wrangler-Lauf mit Bestandsdaten

A und B wurden aus Git-Archiven der exakten Quellstände getrennt vorbereitet. Alle Verbindungen auf Loopback beschränkt, keine Cloud-Anmeldedaten im Testprozess, Metriken deaktiviert. Lokale CLI über Node, Worker-Name in der temporären Konfiguration für beide Phasen identisch, damit Miniflare denselben Raum findet. Kein Cloud-D1 angelegt.

| Schritt | Exit | Ergebnis |
|---|---:|---|
| A · `wrangler dev --local --ip 127.0.0.1 --port 8787 --config wrangler.jsonc --persist-to <run1>` | 1 | esbuild durfte ein übergeordnetes Verzeichnis nicht lesen. Auch der erste Versuch mit vorab gebautem Bundle und --no-bundle endete mit 1. |
| A und B · Vite-SSR-Build aus `worker/index.ts` | 0 | beide Bundles erstellt, nur Testumgebung |
| `wrangler d1 migrations apply LEDGER_DB --local --config wrangler.ledger-local.jsonc --persist-to <data>` | 0 | Lokaler Miniflare-Simulator, globale 0001 bis 0004 erfolgreich. Separater leerer Ledger-Snapshot für beide Tests. |
| A · lokaler Wrangler mit vorgebautem Bundle, esbuild-Formaterkennung über stdin | — | Worker startete, HTTP 101, eine abgeschlossene Hand in der echten Raum-SQLite mit 0001–0003 nachgewiesen. |
| A · `node scripts/qa/ledger-play.mjs COMP-BASALT-LEDGR1 6` | — | Die automatische Sicherheitsprüfung stoppte den laufenden Prozess wegen eines Verbindungsversuchs zu dc.services.visualstudio.com und möglicher Übermittlung von Ausführungsmetadaten. Kein erfolgreicher Abschluss belegt. |
| B · Wrangler GET, vier weitere Hände und harter Abbruch | — | nicht gestartet. Den vollständigen WebSocket- und Kill-Test in einer isolierten Umgebung ohne diese Telemetrie nachholen. |

**Ersatzmessungen ohne Netzwerk.** Erstens das echte Raumfile aus A per SQLite-Backup schreibgeschützt eingelesen, Raum-0004 auf der Kopie ausgeführt und den Original-Worker über Main.onRequest und Main.onAlarm aufgerufen. Host, Alarm und D1-Adapter sind simuliert. Die eine Hand wurde mit übereinstimmendem Digest und korrekter Bilanz übertragen.

Zweitens im Offline-Test sechs neue Bestandszeilen mit dem PokerTable-Code aus d9c4b3c erzeugt. Raumdatenbank geschlossen und wieder geöffnet. Mit 2F, Main.onRequest und ausgelöstem Alarm ohne neue Hand sechs Altzeilen in eine Kopie des per Wrangler migrierten Ledgers übertragen. Vier weitere Hände mit 2F abgerechnet und die Raumdatei erneut geöffnet. Ergebnis sind seq 1–10, keine offene Outbox-Zeile, sechs alte NULL-Kontexte, vier neue Kontexte und unveränderte alte Settlements und Payloads. Alle zehn Digests stimmen in beiden Datenbanken, kein FK-Fehler, Rake 0 und keine Verletzung der Erhaltungssicht. Die Uhr und die Plattform wurden simuliert. Schließen und Wiederöffnen ist kein harter Prozessabbruch.

### Wiederholung durch Claude

Für die beiden Upgradetests werden Pfade zu lokalen Testdaten benötigt. `QA_2E_SOURCE` ist der absolute Pfad zum Export von d9c4b3c mit party und src. `QA_2F_EMPTY_LEDGER` ist die leere lokale SQLite-Datei nach den vier Wrangler-Migrationen, `QA_2E_ROOM` die lokale SQLite-Datei eines 2E-Raums mit mindestens einer Hand und 0001 bis 0003. Keine metadata.sqlite verwenden. Die Tests sichern die Eingabedatenbanken per SQLite-Backup und arbeiten auf temporären Kopien. Die zwei Tests laufen nur mit den jeweiligen Variablen. In PowerShell Umgebungsvariablen vor dem Aufruf über `$env:REVIEW_2F='1'` bzw. die drei Pfade setzen.

Zuerst R1–R4, R6 und R11 beheben. R5 und R13 gemeinsam mit dem Wiederanlauf testen. Für R7 die gewünschte Bilanz über Handgrenzen und den Nachweis der Nachkäufe klären. R12 vor Aktivierung der Logs bereinigen. Anschließend die Gegenproben explizit ausführen und die behobenen Fälle in die reguläre Suite übernehmen. Den offenen echten Wrangler-Lauf A → B im gleichen Persistenzordner und mit derselben DO-Namespace-Kennung vollständig belegen. Getrennt dokumentieren, welche Tests nur mit Simulation liefen. Keine Freigabe für Merge, produktive Bindings, Ressourcen, Migrationen oder Deployment.
