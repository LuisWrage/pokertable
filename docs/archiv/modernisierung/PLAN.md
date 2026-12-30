# Plan und Stand der Modernisierung

Auftrag: `AUFTRAG.md` (von luis, gilt vor allem anderen). Bestand: `BESTAND.md`. Branch: `ui-modernisierung`. Er enthält PR 107 (iPhone-App) bis Commit 3342f69; PR 107 ist noch nicht gemergt.
Wer hier weitermacht: diese Datei lesen, dann bei der ersten Phase ohne Haken anfangen. Drei Halte: Entwurf wählen, iPhone-Pilot, vor dem Web. Kein Merge, Deploy oder TestFlight ohne Ja von luis.

## Stand
- [x] Phase 0, Ausgangslage (2026-12-29): alles grün, Safe Areas in der Galerie, Vorher-Bilder, Tempo gemessen.
- [x] Phase 1, Bestandsaufnahme (2026-12-29).
- [x] Phase 2: drei Entwürfe in `preview/modernisierung/`. **Halt 1**: luis hat am 2026-12-29 **B, „Klare Ebenen“**, gewählt.
- [x] Phase 3, Fundament wertgleich (2026-12-29): Abstände, Schrift, Schatten und Zeiten lesen Tokens, der Token-Test hält das fest. 237 Bilder verglichen, übrig sind nur Uhr, Atmen, Tagesrangliste und Bilder mitten in einer Bewegung.
- [x] Phase 4, Pilot (2026-12-30, Umfang in `PILOT.md`): Casual-Lobby mit „Tisch erstellen“, eigener Zug hochkant, Übergang Lobby zum Tisch. **Halt 2**: „Bilder reichen, weiterbauen“.
- [x] Phase 5, iPhone ausrollen (2026-12-30).
- [x] Phase 6, Abnahme iPhone (2026-12-30). **Halt 3**: luis: „sieht soweit gut aus, kann man so übernehmen“, mit zwei Wünschen („Heute“ nicht unnötig leer, die vier Stufen in Competitive einheitlich), beide gebaut in 063cf54. Dann „Mach weiter mit dem Web.“
- [x] Phase 7, Web abstimmen (2026-12-30). Rezept: `WEB.md`.
- [x] Phase 8, Festhalten (2026-12-30): Lock, Agentendateien, Hook und `CLAUDE.md` nennen den neuen Maßstab, die Papiere liegen im Archiv.

## Entscheidungen
- Basis ist PR 107, weil dort derselbe Bereich schon verfeinert wurde.
- Drei Haltungen: A frischt auf, B ordnet mit klaren Ebenen, C ist die mutige: helles Washi-Papier als Bedienfläche.
- Übergangswerte: wertgleich umstellen heißt, Ausreißer bekommen erst ein Token mit ihrem Wert, der gewählte Entwurf löst sie auf.
- Token-Namen sind Stufen, keine Pixelzahlen, damit ein neuer Wert den Namen nicht falsch macht.
- Kein React Compiler.
- Zu Entwurf B: dort rückt der Tisch beim offenen Raise-Feld 8px nach oben. Die Tischgeometrie ist gesperrt, im Pilot muss das Feld also ohne diesen Versatz passen.

- Phase 3 lief als Umstellung per Skript statt durch drei Agenten: bei rund 1.000 Stellen ist gleich nur beweisbar, wenn jede Angabe aufgelöst und einzeln verglichen wird.
- `--space-odd-*` sind Übergangswerte zwischen den Stufen. Der Pilot und das Ausrollen lösen sie auf, danach verschwinden sie.
- Achtung bei Token-Namen: `portraitTable.css` setzt die Schriftstufen am Tisch neu (mal `--type`). Wer eine Stufe umbenennt, muss dort mit. Der Test prüft es.
- Zeiten für framer-motion stehen in `src/config/motion.ts` und müssen zu `design-tokens.css` passen (Test).

- Vibration: höchstens ein Impuls je Ereignis, so will es der Auftrag. Der Wunsch vom selben Tag nach doppelten Impulsen ist damit abgelöst, luis erfährt es am Halt 2.
- Das Randlicht liegt unter dem Fuß des Bildschirms (`--layer-glow`), damit Tablett und Knöpfe eine ruhige Farbe haben.

- 2026-12-30, 01:07, luis zum Pilot: „bisschen in eine Art Liquid Glass Design anpassen“. 01:18 zum ersten Glas: „Ja, aber zarter“. 01:28 zu den neuen Bildern: „Ja, passt“. Eingebaut in Tokens (`--glass*`, `--shadow-rim`, `--shadow-glass*`, `--radius-float`, `--radius-round`) und in die Dateien der Dinge, der Lock hat den Absatz „Glass“. Der Name im Satz „… ist am Zug“ steht auf schmalen iPhones kleiner, damit er zwischen die Kapseln passt; unter 360px steht nur der Name.
- Glas mit Weichzeichner nur, wo etwas schwebt (Tablett, Schiene der Lobby, Kapseln, Vorwahl). Die drei Antworten sind volle Farbe mit einem Hauch Licht, das spart Rechenzeit. Safari kann das Bild hinter dem Glas nicht verbiegen. Offen: Tempo auf dem echten iPhone.

## Phase 5, Stand 2026-12-30
- 01:55 luis: „Bilder reichen, weiterbauen“. Auf dem echten iPhone ist das Glas noch nicht gelaufen, das Tempo dort ist offen.
- Gebaut nach `AUSROLLEN.md`: erst alles hochkant, dann das quer gehaltene Telefon, dazu das kleinere Startpaket (440 statt 461 KB) und weniger Neurechnen am Tisch je Nachricht.
- Durchgesehen: alle Szenen in 320x568, 375x667, 393x852, 440x956, 667x375, 852x393, dazu 1366x768 auf Bruch.
- `table-floppy` meldet Kontrast: Floppy dunkelt den Tisch mit Absicht ab. Alles andere ist lesbar.
- Übrig aus dem Pilot: „Heute“ verspricht Gästen „+2 RP“, RP gibt es nur mit Konto. Am Desktop ragt der untere Hocker in den Satz unter „Eigener Tisch“ (Phase 7).

## Phase 6, Stand 2026-12-30
- Sicherheit: die Content-Security-Policy der App ist heil, `party/`, `worker/`, `migrations/` und die Engine sind unberührt. Drei Kleinigkeiten behoben (Fehlerfang je Ansicht der Lobby, hängender Schritt bei Freunden, „Zurückziehen“ ohne Anfrage).
- Bilder: zwei Runden mit frischem Blick, zuletzt keine Stelle mehr im alten Look. Alle Funde sind behoben, nur zwei Geschmacksfragen bleiben, wie sie sind (Raster der Vorwahl im Querformat, gedämpftes Grün in Listen).
- Referenz für Phase 7: alle Szenen in 320x568, 375x667, 393x852, 440x956, 667x375, 852x393 unter `.claude/qa-screenshots/phase6/` (nur lokal, sonst aus dem Commit dieser Zeile neu bauen).
- Am simulierten iPhone war in 3 von 6 Läufen das erste Bild nach dem Start kurz dunkel, das gab es dort auch vor der Modernisierung. Die Seite hebt das Logo jetzt erst nach einem gemalten Bild ab. Ob das auf dem echten iPhone je zu sehen ist, ist offen.
- `scripts/qa/fields.mjs` wird auf langsamen Rechnern bei GitHub manchmal rot (feste Wartezeit, „password“). Die Korrektur liegt auf Wunsch von luis zurück; hier grün, nach einem Fehlschlag nur diesen Lauf wiederholen.

## Phase 7 und 8, Stand 2026-12-30
- Tablet und Computer tragen dasselbe Glas: ein Tablett am Fuß der Lobby, Kapseln in den Ecken, Fenster und Schubladen als Scheiben, Leseseiten frei vor dem Raum. Was selten zu sehen ist (Pizzapause, All-In, Zuschauen, Turnier vorbei), steht als ein Satz in der Zeile dafür (`.hud-line`).
- Zwei Runden mit frischem Blick. Behoben sind alle Funde an der Ursache; bewusst geblieben: „Zuschauen“ und „Einladen“ unter „Heute“ als Wörter, „10/20“ auf Tisch und Tablett, „Einladen“ auch bei Freunden, die offline sind.
- Gleich breite Ziffern gibt es nur in Uhren und Spalten (`scripts/build-figure-font.py`). In freien Zahlen ließen sie hinter der 1 eine Lücke.
- Auch am iPhone gefasst, weil es dieselben Teile sind: Kopfzeile der Lobby verteilt ihre Luft gleichmäßig, das Spielerfenster im Querformat hält Abstand zu Kapsel und Pot, Ziffern wie die Wörter.
- Tempo, dieselbe Messung wie in Phase 0 (375x667 und 393x852, sechs und zwei Spieler, 1x, 4x und 6x gedrosselt): kein Wert schlechter, unter Drosselung 0 bis 19 Bilder je Sekunde mehr. Startpaket 443 statt 461 KB (146 statt 150 gepackt), CSS 336 statt 275 KB (57 statt 49 gepackt).
- Prüfungen im Browser: 104 Läufe (WebKit fehlt auf diesem Rechner), fünf davon erst im zweiten Anlauf (zwei Prüfungen maßen den alten Stand, zwei hingen an der vollen Last, eine fand einen echten Fehler in der Kopfzeile bei 667x375).
- Galerie zum Schluss: 78 Szenen in 16 Größen, 1.248 Bilder, `read` überall ohne Fund. Beim Durchsehen fielen drei Stellen auf, alle behoben und nachgemessen: Floppy stand auf großen Bildschirmen auf „Hand teilen“ (`share-hand.mjs` prüft das jetzt), der eigene Name war bei 440x956 ohne Freunde-Zeichen gekürzt, ein Satz unter „Heute“ bei 956x440.
- Offen: Tempo, Vibration und der dunkle Augenblick beim Start auf dem echten iPhone. Der Satz „All-In. Karten werden aufgedeckt.“ steht auch, solange ein Gegner noch überlegt; das war schon vorher so.

## Pilot auf dem iPhone von luis
- Ganz getrennt von der echten Seite: auf dem MacBook `npm run dev`, statt des Vite darin `npx vite --host`; das iPhone öffnet im selben WLAN in Safari `http://<Adresse des Mac>:5173`. Probiert mit Chromium über eine Heimnetz-Adresse, nicht auf dem echten iPhone. Safari kann nicht vibrieren, und ohne https geht „Link kopieren“ nur auf dem alten Weg.
- Als App mit Vibration: neue Fassung über die Test-App legen (`ios-mac-install.md` im Projekt-Memory). Ohne Deploy und TestFlight, aber die App spielt am echten Server, wie die jetzige Test-App. Eine App gegen den Mac als Server geht nicht: `APP_SERVER` verlangt https.

## Werkzeuge
- Vergleich zweier Bilderläufe: `node scripts/qa/pixel-diff.mjs <vorher> <nachher> [Prozent]`.
- Bilder: `node scripts/qa/serve.mjs` (Build ohne Server), dann `QA_BASE=http://localhost:4173 QA_LANES=5 node scripts/qa/gallery.mjs <Größen> <Szenen> <Ordner> read`.
- iPhone-Größen haben in der Galerie von selbst Notch und Home-Balken; für andere Prüfungen `QA_SAFE=iphone`.
- Test auf dem iPhone von luis: Projekt-Memory `ios-mac-install.md`.
