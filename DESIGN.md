# DESIGN.md: So sieht die App aus und so fühlt sie sich an

Diese Datei ist die einzige Wahrheit über die Oberfläche. Wer etwas am Aussehen ändert, ändert zuerst hier den Satz und
dann den Code. Steht im Code etwas anderes, ist einer von beiden falsch. Was der Server darf, steht in
`.claude/rules/poker-engine-invariants.md`, wo etwas auf dem Tisch liegen darf und wie Tisch, Lobby und Floppy sich
verhalten, in `.claude/rules/table-behaviour.md`.

## 1. Die Idee

**Chip in der Hand.** Alles, was man drücken kann, hat Dicke wie ein echter Pokerchip und lässt sich hineindrücken; alles,
was man nur liest, liegt flach. Man sieht dadurch ohne Erklärung, was ein Knopf ist, und der Abend wirkt wie ein gutes
Brettspiel mit Freunden statt wie ein Kontrollraum.

**Drei Eigenschaften:** griffig, klar, warm.

**Das Erkennungszeichen: der Chip-Rand mit sechs Einlagen.** Er heißt immer „hier läuft gerade etwas“ und kommt nur an vier
Stellen vor: beim Laden (der Rand rollt), beim Gewinn (der Rand wächst um den Sitz), an Floppy und an echten Chips. An
Knöpfen, Schaltern, Avataren und Balken hat er nichts zu suchen, sonst sagt er nichts mehr.

**Warum diese Richtung?** Drei Richtungen wurden gezeichnet und unabhängig bewertet: A „Chip in der Hand“ (55 von 80), B
„Sticker“ (52), C „Schnitt“ (52). A löst „zu steif“ auf jedem Screen und bleibt abends angenehm für die Augen. B machte
Call rot und die App taghell, C ließ den Tisch nachtblau und verformte ihn beim Erhöhen. Aus B kommen die Uhr als ein
dicker Bogen und die Challenges ohne Kästen, aus C die Balken mit echter Felderzahl und der Pot als größte Zahl.

**Was die App bewusst nicht ist**
- Kein Casino: kein Gold, kein Glanz, kein Neon, kein Samt, keine Automaten-Geräusche fürs Auge.
- Kein Kinderspielzeug: keine Kugelformen, kein Dauer-Wackeln, keine Konfetti-Kanone bei Kleinigkeiten.
- Kein Glas: kein `backdrop-filter`, keine Leuchtkanten, keine Verläufe auf Knöpfen und Text.
- Keine Kästen in Kästen. Ein Kasten braucht einen Grund, Abstand braucht keinen.
- Kein Druck: kein künstlicher Zeitdruck, keine erfundenen Spielerzahlen, Verlassen steht immer da, wo man es sucht.

## 2. Die drei Materialien

| Material | Bedeutung | Wo |
|---|---|---|
| **Boden** (Petrol) | der Raum. Hier wird gelesen und gewählt | alle Ansichten, Menüs und Schubladen, die Rangliste am Tisch |
| **Elfenbein** | ein Ding auf dem Tisch oder etwas, das dir gereicht wird | Karten, Sitze, der gewählte Stein, Dialoge, kleine Fenster, Meldungen, Eingabefelder, Floppys Zettel |
| **Gelb** | „jetzt“: die eine Hauptaktion, die Uhr dessen, der dran ist | genau ein gelber Knopf je Ansicht |

Zwei Regeln folgen daraus:
- **Elfenbein bleibt klein.** Eine Fläche, die mehr als den halben Bildschirm füllt, ist nie Elfenbein. Es ist ein Spiel für
  den Abend.
- **Elfenbein ist kein Knopf.** Auf dem Boden heißt Elfenbein „gewählt“ oder „ein Ding“. Knöpfe dort sind Petrol mit Kante,
  der eine wichtige ist gelb.

## 3. Farben

Alle stehen in `src/styles/design-tokens.css`. In anderen Dateien steht nie ein Farbwert (Ausnahmen in Abschnitt 14).

| Name | Wert | Aufgabe |
|---|---|---|
| `--ground` | `#1D5752` | Boden. Das Lampenlicht hebt ihn in der Mitte höchstens bis `#245F5A` |
| `--ground-deep` | `#184A46` | leiser Knopf, Schublade, ruhige Fläche |
| `--ground-recess` | `#133D3A` | Rinne (Auswahl, Regler, Schalter) |
| `--ground-edge` | `#0E302E` | Kante unter Petrol-Knöpfen, Oberkante der Rinne, Spur der Uhr |
| `--ground-raised` | `#2C7069` | Nebenknopf (hover `#30756D`) |
| `--ivory` | `#F6EEDC` | Elfenbein und Haupttext auf dem Boden |
| `--ivory-sand` | `#E8DCC1` | Knopf und Rinne auf Elfenbein |
| `--ivory-edge` | `#BFAF8A` | Kante unter Elfenbein |
| `--mist` | `#D2DED4` | zweiter Text auf dem Boden |
| `--mist-dim` | `#A9C2B9` | abgeschaltet, nur auf `--ground-deep` und `--ground-recess` |
| `--ink` | `#1C2348` | Text auf Elfenbein und Gelb |
| `--ink-soft` | `#4C5377` | zweiter Text auf Elfenbein; `--ink-off` `#5A5F82` abgeschaltet |
| `--ink-face` | `#29326A` | Fläche des All-In-Sitzes |
| `--now` | `#FFD43B` | Hauptaktion und Uhr (hover `#FFDE66`, Kante `#D8A51C`) |
| `--good` / `--good-on-ivory` | `#86E3AB` / `#196E44` | Gewinn, geschafft, Freund ist da |
| `--bad` / `--bad-on-ivory` / `--bad-face` | `#FFBDAD` / `#AE2F1B` / `#C03924` | Verlust, Gefahr, Fehler; Fläche nur für endgültige Schritte |
| `--bad-light` | `#FF7859` | dasselbe Rot ohne Worte darauf, allein auf Petrol: die Zeitleiste in den letzten Sekunden |
| `--warn` / `--warn-on-ivory` | `#FFCF9A` / `#8A4B00` | Warnung: Verbindung wackelt, Zeit wird knapp |
| `--info` / `--info-on-ivory` | `#9AD4F5` / `#1D5F8C` | Hinweis ohne Dringlichkeit |
| `--cloth` | `#304C93` | Tuch des Haustischs. Heritage Grün `#2A7046`, Heritage Bordeaux `#8E2F3E` |

- Kein reines Schwarz und kein reines Weiß. Dunkel ist Petrol oder Tinte, hell ist Elfenbein.
- Jede Bedeutung steht auch als Wort, Zeichen oder Vorzeichen da: „+340“, „−170“, ein Haken, „Fold“, „All-In“.
- Text hat mindestens 4,5:1 Kontrast (große Schrift ab 20px fett 3:1). Die Paare oben sind gerechnet und halten das ein. Was ohne Worte etwas
  sagt (Rand eines Feldes, Zeitleiste, Fokus), hat 3:1; auf Elfenbein bekommt das Feld dafür eine eigene Linie (`--field-line` `#8F7D52`).
- **Zwei Umgebungen, dieselben Namen.** Bausteine lesen nicht `--ivory` oder `--ink`, sondern Rollen: `--text`,
  `--text-soft`, `--text-off`, `--line`, `--fill`, `--fill-edge`, `--recess`, `--recess-edge`, `--mark-good`, `--mark-bad`,
  `--mark-warn`, `--mark-info`. Auf dem Boden gelten die hellen Werte, in einer Schublade (`.on-deep`) dieselben eine Stufe heller gesetzt, innerhalb von `.on-ivory` die dunklen. So gibt es jeden
  Baustein nur einmal.

## 4. Schrift

- **Hepta Slab** (Stärke 720, `--font-display`): Überschriften, die drei Aktionen, große Beträge, Sekunden, Kartenziffern, Brüche. Sie kommt
  vom Holzdruck alter Spielkarten: kräftig, freundlich, mit Tabellenziffern. Auch der große gelbe Hauptknopf (`main`, `l`) spricht in Hepta, auf jeder Ansicht.
- **Instrument Sans** (500 Text, 600 betont, 700 Knöpfe und Namen, `--font-ui`): alles andere. Im Sitz läuft sie schmal (84 %), damit Namen
  ganz dastehen.
- Beide liegen im Projekt (`@fontsource-variable`), nichts wird von Google geladen.
- **Stufen:** 11 (nur im Sitz, an Einheiten und Ecken-Marken) · 13 · 15 (normal) · 17 · 20 · 24 · 30 · 40. Zwischenwerte gibt es nicht.
- Zeilenhöhe: 1 für Zahlen und Knöpfe, 1,15 für Überschriften, 1,4 für Text.
- Zahlen, die sich ändern oder untereinanderstehen, haben Tabellenziffern (`.num`).
- Eine Überschrift je Ansicht in 24 (Handy) oder 30. Gruppen darunter in 17 oder 20. Links ausgerichtet; zentriert ist nur, was am Tisch
  steht, und die Dialogfrage am Handy nie.

## 5. Abstände und Maße

- **Raster 4:** 4 · 8 · 12 · 16 · 20 · 24 · 32 · 48 (`--space-1` bis `--space-12`, die Zahl mal 4). Dazu 2 für das Optische innerhalb
  eines Bausteins (`--space-half`).
- Rand der Ansicht: 16 am Handy, 24 am Tablet, 32 am Desktop (`--page-x`). **Eine** linke Kante je Ansicht.
- Zwischen Zeilen derselben Gruppe 8 bis 12, zwischen Gruppen 24 bis 32. Abstand trennt, eine Linie nur in echten Tabellen.
- **Ziele:** mindestens 44 × 44 für den Finger, 36 hoch für die Maus mit einer Trefferfläche von 44, wo Platz ist (`--tap`).
- Knöpfe: 36 klein (nur Maus und in Zeilen am Desktop) · 44 normal · 52 groß (`--key-s`, `--key-m`, `--key-l`), dazu die Dicke.
- Alle Ansichten außer dem Tisch stehen in derselben Spalte: 1120 breit, mittig, mit derselben linken Kante. Beim Wechseln springt nichts seitlich.
- Lesebreite höchstens 640, Listen höchstens 720, zwei Spalten ab 1024.

## 6. Radien, Dicken, Ebenen

| Radius | Bedeutung |
|---|---|
| 6 `--radius-tag` | Marke, kleines Schild |
| 10 `--radius-stone` | Stein in der Rinne |
| 14 `--radius-key` | Knopf, Rinne, Eingabefeld |
| 20 `--radius-sheet` | Fenster, Dialog, Schublade |
| rund | Chips, Sitze, Avatare, der Griff von Regler und Schalter. Sonst nichts |

**Dicke statt Schatten.** Drückbares hat unten eine harte Kante (`--thick-quiet` 3 · `--thick-side` 4 · `--thick-main` 6). Beim Drücken sinkt der Deckel um
genau diese Dicke. Vertieftes (Rinne, Feld) hat innen oben eine 3px-Kante. Flach heißt: nur zum Lesen.

**Weiche Schatten gibt es genau zwei:** `--shadow-table` unter Tisch und Sitzen (Gegenstände im Raum) und `--shadow-over` unter Fenstern, die über
allem liegen. Knöpfe, Zeilen und Karten in der Oberfläche haben keinen.

Ebenen: Boden · Tisch · Bedienung · Fenster · Dialog (Boden wird mit `--scrim` abgedunkelt) · Meldung. Zahlen stehen als `--layer-*` in den Tokens.

## 7. Zeichen

Ein Set: Lucide-Formen auf 24er-Feld, Strich **2,25**, runde Enden, in `src/components/ui/Icon.tsx`. Größen 16 (in Zeilen und Marken), 20 (in Knöpfen),
24 (allein). Farbe immer die des Textes. Ein Zeichen allein bekommt einen Namen (`aria-label`) und am Desktop ein kleines dunkles Hinweisschild beim
Darüberfahren. Kein Emoji als Zeichen. Das Logo ist der geteilte Pik mit dem roten
Quadrat (luis, 26.12.), in Elfenbein direkt auf dem Boden, ohne Kreis. Eigene Bilder bleiben, was sie sind: Sticker, Floppy, Liga-Embleme, Marken von Google und Discord.

## 8. Bewegung

Bewegung erklärt: woher etwas kommt, wohin es geht, was sich geändert hat. Bewegt werden nur Transform und Deckkraft.

| Name | Dauer | Kurve | Wofür |
|---|---|---|---|
| `--dur-press` | 60ms | linear | Deckel sinkt, sofort beim Berühren |
| `--dur-release` | 160ms | `--ease-spring` `(.3,1.5,.5,1)` | Deckel kommt hoch, federt genau einmal |
| `--dur-snap` | 180ms | `--ease-out` `(.2,.9,.3,1)` | Stein rutscht in der Rinne, Schalter, Farbwechsel |
| `--dur-enter` | 220ms | `--ease-out` | Fenster, Meldung, Uhr am nächsten Sitz |
| `--dur-leave` | 140ms | `--ease-in` `(.5,0,.8,.4)` | etwas geht; immer kürzer als das Kommen |
| `--dur-move` | 320ms | `--ease-glide` `(.4,0,.2,1)` | Ansicht wechselt, Schublade, Tisch macht Platz |

- Federn dürfen nur Knöpfe, Schalter und der Gewinn. Sonst nichts.
- Was sich auf Dauer bewegt, hat eine Aufgabe: die laufende Uhr und der rollende Rand beim Laden (1,2s je Umdrehung).
- Karten und Chips am Tisch haben eigene Zeiten in `src/config/cardMotion.ts` und den Chip-Dateien. Sie sind eingespielt und bleiben: kurz, eine
  Bewegung, nie im Weg des nächsten Zugs.
- „Weniger Bewegung“ im Gerät: Flüge, Gleiten und Federn werden zu einer Blende von 120ms, der rollende Rand zu einem ruhigen Zeichen.

## 9. Bausteine

Für jede Aufgabe genau einer, in `src/components/ui/` mit Aussehen in `src/styles/ui.css`. Alle Zustände auf einer Seite: `npm run dev`, dann `/preview/bausteine.html`.
Ältere Klassennamen an denselben Elementen (`lc-cta`, `kd-btn`, `m-btn` …) sind Haltegriffe für Code und Prüfungen und tragen kein eigenes Aussehen mehr.

**Knopf** (`Button`): Körper mit Kante, Deckel darauf.
- `main` gelb, Tinte, Dicke 6. Genau einer je Ansicht. Beim Dialog zählt der Dialog als Ansicht.
- `side` Petrol hell, Elfenbein-Schrift, Dicke 4. Alles, was sonst wichtig ist.
- `quiet` Petrol dunkel, Dicke 3. Was selten oder harmlos ist: Zurück, Schließen, Fold.
- `friend` ruhige Fläche, mintgrünes Zeichen und Wort (luis, 24.12.: Grün ist die Farbe der Freunde). Kein grüner Block in jeder Zeile.
- `danger` rot, nur für den letzten Schritt von etwas Endgültigem (Konto löschen, Spieler entfernen).
- `text` ohne Fläche, für Wege aus einem Satz heraus: immer fein unterstrichen (1px, die Farbe der Schrift mit wenig Deckung), beim Darüberfahren und Drücken kräftig, damit man
  ihn auch am Handy als Knopf erkennt. Mit Zeichen davor ohne Strich, das Zeichen genügt. Verweise im Text (`.ui-link`) sehen genauso aus.
- Zustände: normal · darüber (Deckel 1 heller) · gedrückt (Deckel unten) · Fokus (3px Ring in `--focus`, 3px Abstand) · aus (keine Kante, flach, Text `--text-off`; warum es
  aus ist, steht daneben) · lädt (rollender Rand vor dem Wort, Breite bleibt) · Fehler (Knopf bleibt, der Satz steht darunter).

**Werkzeug** (`IconButton`): Zeichen ohne Fläche, 44 groß; Fläche `--ground-deep` erst beim Darüberfahren und Drücken. Für Ecken am Tisch, Schließen, Smiley.

**Rinne mit Stein** (`Choice`, `Nav`): eine Reihe zur Wahl. Rinne vertieft, das Gewählte ist ein Elfenbein-Stein mit Dicke 3, der hinüberrutscht. Gesperrtes ist
durchgestrichen und sagt, warum. Die Hauptnavigation ist dieselbe Rinne. Mehrere Rinnen untereinander stehen auf einer gemeinsamen linken und rechten Kante.

**Schalter** (`KyotoSwitch`): Rinne mit rundem Elfenbein-Griff, an = mintgrün mit Haken. Die ganze Zeile ist Ziel.

**Eingabefeld** (`Field`): Elfenbein, vertieft, 44 hoch, Schrift 17 (am Finger nie unter 16). Beschriftung darüber, bleibt immer stehen. Fehler: Rand
`--bad-face`, Zeichen, darunter ein Satz, der sagt, was zu tun ist.

**Fenster** (`Window`): Elfenbein, Radius 20, `--shadow-over`, Titel links in Hepta 20, Schließen rechts oben. **Dialog** = Fenster mit abgedunkeltem Boden, eine Frage, ein Satz,
Knöpfe gleich groß; gelb ist die sichere Wahl („Hier bleiben“), der andere `quiet`. Am Handy unten, am Desktop in der Mitte.
**Reihenfolge überall:** Nebeneinander steht Gelb rechts, unter dem Daumen; gestapelt steht es oben.

**Schublade** (`Drawer`): Petrol `--ground-deep`, Radius 20 an der offenen Seite, Gruppen durch Abstand und Überschrift getrennt, keine Kästen. Wo noch etwas
kommt, läuft der Inhalt weich aus; am Anfang und am Ende steht er ganz da. Läuft dahinter der eigene Zug, steht zwischen Titel und Inhalt „Du bist am Zug“ mit den Sekunden
über der Zeitleiste; es liegt in der Luft, die dort ist, und verschiebt nichts.

**Meldung** (`Toast`): Elfenbein-Streifen mit Zeichen links, höchstens ein Satz, 5 Sekunden, ein fester Platz oben unter der Statuszeile. Sie liegt nie auf Karten, Board, Tasten
oder einem Sitz: am Tisch steht sie neben dem obersten, hochkant tritt der Tisch darunter zurück.

**Fortschritt** (`Progress`): bis zehn Schritte echte Felder in echter Zahl (2 von 5 = fünf Felder, zwei hell), darüber ein glatter Balken. Dahinter immer die Zahlen.

**Laden** (`Loader`, `Skeleton`): der rollende Chip-Rand mit einem Satz, was gerade kommt. Wo Inhalt erscheint, stehen sofort Platzhalter in seiner Form (`Skeleton`), damit nichts springt.

**Leer und Fehler** (`EmptyState`): ein Zeichen aus der Tischwelt, ein Satz, was hier stehen wird oder was schiefging, ein Knopf mit dem nächsten Schritt.

**Person** (`Avatar`): runder Elfenbein-Chip mit Anfangsbuchstabe in Hepta und, wo bekannt, dem Liga-Rand. Kein Bild, das es nicht gibt. Grüner Punkt mit Wort = ist da.

**Betrag** (`Qty`, `AmountText`): Zahl und kleine Einheit, Tabellenziffern. Gewinn mit „+“ in Grün, Verlust mit „−“ in Rot. Große Beträge in Hepta.

**Spielkarte** (`CardFace`): helles Papier, Ziffer groß in Hepta, Rot und Tinte oder vier Farben. Harte Kante unten statt Schatten.

**Uhr** (`TurnTimerRing`): siehe Tisch.

**Datum und Uhrzeit** (`DateField`): sieht aus wie ein Feld und sagt „Mo, 28. Dez., 20:00“. Beim Antippen öffnet sich die Auswahl des Geräts.

**Marke** (`Tag`): Radius 6, 13px, flach. „Host“, „Du“, „Abwesend“.

**Vorwahl** (`Toggle`): flacher Schalter mit Kästchen, nur für „Check oder Fold“ und „Auto-Check“ vor dem eigenen Zug.

**Zeitleiste** (`TimeBar`): schmaler Balken über Tasten mit Frist, gelb, in den letzten 5 Sekunden rot.

## 10. Der Tisch

**Rangfolge.** Zuerst, was für die Entscheidung zählt, dann der Rest:
1. eigene Karten · 2. wer dran ist und wie lange · 3. Preis des Calls · 4. Pot · 5. Board · 6. Einsätze · 7. Stapel und Namen · 8. alles in den Ecken.

**Tisch.** Ein Bild: leuchtend blaues Tuch, heller Ahorn-Rand, weicher Schatten auf dem Boden. Die zwei Heritage-Tische sind dieselbe Form in Grün mit schwarzem Holz und
in Bordeaux mit hellem Holz. Der Boden ist ein ruhiges Petrol mit einer weichen Lampe über dem Tisch, ohne Muster.

**Sitz.** Eine Elfenbein-Scheibe im Rand der Liga (oder Ahorn). Der Rand ist verdient und bleibt immer ganz sichtbar. Name 700 schmal, Stapel 600, beide im festen Verhältnis
zum Kreis (luis, 24.12.), nie unter 11px, am Handy hochkant nie unter 12. Wird der Kreis dafür zu klein, fällt eine Zeile weg: zuerst Host und Titel, dann der Name der
Hand, dann der Stapel (nach Fold vor dem Wort). Der Name geht zuletzt und endet mit Auslassung; die Schrift wird nicht kleiner.
- *Wartet:* ruhig, sonst nichts.
- *Am Zug:* die Uhr wächst außen um den Rand: eine dunkle Spur, darauf **ein** dicker gelber Bogen, der gleichmäßig kürzer wird. Dazu die Sekunden in Hepta: beim
  Gegner auf einer kleinen gelben Marke oben auf der Spur, am eigenen Platz groß im Kreis an der Stelle des Namens. Name und Stapel springen dabei nicht. In den letzten 5
  Sekunden wird die ganze Bahn rot, der Rest der Zeit steht darauf in Elfenbein, die Zahl ist rot. Kein Pulsieren, kein Leuchten.
- *Fold:* derselbe Sitz, stumpf und dunkler, mit dem Wort. Er bleibt ein Gegenstand. Sein Stapel wird leiser.
- *All-In:* die Scheibe ist umgedreht: Tinte, „All-In“ in Hepta.
- *Abwesend:* blass, mit dem Wort „Abwesend“, wo es eng ist „Weg“.
- *Gewinnt:* der Chip-Rand mit sechs Einlagen wächst einmal um den Sitz, „+340“ in Grün steht daneben, ganz auf dem Tuch oder ganz auf dem
  Boden, nie auf dem Holz, und bleibt, bis die nächste Hand kommt.
- *Frei:* ein leerer Hocker: derselbe Ahorn-Rand, innen eine Vertiefung in Petrol. Kann man sich dort hinsetzen, steht ein Plus darin und das Wort „Platz nehmen“
  dabei; kann man es nicht (Lobby, Einladung, Gruppe), bleibt er ohne Zeichen. Nie ein dunkles Loch im Holz.

**Pot.** Die größte Zahl auf dem Tuch, in Hepta, mit dem Wort „Pot“ klein davor. Leere Board-Plätze sind nur ein Hauch im Tuch.

**Die Aktionsleiste.** Fold · Check oder Call · Raise, immer in dieser Reihenfolge, immer gleich groß, immer am selben Fleck.
- Am eigenen Zug ist **Check/Call gelb**. Fold ist `quiet`, Raise ist `side`.
- Sobald man einen Betrag wählt, wandert das Gelb auf **Raise**, das jetzt bestätigt; Call wird `side`. Am Handy hochkant heißt das: Einsatzwahl geöffnet. Wo sie immer offen
  steht (Desktop, quer), heißt es: Schnellwahl, Regler, Minus, Plus oder Feld wurde angefasst. Mit dem nächsten Zug beginnt es wieder bei Call. Die Plätze bleiben.
- Der Betrag im Knopf ist größer als das Wort: „Call“ 15, „50“ 24. Auf dem quer gehaltenen Handy stehen Wort und Betrag im Knopf nebeneinander.
- Über der Leiste läuft am eigenen Zug eine schmale Zeitleiste mit, damit man die Zeit dort sieht, wo der Daumen ist. Dieselbe Leiste steht über jeder anderen Frage mit
  Frist (drei Karten, zweimal austeilen).
- Kann Check nichts kosten, ist Fold stiller, aber da.
- Vor dem Zug stehen die zwei Vorwahlen als flache Schalter ohne Dicke in denselben Spalten: „Check oder Fold“ auf dem Platz von Fold, „Auto-Check“ auf dem von Check. Man
  sieht, dass sie nichts sofort auslösen, und wer beim Zugwechsel klickt, trifft nie das Gegenteil.
- Ohne Verbindung sind die Tasten flach und eine Zeile sagt, was mit dem Zug passiert.

**Einsatzwahl.** Schnellwahl, Regler mit Minus und Plus, Feld zum Eintippen. Nur auf dem quer gehaltenen Handy fehlt der Regler: Dort reicht die Höhe für ihn nicht.
- Die Schnellwahl zeigt den Betrag groß und darüber, was er bedeutet (luis, 23.12.): „½ Pot“, „¾ Pot“, „Pot“, „All-In“, auf jeder Straße dieselben vier. Die Beträge sind auf
  ganze Small Blinds gerundet. Liegt einer unter dem kleinsten erlaubten Raise, steht dort „Minimum“. Nie zweimal derselbe Betrag, nie krumme Prozente.
- Schnellwahl, Regler und „All-In“ setzen nur den Betrag. Gesendet wird erst mit dem gelben Knopf, auf dem der Betrag steht. Das ist der Schutz vor Fehlklicks, ohne Fragefenster.

**Statuszeile oben.** Blinds links, Werkzeuge rechts, in der Mitte wer dran ist. „Du bist am Zug“ und „Du gewinnst“ in Hepta 20, alles andere ruhig in 15.
Die Zeile sagt nur, wer gewinnt; womit, sagt das Schild an den Karten. Die Pause steht mit eigenem Zeichen an dieser Stelle, in derselben Form auf jedem Gerät. Ihre Mitte ist die Mitte des Bildschirms.

**Handy hochkant** ist die erste Zeichnung, nicht die kleine Fassung: eigene Karten groß, drei Tasten unten, Betragswahl darüber. **Tablet** bekommt eigene Maße, kein aufgeblasenes Handy. **Desktop:**
Aktionsleiste rechts unten in einer Form.

**Showdown.** Die Gewinnerhand wird angehoben und bekommt ein Schild mit ihrem Namen, die eigene genauso wie die fremde (fremde rot gerahmt, luis 26.12., eigene grün). Das Schild steht über den
Karten, die gewonnen haben, der Rest tritt kühl in den Schatten. Der eigene Gewinn ist der wärmste Moment der App: „+340“ ist dann die größte Zahl auf dem Schirm. Reihenfolge, Zeiten und Plätze
bleiben, wie sie in `table-behaviour.md` stehen.

## 11. Die Ansichten

- **Lobby:** ein Raum mit dem echten Tisch darin, kein Kasten (luis, 16.12.). Kopfzeile: Zeichen, Freunde, Chips und RP, Konto; darunter die Navigation als eine Rinne. Unten der gelbe Knopf „Öffentlicher Runde beitreten“, darüber „Eigener
  Tisch“ mit zwei Nebenknöpfen. „Heute“ steht ohne Karte direkt auf dem Boden, je Zeile ein Knopf. Der Tisch zeigt Karten, Chips, leere Hocker und Floppy, keine erfundenen Leute.
- **Tisch erstellen:** eine Zeile je Einstellung, links das Wort, rechts die Rinne, alle auf einer Kante. „Weitere Optionen“ ist eine Zeile, kein Kasten. Der Tisch darüber zeigt live, was man wählt.
- **Tablet hochkant** ist eine eigene Zeichnung: zwei Spalten, wo das Handy stapelt, nie eine auf die volle Breite gezogene Handy-Spalte.
- **Nicht angemeldet** sieht überall gleich aus: links ausgerichtet, ein Satz, was man bekommt, darunter die Anmeldung.
- **Competitive:** Liga und RP oben, vier Einsätze als Reihe zur Wahl, ein gelber Knopf.
- **Challenges:** Gruppen direkt auf dem Boden, durch Luft getrennt. Hände als freier Kartenfächer. Geschafft = Haken und Wort.
- **Rangliste, Freunde:** Zeilen auf dem Boden, die eigene Zeile als heller Stein. Eine Person antippen öffnet ihr Fenster.
- **Atelier:** die Stücke groß, ohne Rahmen, unter Licht. Was getragen wird, trägt die Marke „Angelegt“.
- **Menü, Abrechnung, Host-Steuerung:** Schublade. „Mein Platz“ mit Aussetzen und Verlassen zuerst.
- **Nach dem Spiel, Rückblick, geteilte Hand:** eine große Zahl oder eine große Hand, ein Satz, ein gelber Knopf.
- **Geteilte Hand und Einladung** sind oft das Erste, was jemand sieht: oben links Logo und Name, auf derselben Kante wie in der Lobby, die wichtigste Aussage groß („Mina lädt dich ein“).
- **Seiten ohne Tisch** (Link abgelaufen, Tisch voll, Fehler beim Zeichnen): oben links dasselbe Zeichen, und auf seiner linken Kante Bild, Satz und Knöpfe.
- **Laden am Tisch:** Der leere Tisch mit seinen Hockern steht sofort da, der Satz auf dem Tuch.
- **Floppy:** bleibt, wie luis ihn gemacht hat. Sein Zettel ist Elfenbein-Papier, so flach es geht: Am Handy hochkant macht der Tisch genau so viel Platz, wie der Zettel hoch ist.

## 12. Worte

- Deutsch mit „du“, ganze kurze Sätze, keine Großbuchstaben-Wörter, keine Gedankenstriche, keine Ausrufezeichen. Pokerwörter bleiben englisch (Fold, Check, Call, Raise, All-In, Big Blind).
- Ein Ding, ein Name: Menü · Abrechnung · Host-Steuerung · Stand am Tisch · Rangliste (nur die der Saison) · Aufstehen (zuschauen) · Tisch verlassen (weg) · Platz nehmen · Pizzapause ·
  Tisch erstellen · Zum Tisch · Hier bleiben · Noch einmal · Ergebnis · Hände · Bedenkzeit · Lockere Runde · Liga · Rahmen.
- Knöpfe sagen, was passiert („Tisch erstellen“, nicht „Los geht's“).
- Fehler: was ist passiert, was hilft jetzt. „Der Code passt zu keinem Tisch. Prüfe ihn oder frag noch einmal nach dem Link.“ Nie „Etwas ist schiefgelaufen“.
- Leere Stellen sagen, was hier stehen wird und wie es dazu kommt.

## 13. Für alle bedienbar

- Alles geht mit der Tastatur, der Fokus ist immer zu sehen (`--focus`, auf Boden Elfenbein, auf Elfenbein Tinte). Dialoge halten den Fokus, Escape schließt, danach steht er wieder dort, wo er war.
- Rückmeldung auf jede Eingabe in unter 100ms.
- Was nur eine Farbe sagt, sagt nichts.

## 14. Dokumentierte Ausnahmen

- **Maße auf dem Tisch** hängen an seiner Breite (`cqw`, `calc`, Anteile von `--seat-d`), nicht am 4er-Raster: Karten, Chips, Sitze, Uhr. Sie stehen als benannte Werte oben in der Datei des Dings.
- **Gezeichnete Bilder in CSS** (`stickers.css`, `cosmetics.css`: Tomate, Schneeball, Gewinn-Momente, Rahmen) haben eigene Farben, ebenso die Knöpfe von Google und Discord.
- **Chips** behalten ihre gedeckten Farben und die Chip-Sätze der Spieler (luis, 22. und 24.12.). Ein Wert hat eine Farbe.
- **Liga-Ränder** sind gerenderte Bilder und dürfen matt glänzen (luis, 24.12.).
- **Namen im Code** wie `kyoto-…` stammen von früher und bleiben, weil Prüfungen und Code daran hängen. Im sichtbaren Text kommt „Kyoto“ nie vor.
- Ein Strich von 1px, eine optische Verschiebung um 1 bis 2px und Umbruch-Breiten (`@media`) brauchen kein Token.

## 15. Was dieser Auftrag an älteren Entscheidungen ändert

Der Auftrag vom 27.12.2026 ist jünger als die Regeln der „Kyoto Indigo“-Oberfläche. Ersetzt sind: Basalt-Boden, Indigo-Nachtblau, Hinoki-Holz, schwarze Leder-Hocker, DM Sans und IBM Plex Mono, Haarlinien statt
Flächen, Ecken bis 8px, heller Hauptknopf, rote, blaue und orange Aktionstasten, Lichter am Bildschirmrand. Geblieben sind alle Entscheidungen zu Verhalten und Plätzen (`table-behaviour.md`). Fünf Stellen lagen über Kreuz:

| | Frühere Entscheidung | Jetzt |
|---|---|---|
| K1 | Schnellwahl zeigt Betrag und Anteil am Pot (23.12.) | bleibt; echte Bruchteile heißen ½ Pot, Pot |
| K2 | Text im Sitz immer im selben Verhältnis (24.12.) | bleibt; größere Anteile, schmale Schrift, Untergrenze 11, hochkant 12 |
| K3 | Grün ist die Farbe der Freunde (24.12.) | bleibt als Farbe von Zeichen, Wort und Punkt, nicht als Knopffläche in jeder Zeile |
| K4 | Lobby ist ein Raum ohne Kästen (16.12.) | bleibt |
| K5 | Karten rot und schwarz, vierfarbig wählbar (24.12.) | bleibt; Schwarz ist jetzt dunkle Tinte |
