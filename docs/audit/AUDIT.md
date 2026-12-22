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
| A-1 | kritisch | Der Host kann einen Gegner, der All-in ist, hinauswerfen und gewinnt dessen Pot. `pokerTable.ts` `handleKick` → `vacateSeat` faltet eine All-in-Hand. | `handleLeave` schützt laufende All-ins (`mustStayInHand`), `handleKick` nicht. | Wie beim Verlassen: erst vormerken, nach der Hand entfernen. | offen |
| A-2 | hoch | Ist der Big Blind mit weniger als dem Small Blind All-in (z. B. 4 bei 5/10, zu zweit), muss der Small Blind noch „mitgehen“, obwohl er schon mehr bezahlt hat. Läuft die Uhr ab, verliert er eine Hand, in der es nichts zu entscheiden gab. | `isRoundComplete` vergleicht mit dem Big Blind statt mit dem, was die Gegner wirklich gesetzt haben. | Runde ist fertig, wenn der einzige handlungsfähige Spieler mindestens so viel gesetzt hat wie alle anderen. | offen |
| A-3 | niedrig | Das Mischen ist minimal schief: `uint32 % (i + 1)`. Der Kommentar behauptet „unbiased“. | Modulo ohne Verwerfen der Restwerte. | Restwerte verwerfen (rejection sampling). | offen |
| A-4 | niedrig | Bei einem Sieg durch Folden würde Rake auch auf den nicht gecallten Teil des Einsatzes fallen. Heute ohne Folge, weil Rake überall 0 ist. | `returnUncalled` läuft nur am Showdown. | Rückgabe auch beim Sieg durch Folden. | offen |
| A-5 | – | Mehrere kurze All-ins, die zusammen eine volle Erhöhung ergeben, öffnen die Runde nicht neu (Turnierregeln sehen das vor). | Hausregel nicht festgelegt. | Regelfrage | Frage |
| A-6 | – | Wechselt der Tisch von drei auf zwei Spieler, kann derselbe Spieler zweimal hintereinander Big Blind zahlen. | Button wandert immer einen Platz weiter. | Regelfrage | Frage |
| A-7 | – | Handbewertung (Kicker, Rad, alle Kategorien), Side Pots, Mindesterhöhung, unvollständige Erhöhung, Heads-up-Reihenfolge, ungerader Chip, Rückgabe: geprüft. Eigene Vergleichsrechnung über 4.000 Handpaare und 3.000 Pot-Aufteilungen, dazu 60.000 komplette Zufallshände mit 2, 3, 6 und 9 Plätzen auf dem echten Server: Chipsumme stimmt nach jeder Aktion, kein negativer Stack, keine hängende Hand, kein Kartenleck. | – | Simulation läuft jetzt bei jedem Testlauf mit (`tests/handSimulation.test.ts`, länger mit `SIM_HANDS`). | behoben |

### B. Server, Fairness und Sicherheit

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| B-1 | hoch | Der Browser darf seine Verbindungs-ID selbst wählen (`_pk` in `worker/index.ts:215`). Zwei Verbindungen mit derselben ID überschreiben sich, ein Platz bleibt „verbunden“, obwohl niemand mehr da ist. | ID wird ungeprüft übernommen. | Der Worker vergibt die ID. | offen |
| B-2 | hoch | Das interne Matchmaking-Verzeichnis ist unter `/parties/match-directory/<name>/…` von außen erreichbar. Das umgeht die Bremse gegen Massenanfragen und legt beliebig viele Speicherobjekte an. | `routePartykitRequest` reicht jede Klasse durch. | Nur die Tische (`main`) zulassen. | offen |
| B-3 | mittel | Jede fremde Webseite darf einen Tisch anlegen und einstellen (`Access-Control-Allow-Origin: *`, `pokerRoom.ts:12`). Schon ein Aufruf eines erfundenen Codes legt dauerhaft Speicher an. | Offene Freigabe, Speicher wird beim ersten Aufruf angelegt. | Freigabe nur für die eigene Seite; Speicher erst anlegen, wenn wirklich ein Tisch entsteht. | offen |
| B-4 | mittel | Verbindungen ohne Passwort zählen zur Obergrenze von 40 und laufen nie ab; falsche Passwort-Versuche werden beim Neuverbinden vergessen. | Zähler hängt an der Verbindung. | Zeitgrenze und Zähler pro Raum. | offen |
| B-5 | mittel | Nach einem Neustart des Tisches (z. B. Deploy) sind Passwort, Einstellungen und Einladungsschlüssel weg. | Liegt nur im Arbeitsspeicher. | Im Raumspeicher ablegen. | offen |
| B-6 | mittel | 2.000 begonnene Anmeldungen blockieren die Anmeldung für alle (`accounts.ts:379`). | Gemeinsame Obergrenze ohne Verdrängung. | Abgelaufene und älteste zuerst verdrängen. | offen |
| B-7 | mittel | Wer einen Code der Form `COMP-<STUFE>-MR…` erfindet, bekommt einen Tisch, der als gewertet geschrieben wird. | Wertung hängt am Code, nicht an einer Zusage des Matchmakings. | Nur mit gültiger Zusage. | offen |
| B-8 | niedrig | Fehlertexte des Servers samt Programmpfad gelangen über einen kaputten Kopfwert (`x-partykit-props`) nach außen. | Interner Kopfwert wird von außen angenommen. | Kopfwert am Eingang entfernen. | offen |
| B-9 | mittel | Keine Sicherheits-Header (CSP, `nosniff`, Einbettungsschutz, Referrer). | Nie gesetzt. | `public/_headers` und im Worker. | offen |
| B-10 | mittel | Fehlgeschlagene Anmeldungen und mehrere andere Fehler werden still verschluckt (`worker/index.ts:52,72,111`, `accounts.ts:206,451,468`). | Leere `catch`-Blöcke. | Protokollieren. | offen |
| B-11 | niedrig | Anfragen werden komplett gelesen, bevor ihre Größe geprüft wird (`accounts.ts:252`, `matchDirectory.ts:145`, `pokerRoom.ts:90`). | Reihenfolge. | Erst Größe prüfen. | offen |
| B-12 | niedrig | Alte Sitzungen und Gastkonten werden nie gelöscht. | Kein Aufräumen. | Abgelaufene Sitzungen beim Anmelden löschen; Gastkonten: Frage. | offen |
| B-13 | niedrig | Die öffentliche Tischliste nimmt Codes an, die sie nie vergeben hat (`casualPool.ts:17`). | Fehlende Prüfung. | Prüfen. | offen |
| B-14 | niedrig | Konto verknüpfen prüft bei der Rückkehr nicht, ob noch dasselbe Konto angemeldet ist (`accounts.ts:425`). | Fehlende Prüfung. | Prüfen. | offen |
| B-15 | mittel | Bankroll, Rangpunkte, Coins und Sperren liegen nur im Browser und lassen sich dort ändern (`profileStore.ts`). Das Ledger auf dem Server kennt nur Hände, nicht den Kontostand. | Testphase. | Frage: Kontostand auf den Server, bevor Coins etwas wert sind. | Frage |
| B-16 | – | Ein getrennter Spieler kann in privaten Runden durch Eingabe desselben Namens übernommen werden. | Absichtliche Hilfe für Gerätewechsel. | Frage | Frage |
| B-17 | mittel | Trennt sich der Host, während der Tisch wartet oder pausiert, kann niemand weitermachen, bis er zurückkommt. | `ensureHost` behält einen getrennten Host unbegrenzt. | Nach einer Frist übernimmt der nächste verbundene Spieler. | Frage |
| B-18 | niedrig | In gemischten Räumen verraten zwei Felder (`competitive.escrowRp: 0`, `activeHandsPlayed`), welcher Platz ein Bot ist. | Bots haben kein Competitive-Konto. | Felder nur dem eigenen Platz senden. | offen |
| B-19 | niedrig | Ausgerüstete Hocker-Rahmen sind an öffentlichen und Competitive-Tischen für alle unsichtbar. | `sanitizeStateForPlayer` entfernt `frame` für alle Plätze, damit Bots nicht auffallen. | Bots bekommen einen Standardrahmen, Menschen behalten ihren. | offen |
| B-20 | niedrig | Veraltete Pakete mit bekannten Lücken über `partykit` (nur lokale Entwicklung) und `zod`. | Versionen. | `zod` anheben, `partykit` prüfen. | offen |
| B-21 | – | Kartenlecks auf jedem Weg geprüft (Zustand, letzte Hand, Abrechnung, Rabbit Hunt, Muck, gezeigte Karten, Zuschauer, Wiederverbindung, Bots, Fehlertexte): keines gefunden, gelesen und in 60.000 Händen automatisch geprüft. SQL nur mit Parametern, Anmeldung mit State und PKCE, `/ops` geschützt, keine Geheimnisse in der Git-Historie, jede Hand genau einmal im Ledger. | – | – | bleibt |

### C. Frontend-Technik

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| C-1 | kritisch | Competitive: Wer nach dem Tisch im Browser „Zurück“ drückt, bekommt dieselbe Abrechnung noch einmal gutgeschrieben (`profileStore.ts:173`, `RoomShell.tsx:190`). | Der Server sendet die Abrechnung bei jeder Verbindung erneut, der Browser bucht sie jedes Mal. | Nur buchen, wenn genau diese Sitzung noch offen ist. | offen |
| C-2 | kritisch | Competitive: Öffnet man die Lobby in einem zweiten Tab, wird die laufende Partie beendet und der Buy-in erstattet (`useCompetitiveRecovery.ts:24`). | Jeder Tab hält die offene Sitzung für verwaist. | Nur ein Tab darf aufräumen (Sperre im Browser), Buchung nur einmal. | offen |
| C-3 | kritisch | Eine vorgemerkte Aktion („Check/Fold“) aus der letzten Hand wird in der nächsten Hand ausgeführt und wirft gute Karten weg (`useBetDraft.tsx:194,360`). | Die Vormerkung hängt nicht an der Handnummer. | Vormerkung samt Handnummer speichern. | offen |
| C-4 | hoch | Die Konsole bietet „Raise“ an, obwohl der Server es ablehnt (nach unvollständigem All-in, oder wenn alle Gegner All-in sind). `components/common/game.ts:34`. | Der Server sagt dem Browser nicht, dass die Erhöhung gesperrt ist. | Zusätzliches, freiwilliges Feld im Zustand. | offen |
| C-5 | hoch | Ist der Browserspeicher gesperrt (privates Fenster), bleibt die Seite am Tisch weiß (`useRoomConnection.ts:86`, `RoomShell.tsx:135` u. a.). | Ungeschützte Zugriffe. | Ein gemeinsamer, sicherer Speicherzugriff. | offen |
| C-6 | hoch | Ein Fehler beim Zeichnen ergibt eine leere Seite. | Keine Auffangstelle. | Auffangstelle mit „Neu laden“. | offen |
| C-7 | hoch | Sackgassen bei Verbindungsfehlern: „Verbinde …“ obwohl nichts mehr passiert, kein Weg zurück bei „Der Tisch ist voll“, Passwort und „Tisch wird geladen“ (`RoomShell.tsx:652,768`, `ToastStack.tsx:53`). | Endzustände nicht gestaltet. | Eigene Zustände mit Knopf „Zur Lobby“ und „Erneut versuchen“. | offen |
| C-8 | hoch | Competitive: Browser-„Zurück“ verlässt den Tisch sofort mit Strafe, ohne Nachfrage. | Kein Schutz beim Zurückgehen. | Nachfrage wie beim Knopf „Verlassen“. | offen |
| C-9 | hoch | Competitive: Antwortet der Server 15 s nicht, wird der volle Buy-in erstattet, egal wie viele Chips noch da sind (`useCompetitiveRecovery.ts:10,47`). | Zeitgrenze als Ersatz für eine Antwort. | Sitzung offen lassen und später erneut klären. | offen |
| C-10 | hoch | Der Verlassen-Dialog verspricht Stack plus Einsatz, ausgezahlt wird nur der Stack (`RoomShell.tsx:230`). | Falsche Summe. | Nur den Stack zeigen, Einsatz ausdrücklich als verloren. | offen |
| C-11 | hoch | Töne stauen sich vor dem ersten Tippen und spielen dann alle auf einmal (`soundEngine.ts:436`). | Töne werden geplant, obwohl der Ton noch gesperrt ist. | Vor der Freigabe nichts planen. | offen |
| C-12 | hoch | Setzt sich ein Freund vor dem Ersteller an den Tisch, gehen Einstellungen und Passwort verloren (`CasualDock.tsx:99`). | Einstellungen reisen mit der ersten Verbindung des Erstellers. | Tisch anlegen, bevor der Link gezeigt wird. | offen |
| C-13 | hoch | Eine einzige gescheiterte Matchmaking-Anfrage setzt den Spieler an einen eigenen leeren Tisch (`CompetitiveLobby.tsx:120`, `matchClient.ts:54`). | „Aus“ und „Fehler“ werden gleich behandelt. | Unterscheiden, bei Fehler erneut versuchen und Bescheid sagen. | offen |
| C-14 | mittel | Wiederverbinden dauert unnötig lange (erster Versuch nach 3 s, keine Reaktion auf „wieder online“ oder zurück zum Tab). | Standardwerte. | Sofort versuchen, auf Ereignisse reagieren. | offen |
| C-15 | mittel | Die Zuguhr geht falsch, wenn die Uhr des Geräts falsch geht (`Seat.tsx:72`, `TurnTimerRing.tsx:61`, `useHeroTimerTicks.ts:15`). | Vergleich mit der Gerätezeit. | Abstand zur Serverzeit einrechnen. | offen |
| C-16 | mittel | Taste R gedrückt halten öffnet und erhöht sofort (`ActionConsole.tsx:68`). | Tastenwiederholung nicht ausgeschlossen. | Wiederholungen ignorieren. | offen |
| C-17 | mittel | Betragsfeld: Enter tut nichts, „1.200“ wird als 1,2 gelesen (`ActionConsole.tsx:25,85,250`). | Deutsches Format nicht beachtet. | Deutsches Format lesen, Enter bestätigt. | offen |
| C-18 | mittel | Ein abgelehnter Platz wird später doch besetzt (`useRoomConnection.ts:219,343`). | Der Wunsch bleibt nach der Ablehnung gespeichert. | Nach Ablehnung löschen. | offen |
| C-19 | mittel | „Name vergeben“ lässt sich nicht verlassen (`RoomShell.tsx:468,600,721`). | Der alte Name wird automatisch erneut gesendet. | Dialog mit neuem Namen. | offen |
| C-20 | mittel | Beim Drehen des Handys spielen gezeigte Karten und Würfe erneut (`TableShowCards.tsx:56`, `BoardSlots.tsx:75`, `TomatoThrowOverlay.tsx:245`). | „Schon gespielt“ merkt sich die Komponente, die beim Drehen neu entsteht. | Merkliste außerhalb der Komponente. | offen |
| C-21 | mittel | Bestätigt der Server ein Fold per Wisch nicht, bleiben die Karten verschoben (`MobileHeroCards.tsx:144`, `HoleCards.tsx:117`). | Kein Rückweg. | Zurücklegen, wenn die Aktion nicht ankommt. | offen |
| C-22 | mittel | Bricht die Verbindung beim Competitive-Beitritt ab, wird der Beitritt nicht wiederholt (`RoomShell.tsx:164`). | „Gesendet“ überlebt die Verbindung. | An die Verbindung binden. | offen |
| C-23 | mittel | Vertippter oder abgelaufener Code öffnet stillschweigend einen neuen leeren Tisch (`CasualDock.tsx:141`). | Der Server legt jeden Code an. | Vor dem Beitritt fragen, ob es den Tisch gibt. | offen |
| C-24 | mittel | Erstattung und Kosmetik erscheinen erst nach Neuladen, weil zwei Kopien des Profils existieren. | Zwei getrennte Zustände. | Eine Quelle. | offen |
| C-25 | mittel | Konto: Abmelden meldet Erfolg auch bei Fehler; ist der Server kurz nicht erreichbar, sieht es aus, als gäbe es keine Konten; Namens- und Kosmetik-Änderungen gehen dabei verloren (`accountStore.ts:88,114,130,193`). | Fehler werden als „nein“ gelesen. | Fehlerzustand führen, Änderungen nachreichen. | offen |
| C-26 | mittel | Matchmaking fragt unkontrolliert nach, mehrere Schleifen gleichzeitig möglich (`CompetitiveLobby.tsx:110`). | Kein Abbruch der alten Schleife. | Eine Schleife mit Abbruch. | offen |
| C-27 | niedrig | Beschädigte oder alte gespeicherte Daten werden ungeprüft übernommen (`clientSession.ts:33`, `profileStore.ts:99`). | Fehlende Prüfung. | Prüfen, sonst Standardwert. | offen |
| C-28 | niedrig | Kleinere Punkte: Passwortfeld blitzt auf und verliert seine Eingabe, Sendepuffer ohne Verbindung, Listener-Objekt wird bei jedem Zeichnen neu gebaut, erstes Bild leer bei `useRasterAsset`, fehlgeschlagene Töne bleiben als „kaputt“ gemerkt (`soundEngine.ts:310`). | – | einzeln | offen |
| C-29 | mittel | 19 abgeschaltete Hook-Regeln: `useCompetitiveRecovery.ts:91` liest einen veralteten Wert (Fehler), `TomatoThrowOverlay.tsx:274` und `BoardSlots.tsx:88` hängen mit C-20 zusammen, 16 sind harmlos, aber unnötig. | Abhängigkeiten umgangen statt gelöst. | Alle 19 auflösen. | offen |

### D. Gestaltung

Wird mit den Screenshots ergänzt.

### E. Handy und Tablet

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| E-1 | mittel | Als installierte App ist das Handy auf Hochformat gesperrt, obwohl es ein Querformat gibt (`public/manifest.webmanifest`). | `"orientation": "portrait"`. | Sperre entfernen. | offen |

### F. Animation

| Kennung | Schwere | Befund und Beleg | Ursache | Lösung | Status |
| --- | --- | --- | --- | --- | --- |
| F-1 | mittel | Fold am Desktop ruckelt bei schwacher CPU: 16 Bilder pro Sekunde (4x gedrosselt, `perf.mjs 1366x768`). Alle anderen Szenen liegen bei 39 bis 57. | noch zu klären | – | offen |
| F-2 | mittel | Der Sticker wird während des Flugs kurz durchsichtig (`sticker.mjs`, dunkelster Wert 0,45 bzw. 0,74). | noch zu klären, evtl. Messung unter Last | – | offen |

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
| H-1 | mittel | „Tages-Reload (+1.500)“ stimmt nicht: es füllt *auf* 1.500 auf (`CompetitiveLobby.tsx:308`). | Text ändern: „Auf 1.500 auffüllen“. | offen |
| H-2 | mittel | Saison widerspricht sich: Rangliste „Season 1“ seit August 2026, Shop „Saison 1 · Winter in Kyoto“ Januar bis März (`seasonField.ts:25`, `CosmeticShopView.tsx:594`). Am 1.1.2027 wird es für alle sichtbar. | Eine Saison-Quelle. | Frage |
| H-3 | mittel | „Erspielt mit Ranglisten-Händen“ im Shop: dafür gibt es keinen Code. | Frage | Frage |
| H-4 | niedrig | Der Münzstand in der Lobby ändert sich nie (`LobbyTopBar.tsx:93`). | Frage | Frage |
| H-5 | mittel | Durchgestrichene Set-Preise mit einem Vergleichspreis, den es nie gab (`CosmeticShopView.tsx:374`). | Frage | Frage |
| H-6 | mittel | „Zuletzt gespielt“ zeigt Competitive-Codes, und fremde Tische heißen „Eigener Tisch“ (`recentRooms.ts:37`, `CasualDock.tsx:388`). | Nur Casual-Tische, richtiger Name. | offen |
| H-7 | mittel | Englische Browser-Fehlermeldungen erscheinen direkt in der Oberfläche (`CasualDock.tsx:62`, `RoomShell.tsx:108`, `publicCasual.ts:16`). | Eigene deutsche Sätze. | offen |
| H-8 | niedrig | Uneinheitliche Wörter: Season/Saison, Host/Gastgeber, Rebuy/Nachkaufen, Main Pot/Side Pot/Pot N, „AFK-Kick“, „Stake-Tier“, „Escrow“, „Freie Spots“. | Eine Wortliste, überall gleich. | offen |
| H-9 | niedrig | „Du und Kai gewinnen“: grammatisch richtig wäre „Du und Kai gewinnt“ (`winnerLine.ts:62`; ein Test hält den Fehler fest). | Beide ändern. | offen |
| H-10 | niedrig | Zahlen in Servermeldungen ohne deutsches Format, „10,0 BB“, Bindestrich statt Minus in der Abrechnung (`LedgerDrawer.tsx:46`). | Ein Zahlenformat. | offen |
| H-11 | mittel | Stufe „Meister“ erscheint in der Zusammenfassung als „Diamant“ (`summaryProgression.ts:63`). | Richtige Stufe. | offen |
| H-12 | niedrig | Der Knopf eines Shop-Sets zeigt nach dem Ausrüsten einen alten Text (`CosmeticShopView.tsx:393,580`). | Aus dem aktuellen Stand ableiten. | offen |
| H-13 | mittel | Host-Steuerung: „Aussetzen“ ist auch bei bereits aussetzenden Spielern aktiv; geänderte Blinds geben keine Rückmeldung (`AdminDrawer.tsx:69,146`). | Zustand zeigen. | offen |
| H-14 | mittel | Datenschutzseite passt nicht zu dem, was gespeichert wird (Chips und Zeitstempel je Hand, Rangpunkte im Matchmaking, keine Löschfristen); „Spielwertung“ genannt, die nicht läuft. Impressum fehlt. | rechtlich, nur gemeldet | Frage |
| H-15 | mittel | Simulierte Saison-Rangliste und nicht gekennzeichnete Bots an öffentlichen Tischen. | – | Frage |

### I. Bedienbarkeit für alle

| Kennung | Schwere | Befund und Beleg | Lösung | Status |
| --- | --- | --- | --- | --- |
| I-1 | mittel | Drei Dialoge lassen sich nicht mit Escape schließen und halten den Fokus nicht (`CompetitiveExitModal`, `AtelierTryOn`, `CompetitiveSummaryModal`). | Ein gemeinsames Dialog-Verhalten. | offen |
| I-2 | mittel | Screenreader werden mit Meldungen überschüttet (Zuguhr, Toasts, Betrag) (`TurnBanner.tsx:49`, `ToastStack`, `ActionConsole.tsx:180`). | Nur Wesentliches ansagen. | offen |
| I-3 | niedrig | Kartenbeschriftung nennt Codes wie „TD“ statt „Karo Zehn“ (`PtCard.tsx:84`, `MuckPeek.tsx:125`). | Deutscher Kartenname. | offen |
| I-4 | niedrig | Auswahlgruppen ohne Pfeiltasten, falsche Rollen (`CosmeticShopView.tsx:141`, `AtelierTryOn.tsx:147`); Platz reagiert auf Enter, nicht auf Leertaste. | Berichtigen. | offen |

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
