# Qualitäts-Audit

Geprüft wird der Stand `3d465ac` (22.12.2026), gearbeitet wird auf dem Branch `audit/qualitaet`.
Diese Datei ist das Gedächtnis des Audits: jeder Befund steht hier mit Beleg, Ursache, Lösung und Stand.

**Status:** `offen` · `behoben` (mit Nachweis) · `Frage` (Luis entscheidet, siehe [Offene Fragen](#offene-fragen)) · `Fehlalarm` · `bleibt` (geprüft und begründet so gelassen)

**Schwere:** *kritisch* = falsches Spielergebnis, sichtbare fremde Karten, Datenverlust, Sicherheitslücke, Absturz · *hoch* = ein Spieler merkt es im normalen Spiel · *mittel* = Randfall oder Risiko · *niedrig* = Unsauberkeit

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

Rote Browser-Prüfungen vorher: `sticker 375x667,393x852,440x956 9` und `sticker 360x740,402x874 4` (Sticker beim Flug kurz zu dunkel), `cardbacks 1366x768` (Zeitüberschreitung), `lobby 390x844,402x874,844x390` (zu kleine Tippfläche), `lobby-sheets` (abgeschnittene Shop-Namen, danach Zeitüberschreitung), `webkit` (startet nicht, der WebKit-Treiber fehlt in dieser Umgebung).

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
| B-15 | mittel | Bankroll, Rangpunkte, Coins und Sperren liegen nur im Browser und lassen sich dort ändern (`profileStore.ts`). Das Ledger auf dem Server kennt nur Hände, nicht den Kontostand. | Testphase. | Frage: Kontostand auf den Server, bevor Coins etwas wert sind. | Frage |
| B-16 | – | Ein getrennter Spieler kann in privaten Runden durch Eingabe desselben Namens übernommen werden. | Absichtliche Hilfe für Gerätewechsel. | Frage | Frage |
| B-17 | mittel | Trennt sich der Host, während der Tisch wartet oder pausiert, kann niemand weitermachen, bis er zurückkommt. | `ensureHost` behält einen getrennten Host unbegrenzt. | Nach einer Frist übernimmt der nächste verbundene Spieler. | Frage |
| B-18 | niedrig | In gemischten Räumen verraten zwei Felder (`competitive.escrowRp: 0`, `activeHandsPlayed`), welcher Platz ein Bot ist. | Bots haben kein Competitive-Konto. | Felder nur dem eigenen Platz senden. | Frage |
| B-19 | niedrig | Ausgerüstete Hocker-Rahmen sind an öffentlichen und Competitive-Tischen für alle unsichtbar. | `sanitizeStateForPlayer` entfernt `frame` für alle Plätze, damit Bots nicht auffallen. | Bots bekommen einen Standardrahmen, Menschen behalten ihren. | behoben |
| B-20 | niedrig | Veraltete Pakete mit bekannten Lücken über `partykit` (nur lokale Entwicklung) und `zod`. | Versionen. | `zod` anheben, `partykit` prüfen. | offen |
| B-21 | – | Kartenlecks auf jedem Weg geprüft (Zustand, letzte Hand, Abrechnung, Rabbit Hunt, Muck, gezeigte Karten, Zuschauer, Wiederverbindung, Bots, Fehlertexte): keines gefunden, gelesen und in 60.000 Händen automatisch geprüft. SQL nur mit Parametern, Anmeldung mit State und PKCE, `/ops` geschützt, keine Geheimnisse in der Git-Historie, jede Hand genau einmal im Ledger. | – | – | bleibt |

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
| C-12 | hoch | Setzt sich ein Freund vor dem Ersteller an den Tisch, gehen Einstellungen und Passwort verloren (`CasualDock.tsx:99`). | Einstellungen reisen mit der ersten Verbindung des Erstellers. | Tisch anlegen, bevor der Link gezeigt wird. | offen |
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
| C-23 | mittel | Vertippter oder abgelaufener Code öffnet stillschweigend einen neuen leeren Tisch (`CasualDock.tsx:141`). | Der Server legt jeden Code an. | Vor dem Beitritt fragen, ob es den Tisch gibt. | offen |
| C-24 | mittel | Erstattung und Kosmetik erscheinen erst nach Neuladen, weil zwei Kopien des Profils existieren. | Zwei getrennte Zustände. | Eine Quelle. | behoben |
| C-25 | mittel | Konto: Abmelden meldet Erfolg auch bei Fehler; ist der Server kurz nicht erreichbar, sieht es aus, als gäbe es keine Konten; Namens- und Kosmetik-Änderungen gehen dabei verloren (`accountStore.ts:88,114,130,193`). | Fehler werden als „nein“ gelesen. | Fehlerzustand führen, Änderungen nachreichen. | behoben |
| C-26 | mittel | Matchmaking fragt unkontrolliert nach, mehrere Schleifen gleichzeitig möglich (`CompetitiveLobby.tsx:110`). | Kein Abbruch der alten Schleife. | Eine Schleife mit Abbruch. | behoben |
| C-27 | niedrig | Beschädigte oder alte gespeicherte Daten werden ungeprüft übernommen (`clientSession.ts:33`, `profileStore.ts:99`). | Fehlende Prüfung. | Prüfen, sonst Standardwert. | behoben |
| C-28 | niedrig | Kleinere Punkte: Passwortfeld blitzt auf und verliert seine Eingabe, Sendepuffer ohne Verbindung, Listener-Objekt wird bei jedem Zeichnen neu gebaut, erstes Bild leer bei `useRasterAsset`, fehlgeschlagene Töne bleiben als „kaputt“ gemerkt (`soundEngine.ts:310`). | – | einzeln | behoben |
| C-29 | mittel | 19 abgeschaltete Hook-Regeln: `useCompetitiveRecovery.ts:91` liest einen veralteten Wert (Fehler), `TomatoThrowOverlay.tsx:274` und `BoardSlots.tsx:88` hängen mit C-20 zusammen, 16 sind harmlos, aber unnötig. | Abhängigkeiten umgangen statt gelöst. | Alle 19 auflösen. | behoben |

### D. Gestaltung

Beurteilt nur anhand von Bildern: 24 Bildschirme in 16 Größen (`scripts/qa/gallery.mjs`), jede Auffälligkeit am Originalbild bestätigt.

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| D-1 | hoch | Zusammenfassung quer (667 bis 956 breit): Der einzige Knopf „Weiter“ liegt unter dem Bildrand. | Niedriges Querformat nicht vorgesehen. | Zwei Spalten, Knopf immer sichtbar. | behoben |
| D-2 | hoch | Competitive 768x1024: „Platz nehmen“ läuft rechts aus dem Bild. | Zeile zu breit. | Knopf in eigene Zeile. | behoben |
| D-3 | hoch | Lobby 1024x768 mit „Anmelden“: „5.000“ steht auf dem Reiter „Shop“. | Reiter und Kontostand teilen sich denselben Platz. | Nebenangaben bei dieser Breite weglassen. | behoben |
| D-4 | hoch | Fold-Sieg quer (844 bis 956): die drei Knöpfe „Zeigen“ ragen unten aus dem Bild. | Zeile hängt unter den Karten. | Feste Zeile am unteren Rand. | behoben |
| D-5 | hoch | Showdown quer und Desktop, neun Spieler: Zwei gezeigte Hände liegen beim falschen Spieler (8♥8♣ und K♠10♦ vertauscht), die eigene Hand liegt neben dem Nachbarn. | Berechnete Ablageplätze (`compute-show-landing.mjs`) ordnen nicht nach Sitz. | Berechnung verbessern, Plätze neu erzeugen. | behoben |
| D-6 | hoch | Handy quer und ab 1920 breit: Betragsfeld läuft bei „1.250.000“ über das „+“ bzw. wird abgeschnitten, ohne Tausenderpunkte. | Feste Breite. | Eigene Spalte, Schrift stuft ab, deutsches Format. | behoben |
| D-7 | mittel | Lobby 375x667 „Tisch erstellen“: „Beitreten“ ist unten abgeschnitten. | Höhe reicht nicht. | Dichter setzen. | offen |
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
| D-21 | mittel | Handy quer: das Wort „Pot“ fehlt, die Zahl wirkt wie ein weiterer Einsatz. | Platz gespart. | Wort zeigen. | behoben |
| D-22 | mittel | Abrechnung zeigt den Stack vom Beginn der Hand, Tisch und Host-Steuerung den aktuellen. | Zwei Quellen. | Spalte ehrlich benennen oder aktuellen Stack zeigen. | behoben |
| D-23 | mittel | Wartender Tisch: Freie Plätze sieht man nur im Hochformat; die Meldung liegt auf den Kartenfeldern und wächst bei 2560 auf 30 px. Freie Plätze heißen einmal „+“, einmal „Platz“. | Drei Aufbauten, drei Lösungen. | Ein Platzhalter für alle. | behoben |
| D-24 | mittel | Desktop: „Check / Fold“, „Auto-Check“ und der All-in-Hinweis stehen 225 px weiter links als die Aktionskonsole. | Andere Breite. | Gleiche rechte Kante. | behoben |
| D-25 | mittel | Kleine Rangliste (Desktop): sechste Zeile halb abgeschnitten; bei neun Spielern werden Namen verschluckt, der Pfeil klebt an der Zahl. | Feste Höhe und Breite. | Ganze Zeilen, eigene Spalte für den Pfeil. | behoben |
| D-26 | mittel | 2560x1440: der Tisch wächst, Schrift, Kopfzeile, Konsole und Sticker bleiben klein. | Feste Pixelwerte. | Mitwachsen lassen. | behoben |
| D-27 | mittel | Sticker-Kranz: der Totenkopf liegt auf der eigenen Karte. | Fester Kreis. | Kartenbereich aussparen. | bleibt (die Regel vom Sticker-Menü legt den Kranz ausdrücklich über Platz und Karten; er verdeckt nur die untere Ecke, solange er offen ist) |
| D-28 | mittel | Passwort-Bildschirm: am Desktop und quer schwarz statt Steinboden; BB, Einladen und Rangliste schon vor dem Eintritt; Lücke, wo die Blinds fehlen. | Bedienelemente ohne Tisch. | Boden zeigen, Bedienelemente erst am Tisch. | behoben |
| D-29 | mittel | Tablet 768x1024: Tisch nutzt nur gut die Hälfte der Breite. 1024x768: Tisch steht links, die Überschrift mittig zum Bildschirm. | Handy- bzw. Desktop-Aufbau ohne Zwischenstufe. | Breite nutzen, Überschrift über den Tisch. | behoben |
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
| D-46 | niedrig | Wörter: „Shop“ öffnet „Atelier“; „Tisch erstellen“ und „Tisch eröffnen“; „inklusive Escrow +18 RP“; „Bankroll“ und „Chips“; „Pflicht-Hände“ und „3 Orbits Pflicht“. | Gewachsen. | Eine Wortliste. | teilweise (Wortliste umgesetzt; „Tisch eröffnen“ löst PR 63; „Shop“ und „Atelier“ stehen beide in datierten Entscheidungen) |
| D-47 | niedrig | Lobby-Abstände: Unterstrich „Privat“ berührt den Hinweis, „Blinds“ klebt am falschen Block, „Anmelden“-Strich hängt 15 px tief, Name stößt an „Anmelden“, drei linke Kanten bei 768, zwei bei 956. | Einzelwerte. | Einheitliche Abstände. | offen |
| D-48 | niedrig | Lobby-Texte: „per Code.“ und „tragen“ stehen allein in Zeile zwei; bei 2560 steht „Tisch eröffnen“ 800 px neben dem Formular; unterster Hocker berührt Text (quer). | Feste Breiten. | Breite anpassen. | offen |
| D-49 | niedrig | Preise in zwei Schriften, Einzelteile „gratis“ mit durchgestrichenem Preis, Sets ohne „gratis“. | Zwei Bauteile. | Gleiche Darstellung (Preise selbst: Frage H-5). | offen |
| D-50 | niedrig | Datenschutzseite in einer anderen Schrift. | Eigenes Stylesheet. | Schrift der App. | behoben |

### E. Handy und Tablet

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| E-1 | mittel | Als installierte App ist das Handy auf Hochformat gesperrt, obwohl es ein Querformat gibt (`public/manifest.webmanifest`). | `"orientation": "portrait"`. | Sperre entfernen. | behoben |

### F. Animation

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| F-1 | mittel | Fold am Desktop ruckelt bei schwacher CPU: 16 Bilder pro Sekunde (4x gedrosselt, `perf.mjs 1366x768`). Alle anderen Szenen liegen bei 39 bis 57. | noch zu klären | – | bleibt (bei normaler Geschwindigkeit 60 Bilder pro Sekunde, kein langer Takt; der Wert unter 4-facher Drosselung schwankt zwischen 10 und 26 und ändert sich nicht, wenn man Schatten, Filter, Lichtschein oder die Fold-Bewegung einzeln abschaltet. Der Testrechner zeichnet ohne Grafikchip 4 Millionen Bildpunkte je Bild. Steht auf der Geräte-Prüfliste.) |
| F-2 | mittel | Der Sticker wird während des Flugs kurz durchsichtig (`sticker.mjs`, dunkelster Wert 0,45 bzw. 0,74). | noch zu klären, evtl. Messung unter Last | – | behoben (Ursache: der geflogene Sticker verblasste nach fester Zeit, bevor der am Tisch übernahm; dreimal parallel unter Last geprüft) |

### G. Vibecode im Code

| Kennung | Schwere | Befund und Beleg | Lösung | Status |
| --- | --- | --- | --- | --- |
| G-1 | niedrig | Nicht benutzte Dateien: `kyoto-indigo.css`, `Emblem.tsx`, `RankProgress.tsx`, `ActionPlaque.tsx`, `stake-tiers.json`, `cutout-raster.cjs`, `bot-life-local.mjs`, `regular-names-local.mjs`. | Löschen. | offen |
| G-2 | niedrig | 19 Exporte, die niemand benutzt; 294 überflüssige `export`. | Entfernen. | offen |
| G-3 | niedrig | Rund 379 tote CSS-Regeln (etwa 1.560 Zeilen), vor allem `kyoto-lobby.css`, `kyoto-competitive.css`, `kyoto-indigo.css`. | Entfernen, mit Bildvergleich. | offen |
| G-4 | mittel | CSS-Reihenfolge hängt am JavaScript-Import; Korrekturschichten (`kyoto-polish`, `kyoto-feel`, `kyoto-ingame`, `kyoto-atmosphere`) überschreiben `table.css` und `hud.css`, 27 Regeln mit widersprüchlichen Werten. | Eine Einstiegsdatei mit fester Reihenfolge, Schichten einarbeiten. | offen |
| G-5 | mittel | Farben, `z-index`, Dauern, Kurven ohne gemeinsame Quelle (Zahlen oben). | Tokens. | offen |
| G-6 | niedrig | 21 ungenutzte Bilder in `public/assets`, `floor-wood.webp` = `floor-stone.webp`, Ausweichpfade auf PNG-Dateien, die es nicht gibt (`useRasterAsset.ts:11`, `assetPreloader.ts:14`). | Entfernen. | offen |
| G-7 | niedrig | Schrift Cormorant Garamond wird geladen, aber nur von toten Regeln benutzt. | Entfernen. | offen |
| G-8 | niedrig | Tests und Skripte nach Arbeitsrunden benannt (`review2fFixes`, `upgrade2f`, `casual-2c` …), Kommentare verweisen auf Review-Runden. | Umbenennen nach Inhalt, Verweise entfernen. | offen |
| G-9 | mittel | Kein Linter, kein automatischer Lauf bei jedem Push, Playwright mit fest eingetragenem Pfad, `worker/` und `scripts/` werden nie geprüft. | Einrichten. | offen |
| G-10 | mittel | `party/pokerTable.ts` hat 4.237 Zeilen. | Am Ende in Module teilen. | offen |
| G-11 | niedrig | Doppelte Logik: zwei `format.ts`, fünf Stellen für Zufallscodes, mehrere Einzelbauten für Dialog-Verhalten und Serveranfragen. | Je eine Stelle. | offen |
| G-12 | niedrig | Falsche Kommentare: `worker/index.ts:24`, `worker/accounts.ts:35`, `wrangler.ledger-local.jsonc:5`, `wrangler.matchmaking-local.jsonc:2`, `wrangler.jsonc`, `design-tokens.css:5`, `pokerTable.ts:142`. | Berichtigen. | offen |
| G-13 | niedrig | README, CLAUDE.md, Agenten- und Befehlsdateien beschreiben ein früheres Projekt; 20 Übergabe-Dokumente und 90 Bilder in `docs/`. | Neu schreiben, Altes nach `docs/archiv/`. | offen |
| G-14 | niedrig | Vier Testdateien prüfen den Quelltext statt das Verhalten (`competitiveSummary`, `lobbyFullscreen`, `mobileLayout`, `tableEdgeGlow`). | Durch Verhaltensprüfung ersetzen. | offen |
| G-15 | niedrig | Mehrere Prüfskripte suchen Elemente, die es nicht mehr gibt (`fold-frames:69`, `overlays:55,62`, `perf:137`, `showdown:35`, `sticker:48`, `text-audit:13` …) und prüfen dort nichts. | Auf heutige Elemente umstellen. | offen |

### H. Für Spieler sichtbar

| Kennung | Schwere | Befund und Beleg | Ursache / Lösung | Status |
| --- | --- | --- | --- | --- |
| H-1 | mittel | „Tages-Reload (+1.500)“ stimmt nicht: es füllt *auf* 1.500 auf (`CompetitiveLobby.tsx:308`). | Text ändern: „Auf 1.500 auffüllen“. | behoben |
| H-2 | mittel | Saison widerspricht sich: Rangliste „Season 1“ seit August 2026, Shop „Saison 1 · Winter in Kyoto“ Januar bis März (`seasonField.ts:25`, `CosmeticShopView.tsx:594`). Am 1.1.2027 wird es für alle sichtbar. | Eine Saison-Quelle. | Frage |
| H-3 | mittel | „Erspielt mit Ranglisten-Händen“ im Shop: dafür gibt es keinen Code. | Frage | Frage |
| H-4 | niedrig | Der Münzstand in der Lobby ändert sich nie (`LobbyTopBar.tsx:93`). | Frage | Frage |
| H-5 | mittel | Durchgestrichene Set-Preise mit einem Vergleichspreis, den es nie gab (`CosmeticShopView.tsx:374`). | Frage | Frage |
| H-6 | mittel | „Zuletzt gespielt“ zeigt Competitive-Codes, und fremde Tische heißen „Eigener Tisch“ (`recentRooms.ts:37`, `CasualDock.tsx:388`). | Nur Casual-Tische, richtiger Name. | offen |
| H-7 | mittel | Englische Browser-Fehlermeldungen erscheinen direkt in der Oberfläche (`CasualDock.tsx:62`, `RoomShell.tsx:108`, `publicCasual.ts:16`). | Eigene deutsche Sätze. | behoben |
| H-8 | niedrig | Uneinheitliche Wörter: Season/Saison, Host/Gastgeber, Rebuy/Nachkaufen, Main Pot/Side Pot/Pot N, „AFK-Kick“, „Stake-Tier“, „Escrow“, „Freie Spots“. | Eine Wortliste, überall gleich. | behoben |
| H-9 | niedrig | „Du und Kai gewinnen“: grammatisch richtig wäre „Du und Kai gewinnt“ (`winnerLine.ts:62`; ein Test hält den Fehler fest). | Beide ändern. | behoben |
| H-10 | niedrig | Zahlen in Servermeldungen ohne deutsches Format, „10,0 BB“, Bindestrich statt Minus in der Abrechnung (`LedgerDrawer.tsx:46`). | Ein Zahlenformat. | behoben |
| H-11 | mittel | Stufe „Meister“ erscheint in der Zusammenfassung als „Diamant“ (`summaryProgression.ts:63`). | Richtige Stufe. | behoben |
| H-12 | niedrig | Der Knopf eines Shop-Sets zeigt nach dem Ausrüsten einen alten Text (`CosmeticShopView.tsx:393,580`). | Aus dem aktuellen Stand ableiten. | behoben |
| H-13 | mittel | Host-Steuerung: „Aussetzen“ ist auch bei bereits aussetzenden Spielern aktiv; geänderte Blinds geben keine Rückmeldung (`AdminDrawer.tsx:69,146`). | Zustand zeigen. | behoben |
| H-14 | mittel | Datenschutzseite passt nicht zu dem, was gespeichert wird (Chips und Zeitstempel je Hand, Rangpunkte im Matchmaking, keine Löschfristen); „Spielwertung“ genannt, die nicht läuft. Impressum fehlt. | rechtlich, nur gemeldet | Frage |
| H-15 | mittel | Simulierte Saison-Rangliste und nicht gekennzeichnete Bots an öffentlichen Tischen. | – | Frage |

### I. Bedienbarkeit für alle

| Kennung | Schwere | Befund und Beleg | Lösung | Status |
| --- | --- | --- | --- | --- |
| I-1 | mittel | Drei Dialoge lassen sich nicht mit Escape schließen und halten den Fokus nicht (`CompetitiveExitModal`, `AtelierTryOn`, `CompetitiveSummaryModal`). | Ein gemeinsames Dialog-Verhalten. | behoben |
| I-2 | mittel | Screenreader werden mit Meldungen überschüttet (Zuguhr, Toasts, Betrag) (`TurnBanner.tsx:49`, `ToastStack`, `ActionConsole.tsx:180`). | Nur Wesentliches ansagen. | behoben |
| I-3 | niedrig | Kartenbeschriftung nennt Codes wie „TD“ statt „Karo Zehn“ (`PtCard.tsx:84`, `MuckPeek.tsx:125`). | Deutscher Kartenname. | behoben |
| I-4 | niedrig | Auswahlgruppen ohne Pfeiltasten, falsche Rollen (`CosmeticShopView.tsx:141`, `AtelierTryOn.tsx:147`); Platz reagiert auf Enter, nicht auf Leertaste. | Berichtigen. | behoben |

### J. Geschwindigkeit

| Kennung | Schwere | Befund und Beleg | Lösung | Status |
| --- | --- | --- | --- | --- |
| J-1 | mittel | Die ganze App in einer JavaScript-Datei (763 kB); wer nur die Lobby öffnet, lädt auch Tisch, Shop und Atelier. | Aufteilen nach Bereichen. | offen |
| J-2 | niedrig | 40 Schriftdateien im Build, darunter kyrillische und vietnamesische. | Nur lateinische Schnitte, die benutzt werden. | offen |
| J-3 | niedrig | `useNow` zeichnet die Competitive-Lobby alle 250 ms neu. | Nur dort ticken, wo die Zeit steht. | offen |
| J-4 | niedrig | Das Aktionsprotokoll der letzten Hand reist mit jeder Zustandsnachricht. | Größe messen, dann entscheiden. | offen |

### K. Betrieb

| Kennung | Schwere | Befund und Beleg | Lösung | Status |
| --- | --- | --- | --- | --- |
| K-1 | mittel | Ein Deploy beendet laufende Tische; Einstellungen und Passwort sind danach weg (siehe B-5). | Einstellungen sichern; Hände: dokumentiert. | offen |
| K-2 | niedrig | `npm run dev` startet nur Tische, kein Matchmaking und keine Anmeldung. | In README erklären, Befehl für die volle Variante. | offen |

### L. Deine bisherigen Beschwerden

Wird nach der Prüfung am laufenden Spiel ergänzt.

## Offene Fragen

Wird am Ende mit Empfehlung zusammengestellt; Kandidaten sind oben mit `Frage` markiert.
