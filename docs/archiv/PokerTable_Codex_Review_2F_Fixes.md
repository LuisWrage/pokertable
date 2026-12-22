# PokerTable · Unabhängiges Review der 2F-Fixes

21.12.2026 · Basis `main` bei `269225c544ffe248bf617e0f9cc7e2dd30c0d2f8` · Branch `codex/review-2f-fixes` · [Testcommit 0daaec6](https://github.com/LuisWrage/pokertable/commit/0daaec6f0c84e01afa9cc4ee679463df870ed65c)

**Empfehlung für Luis – Transport vorerst live lassen.** Im normalen Versand, bei konkurrierender Zustellung und im lokalen Absturztest habe ich weder eine Doppelbuchung noch eine verlorene abgerechnete Hand oder einen Chipverlust nachgewiesen. Abschalten würde die Zustellung für alle Räume unterbrechen. Ab 10.000 Outbox-Zeilen kann ein Raum keine weitere Hand beginnen, wenn kein Platz freigegeben wird. Ein betroffener Altbestand braucht eine gezielte Reparatur. Ein globaler Stopp löst diesen Konflikt nicht.

**Dringend vor höherer Last** die Chip-Abfrage ersetzen, Halts und Alarmfehler überwachen und den Freigabeweg absichern. Bei einem bestätigten falschen Chipabschluss, widersprüchlichen Quittungen für dieselbe Hand oder wiederholten Datenbankausfällen mit wachsendem Rückstand den betroffenen Versand stoppen und die Raumdaten sichern. Bei systemweiter Inkonsistenz den gesamten Transport pausieren. Bis zur Klärung keine automatischen Freigaben, keine Umklassifizierung alter Hände und keine Nutzung des Ledgers für Elo, Wallet oder Rake.

Ich habe [die Übergabe einschließlich Abschnitt 6](PokerTable_Codex_Uebergabe_2F_Fixes.md) und [das erste Review](PokerTable_Claude_Review_2F_Transport.md) vollständig gelesen. Der Live-Status stammt aus Luis' Auftrag. Die Prüfung lief ausschließlich lokal. Keine Abfrage der produktiven D1, keine Aussage zur tatsächlichen Zahl betroffener Live-Räume, zum gebuchten Tarif, zur aktiven Secret-Konfiguration oder zur Live-Latenz. Keine Änderung an Anwendung, Migrationen, Bindings oder bisherigen Tests. Kein Merge oder Deployment.

## Ergebnis und Reproduktion

Alle 14 alten Gegenproben laufen unverändert inhaltlich grün. Gegenüber dem früheren Teststand entfielen nur die bedingte Ausführung und der alte Kommentar. Das ist ein belastbarer Fortschritt. Die **25 neuen Fälle** teilen sich in 9 bestandene Kontrollen und 16 fehlgeschlagene Erwartungen. Mehrere Fälle betreffen dieselbe Ursache. Einige sichern gezielt Sonderfälle für künftige Funktionen ab. Der Branch ist mit Absicht rot und nicht zum direkten Merge vorgesehen.

| Datei | Einzelaufruf, zum Beispiel |
| --- | --- |
| [SQLite und Transport](../../tests/ledgerCases.test.ts) | `npx vitest run tests/review2fFixes.test.ts -t 'L1\|L3\|A5'` |
| [Worker mit lokalen RPC-Doubles](../../tests/workerOps.test.ts) | `npx vitest run tests/review2fWorker.test.ts -t 'W2\|W4'` |
| [Lokales D1 mit Wrangler](../../tests/ledgerCost.test.ts) | `npx vitest run tests/review2fCost.test.ts -t 'A4\|C1'` |

Die Kennungen unten lassen sich einzeln mit `-t L1` usw. auswählen. Die senkrechten Striche in den kombinierten Filtern sind reguläre Alternativen. C1 nutzt das QA-Profil, deaktivierte Remote-Bindings, keine Env-Dateien und einen flüchtigen lokalen Speicher.

## Hohe Priorität

### 1 · C1 · Der Aufwand pro Hand wächst bei langen Besuchen quadratisch

[0005](../../migrations/global/0005_ingest_guard.sql#L34) und der effektive Ersatztrigger in [0006](../../migrations/global/0006_legacy_origin.sql#L62) suchen zu jedem früheren Resultat desselben Besuchs erneut das Maximum der Handnummern. Der Index auf `results(visit_id)` verhindert diese Wiederholung nicht.

**Reproduktion.** Sechs gleichbleibende Visits, ein Pot, keine Austritte oder Refills, gültige Chip-Kette. C1 summiert die D1-Metadaten des Vorab-Reads und des Batches, zusätzlich separat das erste Statement. Um Metadaten zu erhalten, liest die Messung dieselbe Ein-Zeilen-Abfrage mit `all()`. Bei Hand 50 sind es 29.198 Reads, bei Hand 100 bereits 118.248. Der Test lässt bis zum Dreifachen zu. Ein separater lokaler Wrangler-Lauf mit jeweils 20 Händen pro Request ging bis 420. Angegeben ist **genau die jeweilige Hand**, kein kumulierter Wert.

| Hand | Reads gesamt | davon Guard in C1 | Writes | Reads im separaten SQL-Versuch |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 92 | 24 | 110 | 104 |
| 20 | 4.568 | 4.471 | 33 | 494 |
| 50 | 29.198 | 29.101 | 33 | – |
| 100 | 118.248 | 118.151 | 33 | 1.934 |
| 200 | 476.348 | – | 33 | 3.734 |
| 400 | 1.912.548 | – | 33 | 7.334 |
| 420 | 2.108.968 | – | 33 | 7.694 |

**Vorschlag für Claude.** Einmal je eingehendem Visit den letzten Stack lesen. Im separaten lokalen Versuch ergab das bei Hand 400 rund 261-mal weniger Reads. Nur die positive Kette wurde so gemessen. Keine Freigabe für eine Migration. Den bestehenden Guard für ungültige Ketten beibehalten, die Refill-Ausnahme separat lösen und in einer neuen Migration testen. Bereits angewandte Migrationen unverändert lassen.

```sql
-- Ersatz für den inneren Vergleich des Chip-Guards, j kommt aus json_each(NEW.results).
(SELECT r.end_chips
 FROM results r JOIN hands h ON h.event_id = r.event_id
 WHERE r.visit_id = json_extract(j.value, '$.visitId')
 ORDER BY h.seq DESC LIMIT 1) <> json_extract(j.value, '$.startChips')
```

Der Versuch behielt für den Vergleich die bisherige Refill-Ausnahme je Visit bei. Vor Übernahme zusätzlich Erstbesuch, unterbrochene Teilnahme, Parallelversand, falschen Stack und Refill testen. Längerfristig ist ein atomar aktualisierter letzter Stand pro Visit günstiger. Die lokale Messung belegt weder einen Live-Timeout noch eine konkrete Rechnung.

**Kosten.** Die gemessene normale Sechserhand führt 36 SQL-Statements in zwei D1-Aufrufen aus. Ein SQL-NULL-Altfall benötigt einen zusätzlichen Read. 50 normale Hände pro Alarm ergeben rund 100 Aufrufe, 50 Altzeilen rund 150, Konflikte können weitere Reads verursachen. [Cloudflare-Limits](https://developers.cloudflare.com/d1/platform/limits/) zählen den Batch als einen Aufruf, mit 50 Aufrufen auf Free und 1.000 auf Paid. Das Budget deshalb tarifabhängig begrenzen. Laut [D1-Preisliste](https://developers.cloudflare.com/d1/platform/pricing/) entsprechen bei vollständig verbrauchten Paid-Inklusivmengen 1.912.548 Reads und 33 Writes etwa 0,001946 USD für diese einzelne Hand, ohne DO, CPU und Speicher. Kurze Besuche kosten deutlich weniger. Den Wert nicht pauschal auf alle Hände hochrechnen. Im Betrieb Reads, Writes und Laufzeit pro Hand nach Besuchslänge auswerten.

### 2 · L1 und L3 · Geschätzte Sitze können den Altbestand dauerhaft blockieren

[legacyContext](../../party/persistence/context.ts#L92) reserviert nur Sitze aktueller Teilnehmer. Die Registrierung schließt einen anderen offenen Besuch auf einem neu vergebenen Sitz. Der Guard hält diesen geschätzten Sitz später für verbindlich.

- **L1** spielt mit SQL-NULL-Kontext A/B, A/C, A/B. B setzt nur eine Hand aus. Für C nimmt der Code trotz vier freier Plätze den Sitz von B und schließt dessen Visit. Die dritte Hand stoppt mit `ingest guard: visit`. Nur die ersten zwei Hände stehen in D1.
- **L3** sendet nach einer Altzeile erstmals denselben Visit mit echtem Sitz 4 statt geschätztem Sitz 0. Die zweite Hand stoppt. Das setzt einen Visit voraus, der den Formatwechsel überlebt. Ein Neustart mit neuen Visit-IDs löst diesen speziellen Fall nicht aus.
- **A5** bestätigt, dass ein nachweislich echter Sitz weiterhin unveränderlich bleiben muss.

**Abhilfe.** Wirklich freie Sitze zuerst verwenden. Die Herkunft je Visit festhalten, unabhängig vom Spieler-Marker. Bei unklarer Belegung keinen Austritt erfinden. Für bereits falsch geschlossene Visits einen überprüfbaren Abgleich mit den unveränderten Raumquittungen planen. Einfaches Resume reproduziert den Konflikt. Die Hand bleibt lokal ausstehend, der Versand aller Folgezeilen dieser Instanz wartet.

### 3 · O1 und O4 · Eine alte Freigabe löscht einen neueren Halt

[checkedResume](../../party/persistence/ops.ts#L19) prüft vor dem asynchronen Ledger-Read. [resumeInstance](../../party/persistence/outbox.ts#L273) löscht danach nur nach Instanz. **O1** hält die Antwort für h1 zurück. Eine zweite Freigabe liefert h1 aus, h2 geht in Review. Die alte Antwort meldet Erfolg und löscht den Halt von h2. **O4** simuliert nach einer Wiederherstellung eine wieder offene h1 vor dem angehaltenen h2. Auch hier wird der falsche Kopf akzeptiert. Diese Fälle heben eine Kontrollsperre auf. Der SQL-Guard bleibt aktiv.

**Abhilfe.** Vor der Abfrage Kopf-ID und Halt-ID gleichsetzen. Nach dem Await in einer synchronen Raumtransaktion Haltgeneration, Kopf, Quittung, Digest und Versuch erneut vergleichen. Nur genau den geprüften Halt bedingt löschen, genau eine geänderte Zeile verlangen und erst dann Retry setzen. Eine Generation schützt auch beim erneuten Halt derselben Event-ID.

### 4 · W2 · Der Operator erhält Erfolg, obwohl kein Alarm gesetzt wurde

Im echten lokalen Worker-Handler mit gültigem Testtoken lässt W2 `getAlarm()` null liefern und `setAlarm()` fehlschlagen. [wakeTransport](../../worker/index.ts#L76) protokolliert den Fehler, [opsWake](../../worker/index.ts#L139) antwortet trotzdem mit HTTP 200 und `alarm set`. Auch Resume kann bereits den Halt entfernt haben. Ein warmer Raum ohne neue Hand hat dann keinen garantierten Weckzeitpunkt.

**Abhilfe.** Fehler an den RPC zurückgeben. Erfolg nur bei nachweislich vorhandenem oder erfolgreich gesetztem Alarm. Bei einem teilweise erfolgreichen Resume den Zustand getrennt ausweisen und eine erneute Weckung ermöglichen. Im Betrieb offene Zeilen ohne Alarm und ohne dokumentierten Halt priorisieren.

## Mittlere Priorität

### 5 · O2 und O3 · Freigabe trotz fehlender Sequenz oder fehlendem Binding

**O2** stellt ein Ledger bis h1 wieder her. Im Raum liegen eine bestätigte h1 und offene h3, h2 fehlt. Der Versand hält korrekt mit Gap. Die Prüfung von `min(seq)` nimmt die frühere h1 als ausreichenden Nachweis und meldet Freigabe. **O3** übergibt gar kein Ledger, auch dann ist die Freigabe erfolgreich. Ein gebundenes, aber nicht erreichbares Ledger wird dagegen korrekt abgelehnt.

**Abhilfe.** Die ganze benötigte Sequenzspanne zwischen Ledger und Kopf auf Vollständigkeit und gültige Quittungen prüfen. Ohne Binding oder belastbare Antwort geschlossen bleiben. Das fehlende Binding ist bei der beschriebenen Live-Konfiguration vor allem für einen späteren Rückbau relevant.

### 6 · P1 · Bekannter Poolkonflikt bleibt ein Betriebsproblem

P1 sendet in einem MR-Raum zuerst eine alte Practice-Hand, dann eine Ranked-Hand. Die erste legt den Pool fest. Die zweite bleibt im Review. Resume meldet Erfolg, danach hält dieselbe Hand erneut. Die fachliche Ablehnung ist korrekt. Der rote Test fordert zusätzlich, den unveränderten Konflikt bereits beim Freigabeversuch zu erkennen. Das ist eine verschärfte Betriebsanforderung gegenüber Abschnitt 6 der Übergabe.

**Abhilfe.** Vor Resume den Pool der Instanz abgleichen. Betroffene Räume auflisten und einzeln klären. `poolMismatch.rows = 0` schließt frühere Konflikte nach dem Pruning nicht aus. Keine historischen Practice-Hände in Ranked umschreiben. Für einen neuen Instanzabschnitt müssten auch offene Visits, Raumcode-Eindeutigkeit, Sequenz und Event-IDs kontrolliert überführt werden. Kein Nachweis eines betroffenen Produktionsraums.

### 7 · I1 · Eine gültige Quittung schützt nicht alle Registrierungsdaten

Zwei Fälle ändern nach dem Settlement ausschließlich `context`. [checkContext](../../party/persistence/context.ts#L35) akzeptiert einen Startstack von 1.234 statt 100.000 oder den fremden Raumcode `unrelated`. Beides wird registriert und quittiert. Der Ergebnisdatensatz des Spielers bleibt bei 100.000. Die Differenz betrifft den Besuchseintritt. Ein falscher Raumcode kann zusätzlich den eindeutigen Index `live_room` blockieren. Getestet ist eine lokale Beschädigung, kein vom Client nachgewiesener Schreibweg.

**Abhilfe.** Für das aktuelle Competitive-Format die vom Erzeuger garantierte Gleichheit von Raumcode und Instanz-ID sowie Kontext- und Ergebnis-Startwert prüfen. Für neue Zeilen einen versionierten separaten Kontextnachweis und ein eindeutiges Herkunftsmerkmal aufnehmen. Alte Payload-Digests unverändert lassen. Heute ist ein nachträglich auf SQL-NULL gesetzter Kontext von einer echten Altzeile anhand der Quittung allein nicht unterscheidbar.

### 8 · W4 · Fehlgeschlagene Meldung lässt den Practice-Tisch ohne Gegner

**W3** bestätigt über je zwei kalte Main-Instanzen für MP und MR die erneute Anbindung vor einer Matchmaking-RPC. In **W4** schlägt genau die erste Meldung mit einem Menschen fehl. Nach einem weiteren Zuschauer und 60 simulierten Sekunden hat die Gegenseite nur die leere Belegung gesehen. [reportToMatchmaker](../../party/pokerTable.ts#L3518) merkt sich die Meldung vor Bestätigung. Solange sich der Zustand nicht ändert, fehlt ein erneuter Versuch. Lokale Auffüllung ist für diese Räume absichtlich gesperrt.

**Abhilfe.** Nur bestätigte Meldungen deduplizieren. Bei Fehler mit begrenztem Backoff den neuesten Zustand senden. Nach Verlust des Directory-Zustands auch bei gleicher Belegung eine Neuanmeldung ermöglichen. Kein lokaler Sim-Fallback für Ranked.

### 9 · L2 · Spätere Identitätsbestätigung kann eine KI in historische Ranked-Statistiken aufnehmen

L2 registriert A aus einer Ranked-Altzeile als unbestätigt. Eine neue Practice-Instanz bestätigt dieselbe Spieler-ID als KI. Der Marker verschwindet. Die historische Ranked-Zeile erscheint jetzt in `hand_stats` für einen KI-Spieler. Voraussetzung ist dieselbe ID über mehrere Besuche. Die Häufigkeit im Live-System ist unbekannt. Der Fehler betrifft die spätere Auswertung, Elo bleibt aus.

**Abhilfe.** Bei Auflösung eines Markers auch frühere Poolzugehörigkeiten prüfen. Konflikte für eine fachliche Entscheidung isolieren und bis zur Klärung aus Ranked-Auswertungen ausschließen. Die historische Hand und die Chip-Bilanz erhalten.

## Nachrangig oder derzeit inaktiv

| Fall | Reproduktion und Ergebnis | Empfehlung |
| --- | --- | --- |
| I2 | Nach h1 nur die Instanz schließen, Visits offen lassen. h2 mit denselben Visits wird gebucht. Der Insert-Trigger für neue Visits greift hier nicht. | Instanzstatus direkt im Guard prüfen. Für historische Nachlieferungen eine Zeitregel definieren. |
| I3 | Ein einziger beantragter Refill mit `applied_ms=NULL` reicht für einen Sprung um 500 Chips in h2. Die gesamte Kette des Visits ist ausgenommen. | Vor Aktivierung von Refills ausschließlich tatsächlich angewandte, zeitlich passende und einmalig zugeordnete Beträge zulassen. Derzeit kein regulärer Competitive-Refill. |
| I4 | In einem direkten Aufruf von `ingestHand` ohne Kontextfeld einen geschlossenen Visit wiederverwenden. Der Aufruf wird akzeptiert, weil `NEW.visits` leer ist. | Status auch über die Resultat-IDs prüfen oder den alten Direkteinstieg auf Testcode beschränken. Der reguläre Versand liefert String oder SQL-NULL. |

## Was die Fixes zuverlässig abdecken

- **Atomarität und FK.** A1 prüft die Migrationen bis einschließlich 0005 und 0006 getrennt. Ein absichtlich vor der Sperre eingefügter Datensatz verschwindet bei ungültiger Sequenz. A2 bricht erst beim Award ab. Es bleiben keine Spieler, Besuche, Instanz, Marker oder Buchungen zurück. Ein Wiederholungsversuch liefert einmal `applied`, danach `duplicate`. A4 prüft den Mittelfehler und ein verwaistes FK-Ziel zusätzlich mit dem lokalen Wrangler-D1. Der verwaiste Marker scheitert beim Commit, auch die davor geschriebene Zeile verschwindet. Der Lauf kann dabei auf stderr `FOREIGN KEY constraint failed` und dem Aufrufer nur eine interne Referenz liefern. Das ist beim absichtlich ungültigen Fall erwartet. Ein solcher redigierter Fehler allein wäre für `diagnose` nicht als Constraint erkennbar. Gültige Marker vor dem Spieler im selben Batch funktionieren. `RAISE(ABORT)` bricht das Statement ab. Den vollständigen Rollback leistet die [D1-Batchtransaktion](https://developers.cloudflare.com/d1/worker-api/d1-database/). Keine Aufteilung in Einzelaufrufe.
- **Quittung und Zeit.** [integrityOf](../../party/persistence/outbox.ts#L163) deckt Payload-Digest, Event, Instanz, Hand, Sequenz und Version ab. A3 bestätigt, dass eine alte Antwort nach geändertem Versuch verworfen wird. Nach 60 Sekunden simuliertem Warten beginnt die erste Sekunde Backoff erst beim Fehler. `runTransport` versorgt `drain` mit der laufenden Uhr. Der direkte Aufruf von `drain` ohne Uhr verwendet weiterhin die Startzeit.
- **Zugriff.** W1 erhält ohne Secret 404, bei fehlendem, falschem, verlängertem oder zu kurzem Token 401, mit richtigem Token 200. Kein unberechtigter RPC, kein Testtoken in den geprüften Logs. `tokenMatches` vergleicht alle erwarteten Bytes ohne Abbruch beim ersten Unterschied. Frühe Formprüfungen, Kodierung und JavaScript-Laufzeit erlauben keinen Beweis strikter Zeitkonstanz. Bei einer Härtung feste Tokenlänge und eine native Vergleichsfunktion verwenden. Bei kaltem Main kann selbst ein autorisierter Statusabruf die Rauminitialisierung und den Transport wecken. Das ist keine nebenwirkungsfreie Produktionsdiagnose.
- **Betriebsgrenzen.** Eine angehaltene Instanz wird nicht automatisch wieder zugestellt. Pruning schützt sie. Bestätigte Zeilen anderer aktiver Instanzen dürfen unter Kapazitätsdruck vor sieben Tagen entfernt werden. Dauerhaft unbesuchte Alträume ohne Alarm bleiben unentdeckt. Für eine Bestandsaufnahme pro Raum die letzte bestätigte Sequenz, älteste offene Zeile, Fehler, Alarm, Halt und Poolabweichungen erfassen. Bei blockierten Räumen vor jeder Reparatur die noch vorhandenen Payloads und Quittungen sichern.

## Ausgeführte Prüfungen und echte Exit-Codes

Linux, Node 24.24.0, npm 11.21.3, Vitest 5.1.2, Wrangler 4.173.1. Installation mit `npm ci --no-fund --no-audit --fetch-retries=1` lief mit Exit 0.

| Befehl | Basis 269225c | Branch mit allen neuen Tests |
| --- | ---: | ---: |
| `npx vitest run` | 0 · 899 bestanden, 4 übersprungen | **1 · 908 bestanden, 16 fehlgeschlagen, 4 übersprungen** |
| `npx tsc --noEmit` | 0 | 0 |
| `npx tsc --noEmit -p worker/tsconfig.json` | 0 | 0 |
| `npm run build` | 0 | 0 |
| `python3 scripts/qa/schema.py` | 0 · 5 bestanden | 0 · 5 bestanden |

Die 16 Fehlschläge verteilen sich auf C1, L1–L3, I1 zweimal, I2–I4, O1–O4, P1, W2 und W4. Alle liegen in den drei neuen Dateien. Der Build warnt unverändert vor einem großen JS-Chunk von 691,04 kB. Die vier übersprungenen Tests beziehen sich auf den jeweiligen normalen Lauf. Zwei davon wurden separat mit den lokalen Bestandsdaten ausgeführt.

| Zusatzprüfung | Exit bzw. Ergebnis |
| --- | --- |
| `npx vitest run tests/transportReview2f.test.ts tests/transportFixes2f.test.ts tests/outboxOps.test.ts` | 0 · 34 bestanden, darunter alle 14 ursprünglichen Gegenproben |
| `QA_2E_SOURCE=<Export-d9c4b3c> QA_2F_EMPTY_LEDGER=<lokales-Backup> QA_2E_ROOM=<Raum-Backup> npx vitest run tests/upgrade2f.test.ts --reporter=verbose --disableConsoleIntercept` | 0 · 2 bestanden, kaltes Wiederöffnen und echte Wrangler-Raumkopie |
| Lokaler Wrangler mit 2E-Bestand aus `d9c4b3c` und Worker aus `269225c` | Teststeuerung A, Migration, B und Neustart jeweils 0, Einzelheiten unten |
| `scripts/qa/d1-probe` mit eigener flüchtiger lokaler Datenbank | Migration 0, HTTP 200, Teststeuerung 0. Alle 7 Prüfgruppen grün, `conservation=[]`, 50 von 50 in 279 ms lokal |
| Kostenmessung mit zwei separaten leeren lokalen Datenbanken bis Hand 420 | Beide Teststeuerungen 0. Die Anforderung an das Wachstum des Originalcodes in C1 scheitert weiterhin. |

### Lokaler Neustart mit echten Bestandsdaten

Wie in der Übergabe wurden zwei Quellstände getrennt vorbereitet. Der QA-Raum hieß `COMP-BASALT-LEDGR1`. Für B wurde eine Kopie von `wrangler.ledger-local.jsonc` mit demselben lokalen Worker-Namen wie A verwendet. Nur Dummy-ID und gemeinsames lokales Persistenzverzeichnis, keine Cloud-Anmeldedaten. Die D1-Probe verwendete ein weiteres separates Verzeichnis. Ein fehlgeschlagener Abruf von Request-Metadaten fiel auf lokale Platzhalter zurück.

1. Wrangler A mit `dev --local --ip 127.0.0.1 --port 8787 --persist-to <lokal>` starten. `node scripts/qa/ledger-play.mjs COMP-BASALT-LEDGR1 6` ergab Exit 0. Sechs Abrechnungen, sechs offene Zeilen. SQLite-Backup sichern.
2. In B `wrangler d1 migrations apply LEDGER_DB --local --config <QA-Kopie> --persist-to <lokal>` mit Exit 0 für 0001–0006. B mit denselben lokalen Optionen starten. GET auf den Raum lieferte HTTP 200. Sechs Hände zugestellt, vier markierte Spieler, null gezählte Spieler.
3. `ledger-play.mjs COMP-BASALT-LEDGR1 4` nach der achten gespeicherten Hand absichtlich unterbrechen. Eine Zeile war unquittiert. Client per SIGTERM beendet, Rückgabewert −15 in Python. Die Wrangler-Server wurden kontrolliert per SIGKILL beendet, Rückgabewert −9. Das sind absichtliche Prozessabbrüche, keine erfolgreichen Server-Exits.
4. B kalt starten, GET HTTP 200. Acht Hände, keine offene Zeile. `ledger-play.mjs COMP-BASALT-LEDGR1 2` ergab Exit 0. Abschließend zehn Hände, sechs alte SQL-NULL-Kontexte, vier markierte und sieben gezählte Spieler. Event-IDs, Sequenzen und Digests stimmen mit Raumquittungen und neu berechneten Payload-Digests überein. Alle sechs alten Payloads bytegleich. Keine Halts, FK-Verletzungen oder Bilanzabweichungen, Rake null. Der Abbruch beweist eine offene Raumquittung, keinen spezifischen Zeitpunkt relativ zum D1-Commit.

## Reihenfolge für Claude

1. C1 optimieren und A1–A5 sowie die bisherigen Negativtests erneut ausführen. Datenbankänderungen separat zur Freigabe vorlegen.
2. O1–O4 und W2 beheben. Bei P1 zwischen einer erneut angestoßenen Zustellung und einem tatsächlich aufgelösten Konflikt unterscheiden.
3. L1/L3 über die Herkunft der Sitze lösen. Echte Sitzkonflikte weiterhin abweisen. Erst danach die Behandlung vorhandener Konflikte mit Luis festlegen.
4. I1, W4 und L2 bearbeiten. I2–I4 vor der entsprechenden Produktfunktion schließen. Alle roten Fälle als überprüfbare Anforderungen behalten. Keine Produktionsreparatur, Migration oder Aktivierung von Elo oder Rake aus diesem Review ableiten.
