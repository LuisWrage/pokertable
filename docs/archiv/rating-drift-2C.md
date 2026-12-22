# Wertungsvergleich 2C – isolierte Simulation

Seed 20270101, 240 Personen, 30 Sechsertische, 45.000 Tischhände, 270.000 Spielerhände. Gleiche Kartenersatzdaten und Abgänge pro Vergleich. Jeder Lauf schließt auch die offenen Restblöcke am Messende. Deshalb weicht die Referenz leicht von 2B ab. Keine produktive Verwendung.

| Modell | Drift vor Reset | Nach Reset | SD vor Reset | Korrelation mit Spielstärke | Drift bei 10 % Ausstiegen vor Reset |
|---|---:|---:|---:|---:|---:|
| Unverändert | −10,1662 | −5,0832 | 27,07 | 0,8681 | −11,7176 |
| A · Pool beim Reset zentrieren | −10,1662 | 0 | 27,07 | 0,8681 | −11,7176 |
| B · +0,009 je Hand beim Blockabschluss | −0,0386 | −0,0193 | 27,07 | 0,8680 | −1,5914 |
| C · symmetrische Paare | 0 | −0,000021 | 13,04 | 0,9219 | 0 |

Drift in Punkten pro Person gegenüber 1.200. Standard 2 % Ausstiege pro Sitz und Hand (5.345 Exits, 29.620 Blöcke), Stresstest 10 % (26.978, 41.659). Chipbilanz überall null. Reproduktion mit `npx vitest run tests/ratingDrift.test.ts --silent=false --reporter=verbose`.

A verteilt nach dem Soft-Reset die fehlenden Milli-Punkte gleichmäßig. Während der Saison bleibt der Nachteil für Vielspieler bestehen. B schreibt pro Block neun Milli-Punkte je Hand gut, abhängig vom Spielermix kann der Ausgleich zu groß oder zu klein sein.

C vergleicht pro Hand jedes Sitzpaar. Der Ergebnisterm ist (1 + tanh((Netto-BB A − Netto-BB B) / 5)) / 2. Abzüglich der paarweisen Erwartung, multipliziert mit dem kleineren K und geteilt durch zehn und die Gegnerzahl. Einmal je Paar auf Milli-Punkte runden, exakt gegenbuchen und beim jeweiligen Blockschluss posten. Die Summe ist nach Abschluss aller Blöcke null. Zwischenzeitlich liegen Teile in offenen Blöcken. Das bestehende separate Runden beim Soft-Reset lässt fünf Milli-Punkte Differenz über 240 Personen.

Empfehlung zur weiteren Prüfung ist C. Die Streuung halbiert sich ungefähr. Vor Freigabe weitere Seeds, echte Ligagrenzen, unterschiedliche K-Werte, mehrere Saisons und die Verteilung der Rundungsreste beim Reset prüfen. Das Modell bildet vereinfachte Pots mit festen Startstacks ab. Es belegt keine Live-Spielstärke. Weder Rating noch eine Korrektur ist aktiviert.
