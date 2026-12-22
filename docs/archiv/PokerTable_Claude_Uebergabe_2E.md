# PokerTable · Übergabe an Claude · Schritt 2E

17.12.2026 · Branch `codex/step-2e-settlement` ab `claude/project-thread-5sgk4f` bei `928c2448d1b9e9926e5e8a637e579333480adab1`. Implementierung auf GitHub in `d3a3f8c`. Der Folgecommit enthält diesen Bericht und den Offline-Test für die HTTP-Grenzen.

## Abgrenzung und Prüfung von 2D

Übergabe 2D vollständig gelesen, alle 45 JPGs in der Bildübersicht geprüft. `git log --oneline cb3fecf..928c244`, `git diff --stat`, `git diff --check` und Quellvergleich zeigen zwei Commits. `ee63490` gruppiert Menschen, lässt Serverplätze weichen, ergänzt Nachkauf und die Querformatspalte und schützt vor dem Buy-in-Fallback nach 429. `928c244` liefert die Dokumentation und Bilder. Die Aufnahmen zeigen die Anordnung, belegen aber keine Interaktion auf echtem iOS.

Keine Freigabe für Abschnitt 7. Deshalb keine Kulanzzeit, keine Änderung der Bot-Stärke, keine Elo-Kalibrierung oder Aktivierung und kein Rate-Limit-Rollout. Kein Merge, Reset, Force-Push, Deployment, keine Live-Migration, kein D1-Zugriff oder Versand und keine neuen Cloudflare-Ressourcen.

## Implementierung und Grenzen

- In `party/pokerTable.ts` fehlte der Abzug im eingefrorenen Abrechnungsdatensatz. Dadurch hätte ein kleinerer Nettogewinn bei Rake die Erhaltungsprüfung verletzt. SettleInput, Ereignis und validateHand führen jetzt den Betrag mit. Nur sichere, nichtnegative ganze Chips sind gültig. Nettoeinsatz nach Rückgaben entspricht Gewinnen plus Rake. Der Standard bleibt null. Bei null fehlt das optionale Feld weiterhin im v1-JSON, damit alte Digests bei Wiederholungen stabil bleiben.
- `migrations/room/0003_rake.sql` und die eingebettete Kopie ergänzen ausschließlich die lokale Raumtabelle um rake mit Default 0. Die vorhandene Transaktion schreibt Ledger und Outbox zusammen. Der Testadapter zieht einen Chip ab und beobachtet die zweite Hand. Die reale Economy bleibt unverändert.
- Pro Hand höchstens drei Schreibversuche insgesamt, jeweils drei Sekunden Abstand. Keine Gutschrift vor Erfolg. Danach bleiben Hand und ausstehende Abrechnung im Speicher gesperrt. `settlementError` zeigt auch bei Wiederverbindung einen neutralen Fehler in beiden Layouts. Normales Fortsetzen ist gesperrt. Bei unklarem Commit zuerst Ledger, Hand-ID und Digest abgleichen. Keine automatische Wiederherstellung der laufenden Hand nach Prozessverlust, kein automatisches Entsperren.
- Selbst gewählte Grenze von 10.000 Zeilen je Raum einschließlich noch aufbewahrter Bestätigungen. Vor neuen Blinds läuft bei voller Outbox die vorhandene Bereinigung (maximal 128 bestätigte Zeilen ab sieben Tagen, keine angehaltenen Instanzen). Bleibt sie voll, pausiert der Tisch mit `outbox_full`. In der Transaktion greift die Grenze erst nach der Duplikatprüfung. Weder unbestätigte Ereignisse noch Ledger werden verworfen. Die Grenze ist keine Byte-Garantie. Vor Live-Betrieb Betriebskonzept für Entsperrung, Speicherüberwachung und bestätigten Abtransport klären. Ohne Transport bleibt ein voller Raum gesperrt.

## Tatsächliche Läufe

Windows, Node 24.21.0, lokale Pakete über npx --no-install, Telemetrie von Wrangler deaktiviert. Ein Strich bedeutet, dass kein verifizierbarer Prozess-Exit vorliegt. Keine Werte aus 2D übernommen.

| Befehl | Exit | Befund |
|---|---:|---|
| `npx tsc --noEmit` | 0 | App |
| `npx tsc --noEmit -p worker/tsconfig.json` | 0 | Worker |
| `npx vitest run` | 0 | 836 bestanden, 2 optionale Simulationen übersprungen, 53 Dateien |
| `npm run build` | 0 | bekannte Warnung über 500 kB |
| `python scripts/qa/schema.py -v` | 0 | 5 lokale Tests |
| `npx vitest run tests/competitiveRoom.test.ts tests/persistenceOutbox.test.ts` | 0 | 36 bestanden |
| `npx vitest run tests/httpBudget2e.test.ts tests/publicCasual2d.test.ts tests/matchRateLimit.test.ts` | 0 | 8 bestanden |
| `npx wrangler dev --local --config wrangler.matchmaking-local.jsonc --port 8787` | 1 | esbuild meldet Zugriff verweigert auf übergeordnetes Verzeichnis, Worker-Einstieg nicht auflösbar |
| `node scripts/qa/match-e2e-local.mjs` | 1 / 1 / — | zuerst ECONNREFUSED, dann HTTP 500 mit workerd inMemory ohne SQLite. Mit lokaler SQLite-Datei neun OK und Abschlussmeldung im Log, kein gesicherter Exit der abgebrochenen Befehlsgruppe |
| `node scripts/qa/casual-hop-local.mjs` | 1 / 1 / — | dieselben Startprobleme. Mit lokaler SQLite-Datei zehn OK bis einschließlich 100 BB, dann Abbruch vor dem Sechser- und Disconnect-Nachweis |
| `curl.exe --noproxy '*' -i -sS 'http://127.0.0.1:8787/api/match/list?pool=practice&tier=basalt'` | 7 | kein Listener, HTTP-Serie per curl offen |
| `QA_DIST=dist node scripts/qa/lobby-match.mjs` | — | 90 OK im Teillog, kein Abschluss |
| `QA_DIST=dist node scripts/qa/lobby-casual.mjs <Größen>` | — | nach Abbruch der Gruppe nicht gestartet |
| `QA_DIST=dist node scripts/qa/casual-2c.mjs` | — | nach Abbruch der Gruppe nicht gestartet |
| `QA_DIST=dist node scripts/qa/casual-2d.mjs` | — | nach Abbruch der Gruppe nicht gestartet |
| `node --check scripts/qa/<Name>.mjs` für alle sechs obigen Node-Skripte | 0 je Datei | ausschließlich Syntax |

Größen für alle vier Browserläufe als ein Argument `375x667,667x375,393x852,852x393,402x874,874x402,440x956,956x440,1440x900`. Der Browserversuch nutzte temporäre Offline-Einstellungen für Chromium, die nicht Teil des Commits sind. Der separate lokale workerd-Versuch nutzte ein Vite-SSR-Bundle, Port 8787 auf Loopback und eine leere Netzwerk-Freigabeliste. Die automatische Sicherheitsprüfung stoppte Browser- und Worker-Prozesse wegen eines ausgehenden Verbindungsversuchs zu dc.services.visualstudio.com mit möglicher Metadatenübertragung. Keine Freigabe dafür voraussetzen.

Der neue Offline-Test ruft MatchDirectory.fetch direkt mit Request-Objekten, echtem lokalem SQLite und simuliertem DO-Host und Raum-RPC auf. Er bestätigt 90 × 200, danach 429 mit positivem Retry-After und no-store, zweite IP frei, sechs IDs zugelassen und siebte abgewiesen. Er prüft keine Proxy-Header auf dem Transportweg.

## Weiter für Claude

Auf diesem Branch die offenen Browserläufe, Wrangler, beide WebSocket-Skripte und curl-Serie in einer isolierten Umgebung ohne externe Telemetrie wiederholen. Echte Exit-Codes ergänzen. Auch die neuen Pausenhinweise auf Desktop und Mobil visuell prüfen. Die vier Entscheidungen aus 2D Abschnitt 7 bleiben bei Luis. Keine Live-Aktion ohne gesonderte Freigabe.
