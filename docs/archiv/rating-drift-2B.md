# Rating-Drift draft-tanh-v1 · Schritt 2B

**Lokale Simulation.** Alle Zahlen stammen aus `party/rating/drift.ts` (seeded, deterministisch) auf Node 22 in diesem Arbeitsbaum. Keine Live-Daten, keine Datenbank, keine echten Spieler. Die Wertung ist weiterhin nicht aktiv.

## Modell

- Population von Menschen mit verdeckter Spielstärke `skill ~ N(0, skillSd)` an 6-Max-Ranked-Tischen, BB = 100 Chips, Startstack 100 BB je Hand.
- Pro Hand: 85 % umkämpfter Pot mit zwei (70 %) oder drei Beteiligten, Einsatz je Beteiligtem log-normal (Median 4 BB, σ = 1,1, gedeckelt auf 100 BB), sonst nur Blinds. Gewinner gewichtet mit `exp(skill)`. Die Chips sind pro Hand exakt nullsummig (`chipBalance = 0`).
- Nach jeder Hand verlässt jeder Sitzende mit `exitPct` den Tisch. Der offene Teilblock wird über `RatingEngine.exit` geschlossen, ein wartender Spieler rückt nach.
- Die Wertung läuft vollständig über die echte `RatingEngine` (Zehnerblöcke, K-Plan 32/16/12, Abschluss bei Hand 30, Runden erst am Blockende). Simulierte Dauer etwa 12,5 bzw. 67 Stunden, daher kein Decay und kein Saisonwechsel im Lauf.

## Ergebnisse

| Lauf | Seed | Spieler / Tische | Tischhände | Spielerhände | Exits | Blöcke | Drift Mittelwert | SD | Größter Ausreißer | Korrelation Skill |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Standard (`DEFAULT_DRIFT`) | 20270101 | 240 / 30 | 45.000 | 270.000 | 5.345 | 29.461 | −10,18 | 27,08 | 1113,78 (h0090, skill −0,86, 1.054 Hände) | 0,869 |
| Standard ohne Skill (`skillSd 0`) | 20270101 | 240 / 30 | 45.000 | 270.000 | 5.345 | 29.461 | −10,04 | 13,11 | 1157,04 (h0038) | – |
| Anderer Seed | 7 | 240 / 30 | 45.000 | 270.000 | 5.431 | 29.479 | −10,50 | 27,90 | 1113,64 (h0055) | 0,873 |
| Häufige Exits (`exitPct 0,10`) | 20270101 | 240 / 30 | 45.000 | 270.000 | 26.978 | 41.503 | −11,74 | 24,47 | 1110,56 (h0001) | 0,862 |
| Groß | 20270101 | 600 / 60 | 240.000 | 1.440.000 | 28.637 | 157.391 | −22,94 | 29,46 | 1104,47 (h0230, skill −0,77, 2.318 Hände) | 0,876 |
| Groß ohne Skill | 20270101 | 600 / 60 | 240.000 | 1.440.000 | 28.637 | 157.391 | −22,04 | 14,06 | 1134,92 (h0002) | – |

Mittelwertverlauf Standardlauf (Punkte nach je 7.500 Tischhänden): 1198,26 · 1196,37 · 1194,66 · 1193,03 · 1191,33 · 1189,82. Großer Lauf (je ≈ 40.000 Tischhände): 1196,08 · 1192,33 · 1188,45 · 1184,71 · 1180,80 · 1177,07.

Die Drift beträgt in allen Läufen etwa **−0,9 bis −1,0 Punkte pro 100 gewertete Hände und Spieler** und ist nahezu linear. Sie hängt praktisch nicht von der Spielstärke ab (mit und ohne Skill gleich) und steigt leicht mit häufigeren Exits (mehr kurze Restblöcke).

Reproduktion: `npx vitest run tests/ratingDrift.test.ts`. Der Test pinnt die Zahlen des Standardlaufs und prüft Determinismus, Nullsumme der Chips, monotone Drift, Drift je Spielerhand zwischen −0,02 und 0, Korrelation > 0,7, SD < 60 und Ausreißer < 200 Punkte Abstand zu 1.200. Die übrigen Zeilen entstehen mit `simulateDrift({...})` und den genannten Optionen.

## Einschätzung

draft-tanh-v1 ordnet die Spieler zuverlässig nach Stärke (Korrelation ≈ 0,87), die Streuung bleibt moderat (SD ≈ 27–29 Punkte, reines Rauschen ≈ 13–14) und kein Ausreißer kommt in die Nähe der K-Grenze 1.800 oder der Decay-Grenze 1.400. Die Formel ist aber wie erwartet nicht nullsummig und **systematisch deflationär**: tanh sättigt beim einzelnen großen Gewinner eines Blocks, während die Verlierer im linearen Bereich bleiben, sodass die Summe aller S unter der Summe aller E liegt. Der Saison-Reset halbiert den Abstand zu 1.200 und begrenzt den Effekt auf etwa eine Saisondrift (bei ~1.000 Händen rund −9 Punkte). Problematischer ist, dass die Deflation pro gespielter Hand anfällt und damit Vielspieler gegenüber Gelegenheitsspielern leicht benachteiligt. Vor einer Aktivierung empfehlen wir eine Entscheidung zwischen (a) einer Mittelwert-Korrektur des Pools beim Saisonreset, (b) einer kalibrierten Bias-Korrektur je Block (≈ +0,009 Punkte je Hand) oder (c) einer symmetrischen Variante des Ergebnisterms, jeweils erneut mit diesem Simulator zu prüfen. Grenzen des Modells: vereinfachte Potgrößen ohne Positionseffekte, konstante Stacks, fester Spielerkreis (wartende Nachrücker starten erst bei ihrer ersten Hand mit 1.200) und keine Mehrsaisonläufe.
