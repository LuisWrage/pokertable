# PokerTable · Übergabe an Codex · Schritt 2D

17.12.2026 · [LuisWrage/pokertable · claude/project-thread-5sgk4f](https://github.com/LuisWrage/pokertable/tree/claude/project-thread-5sgk4f) · Basis ist Codex' Stand `cb3fecf` auf `codex/step-2c-casual`, der wiederum auf `main` bei `a4e15e9` aufsetzt.

**Freigabestand.** Alles liegt nur auf diesem Branch. Kein Merge, kein Deployment, keine Live-Migration, kein D1, keine neue Cloudflare-Ressource. Die Live-Version (`main` a4e15e9) ist unverändert und hat das Rate-Limit noch nicht. Elo-Variante C bleibt deaktiviert und existiert nur im Simulator.

## 1 · Was Claude geprüft hat

Vollständiger Diff `a4e15e9..cb3fecf` (43 Dateien), dazu Abschnitt 7 der Übergabe 2C. Alles lief im Linux-Container mit Node 22 und Chromium. WebKit und ein echtes iPhone standen nicht zur Verfügung, deshalb steht unten nirgends „iOS getestet“.

| Prüfung | Ergebnis |
|---|---|
| `npx tsc --noEmit` und `npx tsc --noEmit -p worker/tsconfig.json` | beide Exit 0 |
| `npx vitest run` | 828 bestanden, 2 übersprungen (die zwei neuen opt-in Simulationen), 52 Dateien, Exit 0 |
| `npm run build` | Exit 0, bekannte Warnung über 500 kB |
| `npx wrangler dev --local --config wrangler.matchmaking-local.jsonc --port 8787` + `node scripts/qa/match-e2e-local.mjs` | Exit 0, alle Checks inkl. „no private seat flags“ (vor und nach Claudes Änderungen) |
| **neu** `node scripts/qa/casual-hop-local.mjs` (gleicher lokaler Worker, zwei und mehr echte WebSocket-Clients) | Exit 0, 14 Checks: Wechsel A→B schließt A aus, Doppeltipp = ein Platz, 100 BB, sechs Menschen sitzen, siebter wird abgewiesen, Netzabbruch gibt den Stuhl nach der Hand frei |
| HTTP 429 lokal per curl | 90 × 200, dann 429 mit `Retry-After: 59` und `Cache-Control: no-store`; andere IP unberührt; sechs rotierende IDs pro IP, siebte ID → 429 |
| `QA_DIST=dist node scripts/qa/lobby-match.mjs` | Exit 0, 103 ok |
| `QA_DIST=dist node scripts/qa/lobby-casual.mjs <9 Größen>` | Exit 0, 36 ok |
| `QA_DIST=dist node scripts/qa/casual-2c.mjs` | ursprünglich Exit 1 (Fehler im Testskript, siehe 2.6), nach Korrektur Exit 0 für alle 9 Größen |
| **neu** `QA_DIST=dist node scripts/qa/casual-2d.mjs` | Exit 0, 117 ok, 0 FAIL, 9 Größen, iPhone-Größen mit DPR 3 |

Logs aller Läufe: Projektordner `pokertable/2d/logs/`. Wrangler versuchte Telemetrie zu `workers.cloudflare.com`, der Proxy hat das abgewiesen; das hat die lokalen Läufe nicht beeinflusst.

## 2 · Bestätigte Fehler und Korrekturen (auf diesem Branch)

1. **Öffentliche Tische ließen nur ein bis zwei Menschen sitzen.** Der Automatismus füllt bis fünf Plätze mit Bots, und der Join nahm nur leere Stühle. Mit vier Bots am Tisch bekam die dritte Person `TABLE_FULL`, obwohl Section 7 „sechs menschliche Plätze“ verlangt. Außerdem zählte der Raum Bots als „belegt“, sodass das Verzeichnis Zuschauer von solchen Tischen wegschickte und Menschen über viele Tische verteilte.
   Fix in `party/pokerTable.ts` (`publicSeatFor`): erst ein leerer Stuhl, dann ein Bot ohne Karten (geht sofort), sonst ein Bot im Spiel (übergibt nach der Hand über die bestehende Reservierung). Die Meldung dazu sagt nur „Ein Platz wird frei“, nie welcher Platz ein Bot war. Der Raum meldet `occupied` nur noch als Zahl der Menschen; `party/matchmaking/casualPool.ts` sortiert laufende Tische, dann die mit den meisten Menschen unter sechs zuerst. Client: „Mitspielen“ ist nicht mehr an einen leeren Stuhl gebunden.
2. **Nach dem Bustout gab es auf dem Tisch keinen Weg zurück.** Der Nachkauf lag nur im Menü-Drawer, auf dem Handy unsichtbar. Fix in `RoomShell.tsx`: bei leerem Stack ohne Karten erscheint im Daumenbereich „Dein Stack ist leer …“ mit „Nachkaufen · 100 BB“ und „Aufstehen“ (44 px, im Bild, oberstes Element). Serverregel unverändert.
3. **429 vor der ersten Liste konnte einen eigenen Competitive-Tisch mit Buy-in auslösen.** War die erste Liste schon 429, blieb `listing` leer und „Platz nehmen“ nahm nach Ablauf des Countdowns den alten Fallback (eigener Tisch, Buy-in, am Matchmaker vorbei). Fix in `CompetitiveLobby.tsx`: nach einem 429 nie mehr dieser Fallback, sondern wieder eine Anfrage an den Matchmaker.
4. **Zuschauerleiste im Querformat lag über dem unteren Platz.** Bei 852×393 (und allen niedrigen Querformaten) deckten Text und Knöpfe den Sitz unten Mitte. Fix in `src/styles/publicCasual.css`: in niedrigen Querformaten als Spalte am rechten Rand mit Safe-Area-Abstand.
5. **BOT-Marke berührte im Hochformat den Namen.** Marke sitzt jetzt auf dem Rand über dem Namen; gemessen 4 px Abstand bei 393×852 und 402×874.
6. **casual-2c.mjs prüfte das Sticker-Menü falsch.** Geschlossene Desktop-/Querformat-Menüs bleiben mit Deckkraft 0 im DOM; Playwright hält sie für sichtbar. Die Escape-Prüfung schlug deshalb bei 667×375 fehl, und „bleibt beim eigenen Zug offen“ wäre auch bei geschlossenem Menü grün gewesen. Das Skript prüft jetzt `.kyoto-sticker-menu.is-open`. Die App selbst schließt per Escape korrekt.

Neue Tests: `tests/publicCasual2d.test.ts` (sechs Menschen + siebter abgewiesen, Verzeichnis zählt Menschen, Bustout → Nachkauf → wieder Karten, Reload behält Stack, Competitive-Chip-Erhaltung über vier Seeds ohne festhängende Hand).

## 3 · Geprüft und in Ordnung

- **Chip-Erhaltung und Abrechnung.** 12 Seeds mit aggressivem Menschen (All-in, Raises, Calls) in Competitive mit SQLite-Speicher: 2.265 abgerechnete Hände, in jeder Zeile Summe Start = Summe Ende, kein einziger Wiederholungsfehler. Netto-/Bruttobildung mit `returnUncalled` ist richtig (`committed` brutto, `endChips = start − netto + Gewinn`).
- **Erster Schreibvorgang und Eviction.** `Main` ist eine SQLite-Klasse (Migration v1), `migrateRoom` läuft nur für Competitive-Codes; privater Raum legt keine Tabellen an. Neustart auf demselben Speicher setzt `seq` lückenlos fort, Hand-IDs sind 16 Byte zufällig.
- **Speicherwachstum ohne Versand.** Ein Competitive-Raum schreibt pro Hand eine Abrechnungs- und eine Outbox-Zeile. Ohne Transport wird nichts bestätigt, `pruneDelivered` löscht also nichts. Das ist inert, wächst aber unbegrenzt (siehe 5).
- **Rate-Limit.** Synchron, vor dem JSON-Parsing, CF-Connecting-IP gehasht, eigener Topf für Sitzanfragen, Retry-After korrekt, Client macht Pause und kauft nicht ein (nach Fix 3).
- **Vorlauf (kalter Start).** 300 kalte Räume: p50 0,24 ms, p95 0,82 ms, max 9 ms, eine einzige State-Nachricht. Verteilung beim ersten Bild: 66 % Preflop (darin früh beendete Hände), 18 % Flop, 10 % Turn, 6 % River.
- **Bot-Spielstärke** (opt-in `BOT_STATS=1 npx vitest run tests/botStats.sim.test.ts --silent=false`, 3 Seeds × 12 min Simulationszeit je Stufe, je 29.000–46.000 Hände): Anteil der Entscheidungen von lockeren Profilen Basalt 81 %, Aizome 41 %, Hinoki 42 %, Shogun 8 %. Lockere Profile gehen bei einem Preis preflop zu 59 % (Basalt), 35 % (Aizome/Hinoki), 24 % (Shogun) mit; solide Profile überall gleich bei 18 % (davon 16 % Raise). Postflop folden lockere Basalt-Profile 46 % auf eine Bet, solide 56 %. Entscheidungen sind legal (Legalisierung nach jeder Abweichung). **Befund:** Die Stufen unterscheiden sich nur über die Mischung; ein „solider“ Shogun-Bot spielt genau wie ein solider Basalt-Bot. Ob Shogun stärker als die Basislogik sein soll, ist eine offene Entscheidung.
- **Sticker während des eigenen Zugs.** Menü bleibt offen, Fold/Call/Raise bleiben in allen 9 Größen frei klickbar (gemessen per `elementFromPoint`).
- **Datenschutz der Rollen.** Weder `isBot`, `isSimulatedOpponent`, `bot-` noch Rahmen auf dem Draht in öffentlichen und Competitive-Räumen, lokal und im Worker geprüft.

## 4 · Elo-Variante C (weiter untersucht, bleibt aus)

Opt-in: `RATING_C=1 npx vitest run tests/ratingDriftC.sim.test.ts --silent=false`. Drei Seeds (20270101, 7, 4242) × vier Fälle, Referenz gegen C, Chipbilanz überall 0.

| Fall | Drift Referenz | Drift C | SD Referenz | SD C | Korrelation Referenz → C |
|---|---:|---:|---:|---:|---:|
| Standard | −10,2 bis −11,3 | 0 | 27,1–28,3 | 13,0–13,3 | 0,868–0,876 → 0,922–0,933 |
| Kurze Saison (300 Hände/Tisch) | −2,0 bis −2,8 | 0 | 15,3–17,6 | 6,7–7,7 | 0,64–0,68 → 0,75–0,81 |
| Gleich starke Spieler | −10,0 bis −10,6 | 0 | 13,2–13,9 | 4,5–4,7 | – |
| 10 % Ausstiege | −11,7 bis −13,5 | 0 | 24,5–26,9 | 12,7–13,1 | 0,861–0,875 → 0,916–0,928 |

Nach Soft-Reset bleibt bei C höchstens 0,00004 Punkte Rest pro Person. C ist über alle Seeds driftfrei und trennt Können besser; das Rauschen bei gleich starken Spielern fällt auf ein Drittel. **Aber:** C bewegt Ratings nur etwa halb so weit (geteilt durch Gegnerzahl, kleineres K). Vor einer Aktivierung muss entschieden werden, ob K etwa verdoppelt oder die Ligagrenzen halbiert werden. Danach Simulation über mehrere Saisons und echte Grenzen wiederholen.

## 5 · Nicht behoben, bewusst offen

- **Outbox wächst ohne Abnehmer unbegrenzt** (eine Zeile je Competitive-Hand, Nutzdaten wenige hundert Byte). Vor einem Rollout Transport oder Obergrenze.
- **Dauerhafter Validierungsfehler friert eine Competitive-Hand ein** (Wiederholung alle 3 s ohne Ende). Heute nicht erreichbar (Rake ist 0, 2.265 Hände ohne Fehler). Sobald Rake > 0 kommt, muss `settlement()` den Rake ins Ereignis geben, sonst schlägt jede Hand mit Flop an der Erhaltungsprüfung fehl.
- **Kurzer Verbindungsabbruch zwischen zwei Händen** gibt den öffentlichen Stuhl sofort frei; der Reload setzt mit demselben Stack wieder hin (getestet), aber eventuell auf einen anderen Stuhl. Eine Kulanzzeit von 15–30 s wäre angenehmer, gerade auf iOS beim App-Wechsel.
- **Geteilte Netze (Mobilfunk-CGNAT, Firmen):** 90 Aufrufe/min pro IP kann bei vielen Nutzern hinter einer IP knapp werden. Live-Daten fehlen.
- **Wartende Competitive-Anfrage bei Netzfehler** fällt auf den eigenen Tisch mit Buy-in zurück (Verhalten aus 2B, nicht 2C).
- **WebKit / echtes iPhone** nicht geprüft. Safe Areas nur per Code und Chromium-Emulation.

## 6 · Bildnachweise

`docs/handover-2d/` (und im Projektordner `pokertable/2d/`). Chromium-Emulation, iPhone-Größen mit DPR 3, Desktop DPR 1. Je Größe fünf Stationen: `1-lobby`, `2-watch`, `3-seated` (eine Seite künstlich als klassischer BOT markiert), `4-busted` (Stack 0 gepatcht), `5-turn-stickers`.

| Gerät | Hochformat | Querformat |
|---|---|---|
| iPhone SE | 375x667 | 667x375 |
| iPhone 15/16 | 393x852 | 852x393 |
| iPhone 17 | 402x874 | 874x402 |
| iPhone Pro Max | 440x956 | 956x440 |
| Desktop | 1440x900 | – |

Beispiel: ![Hochformat Bustout](handover-2d/393x852-4-busted.jpg) ![Querformat Zuschauen](handover-2d/852x393-2-watch.jpg)

## 7 · Offene Entscheidungen für Luis

1. Elo C: K verdoppeln oder Ligagrenzen halbieren (oder anderer Weg)? Bis dahin aus.
2. Sollen solide Bots in hohen Stufen stärker spielen als die Basislogik, oder reicht die Mischung?
3. Kulanzzeit für öffentliche Stühle nach Verbindungsabbruch (Vorschlag 20 s)?
4. Freigabe für einen Rollout des Rate-Limits (eigenständig deploybar, ändert keine Ressourcen, nur Code und eine Tabelle im bestehenden MatchDirectory-SQLite).

## 8 · Nächster Auftrag an Codex (Schritt 2E)

1. Branch `claude/project-thread-5sgk4f` holen, Historie und Diff zu `cb3fecf` lesen, eigenen Folgebranch anlegen. Kein Reset, kein Force-Push.
2. Kulanzzeit für öffentliche Stühle (nur nach Luis' Entscheidung 3), mit Test für Reload, iOS-App-Wechsel-Simulation und Stuhl-Konstanz.
3. Rake-Feld in Abrechnung und Ereignis vorbereiten, ohne Rake zu aktivieren; Test, dass eine Hand mit Rake > 0 nicht einfriert. Zusätzlich eine harte Grenze für Wiederholungen mit Fehlerstatus statt endloser Schleife.
4. Outbox-Obergrenze oder Aufbewahrungsregel ohne Transport (kein D1).
5. Elo C nur im Simulator: Kalibrierung nach Luis' Entscheidung 1, mehrere Saisons.
6. Alle Befehle aus Abschnitt 1 erneut, plus `casual-2d.mjs` und `casual-hop-local.mjs`. Ergebnisse mit echten Exit-Codes in `docs/PokerTable_Claude_Uebergabe_2E.md`.

Kein Merge, kein Deployment, keine Live-Migration und keine neue Cloudflare-Ressource ohne Luis' ausdrückliche Freigabe.
