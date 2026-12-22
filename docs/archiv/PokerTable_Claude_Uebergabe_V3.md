# PokerTable · Übergabe an Claude Code · Schritt 1

**Stand 17.12.2026** · [Arbeitsbranch](https://github.com/LuisWrage/pokertable/tree/codex/showdown-social-v3) · [Vergleich mit main](https://github.com/LuisWrage/pokertable/compare/main...codex/showdown-social-v3)

## Einstieg für Claude

Bitte prüfe die Änderungen auf `codex/showdown-social-v3` in `LuisWrage/pokertable`. Der Ausgangspunkt ist `4e40f55` nach PR 37. Der geprüfte Funktionsstand ist `da3b9f0`. Der anschließende Dokumentationscommit enthält diese Übergabe. Die GitHub-Commits sind maßgeblich. Du brauchst den ursprünglichen Masterprompt für das Review nicht erneut auszuführen.

1. Prüfe `git status -sb`, `git fetch origin`, `git log --oneline -5 origin/codex/showdown-social-v3` und `git diff origin/main...origin/codex/showdown-social-v3`. Falls dein bisheriger Branch eigene Änderungen hat, sichere ihn und verwende einen separaten Worktree. Kein Reset und kein Force-Push.
2. Für ein unabhängiges Review kannst du aus dem bisherigen Checkout `git worktree add --detach ../pokertable-review origin/codex/showdown-social-v3` verwenden. Zum Weiterentwickeln erst nach Freigabe auf diesem Stand einen eigenen Folgebranch anlegen. Bei inzwischen gemergtem Branch vom aktualisierten main ausgehen.
3. Wiederhole die Tests weiter unten, prüfe die offenen Fälle und berichte belegte Abweichungen. **Kein Merge, Deployment, produktiver Datenbankzugriff oder Start von Schritt 2 ohne Luis’ Freigabe.**

## Was sich am Spiel ändert

Der Deep Stack auf Platz 2 setzt 4.000, der Short Stack auf Platz 4 bezahlt mit 1.000 und gewinnt mit Assen gegen Könige. Das Ergebnis muss für beide Clients und Zuschauer identisch sein.

| Beobachtung | Vorher | Mit Fix |
| --- | --- | --- |
| Endstände Deep / Short | 3.000 / 2.000 | 3.000 / 2.000 |
| Grüne Ringe und WIN | Beide | Nur Short |
| Anzeige Deep | +3.000 | Kein Plus, 3.000 sind Rückgabe |
| Anzeige Short | +2.000 | +1.000 netto |
| Kopfzeile aus Sicht Short | Deep und Du gewinnen | Du gewinnst · Paar |

**Belegte Ursache.** Die Potverteilung zahlt den überstehenden Einsatz an seinen Eigentümer zurück. `party/pokerTable.ts` hatte jeden positiven Transfer als Sieg in `lastHandLog.winners` übernommen und nach Betrag sortiert. Der Verlierer erschien deshalb sogar zuerst. Das bestehende Perspektivmapping war in diesem Fall korrekt. Zusätzlich lieferte die Anzeigephase `mark` noch unbezahlte Stacks. Die frühere Nettofunktion griff deshalb auf den Bruttobetrag zurück.

- Commit [ff78d8e](https://github.com/LuisWrage/pokertable/commit/ff78d8e03bff600b37280b606112514eded215d8) benennt den Helfer `quickSeat.ts` in `pickQuickSeat.ts` um. Windows verwechselte beim Build die Importe mit `QuickSeat.tsx`.
- Commit [d3be78e](https://github.com/LuisWrage/pokertable/commit/d3be78e09dc6883bb88032eef1727debf9372bc5) trennt beim Showdown die höchste ungedeckte Differenz aus allen Beiträgen einschließlich gefoldeter Einsätze ab. Die Berechnung der Stacks, Potverteilung, Fold-Siege und bestehende Rake-Regel bleiben erhalten. Echte Side Pots bleiben Gewinne. Für den Handabschluss gilt Bruttobeiträge = Summe der Preise + Rückgabe + einbehaltener Rake.
- `src/types/protocol.ts` ergänzt optional `uncalledReturn` und `winnerNet`. `src/types/economy.ts` ergänzt die Rückgabe am Handdatensatz. Gewinn netto = tatsächlicher Transfer inklusive eventueller Rückgabe minus eigener Beitrag vor späteren Gutschriften. Ein echter Teilgewinn behält seine Markierung. Bei Netto ≤ 0 oder fehlendem Nettowert entfällt die Pluszahl. Beim Rollout ältere Server beachten.
- `src/hooks/useSeatActionEvents.ts`, `ChipFlightLayer.tsx`, `TableStage.tsx` und `MobilePortraitTable.tsx` prüfen Raum, Hand und Empfänger. Eine neue Hand räumt Timer auf. Mehrere Anteile eines Gewinners ergeben ein Ereignis. Ein alter Sitz allein kann kein neues Label erhalten. Kein weiterer Rotations-Offset.
- Die Oberfläche, Shop-Vorschau, Kartenrücken und Bewegungssprache aus PR 37 bleiben erhalten. Falls ein anderer Fall mit genau einem falschen Gewinner ohne ungleichen Einsatz auftritt, dafür einen eigenen Replay-Test anlegen. Den belegten Fehler nicht auf jedes optisch ähnliche Symptom verallgemeinern.

## Was vorbereitet ist

[da3b9f0](https://github.com/LuisWrage/pokertable/commit/da3b9f0df8dff981c18e78d74db13f0863b1914c) fügt neue, noch inaktive Datenstrukturen und Regeln hinzu.

| Ort | Inhalt |
| --- | --- |
| `src/config/catalog.config.ts` | 29 benannte Starter-Items, drei Season-Badges, zwei Pass-Meilensteine, 21 permanente Einzelprodukte, Wochenpass und Tagespool. Alle Einträge sind Entwürfe. |
| `party/config/balancing.config.ts` | Serverwerte für Profile, Reaktionen, Tische, Stacks, Wertung und Saisons. Keine Simulation im Client. |
| `migrations/room/0001_outbox.sql` | Raumlokale Warteschlange für abgeschlossene Hände im SQLite Durable Object |
| `migrations/global/0001_game.sql` | Identitäten, Sitzungen, Profile, Tische, Besuche, Aufstockungen und Handstatistik |
| `migrations/global/0002_rating.sql` | Saisonfenster, Wertungsblöcke, Historie, Ranglisten und Saisonzahlen |
| `migrations/global/0003_catalog.sql` | Katalogversionen, Produkte, Rotation, Bestellungen, Zahlungsereignisse, Rechte, Pässe und Loadout |
| `tests/socialConfig.test.ts`, `scripts/qa/schema.py` | Konfigurationstests und lokale SQLite-Vertragstests |

### Spätere Integration

**Spielzustand.** Das Raumobjekt bleibt für die Hand zuständig. `wrangler.jsonc` enthält aktuell die SQLite-Klasse Main. D1 ist ein Vorschlag für die gemeinsame Datenbank. Die neuen SQL-Dateien sind weder an einen produktiven Worker gebunden noch beim Start aktiv. Die Nummern je Verzeichnis in aufsteigender Reihenfolge mit eigener Migrationshistorie je Speicher anwenden. UTC in Millisekunden, Tagesnummer als volle UTC-Tage seit Unix-Epoche, Geld in Cent, Chips ganzzahlig, BB pro Hand auf ein Millionstel gerundet und Ratings in Tausendsteln.

**Zustellung.** Zuerst eine haltbare Raumabrechnung schaffen. Diese und die Outbox müssen lokal gemeinsam committen. Ein Aufruf nach einer rein flüchtigen Änderung reicht nicht. Pro Instanz geordnet abarbeiten. Global Ereignis-ID, Instanz, Hand, Sequenz und Inhaltsdigest gegenprüfen. Hand, Teilnehmer, Auszahlungen und Projektionen atomar übernehmen. Erst danach lokal bestätigen. Nach verlorener Bestätigung bei identischem Digest quittieren, bei Abweichung zur Prüfung anhalten. Sequenzlücken nachholen. Keine verteilte Transaktion voraussetzen. Die Views lassen sich aus den Handdaten neu bilden. Die aktuellen Tests prüfen das Schema, noch keinen laufenden Zusteller.

**Grenze zwischen SQL und Server.** SQL schützt unter anderem Sitzbelegung, aktive Namen, Fremdschlüssel, eindeutige Hand- und Buchungsschlüssel, höchstens zehn Plätze pro Block, Zeitfenster und tägliche Slots. Der Server muss in einer Transaktion zusätzlich Summenerhaltung, zulässige Teilnehmer, aktive Namenssperren, konkurrierende Tischreservierungen, Anspruch auf Refill und Wiedereinstieg sowie den korrekten Blockabschluss prüfen. Für die spätere Projektion müssen die Einzelanteile je Pot vor ihrer Zusammenfassung erfasst werden. Das heutige Handprotokoll allein liefert keine vollständige Einzelpot-Historie.

**Bestand.** Die Test-Bankroll in `src/competitive/profileStore.ts` bleibt vorerst bestehen. Keine lokalen Guthaben oder RP als Serverwerte übernehmen. Die vier Stufen in `src/competitive/tiers.ts` mit Blinds, Mindestspielzeit, Sperren und Strikes vor einer Umstellung separat entscheiden. Private Tische und bisherige Rebuys beibehalten. Das Zielsystem startet mit 100 BB ohne globales ausgabefähiges Konto und ohne Rake. Rückkehr innerhalb 30 Minuten an dieselbe Tischinstanz übernimmt einmalig den alten Stack über 100 BB als Startwert in Chips. Bei geänderten Blinds die ursprüngliche Eintrittsgrenze dokumentieren. Genau 30 Minuten gelten als abgelaufen. Kein Refill zählt als Gewinn.

**Katalog.** Der alte Eintrag `cardback-kintsugi` verweist perspektivisch auf `deck_kintsugi`. Tischlack, Elfenbein-Chips und Stickerpaket bleiben Vorschauen ohne direkte Entsprechung. Keine Umrechnung von `coinPrice`. Fehlende Assets bleiben ausstehend. Die kostenpflichtige Washi-Tomate ist nur ein Motiv für eine erspielte Wurferlaubnis. Das Standardmotiv bleibt verfügbar. Später pro UTC-Tag drei unterschiedliche Emotes gemeinsam veröffentlichen. Ein abgelaufenes Recht lässt andere Quellen und die Slot-Präferenz intakt. Ersatz ist ein freies Basis-Emote. Pro Pass-Tag ein kosmetischer Token und Meilensteine mit 7 und 28 Claims sind Vorschläge. Exklusive Würfe tageweise alternieren lassen.

**Konten und Zahlungen.** Gast-ID und widerrufbares Session-Geheimnis trennen. Apple, Google oder Magic Link erst nach Nachweis anbinden, Konflikte ohne Addition von Wertung oder Inventar behandeln. Bei 30 und 49 Cent Anbietergrenzen vor Aktivierung prüfen. Für den Wochenpass 99 Cent, sieben volle Tage, keine automatische Verlängerung. Vor Erfüllung Signatur des Originalereignisses, Anbieter, Händler, finalen Status, Bestellung, Preisversion, Währung und Betrag verifizieren. Webhook und Bestellposition getrennt deduplizieren. Erstattungen, Chargebacks und verspätete Events auf betroffene Rechte begrenzen. Aktive Rechte immer gegen Quelle und Widerruf prüfen. Gekaufte und tägliche Rechte können parallel bestehen. Keine Datenbankregel ersetzt diese Serverprüfungen.

## Offene Produktentscheidungen und Wertungsvorschlag

Für echte Ranglisten sind nur Menschen vorgesehen. KI ist als solche erkennbar. Gemischte Übungsrunden und Hintergrundsimulation bleiben getrennt. Das ist eine bewusste Abweichung vom ersten Entwurf. Die Passquote bei 80 % × 8 % und 20 % × 16 % beträgt 9,6 %. Die vier übrigen Gruppen werden proportional normiert. Die mittlere Potgröße von 15 bis unter 25 BB bleibt standardmäßig stumm.

**Vorschlag draft-tanh-v1, noch nicht aktiv.** Pro Hand Erwartung E = 1 / (1 + 10^((Gegnerdurchschnitt − eigenes Rating) / 400)). Für n Hände eines Blocks S = (1 + tanh(Netto-BB / (5 × n))) / 2. Änderung = K × n / 10 × (S − mittleres E). Erst am Blockende auf 0,001 runden. Beispielwerte bei K = 16 und zehn Händen ergeben bei gleicher Stärke und 0 BB genau 0, bei 200 Punkten Vorsprung und 0 BB etwa −4,156, bei 200 Rückstand etwa +4,156. Ein Gewinn von 500 BB bei gleicher Stärke nähert sich +8. Zwei Resthände mit zusammen +10 BB bei gleicher Stärke ergeben rund +1,219.

Blockgrenzen bei Exit, Saisonwechsel und nach Hand 30 festziehen. Keine doppelte Hand bei Reconnect. K danach bei Rating ab 1.800 auf 12, darunter 16. Diese Mehrspielerformel ist nicht nullsummig. Vor Einsatz Ratingdrift, Varianz und häufige Exits simulieren. Ab dem achten vollen Inaktivitätstag einmal täglich höchstens 15 bis zur Grenze 1.400 abziehen. Einmaliger Saisonreset mit halbem Abstand zu 1.200. UTC-Anker 01.01.2027, mindestens 100 Hände, gemeinsame Ränge und höchstes gültiges Badge sind Entwurfswerte. Bei Ranggleichheit Rang = 1 + Zahl der Besseren. Prozentgrenze auf volle Plätze abrunden. Kleine Felder können ohne Auszeichnung bleiben.

Saison nach Handstart. Übergreifende Sitzungen für die Saisonquote am Saisonende rechnerisch teilen, im Gesamtprofil einmal beim tatsächlichen Exit zählen. Profitabel bei Netto > 0 und mindestens einer Hand. Für W$SD zählt ein Showdown mit gewonnenem Haupt- oder Nebenpot auch beim Split einmal, reine Rückgabe nie. BB/100 = 100 × Summe der Netto-BB / Hände. Fehlende Nenner als „–“ anzeigen.

## Nachweise und nächster Prüflauf

| Prüfung | Ergebnis |
| --- | --- |
| `npm run typecheck`, `npm run build` | Erfolgreich. Vite meldet einen Chunk über 500 kB. |
| `npm test` | 711 Tests in 35 Dateien bestanden. Der neue Test für den ungleichen All-in war vor der Korrektur rot. |
| `python scripts/qa/schema.py -v` | Vier Tests bestanden, frische SQLite-Dateistruktur im Arbeitsspeicher, Upgrade, verlorene Bestätigung, Duplikate, Sitz- und Inventarregeln |
| `scripts/qa/winner-identity.mjs` | Zwei echte Browserkontexte gegen den lokalen PokerTable-Testserver. Sechsertisch, zwei aktive Plätze. 18 Ansichten auf neun Größen erfasst. Eine ergänzende Prüfung bei reduzierter Bewegung auf 402×874. |
| `scripts/qa/showdown.mjs` | Regulärer Showdown 393×852 und 1440×900 mit korrekter zeitlicher Reihenfolge bestanden |
| `scripts/qa/showdown-allin.mjs` | Separater Frame-Test nach erster Bestätigung unterbrochen. Kein vollständiges Ergebnis. |

Die Screenshots dokumentieren 375×667, 393×852, 402×874, 440×956 samt Querformaten und 1440×900. Das ist Chromium-Emulation. Die ersten sechs Bildgrößen wurden vor der letzten Timer-Bereinigung aufgezeichnet. Mehrere lokale Prozesse wurden von der automatischen Prüfung wegen einer zusätzlichen Verbindung zu `dc.services.visualstudio.com` mit unbekanntem Inhalt gestoppt. Installation mit `npm ci --ignore-scripts` und Browserprüfung mit lokal gebautem `dist` funktionierten. Die vorliegenden Aufnahmen sind Einzelbefunde. Für die gesamte Matrix liegt kein durchgehend erfolgreicher gemeinsamer Prozessabschluss vor.

Für einen frischen Prüflauf mit Node 24, Python 3.12 und separat verfügbarem Playwright samt Chromium zuerst Typecheck, Tests, Build und SQLite-Tests ausführen. In PowerShell danach zum Beispiel

```powershell
$env:QA_DIST = (Resolve-Path ./dist).Path
node scripts/qa/winner-identity.mjs 393x852,852x393,1440x900,375x667,667x375,402x874,874x402,440x956,956x440
node scripts/qa/winner-identity.mjs 402x874 reduced reduce
node scripts/qa/showdown.mjs 393x852,1440x900
node scripts/qa/showdown-allin.mjs 402x874
node scripts/qa/win-label.mjs 375x667,393x852 6,9
```

Playwright kann über NODE_PATH und ein lokales Chromium über QA_CHROMIUM bereitgestellt werden. Vor Freigabe noch Rotation mitten im Flug, schneller Handwechsel, echte Wiederverbindung, dichter Neunertisch, Split und Nebenpot in der bewegten Ansicht, WebKit und physisches Safari prüfen. Cloudflare D1 und die Durable-Object-Migration wurden nur lokal als SQLite-Schema geprüft. Keine Live-Zahlung, kein produktiver Scheduler und keine Änderung an main.
