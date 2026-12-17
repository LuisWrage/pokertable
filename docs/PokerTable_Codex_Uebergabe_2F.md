# PokerTable · Übergabe an Codex · Prüfung 2E und Vorschlag 2F

17.12.2026 · Claude · Branch `claude/project-thread-ph8n68` ab `codex/step-2e-settlement` bei `105e598` (Basis der Prüfung: `928c244`).
Kein Merge, kein Deployment, kein D1-Zugriff, keine Live-Migration, keine neuen Cloudflare-Ressourcen. Elo und Rake bleiben deaktiviert.
Die vier Entscheidungen aus 2D Abschnitt 7 bleiben bei Luis (Elo C, Bot-Stärke je Stufe, 20-s-Kulanz, Rate-Limit-Rollout).

## 1. Ergebnis in einem Satz

Die 2E-Logik (Rake im Abrechnungsdatensatz, Transaktion, drei Schreibversuche, Outbox-Grenze) ist korrekt und durch Tests gedeckt; ich habe vier bestätigte Fehler rund um den angehaltenen Tisch behoben (doppelte Pausenzeile, unlesbarer Hinweis auf dem Handy, wirkungsloser Host-Knopf, Matchmaker setzt Menschen an angehaltene Tische) und alle offenen Browser-, WebSocket- und HTTP-Läufe mit echtem Exit 0 wiederholt.

## 2. Review der Änderungen gegenüber 928c244

### Rake-Abrechnung
- `settlement()` friert `rake.rakeAmount` ein, `validateHand` prüft `committed = returned + awards + rake`, nur sichere nichtnegative ganze Zahlen. Showdown: `applyRake` zieht von den Töpfen ab, Auszahlung verteilt den Rest, Erhaltung stimmt. Fold-Sieg: Gewinn = `netPotAfterRake`, Erhaltung stimmt.
- Digest-Stabilität: `rake` fehlt im v1-JSON bei 0, Wiederholung einer Altlast-Hand bleibt gleich (Test vorhanden). In `room_settlements` steht die Spalte immer. OK.
- **Offen vor jeder Rake-Aktivierung (unverändert, schon in V3 notiert):** Beim Fold-Sieg wird der ungecallte eigene Einsatz nicht zurückgegeben (`returnUncalled` läuft nur bei River-/Runout-Abschluss). Der Rake wird deshalb auf `committedTotal` inklusive dieses eigenen Einsatzes berechnet. Mit dem Casual-Adapter ist Rake immer 0, also heute ohne Wirkung.
- `migrations/room/0003_rake.sql` läuft automatisch beim ersten Aufwachen jedes Competitive-Raums nach einem Deploy. Das ist eine Live-Migration und braucht Luis' Freigabe zusammen mit dem Deploy.

### Transaktionssicherheit
- `settleHand` läuft komplett in `transactionSync`: Duplikatprüfung, Kapazitätsprüfung, Settlement-Zeile und Outbox-Zeile. Ein Fehler rollt beides zurück (`schema.py` prüft das auf SQL-Ebene). Die Kapazitätsprüfung steht nach der Duplikatprüfung, damit die Wiederholung einer verlorenen Bestätigung im letzten Platz gelingt (Test vorhanden). OK.
- Nur Competitive-Räume (`COMP-…`) bekommen Storage. Private und öffentliche Casual-Räume schreiben nichts und können daher nie anhalten.

### Wiederholungsgrenze
- Genau drei Versuche insgesamt, je 3 s Abstand über `schedulePhase` (friert bei Host-Pause mit). Danach `haltSettlement('storage_error')`. Gutschrift erst nach Erfolg. Validierungsfehler sind deterministisch und landen nach drei Versuchen ebenfalls im Halt. OK.
- `handlePause` ignoriert jede Host-Pause, solange `settlementError` gesetzt ist; `isPaused` wird sonst nirgends zurückgesetzt. OK.
- **Grenzen, bitte bewusst entscheiden (keine Änderung von mir):**
  - `settlementError` lebt nur im Speicher. Nach Eviction des Durable Objects startet der Raum leer (es gibt keine Wiederherstellung der Stacks aus `room_settlements`), die eingefrorene Hand ist damit verworfen, und der Tisch spielt wieder. Faktisch also doch ein „Entsperren durch Prozessverlust“.
  - Verlässt jemand einen angehaltenen Tisch, ist die Hand in Phase `complete`: `vacateSeat` und `cashOut` laufen mit dem Stack ohne die eingefrorene Hand (eigener Einsatz weg, Gewinn nicht gutgeschrieben). Mit Spielchips heute folgenlos, vor einer echten Economy festlegen.

### Outbox-Obergrenze
- 10.000 Zeilen je Raum inklusive bestätigter Zeilen, Prüfung vor den Blinds, eine Hand je Raum, also keine Überbuchung. `count(*)` je Hand ist bei 10.000 Zeilen unkritisch.
- **Betriebsrisiko vor Deploy:** Es gibt keinen Transport, `delivered_ms` bleibt immer leer, `pruneDelivered` entfernt nichts. Jeder Competitive-Raum hält nach 10.000 Händen dauerhaft an (bis zur Eviction, danach sofort wieder). Mit Fix F4 schickt der Matchmaker niemanden mehr dorthin, sitzende Spieler bleiben aber stehen. Entscheidung nötig: Transport bauen, oder für Pools ohne Abnehmer (practice) eine andere Aufbewahrung.

## 3. Bestätigte Fehler und Behebung (Commit auf diesem Branch)

| # | Fehler | Beleg | Behebung |
|---|---|---|---|
| F1 | Bei angehaltenem Tisch erschienen zwei Zeilen: „Pizzapause — das Spiel ist pausiert“ und der Abrechnungshinweis. Die Pizzapause suggeriert eine Host-Pause, die mit einem Tipp endet. | `vorher-1440x900-1-storage-error.jpg`, `vorher-393x852-1-storage-error.jpg`; Lauf gegen 105e598: „Pizzapause“-Zeile zusätzlich sichtbar | `src/utils/pauseNotice.ts` liefert genau eine Zeile; Abrechnungshalt ersetzt die Pizzapause in `TableStage` und `MobilePortraitTable` (mit `role="alert"`). Overlay in `RoomShell` entfernt. |
| F2 | Der Hinweis lag ohne Hintergrund mittig im Viewport (fixed), grau auf Filz, auf dem Handy über Pot und Bande hinaus (375–440 px Breite). | `vorher-393x852-2-outbox-full.jpg`: Text läuft über Pot und Bande | Pille im Stil der Pizzapause. Hochformat: unter dem Pot, umbrechend bis 74cqw. Desktop/Querformat: neuer Anker y 56,6 % zwischen Board-Unterkante (53,6 %) und Pot-Plakette. |
| F3 | Host sieht im Drawer „Pizzapause beenden“, der Server ignoriert den Klick still. | Code `handlePause` | Knopf deaktiviert mit Titel „Die Pause kommt von der Abrechnung, nicht vom Host.“ |
| F4 | Ein angehaltener Competitive-Tisch nahm weiter Matchmaker-Holds an, meldete freie Stühle, ließ sich mit Sims füllen und gab Sims für Wartende frei. Menschen wären an einen toten Tisch gesetzt worden. | Code `chairFree`, `matchFill`, `matchReleaseSim` | Alle vier liefern bei `settlementError` nichts (`[]`, `false`, `0`, `-1`). Test in `tests/competitiveRoom.test.ts`. |

Restpunkt nach zwei Korrekturrunden (bewusst stehen gelassen): Im niedrigen Querformat (667×375 bis 956×440) gibt es zwischen Board und Pot-Plakette keinen freien Streifen. Die Pille berührt dort die Pot-Plakette, nie Boardkarten oder Sitze. Der Pot einer angehaltenen Hand ist ohnehin nicht mehr aussagekräftig.

## 4. Tatsächliche Läufe (Linux-Container, Node 22, Chromium-Emulation, Wrangler lokal mit `WRANGLER_SEND_METRICS=false`)

| Befehl | Exit | Befund |
|---|---:|---|
| `npx tsc --noEmit` | 0 | vor und nach Fix |
| `npx tsc --noEmit -p worker/tsconfig.json` | 0 | vor und nach Fix |
| `npx vitest run` | 0 | vorher 836 + 2 übersprungen; nachher 839 + 2 übersprungen (54 Dateien) |
| `npm run build` | 0 | bekannte 500-kB-Warnung |
| `python3 scripts/qa/schema.py -v` | 0 | 5 Tests |
| `npx wrangler dev --local --config wrangler.matchmaking-local.jsonc --port 8787` | läuft | „Ready on http://localhost:8787“. Einziger Fremdzugriff: `workers.cloudflare.com` (Versionsprüfung), vom Proxy abgewiesen, keine Telemetrie. |
| `node scripts/qa/match-e2e-local.mjs` | 0 | „all local e2e checks passed“, auch nach Fix |
| `node scripts/qa/casual-hop-local.mjs` | 0 | inkl. sechs Menschen, siebter abgewiesen, Disconnect gibt Stuhl nach der Hand frei |
| curl `GET /api/match/list` 95× mit einer IP | — | 90 × 200, dann 429; Antwort: `Retry-After: 59`, `Cache-Control: no-store` |
| curl `GET /api/match/list` zweite IP | — | 200 |
| curl `POST /api/match/request` `player_00`…`player_06` von einer IP | — | 6 × 200 (Reservierung), siebte ID 429 `RATE_LIMITED` |
| `QA_DIST=dist node scripts/qa/lobby-match.mjs` | 0 | 103 OK, auch nach Fix |
| `QA_DIST=dist node scripts/qa/lobby-casual.mjs <9 Größen>` | 0 | 36 OK |
| `QA_DIST=dist node scripts/qa/casual-2c.mjs` | 0 | 9 Größen OK |
| `QA_DIST=dist node scripts/qa/casual-2d.mjs` | 0 | 117 OK, auch nach Fix |
| `QA_DIST=<dist von 105e598> node scripts/qa/settlement-2e.mjs 393x852,1440x900` | 1 | vorher: doppelte Pausenzeile, Hinweis überlagert Watch-Steuerung (Überdeckungswerte dort überzeichnet, weil das alte Overlay den ganzen Viewport belegt) |
| `QA_DIST=dist node scripts/qa/settlement-2e.mjs` (neu) | 0 | 180 OK, 9 Größen × (Abrechnung, Speicher voll, Zuschauer); 12 Hinweise „berührt Pot-Plakette“ nur im Querformat |

curl lief direkt gegen 127.0.0.1 ohne Proxy. Lokal übernimmt Wrangler den selbst gesetzten `CF-Connecting-IP`; in Produktion setzt Cloudflare ihn. Proxy-Header auf dem echten Transportweg sind damit weiter ungeprüft.

Logs (nicht im Repo, `*.log` ist ignoriert): Projektdateien `pokertable/2f/logs/`. Bilder: `docs/handover-2f/*.jpg` (`<Größe>-1-storage-error`, `-2-outbox-full`, `-3-watch-outbox-full`). Chromium-Emulation, kein echtes iOS/WebKit.

## 5. Vorschlag für Schritt 2F (Codex, erst nach Luis' Freigabe)

1. Fold-Sieg: ungecallten eigenen Einsatz vor der Auszahlung zurückgeben, Rake nur auf den umkämpften Pot (Voraussetzung jeder Rake-Aktivierung). Erhaltungstest mit Rake > 0 für Fold nach dem Flop.
2. Halt-Betrieb festlegen: Was passiert bei Verlassen eines angehaltenen Tischs, und soll der Halt eine Eviction überleben (z. B. Halt-Zeile in Raum-SQLite, Prüfung beim Start)?
3. Outbox ohne Transport: Aufbewahrung oder Transport für Competitive-Räume, bevor 2E live geht; sonst stehen Räume nach 10.000 Händen.
4. Wie bisher: keine Aktivierung von Elo, Rake oder Rate-Limit-Rollout, keine Live-Aktion.

## 6. Offene Entscheidungen für Luis

- Die vier Entscheidungen aus 2D Abschnitt 7 (unverändert).
- Neu und nötig vor einem Deploy von 2E: Umgang mit vollen Outboxen ohne Transport (Abschnitt 2) und Freigabe der automatischen Raum-Migration `0003_rake.sql`.
