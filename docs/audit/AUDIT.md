# Qualitäts-Audit

Geprüft wird der Stand `3d465ac` (22.12.2026), gearbeitet wird auf dem Branch `audit/qualitaet`.
Diese Datei ist das Gedächtnis des Audits: jeder Befund steht hier mit Beleg, Ursache, Lösung und Stand.

**Status:** `offen` · `behoben` (mit Nachweis) · `Frage` (Luis entscheidet, siehe [Offene Fragen](#offene-fragen)) · `Fehlalarm` · `bleibt` (geprüft und begründet so gelassen)

**Schwere:** *kritisch* = falsches Spielergebnis, sichtbare fremde Karten, Datenverlust, Sicherheitslücke, Absturz · *hoch* = ein Spieler merkt es im normalen Spiel · *mittel* = Randfall oder Risiko · *niedrig* = Unsauberkeit

## Gesamtzustand in zehn Sätzen

1. Das Spiel war im Kern solide: Handbewertung, Pots, Mindesterhöhung und Kartengeheimnis stimmten in 60.000 Zufallshänden.
2. Vier kritische Fehler gab es trotzdem: Der Host konnte einen Gegner im All-in hinauswerfen und dessen Pot gewinnen (A-1), eine vorgemerkte Aktion warf in der nächsten Hand gute Karten weg (C-3), im Competitive wurde eine Abrechnung doppelt gutgeschrieben (C-1), und ein zweiter Tab beendete dort die laufende Partie (C-2).
3. Der Server war an mehreren Stellen zu gutgläubig, etwa bei Verbindungs-Kennungen, erfundenen Tischcodes und Aufrufen von fremden Webseiten.
4. Nach einem Neustart oder Deploy vergaß ein Tisch Passwort, Einstellungen und Einladung.
5. Die Oberfläche sah gut aus, hatte aber auf kleinen und quer gehaltenen Bildschirmen viele Stellen, an denen Text abgeschnitten oder verdeckt war.
6. Mit künstlich gebremstem Rechner ruckelt am Desktop das Wegwerfen der Karten, vorher wie nachher (F-1); bei normaler Geschwindigkeit läuft es flüssig. Das Austeilen läuft gebremst jetzt mit 46 statt 28 Bildern pro Sekunde.
7. Die Spuren der Runde-für-Runde-Arbeit waren überall: 27 Gestaltungsdateien, die sich gegenseitig überschrieben, Farben ohne gemeinsame Quelle, Anleitungen, die nicht mehr stimmten.
8. Eine einzige Server-Datei mit über 4.300 Zeilen machte jede Änderung riskant.
9. Heute sind alle kritischen und hohen Befunde behoben. Fehler in Regeln, Server und Abrechnung sichern Tests, die vorher rot waren; Fehler im Aussehen sichern Prüfungen im Browser und der Bildvergleich.
10. Offen sind Entscheidungen, die nur du treffen kannst, vor allem: simulierte Spieler, Rechtliches, Preise und die Saison.

**Die fünf größten Baustellen (und was daraus wurde)**

| | Baustelle | Ergebnis |
| --- | --- | --- |
| 1 | Regeln, Fairness und Abrechnung: A-1, A-2, B-1 bis B-7, C-1 bis C-4, C-9, C-10 | behoben, jeder Fall mit eigenem Test |
| 2 | Tische überstehen Neustart und Verbindungsabbruch: B-5, C-12, C-14, K-1 | behoben |
| 3 | Kleine und quer gehaltene Bildschirme: D-1 bis D-22, D-51 bis D-67 | behoben bis auf sehr lange Namen am Handy (D-15) |
| 4 | Gestaltungsdateien ohne Ordnung: G-1 bis G-9 | 18 statt 27 Dateien, benannte Farben und Ebenen, 247 statt 564 verschiedene Farbwerte |
| 5 | Riesige Dateien: G-10, J-1 | Server in 24 Teile, Tischrahmen in Bausteine, Startseite lädt die Hälfte |

## Ausgangslage (gemessen auf 3d465ac)

| Messung | Ergebnis |
| --- | --- |
| `npx tsc --noEmit` | 0 Fehler, 3,5 s |
| `npx tsc -p worker/tsconfig.json` | 0 Fehler, 1,2 s (wird von keinem Skript aufgerufen) |
| `npx vitest run` | 70 Dateien grün, 3 übersprungen; 1161 Tests grün, 18 übersprungen; 42,6 s |
| `npm run build` | grün, 2,8 s; Warnung „chunk larger than 500 kB“ |
| JavaScript | 762,9 kB in einer Datei (gzip 245,4 kB) |
| CSS | 243,5 kB in einer Datei (gzip 45,9 kB) |
| `dist/` gesamt | 4,9 MB, davon 3,3 MB aus `public/`; 40 Schriftdateien |
| Browser-Prüfungen (`scripts/qa/run-all.mjs`) | 35 von 41 grün, 6 rot (siehe unten) |
| `npm audit` | 6 Meldungen (4 hoch, 2 mittel), alle über `partykit` und `zod` |
| CSS-Werte | 244 Hex-Farben, 316 `rgba()`, 48 `z-index`-Werte, 62 Dauern, 18 Kurven, 54 Keyframes, 6 `!important` |

Rote Browser-Prüfungen vorher: `sticker 375x667,393x852,440x956 9` und `sticker 360x740,402x874 4` (Sticker beim Flug kurz zu dunkel), `cardbacks 1366x768` (Zeitüberschreitung), `lobby 390x844,402x874,844x390` (zu kleine Tippfläche), `lobby-sheets` (abgeschnittene Shop-Namen, danach Zeitüberschreitung), `webkit` (startet nicht, der WebKit-Treiber fehlte in dieser Umgebung; für das Nachprüfen habe ich ihn installiert).

Bilder pro Sekunde auf dem Produktions-Build, CPU vierfach gedrosselt: Austeilen Handy 39, Sticker Handy 41, Fold Handy 51, All-in Handy 57; Austeilen Desktop 43, **Fold Desktop 16**, All-in Desktop 52.

## Befunde

### A. Spielregeln und Engine

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| A-1 | kritisch | Der Host kann einen Gegner, der All-in ist, hinauswerfen und gewinnt dessen Pot. `pokerTable.ts` `handleKick` → `vacateSeat` faltet eine All-in-Hand. | `handleLeave` schützt laufende All-ins (`mustStayInHand`), `handleKick` nicht. | Wie beim Verlassen: erst vormerken, nach der Hand entfernen. | behoben |
| A-2 | hoch | Ist der Big Blind mit weniger als dem Small Blind All-in (z. B. 4 bei 5/10, zu zweit), muss der Small Blind noch „mitgehen“, obwohl er schon mehr bezahlt hat. Läuft die Uhr ab, verliert er eine Hand, in der es nichts zu entscheiden gab. | `isRoundComplete` vergleicht mit dem Big Blind statt mit dem, was die Gegner wirklich gesetzt haben. | Runde ist fertig, wenn der einzige handlungsfähige Spieler mindestens so viel gesetzt hat wie alle anderen. | behoben |
| A-3 | niedrig | Das Mischen ist minimal schief: `uint32 % (i + 1)`. Der Kommentar behauptet „unbiased“. | Modulo ohne Verwerfen der Restwerte. | Restwerte verwerfen (rejection sampling). | behoben |
| A-4 | niedrig | Bei einem Sieg durch Folden würde Rake auch auf den nicht gecallten Teil des Einsatzes fallen. Heute ohne Folge, weil Rake überall 0 ist. | `returnUncalled` läuft nur am Showdown. | Rückgabe auch beim Sieg durch Folden. | bleibt (Rake ist überall 0; vor dem Einschalten klären) |
| A-5 | – | Mehrere kurze All-ins, die zusammen eine volle Erhöhung ergeben, öffnen die Runde nicht neu (Turnierregeln sehen das vor). | Hausregel nicht festgelegt. | Regelfrage | Frage |
| A-6 | – | Wechselt der Tisch von drei auf zwei Spieler, kann derselbe Spieler zweimal hintereinander Big Blind zahlen. | Button wandert immer einen Platz weiter. | Regelfrage | Frage |
| A-7 | – | Handbewertung (Kicker, Rad, alle Kategorien), Side Pots, Mindesterhöhung, unvollständige Erhöhung, Heads-up-Reihenfolge, ungerader Chip, Rückgabe: geprüft. Eigene Vergleichsrechnung über 4.000 Handpaare und 3.000 Pot-Aufteilungen, dazu 60.000 komplette Zufallshände mit 2, 3, 6 und 9 Plätzen auf dem echten Server: Chipsumme stimmt nach jeder Aktion, kein negativer Stack, keine hängende Hand, kein Kartenleck. | – | Simulation läuft jetzt bei jedem Testlauf mit (`tests/handSimulation.test.ts`, länger mit `SIM_HANDS`). | behoben |

### B. Server, Fairness und Sicherheit

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| B-1 | hoch | Der Browser darf seine Verbindungs-ID selbst wählen (`_pk` in `worker/index.ts:215`). Zwei Verbindungen mit derselben ID überschreiben sich, ein Platz bleibt „verbunden“, obwohl niemand mehr da ist. | ID wird ungeprüft übernommen. | Der Worker vergibt die ID. | behoben |
| B-2 | hoch | Das interne Matchmaking-Verzeichnis ist unter `/parties/match-directory/<name>/…` von außen erreichbar. Das umgeht die Bremse gegen Massenanfragen und legt beliebig viele Speicherobjekte an. | `routePartykitRequest` reicht jede Klasse durch. | Nur die Tische (`main`) zulassen. | behoben |
| B-3 | mittel | Jede fremde Webseite darf einen Tisch anlegen und einstellen (`Access-Control-Allow-Origin: *`, `pokerRoom.ts:12`). Schon ein Aufruf eines erfundenen Codes legt dauerhaft Speicher an. | Offene Freigabe, Speicher wird beim ersten Aufruf angelegt. | Freigabe nur für die eigene Seite; Speicher erst anlegen, wenn wirklich ein Tisch entsteht. | behoben |
| B-4 | mittel | Verbindungen ohne Passwort zählen zur Obergrenze von 40 und laufen nie ab; falsche Passwort-Versuche werden beim Neuverbinden vergessen. | Zähler hängt an der Verbindung. | Zeitgrenze und Zähler pro Raum. | behoben |
| B-5 | mittel | Nach einem Neustart des Tisches (z. B. Deploy) sind Passwort, Einstellungen und Einladungsschlüssel weg. | Liegt nur im Arbeitsspeicher. | Im Raumspeicher ablegen. | behoben |
| B-6 | mittel | 2.000 begonnene Anmeldungen blockieren die Anmeldung für alle (`accounts.ts:379`). | Gemeinsame Obergrenze ohne Verdrängung. | Abgelaufene und älteste zuerst verdrängen. | behoben |
| B-7 | mittel | Wer einen Code der Form `COMP-<STUFE>-MR…` erfindet, bekommt einen Tisch, der als gewertet geschrieben wird. | Wertung hängt am Code, nicht an einer Zusage des Matchmakings. | Nur mit gültiger Zusage. | behoben |
| B-8 | niedrig | Fehlertexte des Servers samt Programmpfad gelangen über einen kaputten Kopfwert (`x-partykit-props`) nach außen. | Interner Kopfwert wird von außen angenommen. | Kopfwert am Eingang entfernen. | behoben |
| B-9 | mittel | Keine Sicherheits-Header (CSP, `nosniff`, Einbettungsschutz, Referrer). | Nie gesetzt. | `public/_headers` und im Worker. | behoben |
| B-10 | mittel | Fehlgeschlagene Anmeldungen und mehrere andere Fehler werden still verschluckt (`worker/index.ts:52,72,111`, `accounts.ts:206,451,468`). | Leere `catch`-Blöcke. | Protokollieren. | behoben |
| B-11 | niedrig | Anfragen werden komplett gelesen, bevor ihre Größe geprüft wird (`accounts.ts:252`, `matchDirectory.ts:145`, `pokerRoom.ts:90`). | Reihenfolge. | Erst Größe prüfen. | behoben |
| B-12 | niedrig | Alte Sitzungen und Gastkonten werden nie gelöscht. | Kein Aufräumen. | Abgelaufene Sitzungen beim Anmelden löschen; Gastkonten: Frage. | Frage |
| B-13 | niedrig | Die öffentliche Tischliste nimmt Codes an, die sie nie vergeben hat (`casualPool.ts:17`). | Fehlende Prüfung. | Prüfen. | bleibt (die Liste lebt im Arbeitsspeicher und lernt nach einem Neustart echte Tische nur so wieder kennen; ein erfundener Code ergibt einen normalen öffentlichen Tisch ohne Vorteil) |
| B-14 | niedrig | Konto verknüpfen prüft bei der Rückkehr nicht, ob noch dasselbe Konto angemeldet ist (`accounts.ts:425`). | Fehlende Prüfung. | Prüfen. | behoben |
| B-15 | mittel | Bankroll, Rangpunkte, Coins und Sperren liegen nur im Browser und lassen sich dort ändern (`profileStore.ts`). Das Ledger auf dem Server kennt nur Hände, nicht den Kontostand. | Testphase. | Frage: Kontostand auf den Server, bevor Coins etwas wert sind. | teilweise (Rangpunkte und Abbrüche zählt der Server im Konto; Bankroll, Coins und Sperren: Frage) |
| B-16 | – | Ein getrennter Spieler kann in privaten Runden durch Eingabe desselben Namens übernommen werden. | Absichtliche Hilfe für Gerätewechsel. | Frage | Frage |
| B-17 | mittel | Trennt sich der Host, während der Tisch wartet oder pausiert, kann niemand weitermachen, bis er zurückkommt. | `ensureHost` behält einen getrennten Host unbegrenzt. | Nach einer Frist übernimmt der nächste verbundene Spieler. | Frage |
| B-18 | niedrig | In gemischten Räumen verraten zwei Felder (`competitive.escrowRp: 0`, `activeHandsPlayed`), welcher Platz ein Bot ist. | Bots haben kein Competitive-Konto. | Felder nur dem eigenen Platz senden. | Frage |
| B-19 | niedrig | Ausgerüstete Hocker-Rahmen sind an öffentlichen und Competitive-Tischen für alle unsichtbar. | `sanitizeStateForPlayer` entfernt `frame` für alle Plätze, damit Bots nicht auffallen. | Bots bekommen einen Standardrahmen, Menschen behalten ihren. | behoben |
| B-20 | niedrig | Veraltete Pakete mit bekannten Lücken über `partykit` (nur lokale Entwicklung) und `zod`. | Versionen. | `zod` anheben, `partykit` prüfen. | behoben (0 Meldungen; `partykit` ist ganz weg) |
| B-21 | – | Kartenlecks auf jedem Weg geprüft (Zustand, letzte Hand, Abrechnung, Rabbit Hunt, Muck, gezeigte Karten, Zuschauer, Wiederverbindung, Bots, Fehlertexte): keines gefunden, gelesen und in 60.000 Händen automatisch geprüft. SQL nur mit Parametern, Anmeldung mit State und PKCE, `/ops` geschützt, keine Geheimnisse in der Git-Historie, jede Hand genau einmal im Ledger. | – | – | bleibt |
| B-22 | mittel | Ein Skript kann beliebig viele eigene Tische anlegen; jeder bleibt 30 Tage gespeichert. | Keine Grenze für das Anlegen. | 30 Tische pro Minute und Internetadresse, danach „429“. | behoben (`tableBudget.test.ts`) |
| B-23 | niedrig | Wer den Tischcode kennt, kann mit 20 falschen Passwörtern das Beitreten für alle kurz sperren. | Die Grenze gilt für den ganzen Raum. | Eine Grenze je Verbindung wäre durch neue Verbindungen zu umgehen, dann wären Passwörter erratbar. | bleibt (alle 3 Sekunden wird ein Versuch frei; wer schon sitzt, ist nicht betroffen) |

### C. Frontend-Technik

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| C-1 | kritisch | Competitive: Wer nach dem Tisch im Browser „Zurück“ drückt, bekommt dieselbe Abrechnung noch einmal gutgeschrieben (`profileStore.ts:173`, `RoomShell.tsx:190`). | Der Server sendet die Abrechnung bei jeder Verbindung erneut, der Browser bucht sie jedes Mal. | Nur buchen, wenn genau diese Sitzung noch offen ist. | behoben |
| C-2 | kritisch | Competitive: Öffnet man die Lobby in einem zweiten Tab, wird die laufende Partie beendet und der Buy-in erstattet (`useCompetitiveRecovery.ts:24`). | Jeder Tab hält die offene Sitzung für verwaist. | Nur ein Tab darf aufräumen (Sperre im Browser), Buchung nur einmal. | behoben |
| C-3 | kritisch | Eine vorgemerkte Aktion („Check/Fold“) aus der letzten Hand wird in der nächsten Hand ausgeführt und wirft gute Karten weg (`useBetDraft.tsx:194,360`). | Die Vormerkung hängt nicht an der Handnummer. | Vormerkung samt Handnummer speichern. | behoben |
| C-4 | hoch | Die Konsole bietet „Raise“ an, obwohl der Server es ablehnt (nach unvollständigem All-in, oder wenn alle Gegner All-in sind). `components/common/game.ts:34`. | Der Server sagt dem Browser nicht, dass die Erhöhung gesperrt ist. | Zusätzliches, freiwilliges Feld im Zustand. | behoben |
| C-5 | hoch | Ist der Browserspeicher gesperrt (privates Fenster), bleibt die Seite am Tisch weiß (`useRoomConnection.ts:86`, `RoomShell.tsx:135` u. a.). | Ungeschützte Zugriffe. | Ein gemeinsamer, sicherer Speicherzugriff. | behoben |
| C-6 | hoch | Ein Fehler beim Zeichnen ergibt eine leere Seite. | Keine Auffangstelle. | Auffangstelle mit „Neu laden“. | behoben |
| C-7 | hoch | Sackgassen bei Verbindungsfehlern: „Verbinde …“ obwohl nichts mehr passiert, kein Weg zurück bei „Der Tisch ist voll“, Passwort und „Tisch wird geladen“ (`RoomShell.tsx:652,768`, `ToastStack.tsx:53`). | Endzustände nicht gestaltet. | Eigene Zustände mit Knopf „Zur Lobby“ und „Erneut versuchen“. | behoben |
| C-8 | hoch | Competitive: Browser-„Zurück“ verlässt den Tisch sofort mit Strafe, ohne Nachfrage. | Die Lobby verlässt den Tisch von sich aus. | Die Lobby lässt den Platz stehen, zeigt „Zurück an den Tisch“ und überlässt die Abrechnung der 90-Sekunden-Regel des Servers. | behoben |
| C-9 | hoch | Competitive: Antwortet der Server 15 s nicht, wird der volle Buy-in erstattet, egal wie viele Chips noch da sind (`useCompetitiveRecovery.ts:10,47`). | Zeitgrenze als Ersatz für eine Antwort. | Sitzung offen lassen und später erneut klären. | behoben |
| C-10 | hoch | Der Verlassen-Dialog verspricht Stack plus Einsatz, ausgezahlt wird nur der Stack (`RoomShell.tsx:230`). | Falsche Summe. | Nur den Stack zeigen, Einsatz ausdrücklich als verloren. | behoben |
| C-11 | hoch | Töne stauen sich vor dem ersten Tippen und spielen dann alle auf einmal (`soundEngine.ts:436`). | Töne werden geplant, obwohl der Ton noch gesperrt ist. | Vor der Freigabe nichts planen. | behoben |
| C-12 | hoch | Setzt sich ein Freund vor dem Ersteller an den Tisch, gehen Einstellungen und Passwort verloren (`CasualDock.tsx:99`). | Einstellungen reisen mit der ersten Verbindung des Erstellers. | Tisch anlegen, bevor der Link gezeigt wird. | behoben (der Tisch steht auf dem Server, bevor der Link gezeigt wird, und der Ersteller wird Host, auch wenn ein Freund schneller sitzt; `tableCreator.test.ts`, `ownTable.test.ts`, `open-table-local.mjs`) |
| C-13 | hoch | Eine einzige gescheiterte Matchmaking-Anfrage setzt den Spieler an einen eigenen leeren Tisch (`CompetitiveLobby.tsx:120`, `matchClient.ts:54`). | „Aus“ und „Fehler“ werden gleich behandelt. | Unterscheiden, bei Fehler erneut versuchen und Bescheid sagen. | behoben |
| C-14 | mittel | Wiederverbinden dauert unnötig lange (erster Versuch nach 3 s, keine Reaktion auf „wieder online“ oder zurück zum Tab). | Standardwerte. | Sofort versuchen, auf Ereignisse reagieren. | behoben |
| C-15 | mittel | Die Zuguhr geht falsch, wenn die Uhr des Geräts falsch geht (`Seat.tsx:72`, `TurnTimerRing.tsx:61`, `useHeroTimerTicks.ts:15`). | Vergleich mit der Gerätezeit. | Abstand zur Serverzeit einrechnen. | behoben |
| C-16 | mittel | Taste R gedrückt halten öffnet und erhöht sofort (`ActionConsole.tsx:68`). | Tastenwiederholung nicht ausgeschlossen. | Wiederholungen ignorieren. | behoben |
| C-17 | mittel | Betragsfeld: Enter tut nichts, „1.200“ wird als 1,2 gelesen (`ActionConsole.tsx:25,85,250`). | Deutsches Format nicht beachtet. | Deutsches Format lesen, Enter bestätigt. | behoben |
| C-18 | mittel | Ein abgelehnter Platz wird später doch besetzt (`useRoomConnection.ts:219,343`). | Der Wunsch bleibt nach der Ablehnung gespeichert. | Nach Ablehnung löschen. | behoben |
| C-19 | mittel | „Name vergeben“ lässt sich nicht verlassen (`RoomShell.tsx:468,600,721`). | Der alte Name wird automatisch erneut gesendet. | Dialog mit neuem Namen. | behoben |
| C-20 | mittel | Beim Drehen des Handys spielen gezeigte Karten und Würfe erneut (`TableShowCards.tsx:56`, `BoardSlots.tsx:75`, `TomatoThrowOverlay.tsx:245`). | „Schon gespielt“ merkt sich die Komponente, die beim Drehen neu entsteht. | Merkliste außerhalb der Komponente. Nachgestellt: gezeigte und nachträglich aufgedeckte Karten flogen erneut, Würfe nur aus Zufall nicht; jetzt ist beides Absicht. | behoben |
| C-21 | mittel | Bestätigt der Server ein Fold per Wisch nicht, bleiben die Karten verschoben (`MobileHeroCards.tsx:144`, `HoleCards.tsx:117`). | Kein Rückweg. | Zurücklegen, wenn die Aktion nicht ankommt. | behoben |
| C-22 | mittel | Bricht die Verbindung beim Competitive-Beitritt ab, wird der Beitritt nicht wiederholt (`RoomShell.tsx:164`). | „Gesendet“ überlebt die Verbindung. | An die Verbindung binden. | behoben |
| C-23 | mittel | Vertippter oder abgelaufener Code öffnet stillschweigend einen neuen leeren Tisch (`CasualDock.tsx:141`). | Der Server legt jeden Code an. | Vor dem Beitritt fragen, ob es den Tisch gibt. | behoben (die Lobby fragt den Server und sagt, dass es den Tisch nicht gibt; `ownTable.test.ts`, `lobby-casual.mjs`) |
| C-24 | mittel | Erstattung und Kosmetik erscheinen erst nach Neuladen, weil zwei Kopien des Profils existieren. | Zwei getrennte Zustände. | Eine Quelle. | behoben |
| C-25 | mittel | Konto: Abmelden meldet Erfolg auch bei Fehler; ist der Server kurz nicht erreichbar, sieht es aus, als gäbe es keine Konten; Namens- und Kosmetik-Änderungen gehen dabei verloren (`accountStore.ts:88,114,130,193`). | Fehler werden als „nein“ gelesen. | Fehlerzustand führen, Änderungen nachreichen. | behoben |
| C-26 | mittel | Matchmaking fragt unkontrolliert nach, mehrere Schleifen gleichzeitig möglich (`CompetitiveLobby.tsx:110`). | Kein Abbruch der alten Schleife. | Eine Schleife mit Abbruch. | behoben |
| C-27 | niedrig | Beschädigte oder alte gespeicherte Daten werden ungeprüft übernommen (`clientSession.ts:33`, `profileStore.ts:99`). | Fehlende Prüfung. | Prüfen, sonst Standardwert. | behoben |
| C-28 | niedrig | Kleinere Punkte: Passwortfeld blitzt auf und verliert seine Eingabe, Sendepuffer ohne Verbindung, Listener-Objekt wird bei jedem Zeichnen neu gebaut, erstes Bild leer bei `useRasterAsset`, fehlgeschlagene Töne bleiben als „kaputt“ gemerkt (`soundEngine.ts:310`). | – | einzeln | behoben |
| C-29 | mittel | 19 abgeschaltete Hook-Regeln: `useCompetitiveRecovery.ts:91` liest einen veralteten Wert (Fehler), `TomatoThrowOverlay.tsx:274` und `BoardSlots.tsx:88` hängen mit C-20 zusammen, 16 sind harmlos, aber unnötig. | Abhängigkeiten umgangen statt gelöst. | Alle 19 auflösen. | behoben |
| C-30 | hoch | Ein Doppeltipp auf den Sticker-Knopf schickt auf einem beschäftigten Handy sofort einen Sticker ab, den niemand gewählt hat. Gefunden, weil `sticker.mjs` unter Last manchmal rot war. | Die Sperre gegen den zweiten Tipp begann beim Aufbau der Zeile, nicht erst, wenn sie zu sehen ist. | Die Sperre beginnt mit dem ersten gezeigten Bild; ein Klick, der zu einem alten Tipp gehört, zählt nicht. | behoben (`sticker.mjs`, „double tap on a busy phone“, vorher rot) |
| C-31 | mittel | Competitive nach einem Neustart des Servers: leerer Tisch mit sechs Plätzen, die alle ablehnen; der Buy-In kommt erst zurück, wenn man selbst in die Lobby geht. | Die Seite wartete auf einen Tisch, der sie nicht mehr kennt. | Buy-In zurück und mit Meldung in die Lobby. | behoben (`session-state.mjs`) |

### D. Gestaltung

Beurteilt nur anhand von Bildern: 24 Bildschirme in 16 Größen (`scripts/qa/gallery.mjs`), jede Auffälligkeit am Originalbild bestätigt.

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| D-1 | hoch | Zusammenfassung quer (667 bis 956 breit): Der einzige Knopf „Weiter“ liegt unter dem Bildrand. | Niedriges Querformat nicht vorgesehen. | Zwei Spalten, Knopf immer sichtbar. | behoben |
| D-2 | hoch | Competitive 768x1024: „Platz nehmen“ läuft rechts aus dem Bild. | Zeile zu breit. | Knopf in eigene Zeile. | behoben |
| D-3 | hoch | Lobby 1024x768 mit „Anmelden“: „5.000“ steht auf dem Reiter „Shop“. | Reiter und Kontostand teilen sich denselben Platz. | Nebenangaben bei dieser Breite weglassen. | behoben |
| D-4 | hoch | Fold-Sieg quer (844 bis 956): die drei Knöpfe „Zeigen“ ragen unten aus dem Bild. | Zeile hängt unter den Karten. | Feste Zeile am unteren Rand. | behoben |
| D-5 | hoch | Showdown quer und Desktop, neun Spieler: Zwei gezeigte Hände liegen beim falschen Spieler (8♥8♣ und K♠10♦ vertauscht), die eigene Hand liegt neben dem Nachbarn. | Berechnete Ablageplätze (`compute-show-landing.mjs`) ordnen nicht nach Sitz. | Berechnung verbessern, Plätze neu erzeugen. | behoben |
| D-6 | hoch | Handy quer und ab 1920 breit: Betragsfeld läuft bei „1.250.000“ über das „+“ bzw. wird abgeschnitten, ohne Tausenderpunkte. | Feste Breite. | Eigene Spalte, Schrift stuft ab, deutsches Format. | behoben (am Desktop nachgebessert: auch „12.500.000“ passt; `bet-input.mjs`) |
| D-7 | mittel | Lobby „Tisch erstellen“: Am kleinen Handy (375x667) ist „Beitreten“ unten abgeschnitten, quer (667x375, 844x390) liegen „Tisch eröffnen“ und „Beitreten“ ganz oder halb unter dem Bildrand und kommen erst beim Wischen. | Höhe reicht nicht. | Dichter setzen. | behoben (das neue Casual-Menü aus PR 63 zeigt eine Aufgabe je Ansicht, der Hauptknopf steht immer im Bild; `lobby-casual.mjs`) |
| D-8 | mittel | Zusammenfassung am Handy: Lobby-Text scheint durch. | Durchsichtiger Hintergrund. | Lobby dahinter ausblenden. | behoben |
| D-9 | mittel | Anprobe quer: Vorschau zeigt den Platz nicht, Preis und Liste liegen außerhalb ohne Hinweis. | Hochformat-Aufbau im Querformat. | Vorschau und Liste nebeneinander. | behoben |
| D-10 | mittel | Anprobe, Set-Liste: Kartenbild überdeckt das Hockerbild. | Feste Maße. | Abstand. | behoben |
| D-11 | mittel | Shop 956x440: getragenes Teil benutzt die Handy-Zeile im Vier-Spalten-Raster. | Zwei Regeln greifen zugleich. | Eine Regel je Aufbau. | behoben |
| D-12 | mittel | Competitive quer: Stufen-Zeilen nur 20 px auseinander, Markierung der aktiven Stufe fehlt. „Plätze“ 25 px auseinander. | Zu kleine Tippflächen. | 44 px. | behoben |
| D-13 | mittel | Status-Zeile 667x375 stößt an das Einladen-Symbol, sitzt 9 px höher als der Rest der Kopfzeile. | Mittig über die ganze Breite gesetzt. | Platz zwischen den Symbolen nutzen, gleiche Grundlinie. | behoben |
| D-14 | mittel | Kopfzeile Handy: lange Blinds („5.000/10.000“) über dem Einladen-Symbol. | Feste Breite. | Blinds kürzen oder Platz lassen. | behoben |
| D-15 | mittel | Siebenstellige Stacks und normale Namen laufen auf den Holzring (Handy, 1024x768); „Benedikt“ und „LayoutTest“ werden gekürzt, bevor die Schrift kleiner wird. | Textbreite rechnet mit dem vollen Durchmesser. | Breite des Kreises auf Höhe der Zeile nehmen, erst verkleinern, dann kürzen. | teilweise (Millionen sind kurz geschrieben; Namen stehen am Handy schon in der kleinsten erlaubten Schrift, dort bleibt das Auslassungszeichen) |
| D-16 | mittel | Gewinnerhand-Text läuft in den weißen Zugring („Paar Siebenen“, ab 1920). | Abstand zählt den Ring nicht mit. | Abstand ab Außenkante Ring. | behoben |
| D-17 | mittel | All-in mit Side Pots: Chips liegen auf dem Wort „Pot“, „+7 Side“ ist 4 bis 7 px groß, teils verdeckt und englisch abgebrochen. | Chips und Text teilen sich denselben Platz. | Eigene Zeile, lesbare Größe, „+7 Side Pots“. | behoben |
| D-18 | mittel | Einsatz-Beschriftungen („1.000.000“) liegen auf Karten, Board oder am Pot (667x375 liest sich „5.0001.015.000“). | Keine Rücksicht auf lange Zahlen. | Abstand, kurze Schreibweise. | behoben |
| D-19 | mittel | Dealer-Knopf liegt auf dem eigenen Chipstapel (neun Plätze, quer); Karte verdeckt ihn bei 375x667. | Berechneter Ankerpunkt. | Ankerpunkt anpassen. | behoben |
| D-20 | mittel | Eigener Chipstapel am Handy hoch: verdeckt die Linie, die rechte Karte verdeckt den Stapel. | Ankerpunkt. | Weiter oben und innen. | behoben |
| D-21 | mittel | Handy quer: das Wort „Pot“ fehlt, die Zahl wirkt wie ein weiterer Einsatz. | Platz gespart. | Wort zeigen. | behoben (Ausnahme: liegen am kleinen Handy quer Einsätze direkt neben einer sehr langen Zahl, steht dort nur die Zahl; sonst immer „Pot“, bei Side Pots „3 Pots“) |
| D-22 | mittel | Abrechnung zeigt den Stack vom Beginn der Hand, Tisch und Host-Steuerung den aktuellen. | Zwei Quellen. | Spalte ehrlich benennen oder aktuellen Stack zeigen. | behoben |
| D-23 | mittel | Wartender Tisch: Freie Plätze sieht man nur im Hochformat; die Meldung liegt auf den Kartenfeldern und wächst bei 2560 auf 30 px. Freie Plätze heißen einmal „+“, einmal „Platz“. | Drei Aufbauten, drei Lösungen. | Ein Platzhalter für alle. | behoben |
| D-24 | mittel | Desktop: „Check / Fold“, „Auto-Check“ und der All-in-Hinweis stehen 225 px weiter links als die Aktionskonsole. | Andere Breite. | Gleiche rechte Kante. | behoben |
| D-25 | mittel | Kleine Rangliste (Desktop): sechste Zeile halb abgeschnitten; bei neun Spielern werden Namen verschluckt, der Pfeil klebt an der Zahl. | Feste Höhe und Breite. | Ganze Zeilen, eigene Spalte für den Pfeil. | behoben |
| D-26 | mittel | 2560x1440: der Tisch wächst, Schrift, Kopfzeile, Konsole und Sticker bleiben klein. | Feste Pixelwerte. | Mitwachsen lassen. | behoben |
| D-27 | mittel | Sticker-Kranz: der Totenkopf liegt auf der eigenen Karte. | Fester Kreis. | Kartenbereich aussparen. | bleibt (die Regel vom Sticker-Menü legt den Kranz ausdrücklich über Platz und Karten; er verdeckt nur die untere Ecke, solange er offen ist) |
| D-28 | mittel | Passwort-Bildschirm: am Desktop und quer schwarz statt Steinboden; BB, Einladen und Rangliste schon vor dem Eintritt; Lücke, wo die Blinds fehlen. | Bedienelemente ohne Tisch. | Boden zeigen, Bedienelemente erst am Tisch. | behoben |
| D-29 | mittel | Tablet 768x1024: Tisch nutzt nur gut die Hälfte der Breite. 1024x768: Tisch steht links, die Überschrift mittig zum Bildschirm. | Handy- bzw. Desktop-Aufbau ohne Zwischenstufe. | Breite nutzen, Überschrift über den Tisch. | behoben (Überschrift steht über dem Tisch; die Breite hochkant in Runde 2, siehe 2F-1 in `AUDIT-2.md`) |
| D-30 | mittel | Überschrift berührt den obersten Hocker (1366x768, 1280x720). | Abstand. | 8 px mehr. | behoben |
| D-31 | mittel | Ausgegraute Hauptknöpfe („Platz nehmen“, „Tisch öffnen“) sind blasser als „Abbrechen“ (Kontrast 2,6 bis 3,2). | Deckkraft. | Lesbar grau, Fläche erkennbar. | behoben |
| D-32 | mittel | Zu blasser Text: „Fold“ im Hocker 3,8, „4,0 BB“ 3,9, Platzhalter „CLUB-XXXXX“ 3,4. | Farben unter 4,5. | Aufhellen. | behoben |
| D-33 | niedrig | Nach einem Sieg durch Folden bleibt die Überschrift leer, beim Showdown steht „Du gewinnst · …“. | Text nur für den Showdown. | „Du gewinnst“ auch hier. | behoben |
| D-34 | niedrig | „WIN“ klebt unter den eigenen Karten (hoch) bzw. neben „Zeigen“ (Desktop). | Abstand. | 6 px Luft. | behoben |
| D-35 | niedrig | Betrag ist All-in, markiert ist aber „2,2×“. | Erste passende Vorwahl gewinnt. | All-in hat Vorrang. | behoben |
| D-36 | niedrig | Schnellwahl: „All-In“ allein in Zeile zwei (Desktop), Lücke unten rechts und „×“ sieht aus wie eine Vorwahl (quer). | Raster passt nicht zur Anzahl. | Raster anpassen, Schließen-Knopf unterscheidbar. | behoben |
| D-37 | niedrig | Vormerkung: runde Markierung am Desktop, eckige am Handy. | Zwei Bauteile. | Eine Form. | behoben |
| D-38 | niedrig | Handnamen am Handy uneinheitlich gekürzt („Full H.“, „Vierl.“, „2 Paar“ neben „2 Paare“), auch am Tablet, wo Platz ist. | Eigene Kurzliste. | Volle Namen, wo Platz ist, sonst eine saubere Kurzform. | behoben |
| D-39 | niedrig | „Host“ fehlt im Hocker bei neun Plätzen und quer. | Platz. | Überall zeigen. | behoben |
| D-40 | niedrig | Eigener Chipstapel quer: vier lose Türme mit Lücken, Gegner haben eine Gruppe. | Eigener Aufbau. | Gleicher Aufbau. | bleibt (die eigenen Chips sind Griffe zum Setzen und liegen deshalb einzeln; der Abstand ist kleiner geworden) |
| D-41 | niedrig | Kopfzeile: Blinds „5/10“ und „5 / 10“, zwei verschiedene Menü-Symbole, „BB“ als einziges mit grauer Fläche, am Handy hoch gar kein BB-Schalter. | Zwei Kopfzeilen. | Eine Schreibweise, ein Symbol, gleiche Form. | behoben |
| D-42 | niedrig | Menü: „Zur Lobby“ schneidet Inhalt durch, die Abrechnung hat keine Überschrift. | Feste Fußzeile. | Auslauf und Überschrift. | behoben |
| D-43 | niedrig | Rangliste: erste Zeile startet durchgeschnitten; bei 360 px stoßen Name und Liga fast zusammen. | Startposition. | Auf ganze Zeile einrasten. | behoben |
| D-44 | niedrig | Liga-Balken gold in der Rangliste, grau in der Zusammenfassung. | Zwei Bauteile. | Eine Farbe und Dicke. | behoben |
| D-45 | niedrig | Gesperrte Stufen zeigen nur ein Schloss; bei 360 und 375 ragt es über den Rand. | Text fehlt. | „Ab N RP“. | behoben |
| D-46 | niedrig | Wörter: „Shop“ öffnet „Atelier“; „Tisch erstellen“ und „Tisch eröffnen“; „inklusive Escrow +18 RP“; „Bankroll“ und „Chips“; „Pflicht-Hände“ und „3 Orbits Pflicht“. | Gewachsen. | Eine Wortliste. | teilweise (Wortliste umgesetzt; „Tisch eröffnen“ heißt nur noch der letzte Schritt von „Tisch erstellen“; seit dem 24.12.2026 überall „Atelier“) |
| D-47 | niedrig | Lobby-Abstände: Unterstrich „Privat“ berührt den Hinweis, „Blinds“ klebt am falschen Block, „Anmelden“-Strich hängt 15 px tief, Name stößt an „Anmelden“, drei linke Kanten bei 768, zwei bei 956. | Einzelwerte. | Einheitliche Abstände. | behoben (eine Kante für Kopfzeile, Menü, Listen und die Konto-Seite; das Formular „Tisch erstellen“ ist seit PR 63 neu gesetzt) |
| D-48 | niedrig | Lobby-Texte: „per Code.“ und „tragen“ stehen allein in Zeile zwei; bei 2560 steht „Tisch eröffnen“ 800 px neben dem Formular; unterster Hocker berührt Text (quer). | Feste Breiten. | Breite anpassen. | behoben (umbricht ausgewogen; bei 2560 steht der Knopf seit PR 63 direkt unter den Zeilen) |
| D-49 | niedrig | Preise in zwei Schriften, Einzelteile „gratis“ mit durchgestrichenem Preis, Sets ohne „gratis“. | Zwei Bauteile. | Gleiche Darstellung (Preise selbst: Frage H-5). | Frage (gehört zu H-5) |
| D-50 | niedrig | Datenschutzseite in einer anderen Schrift. | Eigenes Stylesheet. | Schrift der App. | behoben |
| D-51 | mittel | Handy: Die Gewinnerzeile läuft bei langen Blinds über die Symbole der Kopfzeile. | Mittig über die ganze Breite gesetzt. | Platz zwischen den Symbolen nutzen. | behoben |
| D-52 | mittel | Handy hochkant, sieben bis neun Plätze: Einsätze und der Text der Side Pots liegen auf „Pot“ und den Tischkarten. | Enge Bahnen ohne eigenen Platz für lange Werte. | Eigene Zeile, Millionen kurz. | behoben |
| D-53 | mittel | Ein langer Gewinnbetrag („+1.250.000“) liegt am Handy auf den Tischkarten oder in der Statuszeile, bei acht und neun Plätzen auch am Desktop. | Der Betrag stand immer auf derselben Seite. | `winLabelAt` wählt die freie Seite. | behoben (`win-label.mjs`, `look.mjs`) |
| D-54 | niedrig | 375 px breit: Der Hinweis „Tisch angehalten“ liegt auf den Hockern. `settlement-pause.mjs` war dort schon vorher rot. | Feste Höhe. | Zwischen die Plätze gesetzt. | behoben |
| D-55 | niedrig | Zahlen sind in älteren Chrome-Versionen unter Linux 5 px höher als in neuen, Knöpfe rutschen. | Zeilenhöhe kam aus der Schriftdatei. | Feste Zeilenhöhe in `base.css`. | behoben (verglichen mit Chromium 153 und dem aktuellen) |
| D-56 | niedrig | „Konto“ ist nach der Anmeldung nur 36 px hoch zu tippen. | Eigene Regel ohne Tippfläche. | 44 px. | behoben |
| D-57 | hoch | iPhone und Safari: Der weiße Zeitring um den Spieler am Zug ist oben, unten, links und rechts abgeschnitten. Erst sichtbar, seit `webkit.mjs` hier läuft. | Der Ring ragt über seinen Zeichenkasten hinaus, und Safari schneidet bewegte Zeichnungen am Kasten ab. | Kasten größer als der Ring (`RIM_VIEWBOX`), ebenso der rote Bogen beim Raise. | behoben (Bilder vorher und nachher in WebKit) |
| D-58 | mittel | Getragene Titel („Quiet Shark“) ragen auf dem Handy über den Holzring oder brechen auf dem Tablet in zwei Zeilen um. | Keine feste Zeile, Kreis oben schmaler als der Text. | Eine Zeile, etwas tiefer gesetzt; wo der Kreis zu klein ist, kein Titel. | behoben (`bot-looks.mjs`) |
| D-59 | niedrig | Handy quer: Die angehobene Gewinnerkarte berührt die Tischkarten, die eigene Karte das Wort „Pot“, jeweils 2 bis 3 px. | Anheben in festen Pixeln, zu hohe Zeile. | Anheben in Prozent der Kartenhöhe, engere Zeile. | behoben (`flow.mjs`, `accept-turn.mjs`) |
| D-60 | niedrig | Sechsstellige Stacks in Big Blinds liegen auf dem Holzring. | „Host“ nimmt die Zeile darüber. | „Host“ macht dann Platz. | behoben (`type-sizes.mjs`) |
| D-61 | niedrig | Schalter „Effekte anderer dezent“ und einzelne Textknöpfe der Lobby sind nur 26 bis 36 px hoch zu tippen. | Eigene Bauteile ohne Tippfläche. | 44 px. | behoben (`lobby.mjs`) |
| D-62 | hoch | All-in quer und am Desktop: Die eigenen, offen gezeigten Karten verdecken den Pot. Entstanden durch meine erste Reparatur von D-5, gefunden von der Gegenprüfung. | Die Berechnung der Ablageplätze kannte die Pot-Zeile nicht. | Pot-Zeile frei halten, Karten bleiben auf dem Tuch; mehrere Pots als „3 Pots“ in einer Zeile. | behoben (`shown-hands.mjs`, `tableChipGeometry.test.ts`) |
| D-63 | mittel | Shop: Der Strich durch frühere Preise fehlte bei einzelnen Zeilen. | Zahl und „€“ sind ein eigener Kasten, der den Strich nicht übernimmt. | Strich weitergeben. | behoben (`cosmetics.mjs`; ob die Preise dort stehen sollen: Frage 3) |
| D-64 | niedrig | 1024x768: Die offene Rangliste liegt auf dem Holzrand des Tisches. | Sie wich nur den Hockern aus. | Sie weicht auch dem Tisch aus und zeigt dann fünf statt sechs Zeilen. | behoben (`look.mjs`) |
| D-65 | niedrig | Handy hochkant, neun Spieler im All-in: Die aufgedeckte Hand rechts verdeckt das Ende des Pot-Betrags („8 Pots 6,03 Mio“, bis 375 breit). Gefunden beim Durchsehen der Nachher-Bilder. | Der Betrag beginnt neben den Chips und war für die Lücke bis zur Hand zu breit. | Zeile bei sieben bis neun Plätzen eine Stufe kleiner und enger, auf kurzen Handys wächst sie mit dem Tisch mit. | behoben (`stress.mjs` prüft jetzt auch den Tisch mit allen im All-in, vorher rot) |
| D-66 | niedrig | Handy hochkant, neun Spieler: Das kurze Wort „Fold“ über den Plätzen rechts liegt gut eine Sekunde lang zur Hälfte auf dem Holzrand (`text-zones.mjs 393x852 9`, war vorher genauso). | Der Holzrand läuft genau über diesen Plätzen entlang, rechts davon endet der Bildschirm. | Weiter innen läge „Raise“ bei drei Uhr auf der letzten Karte des Boards. | bleibt („Fold“ steht dauerhaft auch dunkel im Hocker) |
| D-67 | niedrig | Neues Casual-Menü: Quer auf kleinen Handys (667x375) läuft „Mit Code beitreten“ unter den Knopf „Öffentlicher Runde beitreten“, bei 320 px Breite ist „50/100“ am Rand angeschnitten. Gefunden beim Zusammenführen mit PR 63. | Knöpfe mit fester Breite, Zeile breiter als ihre Liste. | Knöpfe teilen sich den Platz, der da ist; die Zeile endet an der Liste. | behoben (`lobby-casual.mjs` prüft jetzt beides, vorher rot) |

### E. Handy und Tablet

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| E-1 | mittel | Als installierte App ist das Handy auf Hochformat gesperrt, obwohl es ein Querformat gibt (`public/manifest.webmanifest`). | `"orientation": "portrait"`. | Sperre entfernen. | behoben |
| E-2 | – | Echtes iPhone: Safari lief hier nur in seiner Linux-Fassung (WebKitGTK), nicht auf einem Gerät. | Kein Gerät vorhanden. | Prüfliste unten. | bleibt (siehe [Prüfliste für echte Geräte](#prüfliste-für-echte-geräte)) |

### F. Animation

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| F-1 | mittel | Fold am Desktop ruckelt bei schwacher CPU: 16 Bilder pro Sekunde in der ersten Messung (4x gedrosselt, `perf.mjs 1366x768`). Alle anderen Szenen liegen bei 39 bis 57. | Der Testrechner zeichnet ohne Grafikchip 4 Millionen Bildpunkte je Bild (Aufzeichnung: 2G-1 in `AUDIT-2.md`). | – | bleibt (am Ende nacheinander auf demselben Rechner gemessen: alter Stand 20 und 30 Bilder, neuer Stand 28, 29 und 32, also kaum ein Unterschied. Schatten, Filter, Lichtschein oder die Bewegung einzeln abzuschalten ändert nichts. Ohne Drosselung 60 Bilder pro Sekunde und kein langer Takt. Steht auf der Geräte-Prüfliste.) |
| F-2 | mittel | Der Sticker wird während des Flugs kurz durchsichtig (`sticker.mjs`, dunkelster Wert 0,45 bzw. 0,74). | noch zu klären, evtl. Messung unter Last | – | behoben (Ursache: der geflogene Sticker verblasste nach fester Zeit, bevor der am Tisch übernahm; dreimal parallel unter Last geprüft) |
| F-3 | niedrig | Ein roter Puls am Bildrand war programmiert, konnte aber nie erscheinen. | Übrig geblieben. | Entfernt. | behoben |

### G. Vibecode im Code

| Kennung | Schwere | Befund und Beleg | Lösung | Status |
| --- | --- | --- | --- | --- |
| G-1 | niedrig | Nicht benutzte Dateien: `kyoto-indigo.css`, `Emblem.tsx`, `RankProgress.tsx`, `ActionPlaque.tsx`, `stake-tiers.json`, `cutout-raster.cjs`, `bot-life-local.mjs`, `regular-names-local.mjs`. | Löschen. | behoben (`cutout-raster.cjs`, `bot-life-local.mjs` und `regular-names-local.mjs` werden doch gebraucht und bleiben; `stake-tiers.json` ist seit Runde 2 weg) |
| G-2 | niedrig | 19 Exporte, die niemand benutzt; 294 überflüssige `export`. | Entfernen. | behoben |
| G-3 | niedrig | Rund 379 tote CSS-Regeln (etwa 1.560 Zeilen), vor allem `kyoto-lobby.css`, `kyoto-competitive.css`, `kyoto-indigo.css`. | Entfernen, mit Bildvergleich. | behoben |
| G-4 | mittel | CSS-Reihenfolge hängt am JavaScript-Import; Korrekturschichten (`kyoto-polish`, `kyoto-feel`, `kyoto-ingame`, `kyoto-atmosphere`) überschreiben `table.css` und `hud.css`, 27 Regeln mit widersprüchlichen Werten. | Eine Einstiegsdatei mit fester Reihenfolge, Schichten einarbeiten. | behoben (eine Einstiegsdatei, 27 → 17 Dateien, jede nach ihrem Inhalt benannt) |
| G-5 | mittel | Farben, `z-index`, Dauern, Kurven ohne gemeinsame Quelle (Zahlen oben). | Tokens. | behoben für Farben, die Ebenen über dem Tisch und die Dauern der Übergänge (Namen in `design-tokens.css`, Farben und Ebenen hält `tests/designTokens.test.ts` dort). Bewusst bei ihrem Teil geblieben: Licht und Schatten einzelner Karten und Chips, Ebenen im Tisch, eigene Kurven von Bewegungen. Eine feste Stufung für Abstände gibt es nicht |
| G-6 | niedrig | 21 ungenutzte Bilder in `public/assets`, `floor-wood.webp` = `floor-stone.webp`, Ausweichpfade auf PNG-Dateien, die es nicht gibt (`useRasterAsset.ts:11`, `assetPreloader.ts:14`). | Entfernen. | behoben |
| G-7 | niedrig | Schrift Cormorant Garamond wird geladen, aber nur von toten Regeln benutzt. | Entfernen. | behoben |
| G-8 | niedrig | Tests und Skripte nach Arbeitsrunden benannt (`review2fFixes`, `upgrade2f`, `casual-2c` …), Kommentare verweisen auf Review-Runden. | Umbenennen nach Inhalt, Verweise entfernen. | behoben |
| G-9 | mittel | Kein Linter, kein automatischer Lauf bei jedem Push, Playwright mit fest eingetragenem Pfad, `worker/` und `scripts/` werden nie geprüft. | Einrichten. | behoben (ESLint, GitHub-Lauf bei jedem Push, `npm run check`, Typprüfung auch für `worker/` und `scripts/`) |
| G-10 | mittel | `party/pokerTable.ts` hat 4.237 Zeilen. | Am Ende in Module teilen. | behoben (24 Dateien in `party/table/`, die größte mit rund 400 Zeilen; `pokerTable.ts` ist nur noch die Tür mit rund 170 Zeilen; 5.900 Vergleichshände vorher und nachher gleich) |
| G-11 | niedrig | Doppelte Logik: zwei `format.ts`, fünf Stellen für Zufallscodes, mehrere Einzelbauten für Dialog-Verhalten und Serveranfragen. | Je eine Stelle. | behoben |
| G-12 | niedrig | Falsche Kommentare: `worker/index.ts:24`, `worker/accounts.ts:35`, `wrangler.ledger-local.jsonc:5`, `wrangler.matchmaking-local.jsonc:2`, `wrangler.jsonc`, `design-tokens.css:5`, `pokerTable.ts:142`. | Berichtigen. | behoben |
| G-13 | niedrig | README, CLAUDE.md, Agenten- und Befehlsdateien beschreiben ein früheres Projekt; 20 Übergabe-Dokumente und 90 Bilder in `docs/`. | Neu schreiben, Altes nach `docs/archiv/`. | behoben |
| G-14 | niedrig | Vier Testdateien prüfen den Quelltext statt das Verhalten (`competitiveSummary`, `lobbyFullscreen`, `mobileLayout`, `tableEdgeGlow`). | Durch Verhaltensprüfung ersetzen. | behoben (`scripts/qa/look.mjs` misst die fertige Seite im Browser; 14 Prüfungen, die nur Zeichenketten in Dateien suchten, sind dafür weg). Stand 27.12.: Mit dem neuen Look gibt es das Randlicht nicht mehr, `tableEdgeGlow.test.ts` ist mit ihm gegangen. |
| G-15 | niedrig | Mehrere Prüfskripte suchen Elemente, die es nicht mehr gibt (`fold-frames:69`, `overlays:55,62`, `perf:137`, `showdown:35`, `sticker:48`, `text-audit:13` …) und prüfen dort nichts. | Auf heutige Elemente umstellen. | behoben |
| G-16 | niedrig | Die Regeln für 44 px hohe Tippflächen in der Competitive-Lobby wirkten nicht (Ursache von D-12). | Ein kaputter Block im Stylesheet verschluckte alles danach. | behoben |
| G-17 | – | Geänderte Prüfungen, jede mit Grund: Tests, die nur Zeichenketten im Quelltext suchten (`lobbyFullscreen`, `competitiveSummary`, `mobileLayout`), messen jetzt in `scripts/qa/look.mjs` die fertige Seite; `winnerLine` hielt einen Grammatikfehler fest (H-9); vier Skripte suchten Karten über den englischen Vorlesetext und finden sie nun über ihre Bilddatei; `connection-state`, `showdown` und `session-state` warten lange genug, damit ein langsamer Rechner keinen Fehler vortäuscht. Kein Test wurde übersprungen. | – | erledigt |
| G-18 | niedrig | Drei große Dateien sind kaum verkleinert: `lobbyCraft.css` (rund 1.490 Zeilen), `MobilePortraitTable.tsx` (700), `CosmeticShopView.tsx` (690). | Beim nächsten Umbau der jeweiligen Seite teilen. | behoben in Runde 2 (2H-7 in `AUDIT-2.md`) |

### H. Für Spieler sichtbar

| Kennung | Schwere | Befund und Beleg | Ursache / Lösung | Status |
| --- | --- | --- | --- | --- |
| H-1 | mittel | „Tages-Reload (+1.500)“ stimmt nicht: es füllt *auf* 1.500 auf (`CompetitiveLobby.tsx:308`). | Text ändern: „Auf 1.500 auffüllen“. | behoben |
| H-2 | mittel | Saison widerspricht sich: Rangliste „Season 1“ seit August 2026, Shop „Saison 1 · Winter in Kyoto“ Januar bis März (`seasonField.ts:25`, `CosmeticShopView.tsx:594`). Am 1.1.2027 wird es für alle sichtbar. | Eine Saison-Quelle. | Frage |
| H-3 | mittel | „Erspielt mit Ranglisten-Händen“ im Shop: dafür gibt es keinen Code. | Satz entfernt, bis es geht (Luis, 25.12.2026). | behoben |
| H-4 | niedrig | Der Münzstand in der Lobby ändert sich nie (`LobbyTopBar.tsx:93`). | Ausblenden, bis es Coins gibt. | behoben |
| H-5 | mittel | Durchgestrichene Set-Preise mit einem Vergleichspreis, den es nie gab (`CosmeticShopView.tsx:374`). | Frage | Frage |
| H-6 | mittel | „Zuletzt gespielt“ zeigt Competitive-Codes, und fremde Tische heißen „Eigener Tisch“ (`recentRooms.ts:37`, `CasualDock.tsx:388`). | Nur Casual-Tische, richtiger Name. | behoben (nur Tische, die Spieler angelegt haben; `recentRooms.test.ts`) |
| H-7 | mittel | Englische Browser-Fehlermeldungen erscheinen direkt in der Oberfläche (`CasualDock.tsx:62`, `RoomShell.tsx:108`, `publicCasual.ts:16`). | Eigene deutsche Sätze. | behoben |
| H-8 | niedrig | Uneinheitliche Wörter: Season/Saison, Host/Gastgeber, Rebuy/Nachkaufen, Main Pot/Side Pot/Pot N, „AFK-Kick“, „Stake-Tier“, „Escrow“, „Freie Spots“. | Eine Wortliste, überall gleich. | behoben |
| H-9 | niedrig | „Du und Kai gewinnen“: grammatisch richtig wäre „Du und Kai gewinnt“ (`winnerLine.ts:62`; ein Test hält den Fehler fest). | Beide ändern. | behoben |
| H-10 | niedrig | Zahlen in Servermeldungen ohne deutsches Format, „10,0 BB“, Bindestrich statt Minus in der Abrechnung (`LedgerDrawer.tsx:46`). | Ein Zahlenformat. | behoben |
| H-11 | mittel | Stufe „Meister“ erscheint in der Zusammenfassung als „Diamant“ (`summaryProgression.ts:63`). | Richtige Stufe. | behoben |
| H-12 | niedrig | Der Knopf eines Shop-Sets zeigt nach dem Ausrüsten einen alten Text (`CosmeticShopView.tsx:393,580`). | Aus dem aktuellen Stand ableiten. | behoben |
| H-13 | mittel | Host-Steuerung: „Aussetzen“ ist auch bei bereits aussetzenden Spielern aktiv; geänderte Blinds geben keine Rückmeldung (`AdminDrawer.tsx:69,146`). | Zustand zeigen. | behoben |
| H-14 | mittel | Datenschutzseite passt nicht zu dem, was gespeichert wird (Chips und Zeitstempel je Hand, Rangpunkte im Matchmaking, keine Löschfristen); „Spielwertung“ genannt, die nicht läuft. Impressum fehlt. | rechtlich, nur gemeldet | Frage |
| H-15 | mittel | Simulierte Saison-Rangliste und nicht gekennzeichnete Bots an öffentlichen Tischen. | – | Frage |
| H-16 | niedrig | Meldungen am Tisch mit Gedankenstrichen und Zahlen ohne Punkte („Mindestens auf 2500 erhöhen“); „All-in“, „Buy-in“ und „Start-Stack“ neben „All-In“, „Buy-In“ und „Startstack“. | Ganze Sätze, eine Schreibweise. | behoben |

### I. Bedienbarkeit für alle

| Kennung | Schwere | Befund und Beleg | Lösung | Status |
| --- | --- | --- | --- | --- |
| I-1 | mittel | Drei Dialoge lassen sich nicht mit Escape schließen und halten den Fokus nicht (`CompetitiveExitModal`, `AtelierTryOn`, `CompetitiveSummaryModal`). | Ein gemeinsames Dialog-Verhalten. | behoben |
| I-2 | mittel | Screenreader werden mit Meldungen überschüttet (Zuguhr, Toasts, Betrag) (`TurnBanner.tsx:49`, `ToastStack`, `ActionConsole.tsx:180`). | Nur Wesentliches ansagen. | behoben |
| I-3 | niedrig | Kartenbeschriftung nennt Codes wie „TD“ statt „Karo Zehn“ (`PtCard.tsx:84`, `MuckPeek.tsx:125`). | Deutscher Kartenname. | behoben |
| I-4 | niedrig | Auswahlgruppen ohne Pfeiltasten, falsche Rollen (`CosmeticShopView.tsx:141`, `AtelierTryOn.tsx:147`); Platz reagiert auf Enter, nicht auf Leertaste. | Berichtigen. | behoben |
| I-5 | mittel | Mit der Tastatur ist nicht überall zu sehen, wo man ist: Hocker zum Übernehmen, Rangliste, „Freunde einladen“. | Deutliche Markierung überall. | behoben (`keyboard.mjs` geht mit Tab durch Lobby und Tisch und misst den Unterschied im Bild) |
| I-6 | – | Vergrößerung auf 200 % (1366x768 und 1920x1080): Tisch, Lobby, Rangliste und Shop bleiben bedienbar, nichts läuft seitlich aus dem Bild. | – | bleibt |

### J. Geschwindigkeit

| Kennung | Schwere | Befund und Beleg | Lösung | Status |
| --- | --- | --- | --- | --- |
| J-1 | mittel | Die ganze App in einer JavaScript-Datei (763 kB); wer nur die Lobby öffnet, lädt auch Tisch, Shop und Atelier. | Aufteilen nach Bereichen. | behoben (Start 363 kB statt 763 kB; der Tisch wird danach im Hintergrund geladen) |
| J-2 | niedrig | 40 Schriftdateien im Build, darunter kyrillische und vietnamesische. | Nur lateinische Schnitte, die benutzt werden. | behoben (7 Dateien) |
| J-3 | niedrig | `useNow` zeichnet die Competitive-Lobby alle 250 ms neu. | Nur dort ticken, wo die Zeit steht. | behoben |
| J-5 | – | Speicher im Browser beim langen Spielen: Handy, sechs Plätze, echte Hände. Nach 7 Händen 7,9 MB, nach 63 Händen 8,7 MB, nach 238 Händen 9,4 MB, nach 632 Händen 9,6 MB; Elemente auf der Seite (rund 3.500) und Zuhörer (rund 350) bleiben gleich. | – | bleibt (kein Leck) |
| J-4 | niedrig | Das Aktionsprotokoll der letzten Hand reist mit jeder Zustandsnachricht. | Größe messen, dann entscheiden. | bleibt (gemessen: neun Spieler, ruhige Hand, 12,2 kB, davon 7,9 kB Protokoll; komprimiert 1,7 statt 1,0 kB) |

### K. Betrieb

| Kennung | Schwere | Befund und Beleg | Lösung | Status |
| --- | --- | --- | --- | --- |
| K-1 | mittel | Ein Deploy beendet laufende Tische; Einstellungen und Passwort sind danach weg (siehe B-5). | Einstellungen sichern; Hände: dokumentiert. | behoben (Einstellungen und Passwort eigener Tische überleben 30 Tage, Buy-Ins kommen an Competitive-Tischen zurück (C-31); die laufende Hand endet, steht in `docs/ARCHITEKTUR.md`) |
| K-2 | niedrig | `npm run dev` startet nur Tische, kein Matchmaking und keine Anmeldung. | In README erklären, Befehl für die volle Variante. | behoben (`npm run dev` startet alles) |

### L. Deine bisherigen Beschwerden

Jede datierte Entscheidung aus `.claude/rules/kyoto-visual-lock.md`, geprüft am laufenden Spiel. „Vorher“ ist der Stand `3d465ac`.

| Datum | Worum es dir ging | Vorher | Jetzt | Nachweis |
| --- | --- | --- | --- | --- |
| 15.12. | Ruhige Ecken, keine runden Status-Pillen | hält | hält | Bilder aller Bildschirme, `designTokens.test.ts` |
| 16.12. | Karten, Stacks und Dealer-Knopf auf dem Tuch, Einsätze innen vor dem Platz | hält teilweise: Chips und Beschriftungen auf Karten, Pot oder Knopf (D-17 bis D-20, D-52) | hält | `tableChipGeometry.test.ts`, `text-zones`, `stress` |
| 16.12. | Handy zeigt denselben Tisch wie der Desktop | hält teilweise: quer fehlte das Wort „Pot“, lange Beträge liefen aufs Holz (D-15, D-21) | hält, bis auf die Ausnahmen bei D-15 und D-21 | Bilder, `mobileLayout.test.ts` |
| 16.12. | Sticker-Menü am Desktop: Klick auf den eigenen Namen, nie beim Darüberfahren | hält | hält | `stickerMenu.test.ts`, `sticker` |
| 16.12. | Eine Rückseite je Modus; seit 21.12. mit der eigenen, ausgerüsteten Rückseite | hält | hält | `cardbacks` |
| 16.12. | Licht am Bildrand schwillt weich an, nie hart | hält | hält | `tableEdgeGlow.test.ts`. Stand 27.12.: im neuen Look entfallen (`DESIGN.md` 1), der eigene Zug steht in der Uhr am Sitz und in der Zeit über den Tasten |
| 16.12. | Schalter im einheitlichen Stil | hält | hält | Bilder von Menü und Host-Steuerung |
| 16.12. | Menü, Abrechnung und Host-Steuerung als ruhige Seitenleiste | hält teilweise: „Zur Lobby“ schnitt Inhalt durch, Überschrift fehlte (D-42) | hält | Bilder, `overlays` |
| 16.12. | Competitive-Lobby und Zusammenfassung ohne Kasten im Kasten | hält teilweise: „Weiter“ und „Platz nehmen“ außerhalb des Bildes, gesperrte Stufen ohne Text (D-1, D-2, D-45) | hält | `lobby-comp`, `lobby-match` |
| 16.12. | Lobby als Spielbildschirm: der Raum füllt das Fenster, keine Balken | hält teilweise: „5.000“ auf dem Reiter „Shop“, drei verschiedene linke Kanten (D-3, D-47) | hält | `lobby`, `look` |
| 17.12. | Abgebrochene Berührung foldet nie, Wischen erst ab 48 px | hält teilweise: bestätigte der Server das Folden nicht, blieben die Karten verschoben (C-21) | hält | `swipe-fold` |
| 17.12. | „Geteilter Pot“ nur bei gleichen fünf Karten | hält | hält | `winnerLine.test.ts`, `showdown` |
| 21.12. | Handy „fühlt sich billig an“, Chips „buggen beim in die Mitte Schieben“ | hält teilweise: Side-Pot-Chips lagen auf dem Text (D-17) | hält | `chip-motion` |
| 21.12. | Sticker am Handy: „das soll 1 sein“ | hält teilweise: der fliegende Sticker wurde kurz durchsichtig, Doppeltipp schickte ungewollt einen ab (F-2, C-30) | hält | `sticker`, `sticker-air` |
| 21.12. | Karten „unsmooth und buggy“ | hält teilweise: beim Drehen des Handys liefen gezeigte Karten noch einmal (C-20) | hält | `card-motion`, `rotate` |
| 21.12. | Chips „flackern manchmal schwarz“ | hält | hält | `chip-paint` |
| 21.12. | Atelier: „draufdrücken können und sehen wie es aussieht“ | hält teilweise: quer war der Platz nicht zu sehen, Bilder überdeckten sich (D-9, D-10) | hält | `cosmetics`, Bilder |
| 21.12. | Bots: „manche krass und manche weniger krass“ | hält | hält | `bot-looks`, `botLook.test.ts` |
| 21.12. | „jeden typischen Vibe-Code-Fehler suchen“: Menüs und Dialoge | hält teilweise: drei Dialoge ohne Escape, Knöpfe ohne Wirkung (I-1, H-13) | hält | `table-logic`, `overlays` |
| 22.12. | Chips „ändern manchmal die Farben“ | hält | hält | `chip-colors` |
| 22.12. | Eigene Tische, privat oder öffentlich | hält teilweise: war ein Freund schneller, fehlten Regeln und Passwort (C-12), falsche Codes öffneten leere Tische (C-23) | hält | `open-table-local`, `lobby-casual` |
| 22.12. | Tisch erstellen „noch zu unübersichtlich“ | in Arbeit (PR 63) | hält: eine Aufgabe je Ansicht, eine Zeile je Einstellung | `lobby-casual`, `open-table-local` |
| 22.12. | Anmelden mit Google und Discord in deren Farben | hält | hält | `account-flow`, Bilder |
| 22.12. | Rangliste „ein bisschen realistischer“ | hält teilweise: erste Zeile angeschnitten (D-43) | hält (die Spieler sind weiter simuliert, Frage 1) | `lobby-sheets`, `seasonField.test.ts` |

## Geänderte und entfernte Tests

Kein Test wurde gelockert oder übersprungen, um grün zu werden (Übersprungen-Markierungen vorher und nachher: 7). Was sich geändert hat und warum:

| Test | Was | Warum |
| --- | --- | --- |
| `lobbyFullscreen`, `competitiveSummary`, `mobileLayout`, `tableEdgeGlow` | 14 Prüfungen entfernt, die Quelltext als Text durchsuchten | Sie prüften, wie etwas geschrieben ist. Dieselben Regeln misst jetzt `scripts/qa/look.mjs` im Browser auf der fertigen Seite. Stand 27.12.: Mit dem neuen Look gibt es das Randlicht nicht mehr, `tableEdgeGlow.test.ts` ist mit ihm gegangen. |
| `soundEngine`, `tableEdgeGlow` | 2 Prüfungen zum „Arbeitsmodus“ entfernt | Der Modus war toter Code, nichts konnte ihn einschalten. Stand 27.12.: Mit dem neuen Look gibt es das Randlicht nicht mehr, `tableEdgeGlow.test.ts` ist mit ihm gegangen. |
| `matchClient` | „429“ und „nicht erreichbar“ neu geschrieben | Der alte Test hielt den Fehler C-13 fest (gescheiterte Suche setzt an einen leeren Tisch). |
| `ledger*`, `workerOps`, `matchHttpBudget`, `publicCasualTable` | nur umbenannt | Sie hießen nach Arbeitsrunden (`review2f…`, `2e`, `2d`). |
| `scripts/qa/lobby.mjs` | misst jede Tippfläche, nachdem sie ins Bild gescrollt ist, und nach oben und unten getrennt | Vorher zählte eine vom Bildrand angeschnittene Zeile als zu klein, und Zeilen unterhalb des Bildes wurden gar nicht geprüft. Die neue Messung fand im Shop einen Schalter mit nur 26 px Höhe und Zeilen, deren Knopf nur 18 px hoch war; beide sind jetzt mindestens 44 px. |
| `scripts/qa/sounds.mjs` | hört auf die Tondatei, die wirklich startet | Vorher brauchte es den Quelltext und lief nur auf dem Entwicklungs-Server. |
| `scripts/qa/cardbacks.mjs` | sucht den heutigen Menü-Knopf | Der alte Name existiert nicht mehr, die Prüfung lief am Desktop immer ins Leere. |
| `scripts/qa/webkit.mjs` | erwartet beim Zuschauen freie Plätze statt Gegner und eine Sticker-Reihe statt zwei Flügeln | Ein eigener öffentlicher Tisch beginnt seit dem 22.12. leer, und die Sticker sind seit dem 21.12. eine Reihe. Fehlt der Treiber, steht dort jetzt „skipped“ statt rot. |
| `scripts/qa/connection-state.mjs` | setzt sich, sobald die Seite verbunden ist, statt nach 0,4 Sekunden | Unter Last kam die Seite später an, und die Prüfung war zufällig rot. |
| `scripts/qa/casual-2c.mjs` | gelöscht | Prüfte dieselben Bildschirme wie `public-table.mjs`. Dort steht jetzt auch die eine Prüfung, die nur hier war: Das Sticker-Menü bleibt offen, wenn der eigene Zug beginnt. |
| `scripts/visual-verify.mjs`, `scripts/visual-verify-lobby.mjs` | ersetzt durch `scripts/qa/gallery.mjs` | Sie machten Bilder von vier Fenstern, die neue Galerie von jedem Bildschirm in jeder Größe, und sie meldet Fehler der Seite. |
| `scripts/optimize-assets.mjs` | gelöscht | Wandelte einmalig die ersten Rohbilder um, die nicht im Projekt liegen. |
| `scripts/qa/account-flow.mjs` | übersieht zusätzlich `ERR_FAILED` in der Browser-Konsole | Die neue Prüfung „Server weg“ bricht Anfragen absichtlich ab, der Browser schreibt dann diese Zeile. |
| `partyGate` | der Test für B-2 nimmt einen gültigen Tischcode | Mit dem alten Namen wäre er auch ohne die Reparatur grün gewesen. |
| `designTokens` | auch Weiß braucht jetzt einen Namen | Die Ausnahme ist nicht mehr nötig. |

## Offene Fragen

Diese Punkte habe ich nicht selbst entschieden. Zu jedem steht, was ich empfehle.

**Bevor fremde Leute die Seite benutzen**

1. **Simulierte Spieler** (H-15, B-18). Die Saison-Rangliste besteht aus erfundenen Spielern, und an öffentlichen Tischen sitzen Bots, die nicht als Bots gekennzeichnet sind. Seit dem 24.12.2026 kann man sie auch als Freunde hinzufügen und einladen. Am 24.12.2026 hat Luis entschieden, dass auch die letzten Bots kein Schild mehr tragen und im Spielerfenster wie jeder Spieler aussehen. *Empfehlung vor dieser Entscheidung:* vor dem Start für Fremde beides sichtbar machen: unter der Rangliste ein Satz „Simulierte Saison“ und am Platz ein kleines Zeichen „Bot“. Solange niemand etwas bezahlt oder gewinnt, reicht das. Sobald Preise oder Geld an einem Platz hängen, müssen es echte Ergebnisse sein.
2. **Impressum und Datenschutz** (H-14). Ein Impressum fehlt. Die Datenschutzseite stimmt bei Konto, Freunden und Zahlen mit dem Code überein, nennt aber nicht, dass je Hand Chips und Uhrzeit gespeichert werden und wie lange. *Empfehlung:* beides mit einem Anwalt oder einem geprüften Generator fertig machen, bevor du die Seite bewirbst. Ich bin kein Anwalt.
3. **Durchgestrichene Preise im Shop** (H-5, D-49, D-63). Sets zeigen durchgestrichen die Summe ihrer Einzelpreise, obwohl die noch nie jemand bezahlt hat, und Einzelteile zeigen einen durchgestrichenen Preis neben „gratis“. *Erledigt am 25.12.2026:* weggelassen. Mit echten Zahlungen kann so eine Angabe Ärger machen.
4. **Der Kontostand liegt im Browser** (B-15). Wer sich auskennt, kann ihn dort ändern. Rangpunkte zählt der Server im Konto. *Empfehlung:* so lassen, solange es Spielgeld ist, und auf den Server holen, bevor Coins Geld kosten.

**Vor dem 1. Januar 2027**

5. **Saison** (H-2, H-3). Die Rangliste nennt „Saison 1“ seit August 2026, der Shop meint damit Januar bis März 2027. Beide enden am 31. März 2027 und laufen danach im gleichen Vierteljahr. Der Satz „Erspielt mit Ranglisten-Händen“ ist seit dem 25.12.2026 weg, bis es das gibt. Das Wort „Kyoto“ in zwei Namen ist seit Runde 2 ersetzt. *Empfehlung:* im Shop nur den Namen der Saison ohne Nummer zeigen.

**Spielregeln**

6. **Mehrere kurze All-ins** (A-5). Ergeben sie zusammen eine volle Erhöhung, darf heute niemand noch einmal erhöhen. Turniere erlauben es. *Empfehlung:* so lassen.
7. **Wechsel von drei auf zwei Spieler** (A-6). Derselbe Spieler kann zweimal hintereinander den Big Blind zahlen. *Empfehlung:* ändern, sodass niemand doppelt zahlt.
8. **Host weg** (B-17). Trennt sich der Host, während der Tisch wartet oder pausiert, kann niemand weitermachen. *Empfehlung:* nach zwei Minuten übernimmt der nächste Spieler, der Host bekommt seine Rechte zurück, wenn er wiederkommt.
9. **Platz über den Namen zurückholen** (B-16). In privaten Runden kann jemand den Platz eines getrennten Spielers übernehmen, wenn er denselben Namen eintippt. Das hilft beim Gerätewechsel. *Empfehlung:* so lassen, bis Konten am Tisch gelten, dann nur noch mit Konto.
10. **Rake** (A-4). Er ist überall aus. *Empfehlung:* vor dem Einschalten festlegen, dass der nicht gecallte Teil eines Einsatzes frei bleibt.

**Kleinere Entscheidungen**

11. **Münzen in der Lobby** (H-4). Der Stand ändert sich nie. *Erledigt am 24.12.2026:* ausgeblendet, bis es Coins gibt.
12. **„Shop“ oder „Atelier“** (D-46). Der Reiter hieß „Shop“, die Seite „Atelier“. *Erledigt am 24.12.2026:* überall „Atelier“ (luis).
13. **Alte Anmeldungen und Gastkonten** (B-12). Sie werden nie gelöscht. *Empfehlung:* abgelaufene Anmeldungen automatisch löschen, Gastkonten nach zwölf Monaten ohne Besuch. Das gehört auch in die Datenschutzseite.

**Neu aus Runde 2**

14. **Zwei eigene Konten an einem öffentlichen Tisch** (2B-5). Wer sich mit zwei Konten zusammensetzt, kann sich Siege für RP und Challenges zuschieben. *Empfehlung:* so lassen, solange RP nichts wert sind. Vor Preisen: Siege zählen nur, wenn mindestens zwei andere Konten oder Bots in der Hand waren, die nicht von derselben Adresse kommen.
15. **Sets mit fehlenden Bildern und die Reihe „Im Katalog · Grafik folgt“** im Atelier. Beides zeigt Dinge, die es noch nicht gibt; deine Regel sagt „nichts Ausgegrautes“. *Erledigt am 25.12.2026:* ausgeblendet, bis die Bilder da sind; ein Set steht erst da, wenn alle Stücke da sind. Wichtig, bevor etwas Geld kostet.
16. **Zwölf leere Tabellen in der Datenbank** (2L-3). Sie waren für einen echten Shop gedacht, kein Code benutzt sie. *Empfehlung:* stehen lassen, bis klar ist, ob ein Shop kommt. Sie stören nicht. Danach mit einer neuen Migration löschen.
17. **Eine Sprache für Regeln und Kommentare.** Heute sind Regeln für Claude und Kommentare im Code englisch, Anleitungen, Audit und Commit-Titel deutsch. *Empfehlung:* genau so festschreiben: Deutsch, was du liest, Englisch, was im Code steht.

**Schon entschieden**

- Übernehmen und veröffentlichen (Luis, 22.12.2026: „Ja darfst alles Mergen und deployen was du willst“): zuerst das Casual-Menü aus Pull Request 63, dann dieses Audit, zusammen in einem Schritt online.

## Prüfliste für echte Geräte

Was hier kein Testrechner zeigen kann. Am besten auf einem iPhone mit Safari, einem Android-Handy und deinem Desktop.

1. **Lobby und Tisch hochkant, Safari:** Adressleiste ein- und ausblenden (kurz wischen). Die Knöpfe unten bleiben ganz sichtbar.
2. **Am Zug, iPhone:** Der helle Zeitring um deinen Platz ist rundum geschlossen (D-57).
3. **Handy quer:** Neben der Kamera-Aussparung ist kein Text abgeschnitten, in der Lobby und am Tisch.
4. **App in den Hintergrund, nach einer Minute zurück:** Der Tisch ist sofort wieder da, dein Platz auch (C-14).
5. **Handy während der Hand drehen:** Karten, Einsatz und Knöpfe bleiben, nichts spielt doppelt (C-20).
6. **Karten wegwischen:** Kurz angefangen und zurück foldet nicht, ein klares Wischen schon.
7. **Zum Startbildschirm hinzufügen und öffnen:** ohne Adressleiste, quer und hochkant (E-1).
8. **Desktop, mehrere Folds hintereinander:** Die Karten gleiten ohne Ruckeln (F-1).
9. **Anmelden mit Google und mit Discord**, abmelden, wieder anmelden: Name und Aussehen sind noch da.

Neu seit Runde 2:

10. **iPhone, App wechseln und zurück:** Der Ton ist wieder da, ohne dass du etwas antippst außer dem nächsten Knopf.
11. **iPhone, nach einem Fold:** Ein Tipp auf deine gefoldeten Karten deckt sie nur für dich auf, ein zweiter wieder zu.
12. **„Nächster Tisch“ hochwischen**, auch halb und wieder zurück: Der Boden steht still, der Tisch folgt dem Finger, halb zurück bleibt alles.
13. **Neuer Spieler am Handy** (privates Fenster, öffentliche Runde): Floppy verdeckt nie einen Knopf oder deine Karten, sein Zettel ist ganz zu sehen.
14. **Zwei Handys mit zwei Konten:** Freund hinzufügen, zur Party einladen, an einen Tisch setzen. Der andere kommt nach und findet einen Stuhl.
15. **Spielerfenster am Handy**, hochkant und quer: Es liegt nie auf deinen Karten oder Knöpfen, ein Tipp daneben schließt es.
16. **Öffentlicher Tisch mit „Drei Karten“, du bist Dealer:** Die Frage und die drei Karten sind ganz zu sehen, auch quer.
17. **Tablet hochkant und quer:** Der Tisch füllt die Breite, Namen sind gut lesbar.
18. **Liga-Rand und „Heritage Grün“ am echten Bildschirm:** Die Ränder wirken wie mattes Metall, nichts flimmert.
