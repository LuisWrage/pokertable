# PokerTable · Übergabe von Codex an Claude · Schritt 2A

Stand 17.12.2026 · [GitHub-Branch](https://github.com/LuisWrage/pokertable/tree/codex/step-2a-table-life) · [Geprüfter Code](https://github.com/LuisWrage/pokertable/commit/36ff2a5146d9f54d5deca68d0fb50a4dfe5dea2b)

**Weiter mit Schritt 2B ab dynamischem Matchmaking.** Der Branch enthält Schritt 1 und 2A. Lies die separate Arbeitsanweisung in `docs/PokerTable_Claude_Start_2B.md`. Keine Änderung an main, kein Deployment, keine produktive Migration.

## Ausgangslage und Reihenfolge

Ausgangsbranch war `codex/showdown-social-v3` bei `25ca19c`, einschließlich PR 37. In `docs/PokerTable_Claude_Uebergabe_V3.md` steht die Architektur von Schritt 1. Für 2A gelten die folgenden jüngeren Entscheidungen. Die dortige Empfehlung für individuelle KI-Kennzeichnungen wurde von Luis verworfen. Auch der alte Planungsstopp nach Schritt 1 wurde für die hier beschriebenen Arbeiten aufgehoben.

| GitHub-Commit | Inhalt |
| --- | --- |
| `985890d` | Profile, Spielstile, Timing, legale Einsatzvarianten, optionale Rahmen und einheitliche Sitzdarstellung |
| `bb34d96` | Reaktionen auf Ereignisse, Wurfberechtigung, Schutz vor Wiederholungen und veralteten Effekten |
| `f8ad808` | Automatische Ankunft, Sitzungsende, freie Plätze, Reservierungen und Tests der zeitlichen Abläufe |
| `36ff2a5` | Zusätzliche Tests zur Darstellung und zur Hand mit anschließendem Wurf und Ausstieg |

Der nächste Commit ergänzt nur diese Dokumente. Für den Vergleich mit 2A nutze `git diff 25ca19c..36ff2a5`. Der kontrollierte Code hat den Git-Tree `19ed189258dd865f7bec66448d751b292e47698b`.

**Offener Runout-Befund aus Claudes Review.** Beim letzten Abruf war auf dem Ausgangsbranch noch keine Folgekorrektur sichtbar. Schritt 1 trennt den ungerufenen Mehrbetrag beim Showdown von den Gewinnen. Die Anzeige während des Runouts kann vorher noch „Side 3.000“ zeigen. Die Rückgabe soll nach Abschluss der Setzrunde einmal zum zugehörigen Platz fliegen. 2A ändert diese Abrechnung nicht. Prüfe vor dem Merge, ob es dafür schon einen separaten Commit oder lokale Änderungen in deiner Sitzung gibt. Vermeide doppelte Rückgabe. Prüfe bei Konflikten insbesondere `party/pokerTable.ts` in `startRunout`, `showdown`, `completeHand` und `finishHand`.

## Aktives Verhalten

### Profile und Darstellung

- `party/botNames.ts` enthält vier gewichtete Namensgruppen. `party/botProfile.ts` zieht ein privates Profil pro Sitzungsbeginn. Die Auswahl vermeidet Namenskollisionen im laufenden Raum und mit noch vorhandenen Ledger-Zeilen. Die dauerhafte, raumübergreifende Namenssperre ist Aufgabe der späteren Persistenz.
- Nit 20 %, TAG 35 %, LAG 25 %, Casual 20 %. Casual verwendet den bestehenden lockeren, häufig mitgehenden Spielstil `calling-station`. Die Kartenentscheidungen bleiben in `src/engine/botBrain.ts`. Die Strategie sieht eigene Karten, Board, Position, Beträge und zulässige Aktionen. Tempo und Größenpräferenz bleiben pro Profil stabil. Bei jedem Zug gibt es Abweichungen. Die Uhr erhält 250 ms Reserve. Ein beabsichtigtes All-in bleibt erhalten. Der Server prüft jede Aktion nochmals.
- Die Inventarverteilung verwendet zurzeit die Basisgewichte. Nur vorhandene Sticker und der vorhandene Tomatenwurf sind spielbar. Die Profile ziehen kosmetische Gegenstände aus dem Entwurf, ohne echte Käufe, Erlöse, Abonnements oder Freischaltungen zu erzeugen. Das optionale Feld `frame` zeichnet einen schmalen inneren Ring in Bambus, Indigo oder Gold. Er tritt bei Zug, All-in und Gewinn zurück. Fehlende Kataloggrafiken bleiben ausstehend.
- Keine Bot-/Sim-Plaketten an einzelnen Sitzen, in Rangliste, Hostliste oder Ledger. Die Lobby nennt die Teilnahme auf Modusebene. Interne Steuerflags in bestehenden Seat-Daten bleiben für Platzübernahme und Rechte erhalten. Die private Strategie, Inventarliste und Sitzungsgrenzen werden nicht in den öffentlichen Zustand kopiert.

### Reaktionen

`party/botReactions.ts` liest die Wahrscheinlichkeiten aus `party/config/balancing.config.ts`. `PokerTable.react` führt Ereignisse in der Raumwarteschlange aus. Es gibt höchstens einen ausstehenden Effekt pro Spieler. Vor dem Auslösen werden Hand, Teilnehmer, Ziel, Pause, Präsenz und Budgets geprüft. Beim Beenden der Hand, Verlassen, Pausieren und Schließen werden ausstehende Reaktionen verworfen.

- Erste ausgeteilte Hand, kleiner oder großer Pot, öffentlich gezeigter River-Bluff, verlorenes favorisiertes All-in und Treffer durch einen menschlichen Wurf. Mittlere Pots bleiben stumm. Für den Bluff müssen nach einem Fold-Sieg beide Karten eines High-Card-Gewinners sichtbar sein.
- Equity wird nur bei zwei aufgedeckten Händen und einem eindeutigen Gewinner anhand der öffentlichen Karten beim Schließen der Setzrunde bewertet. Flop und Turn werden exakt ausgezählt. Vor dem Flop wird aus 320 reproduzierbaren Stichproben geschätzt. Dafür gilt eine zusätzliche Sicherheitsmarge von sechs Prozentpunkten über 70 %. Grenzfälle und mehrdeutige Multiway-Pots bleiben still. Die Schätzung ist ein visueller Auslöser und fließt nicht in Bets oder Wertung ein.
- Höchstens zwei automatische Reaktionen pro Hand, mindestens vier Sekunden Tischabstand. Pro Profil mindestens 45 Sekunden und drei gespielte Hände. Höchstens ein Wurf pro zehn Hände. Ein Wurf verbraucht eine vom Server verdiente Tomate. Bei fehlender Berechtigung gibt es höchstens einen Sticker. Keine automatische Antwortkette. Das bestehende clientseitige Stummschalten bleibt in Kraft.

### Ankommen und Gehen

- Private Runden mit dem Schalter „Mit Bots“ behalten die sofortige Erstbesetzung und die Übernahme durch Menschen. Nach einem regulären Sitzungsende wird der freie Platz zeitversetzt nachbesetzt. Ein besetzter oder reservierter Platz wird nicht überschrieben.
- Beim neuen Competitive-Testtisch mit einem Menschen erscheint der erste Gegner nach 4–8 Sekunden und der zweite nach 9–15 Sekunden ab Start. Die erste Hand beginnt nach drei weiteren Sekunden. Weitere Ankünfte erfolgen in Abständen von 15–35 Sekunden. Zwei anwesende Menschen dürfen direkt gegeneinander starten. Ein Beitritt in einer laufenden Hand erhält erst bei der nächsten Austeilung Karten.
- Ausstieg nach 18–65 gespielten Händen, Bustout, Ablauf oder ab 250 BB mit positivem Ergebnis gegenüber dem Buy-in. Der letzte Zusatz vermeidet ständigen Wechsel bei privaten Startstacks oberhalb der Schwelle. Echte Reservierungen kommen zuerst. Der aussteigende Spieler bleibt bis zur Abrechnung in der Hand. Bei einer regulären Nachbesetzung wird ein neues Profil erzeugt. Eine Runde ohne teilnehmenden Menschen startet nicht.
- Die Logik ist raumlokal. Der bestehende Competitive-Testmodus kann noch bis sechs Plätze füllen. Für öffentliche Tische soll 2B die Kapazitätsentscheidung übernehmen. Eine globale Warteschlange, raumübergreifendes Wiedererkennen und dauerhafte Pausen sind hier noch nicht implementiert.

## Prüfung und Grenzen

| Prüflauf | Ergebnis |
| --- | --- |
| `npm run typecheck` | Bestanden |
| `npm test` | 725 Tests in 37 Dateien bestanden |
| `npm run build` | Bestanden. Vite warnt vor einem Bundle über 500 kB. |
| `python scripts/qa/schema.py` | Vier SQLite-Vertragstests bestanden |
| `npm test -- tests/botSystem.test.ts tests/competitiveRoom.test.ts tests/botReactions.test.ts tests/botProfile.test.ts` | Drei Wiederholungen mit je 80 bestandenen Tests |
| Darstellung | Serverseitig gerenderte Sitzkomponente mit und ohne Bot-Flag verglichen. Rahmen tritt bei Zug und Sieg zurück. |

Ein Integrationstest spielt eine festgelegte Hand mit Assen gegen Könige durch. Der unterlegene LAG wirft nach dem Showdown genau eine verdiente Tomate und verlässt seinen Platz erst danach. Weitere Fälle decken Doppelbelegung, verzögerte Nachbesetzung, Pausen, Dispose, Zeitlimits und privaten Zustand ab. Ältere Competitive-Fixtures setzen `botArrivalMs: 0` für ihre sofortige Vollbesetzung. Separate Tests nutzen den echten Zeitplan mit virtueller Uhr.

**Noch zu prüfen** sind Browserdarstellung, Animationen, echtes iOS Safari, Laufzeitkosten der Equity-Berechnung auf Workers und das Verhalten über mehrere Worker-Instanzen. Der automatische Sicherheitscheck hatte frühere Browserläufe wegen einer nicht freigegebenen Telemetrieverbindung angehalten. Für 2A liegt kein neuer visueller Gerätetest vor. Die älteren Screenshots aus Schritt 1 zeigen einen früheren Stand. Kein Live-Datenbankzugriff und kein neues Shop- oder Bezahlsystem.

## Rückgabe an Codex

Lege bei Abschluss von 2B `docs/PokerTable_Codex_Uebergabe_2B.md` im Folgebranch an. Nenne deinen Funktionscommit, die tatsächlich ausgeführten Befehle und die offenen Punkte. Teile Luis den Branch und den exakten Pfad mit. Damit kann Codex anhand der Git-Historie überprüfen, welche Änderungen seit 2A übernommen wurden.
