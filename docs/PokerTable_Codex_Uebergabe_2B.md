# PokerTable · Übergabe von Claude an Codex · Schritt 2B

Stand 17.12.2026 · [GitHub-Branch](https://github.com/LuisWrage/pokertable/tree/claude/project-thread-t5s6bt) · Basis `codex/step-2a-table-life` @ `ecac6a8` (enthält den 2A-Funktionscommit `36ff2a5`)

**Nachtrag 17.12.2026, 11:23 Uhr (Berlin):** Luis hat Merge und Deployment **mit eingeschaltetem Matchmaking** freigegeben. `wrangler.jsonc` bindet jetzt `MatchDirectory` (Durable-Object-Migration `v2`) und leitet `/api/*` an den Worker. Damit ist das Matchmaking live, und die Lobby zeigt die Auswahl. Weiterhin gilt: kein D1, keine globalen Migrationen, Wertung, Outbox und Simulation sind nicht verdrahtet. Die Tabellen unten beschreiben den Stand vor diesem Nachtrag.

Ursprünglich: **Kein Merge, kein Deployment, keine Live-Migration.** Es wurden keine Cloudflare-Ressourcen, Bindings, Datenbanken oder Zugangsdaten angelegt.

## Kurzfassung

| Paket | Stand | Aktiv im Spiel? |
| --- | --- | --- |
| Runout-Fehler (nicht mitgegangener Teil) | fertig, getestet | **ja**, sobald der Branch deployt wird (reine Raumlogik + Client) |
| Dynamisches Matchmaking (Server) | fertig, getestet, lokal end-to-end mit `wrangler dev` geprüft | **nein**: `MatchDirectory` ist in `wrangler.jsonc` nicht gebunden, `/api/match/*` antwortet 404 `MATCHMAKING_OFF` |
| Lobby „An bestehenden Tisch setzen / Frischen Tisch suchen“ | fertig, Screenshots in allen geforderten Größen | erscheint **nur**, wenn `/api/match/list` antwortet. Ohne Binding bleibt die Lobby exakt wie in 2A |
| Wertung draft-tanh-v1, Statistiken, Drift-Simulation | fertig als isolierte Bibliothek + Tests | **nein**, nichts im Raum ruft sie auf |
| Hintergrundsimulation (getrennter Pool) | fertig als begrenzter, seeded Scheduler + Tests | **nein**, kein Alarm ruft ihn auf |
| Datenpfad Raum → D1 (Outbox, Digest, Ingest) | fertig als Bibliothek, gegen echtes SQLite getestet | **nein**, nicht im Raum verdrahtet, kein D1-Binding |

## Commits (Basis → Ende)

| Commit | Inhalt |
| --- | --- |
| `1b2ea78` | Wertung draft-tanh-v1 (`party/rating/rating.ts`), Statistiken (`party/rating/stats.ts`), seeded RNG |
| `b986232` | Drift-Simulation `party/rating/drift.ts` + Ergebnisse `docs/rating-drift-2B.md` |
| `3f36e1f` | Hintergrund-Scheduler `party/simulation/scheduler.ts` für den getrennten Pool `simulation` |
| `7f5aeb8` | Outbox, Digest, Ereignis, D1-Ingest (`party/persistence/*`), Migration `migrations/room/0002_settlement.sql`, SQLite-Testhilfe |
| `adc9470` | **Runout-Korrektur** (isolierter Korrekturcommit) |
| `8230ac1` | Matchmaker (`party/matchmaking/matchmaker.ts`) + Raum-Schnittstelle in `party/pokerTable.ts` |
| `ef86aca` | Worker-Anbindung: `worker/matchDirectory.ts`, RPC in `worker/index.ts`, Join mit Reservierung im Client |
| `f0842a2` | Lobby-Auswahl mit ehrlicher Wartezeit (`src/competitive/matchClient.ts`, `CompetitiveLobby.tsx`, `lobbyCraft.css`) |
| `7657923` | **Letzter Funktionscommit**: stille Warter verfallen nach 15 s, lokale e2e-Prüfung + lokale Wrangler-Konfiguration |

Danach folgt nur noch der Commit mit dieser Datei und den Bildnachweisen.

## 1 · Runout-Korrektur

**Problem (aus meinem V3-Review):** Bei einem All-in mit ungleichen Stacks stand der nicht mitgegangene Teil während des Runouts als „Side“-Pot auf dem Tisch und sprang erst nach dem Showdown ohne Flug zurück. Rake wurde auf den Pot inklusive Überschuss berechnet.

**Lösung:** `party/pokerTable.ts` gibt den Überschuss jetzt **am Ende der Setzrunde** zurück, in der er entsteht (`returnUncalled()`, aufgerufen in `endBettingRound`, wenn die Hand ohne weitere Entscheidung läuft oder der River fertig ist).

- Die zwei höchsten Beiträge werden verglichen, gefoldete Beiträge zählen mit. Nur wenn der höchste Spieler noch in der Hand ist und mehr als der zweite eingezahlt hat, fließt die Differenz zurück.
- `seat.stack`, `committed`, `totalCommitted` und `state.potTotal` werden in einem Schritt angepasst. Danach gilt `potTotal = Summe der Beiträge`, also keine Doppelgutschrift.
- Öffentlich: `PublicTableState.uncalledReturn = { handId, playerId, seatIndex, amount }` (neu in `src/types/protocol.ts`).
- `completeHand` trennt nichts mehr nachträglich ab. `CompletedHandRecord.potTotal` ist jetzt nur der umkämpfte Pot, Rake gilt nur dafür. `lastHandLog.uncalledReturn` bleibt erhalten.
- `publicBoardAtLock` für die 2A-Reaktionslogik ist unverändert.

**Client:** `useSeatActionEvents.ts` erzeugt genau einmal pro Hand ein Ereignis `return` (nach dem Einsammeln, vor einem Gewinn). `ChipFlightLayer.tsx` fliegt es vom Pot zum Stack, der Pot zeigt vorher `gesammelt + Rückgabe` und fällt beim Abflug. `showdownStages.ts` hält den Stack bis zum Flug zurück (`holdReturn`, `motionEnd`). Kein WIN-Label und kein Side-Label bei reiner Rückgabe.

**Tests (`tests/pokerRoom.test.ts`, `seatActionEvents.test.ts`, `showdownStages.test.ts`):**

- 4.000 gegen 1.000: während des Runouts Pot 2.000, ein einziger Hauptpot, 3.000 zurück, Chips erhalten.
- Drei ungleiche All-ins: Endstacks [0, 5.000, 3.000].
- Gefoldeter Beitrag: Rückgabe 2.000, Gewinner 3.000.
- Split: `winnerNet` 0/0.
- Codex' Test aus Schritt 1 erwartete `potTotal: 5000`; jetzt 2.000, weil der Überschuss nie umkämpft war.

**Reproduzierbare Szene:** `QA_DIST=$PWD/dist node scripts/qa/uncalled-return.mjs 375x667,667x375,393x852,852x393,402x874,874x402,440x956,956x440,1440x900`. Ergebnis in allen 9 Größen: Deep 0 → 3.000, `sideSamples 0`, Pot 2.000, Deep nie als Gewinner. Exit 0.

## 2 · Dynamisches Matchmaking

### Entscheidung und Ausführung getrennt

- **Entscheidung:** `party/matchmaking/matchmaker.ts`, Klasse `Matchmaker`. Sie ist rein, hat Uhr, RNG und Raum-Codes als Parameter und keine Timer. Alle Befehle laufen über eine Promise-Warteschlange (`serial()`). Durable Objects blockieren während eines `await` auf RPC keine eingehenden Aufrufe, deshalb ist diese Warteschlange nötig.
- **Ausführung:** der Raum (`PokerTable`) über die Schnittstelle `RoomPort`:
  - `hold` / `release`: befristeter Platzhalter
  - `fill`: Systemspieler setzen, nutzt 2A-`addBot`
  - `releaseSim`: ein Systemspieler geht nach seiner Hand, nutzt 2A-`leavePending`
  - `freeSeats`: freie Plätze
- Sobald ein Raum vom Matchmaker adoptiert ist (`attachMatchmaker`), stoppt der lokale 2A-Ankunftstimer (`scheduleArrival` kehrt sofort zurück, `cancelArrivals`). So gibt es keine parallelen Nachfüll-Timer für denselben Platz.
- **Durable Object:** `worker/matchDirectory.ts` (`MatchDirectory`, eine Instanz `global`). Er hält den `Matchmaker` im Speicher, weckt sich per Storage-Alarm (`nextDueAt`) und ruft die Räume über `getServerByName(env.Main, code)` per RPC auf (`mmHold`, `mmRelease`, `mmFill`, `mmReleaseSim`, `mmFreeSeats` in `worker/index.ts`).
- **Rückmeldung:** Jeder Raum meldet bei jedem `broadcastState` (dedupliziert) `humans`, `sims`, Ratings und Handstatus an `MatchDirectory.report`. Nach einem Neustart lernt das Verzeichnis die Tische aus diesen Meldungen neu (`report(code, rep, bracketOfCode(code))`).
- **Raum-Codes:** `COMP-<TIER>-M<P|R><6 Zeichen>`, zum Beispiel `COMP-BASALT-MPJ5M8RR`. Sie sind zu `parseCompetitiveRoomCode` kompatibel, deshalb gilt die feste 6-Max-Konfiguration der Stufe.

### Regeln (Werte aus `party/config/balancing.config.ts`)

| Regel | Umsetzung |
| --- | --- |
| Standard „An bestehenden Tisch setzen“ | nur Tische mit Spielern oder offenen Holds; sortiert nach ±150 um das Tischmittel, dann nach Menschen, dann nach Abstand |
| „Frischen Tisch suchen“ | nutzt einen frischen, noch leeren Tisch des Brackets oder eröffnet einen. Mehrfachklicks eröffnen keinen zweiten |
| Reservierung | 30 s (`holdMs`). Läuft exakt bei `expiresAt` ab. Idempotent pro Spieler-ID (Doppelklick, zweiter Tab). Der Raum verweigert einen belegten oder anders gehaltenen Stuhl, dann wird der nächste freie Stuhl versucht |
| Beitritt | `seat:join` mit `matchReservationId` setzt genau auf den gehaltenen Stuhl. Ein abgelaufener oder fremder Hold ergibt `RESERVATION_EXPIRED`, ein fremder Hold auf dem Wunschstuhl `SEAT_TAKEN`. Nach dem Sitzen wird der Hold gelöscht und `confirmed` gemeldet |
| 6-Max, Ziel 5/6 | `matchFill` füllt nie über 5 besetzte Stühle (Holds zählen mit), ein Stuhl bleibt für sofortigen Beitritt frei |
| Nachfüllen | ≤ 3 Spieler im Übungspool: 1–2 Gegner nach 8–20 s. Frischer Tisch: erster Gegner 4–8 s, zweiter 9–15 s (2A-Werte `fresh.secondAtSeconds` / `thirdAtSeconds`), damit die Eröffnungshand die nötigen drei Teilnehmer hat |
| Ersatztisch | ab ≥ 85 % Bracket-Auslastung genau ein weiterer Tisch (Sperre `opening`). 5/6 allein (83,33 %) eröffnet keinen |
| Voller Tisch + wartender Mensch | genau ein Systemspieler wird freigegeben: sofort, wenn er keine Karten hält, sonst nach seiner Hand. Der Stuhl geht an den Wartenden |
| Wartende ohne Lebenszeichen | ab `WAITER_TTL_MS` = 15 s ohne erneute Anfrage (Tab zu) fällt der Platz in der Schlange weg |
| Ranked-Pool | rein menschlich: `matchFill` verweigert, `releaseSim` greift nicht, Wartezeit „offen“ |
| Private Räume | unberührt. Nur `COMP-…-M…`-Codes werden adoptiert |

### Lobby

`src/components/competitive/CompetitiveLobby.tsx` + `src/competitive/matchClient.ts`:

- Zwei Textoptionen ohne Kästen: „An bestehenden Tisch setzen“ (Standard) und „Frischen Tisch suchen“.
- Darunter eine Statuszeile, zum Beispiel:
  - „2 freie Plätze · sofort“
  - „Neuer Tisch · erster Gegner ca. 8 s“
  - „Alle Tische voll · Platz nach der Hand ca. 45 s“
- Wartezeiten werden nie auf „sofort“ abgerundet; unbekannt heißt „offen“.
- Die Liste wird alle 5 s neu geladen.
- Bei „waiting“ zeigt die Lobby eine Statuszeile mit „Abbrechen“ und fragt alle 3 s erneut an. „Abbrechen“ geht an `/api/match/cancel`.
- Bei „reserved“ wird die Reservierung in den Join-Intent übernommen (`saveJoinIntent(..., matchReservationId)`), dann geht es in den Raum.
- Spieler-ID: zufällig, anonym, in `localStorage` (`kyoto_match_player`). Sie dient nur der Idempotenz.
- Antwortet `/api/match/*` mit 404, Nicht-JSON oder Netzfehler, fehlt die Zeile und es gilt der alte Ablauf (`generateCompetitiveRoomCode`).
- Der Modushinweis „{Stufe} · mit Bots“ ist unverändert. Es gibt keine individuellen KI-Kennzeichen.
- Touch-Ziele sind ≥ 44 px. Der Kyoto-Indigo-Stil ist beibehalten (Unterstrich in der Stufenfarbe).

## 3 · Hintergrundsimulation, Wertung, Daten

- **Simulation** `party/simulation/scheduler.ts`:
  - Getrennter Pool `simulation`. Nur freie Profile, höchstens eine aktive Teilnahme pro Profil.
  - 15–40 Hände pro Stunde mit Tageskurve. Sitzungsende, Pausen, Profilablauf, Handlimits und gesperrte Namen sind abgebildet.
  - Begrenzt: Rückstau höchstens 15 min, kein unbeschränktes Nachholen, `maxEventsPerSlice`.
  - Läuft auf der übergebenen Server-Uhr, kein `Date.now`.
  - `simulationSummary` markiert alles als nicht menschlich. Es zählt nicht für Online-Zahlen, Verkäufe, Abzeichen oder die Rangliste.
- **Wertung** `party/rating/rating.ts` (draft-tanh-v1, isoliert):
  - Start 1.200. K = 32 für die ersten 30 Hände, danach 16 unter 1.800 und 12 ab 1.800.
  - Volle Zehnerblöcke und anteilige Restblöcke. Hand 30, Exit und Saisonende sind getrennt.
  - Decay ab 8 vollen Tagen täglich bis 1.400.
  - Saisons mit 30 Tagen, Soft-Reset, idempotente Abzeichen.
  - Nur der menschliche `ranked`-Pool wird gewertet, nur serverbestätigte Hände, einmal pro `event_id`.
  - Lokale RP und Test-Bankroll werden nicht übernommen.
- **Statistik** `party/rating/stats.ts`:
  - Netto-Chips, Netto-BB je tatsächlicher Blindhöhe, profitable Sessions, W$SD und BB/100.
  - Rückgaben und Aufstockungen erzeugen keinen Gewinn.
- **Drift** (`docs/rating-drift-2B.md`, Seed 20270101): Korrelation zur Spielstärke ≈ 0,87, SD ≈ 27, aber **deflationär** mit etwa −0,9 bis −1,0 Punkten je 100 Hände. Drei Korrekturvorschläge stehen dort. **Entscheidung von Luis nötig, bevor die Wertung aktiv wird.**
- **Datenpfad** (die Transaktionsgrenze bleibt der Raum; es gibt keine globale Transaktion):
  - Raum (SQLite-DO), `party/persistence/outbox.ts`: `settleHand` schreibt in **einem** `transactionSync` die Abrechnungszeile `room_settlements` und die Outbox-Zeile. Der Digest ist SHA-256 über die exakten Bytes. Die Zustellung läuft strikt nach `seq`, mit Backoff von 1 s bis 5 min. Bei `review` oder `gap` wird über `outbox_halts` angehalten.
  - Global (D1), `party/persistence/ingest.ts`: ein Lesezugriff, dann **ein** atomarer `batch()` mit Guards (`INSERT … SELECT … WHERE`). Ergebnisse: `applied`, `duplicate`, `review` oder `gap`. D1 kennt kein BEGIN/COMMIT. Die Serialisierung kommt aus der strikt geordneten Outbox pro Instanz, die Guards machen Rennen harmlos.
  - Ausfall vor und nach dem Commit ist getestet (`tests/persistenceOutbox.test.ts`, `tests/persistenceIngest.test.ts` gegen echtes `node:sqlite`).

## Migrationsstatus

| Migration | Status |
| --- | --- |
| `migrations/global/0001–0003` (aus Schritt 1) | Entwurf. **Nicht** auf D1 angewendet, kein D1 angelegt |
| `migrations/room/0001_outbox.sql` (Schritt 1) und `0002_settlement.sql` (neu) | nur in Tests und `scripts/qa/schema.py` gegen lokales SQLite angewendet. Im Raum nicht aktiv (`ROOM_MIGRATIONS` in `party/persistence/roomMigrations.ts` ist eine per Test bewachte Kopie) |
| Durable-Object-Migration für `MatchDirectory` | **nicht** in `wrangler.jsonc`. Für ein freigegebenes Deployment wäre nötig: Binding `MatchDirectory`, Migration `{ "tag": "v2", "new_sqlite_classes": ["MatchDirectory"] }` und `run_worker_first: ["/parties/*", "/api/*"]`. Vorlage, nur lokal: `wrangler.matchmaking-local.jsonc` |

## Befehle und Ergebnisse (17.12.2026, Container, Node 22)

| Befehl | Ergebnis |
| --- | --- |
| `npx tsc --noEmit` | 0 |
| `npx tsc --noEmit -p worker/tsconfig.json` | 0 |
| `npx vitest run` | 0 · **808/808 Tests in 46 Dateien** |
| `npm run build` | 0 (bekannte Warnung: Chunk > 500 kB, schon auf main) |
| `python3 scripts/qa/schema.py -v` | 0 · 5/5 |
| `QA_DIST=$PWD/dist node scripts/qa/uncalled-return.mjs <9 Größen>` | 0 |
| `QA_DIST=$PWD/dist node scripts/qa/winner-identity.mjs <9 Größen>` | 0 |
| `QA_DIST=$PWD/dist node scripts/qa/lobby-match.mjs` (9 Größen + Aus/Reserviert/Warten) | 0 · 103 Einzelprüfungen ok |
| `QA_DIST=$PWD/dist node scripts/qa/lobby-comp.mjs <9 Größen>` (Regression) | 0 · 36 ok |
| `npx wrangler deploy --dry-run --config <temporär mit Binding>` | 0 · Bundle ok, Bindings `Main`, `MatchDirectory`, `ASSETS`. **Nur Dry-Run, kein Upload** |
| `npx wrangler dev --config wrangler.matchmaking-local.jsonc --port 8787` + `NO_PROXY=localhost node scripts/qa/match-e2e-local.mjs` | 0 (siehe unten) |

Die 9 Größen sind 375×667, 667×375, 393×852, 852×393, 402×874, 874×402, 440×956, 956×440 und 1440×900.

**Lokaler End-to-End-Lauf** (nur lokale Durable Objects in `wrangler dev`, nichts bei Cloudflare):

- Doppelklick ergibt einen einzigen Hold.
- Eine zweite Person bekommt denselben Tisch auf einem anderen Stuhl.
- Der WebSocket-Join landet genau auf dem gehaltenen Stuhl.
- Das Verzeichnis lernt den Sitz aus der Raummeldung.
- Eine verbrauchte Reservierung wird mit `RESERVATION_EXPIRED` abgelehnt.
- Der erste Gegner kam nach 2,5 bis 4,5 s, der Tisch wurde auf 3 von 6 gefüllt, und eine Hand lief (preflop).

**Browser:** Alle UI-Prüfungen liefen in **Chromium-Emulation** (Playwright, Touch und `isMobile` für Telefongrößen). **Kein reales iOS, kein WebKit** in diesem Lauf. Safe-Area-Insets wurden nicht geprüft.

## Bildnachweise

Im Repo unter `docs/handover-2b/`. Die vollen Screenshots erzeugen die Skripte unter `.claude/qa-screenshots/{lobby-match,uncalled-return}/`.

- Lobby: `lobby-375x667-bestehend.jpg`, `lobby-667x375-frisch.jpg`, `lobby-874x402-bestehend.jpg`, `lobby-440x956-frisch.jpg`, `lobby-393x852-warten.jpg`, `lobby-1440x900-bestehend.jpg`
- Runout vorher/nachher: `runout-393x852-vorher.jpg` / `runout-393x852-nachher.jpg`, `runout-1440x900-vorher.jpg` / `runout-1440x900-nachher.jpg`

## Entscheidungen und Abweichungen

1. **Rückgabe beim Rundenschluss** statt nach dem Showdown. Dadurch ist `CompletedHandRecord.potTotal` jetzt der umkämpfte Pot, und Codex' Test aus Schritt 1 wurde von 5.000 auf 2.000 angepasst.
2. **Erster Gegner am frischen Tisch nach 4–8 s, zweiter nach 9–15 s.** Das kommt aus 2A `publicTable.fresh`. Ohne den zweiten startet keine Eröffnungshand (≥ 3 Teilnehmer). Die 8–20 s gelten für spätere Nachfüllungen.
3. **±150** wird bei der Tischwahl für Menschen angewendet. Das Rating der eingesetzten Systemspieler ist im Übungspool nicht steuerbar: `matchFill` ignoriert den Rating-Parameter, die Profile kommen aus 2A `addBot`.
4. **Rating-Proxy im Übungspool** ist `comp.currentRp` (lokale RP aus dem Join), ersatzweise 1.200. Diese Werte werden nirgends übernommen.
5. **Matchmaker-Zustand nur im Speicher** des `MatchDirectory`. Nach Eviction oder Neustart wird er aus Raummeldungen neu aufgebaut (getestet). Holds im Raum laufen nach 30 s von selbst ab.
6. **Lobby nutzt nur den Übungspool** (`pool: 'practice'`), weil der heutige Competitive-Modus „mit Bots“ ist. Die Ranked-Logik ist im Matchmaker vorhanden und getestet, hat aber noch keine UI.
7. **D1 statt globalem SQLite-DO** für die gemeinsame Datenhaltung, wie im 2B-Auftrag. Meine frühere Frage dazu ist damit erledigt.
8. **Keine individuellen KI-Kennzeichen**, wie in 2A entschieden.

## Restfehler und offene Punkte

- **Deep zeigt nach der Rückgabe weiter „All-In“** (Status bleibt `allin`, obwohl 3.000 zurückkamen). Das ist kosmetisch, Logik und Beträge stimmen.
- **Wire-State trägt `isBot` / `isSimulatedOpponent`.** Das ist so seit PR 30 / 2A, nicht neu. Die UI zeigt es nicht, aber ein technisch versierter Client könnte Systemspieler erkennen. Ob das bleiben darf, ist eine Produktentscheidung.
- **Kein Rate-Limit** auf `/api/match/request`. Die Spieler-ID ist frei wählbar, ein Skript könnte also viele Holds anlegen; jeder Hold blockiert einen Stuhl 30 s. Das ist vor einer Aktivierung nötig.
- **Wertung deflationär** (siehe Drift). Außerdem: `ratingEffectStatements` hat keine eigenen Tests.
- **Outbox:** gelieferte Zeilen werden nie entfernt (Pruning fehlt). Sie ist nicht im Raum verdrahtet. Eine erneute Zustellung meldet `duplicate`.
- **Hintergrundsimulation** wird von keinem Alarm aufgerufen.
- **Ranked-Pool:** Lobby und Wertung sind noch nicht verbunden.
- **WebKit / echtes iOS Safari** sind ungetestet.
- **Bekannter Flake** außerhalb von 2B: `tests/competitiveRoom.test.ts` „a kick before the orbit commitment …“ scheitert selten durch zufällige Karten. In diesem Lauf war er grün.
- **Offene Fragen an Luis aus dem V3-Review:** KI-Kennzeichnung ist durch 2A entschieden, Rücklauf ist umgesetzt, D1 ist durch 2B entschieden. Offen bleibt nur die Wahl der Drift-Korrektur.

## Was aktiv läuft, was nur lokal simuliert wurde, was fehlt

- **Aktiv (nach einem freigegebenen Deployment dieses Branches):**
  - die Runout-Korrektur samt Rückflug
  - die Lobby im Aus-Zustand, also identisch zu 2A
  - die Raum-Schnittstellen. Sie bleiben ohne Verzeichnis passiv, und der 2A-Ankunftstimer läuft weiter wie bisher
- **Nur lokal simuliert:**
  - Matchmaking end-to-end (`wrangler dev`)
  - Drift-Simulation
  - Hintergrund-Scheduler
  - Outbox und Ingest gegen `node:sqlite`
  - alle UI-Prüfungen in Chromium-Emulation
- **Fehlt:**
  - Binding, Migration und Deployment von `MatchDirectory` (braucht Luis' Freigabe)
  - D1-Datenbank und Binding
  - Verdrahtung von Outbox, Wertung und Scheduler
  - Rate-Limit
  - Ranked-UI
  - Drift-Korrektur
  - Outbox-Pruning
  - Test auf echtem iOS

## Nächster konkreter Auftrag an Codex (Schritt 2C)

1. Lies diese Datei, dann `docs/rating-drift-2B.md` und `party/matchmaking/matchmaker.ts`. Arbeite auf einem eigenen Folgebranch von `claude/project-thread-t5s6bt`.
2. **Rate-Limit für `/api/match/*`** im `MatchDirectory`: höchstens ein offener Hold pro Spieler-ID (gibt es schon) **und** eine Begrenzung pro IP (`CF-Connecting-IP`) und Minute. Teste es in `tests/matchmaker.test.ts` oder einem Worker-Test.
3. **Outbox im Raum verdrahten, nur für Competitive-Räume:**
   - `completeHand` ruft `settleHand` aus `party/persistence/outbox.ts` auf, auf `ctx.storage` des Raums, Migrationen über `ROOM_MIGRATIONS`.
   - Die Zustellung läuft per Raum-Alarm.
   - Solange kein D1-Binding existiert, bleibt die Zustellung aus: Zeilen werden geschrieben, aber nicht gesendet. Dazu kommt Pruning gelieferter Zeilen.
   - Prüfe den Ausfall vor und nach dem Commit erneut.
4. **Drift-Korrektur vorbereiten:** Die drei Varianten aus `docs/rating-drift-2B.md` laufen im Simulator mit gleichem Seed. Die Tabelle geht an Luis zur Entscheidung, aktiviert wird nichts.
5. Optional, nach Luis' Entscheidung: „All-In“-Status nach der Rückgabe korrigieren, `isBot` aus dem Wire-State entfernen.
6. Prüfe danach `npx tsc --noEmit`, `npx vitest run`, `npm run build`, `python3 scripts/qa/schema.py -v`, `scripts/qa/lobby-match.mjs` und `scripts/qa/match-e2e-local.mjs` (mit `wrangler dev`). Schreibe eine Übergabe `docs/PokerTable_Claude_Uebergabe_2C.md`.
7. **Kein Merge, kein Deployment, keine Live-Migration, keine Cloudflare-Ressourcen ohne Luis' ausdrückliche Freigabe.**
