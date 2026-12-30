# Auftrag: Poker Club modernisieren, Aussehen und Bedienung, zuerst die iPhone-App, danach das Web

Du bist die Hauptsession und leitest ein Team aus Subagenten. Lies zuerst `CLAUDE.md`, `.claude/rules/kyoto-visual-lock.md`, `docs/ARCHITEKTUR.md`, `docs/ios/README.md` und alle Dateien in `.claude/agents/`. Arbeite auf einem eigenen Branch `ui-modernisierung`.

## Ziel

Kein komplettes Redesign, aber eine sichtbare Modernisierung. Zwei Dinge sollen sich ändern:

1. **Das Aussehen.** Die Oberfläche soll moderner wirken: frischer, klarer, mit mehr Luft und einer deutlicheren Rangordnung. Wer die App heute kennt, erkennt sie wieder, sieht aber auf den ersten Blick, dass sie neu ist.
2. **Das Gefühl.** Jede Berührung bekommt sofort eine Antwort, Dinge kommen und gehen statt einfach da zu sein, Laden hat eine Form, Wechsel zwischen Ansichten hängen zusammen, alles ist scharf und flüssig. Wie eine aktuelle native iPhone-App von 2026.

## Was fest bleibt und was sich ändern darf

**Fest (die Identität):**
- Der Tisch und alles, was auf ihm liegt: die gemalten und gerenderten Bilder, der indigoblaue Haustisch, Hocker, Chips, Puck, Karten in Rot und Schwarz, Sticker, alle berechneten Plätze und alle Bewegungen von Karten und Chips.
- Logo, Floppy, die Wortliste, „du“, Deutsch.
- Die Aufteilung der Bildschirme und alle Funktionen. Die Lobby bleibt ein Spielbildschirm, keine Website. Nichts kommt dazu, nichts fällt weg.
- Kontrast mindestens 4,5:1, Tippziele mindestens 44 x 44px, Schriften gebündelt.

**Darf sich ändern (die Oberfläche darüber):**
- Ecken, Form und Höhe von Schaltflächen und Feldern.
- Schrift: Größen, Gewichte, der Abstand zwischen den Stufen, wie groß Zahlen auftreten.
- Flächen: Tonwerte, Tiefe, Kanten, wie sich Ebenen voneinander abheben.
- Farbe: wie viel Akzent, wie kräftig, wo Farbe Bedeutung trägt.
- Dichte: wie viel Luft zwischen den Dingen steht.
- Icons: Strichstärke und Stil, weiter als eigene Bilder, nie als Emojis.
- Der Charakter der Bewegung der Oberfläche.

Viele dieser Punkte sind heute im Lock festgelegt, einige mit „luis, Datum“. Für diesen Auftrag gilt: Ein Entwurf darf jede dieser Regeln zur Wahl stellen, er muss sie aber beim Namen nennen. Geändert wird im Code erst, was luis an den Bildern gewählt hat (Phase 2). Seine Wahl ist die neue Entscheidung mit Datum. Danach werden Lock, `scripts/anti-slop-guard.mjs` und die Tests bewusst an die Wahl angepasst, nie umgangen.

## Reihenfolge: zwei Stufen

**Stufe 1, iPhone-App.** Hier fallen alle Entscheidungen. Maßstab ist die App aus `npm run build:ios` in der WKWebView ab iOS 16.4, in den Layouts `portrait` und `landscape`, mit dem Finger bedient.

**Stufe 2, Web.** Das Ergebnis von Stufe 1 ist die Vorlage. Die Layouts `desktop` und `column`, Maus, Tastatur und große Fenster werden darauf abgestimmt, nicht neu erfunden.

Weil App und Web derselbe Code sind, gilt dazu:

- Geteilte Bauteile (Schalter, Dialoge, Blätter, Tokens) ändern sich in Stufe 1 auch im Web mit. Das ist gewollt. Im Web darf dabei nur nichts kaputtgehen: nach jeder Welle laufen die Desktop-Prüfungen, fein abgestimmt wird Desktop erst in Stufe 2.
- Es gibt keine Abfrage „ist das ein iPhone“ in Stil oder Layout. Das iPhone bekommt sein Aussehen über die Layouts aus `utils/tableLayoutMode.ts` und `(pointer: coarse)`. Nur Fähigkeiten des Geräts (Haptik, Teilen, Mitteilungen) laufen über `#platform/*`, und beide Seiten (`src/platform/ios/`, `src/platform/web/`) bieten dieselben Namen an.
- Was auf iOS 16.4 nicht läuft, ist nie die Lösung. View Transitions, `@starting-style`, CSS-Nesting, `linear()` und `text-wrap: balance` fehlen dort. Bewegung wird deshalb mit framer-motion und `transform` gebaut, einmal für beide Plattformen.

## Grenzen

- Nicht anfassen: `party/`, `worker/`, `migrations/`, `shared/engine/`, alle erzeugten Dateien aus `CLAUDE.md` (vor allem `src/config/seat-layouts.json`), die Tischgeometrie und die Zeiten in `src/config/cardMotion.ts`.
- Kein Look von der Stange: nichts, was nach Baukasten, Dashboard oder generischer KI-Oberfläche aussieht. Jeder Entwurf muss nach Poker Club aussehen, nicht nach irgendeiner App.
- Keine neuen Abhängigkeiten, kein CSS-Framework, keine Komponentenbibliothek, kein Umbau auf `@layer` oder `rem`.
- In `ios/` änderst du nur, was ein Punkt unten ausdrücklich nennt. Schlüssel, Bundle-ID und TestFlight-Einstellungen bleiben unberührt.
- Keine Korrekturschichten, kein `!important`, kein Schalter zwischen altem und neuem Look im fertigen Code. Der neue Look ersetzt den alten an der Stelle, an der er steht.
- Kein Deploy, kein Merge, keine Migration, kein TestFlight-Lauf ohne ein klares Ja von luis.

## Befund als Startpunkt

Gemessen am Commit `76d3417`. Miss neu, bevor du dich darauf verlässt.

- `src/styles/`: 38 Dateien, rund 8.260 Zeilen. Keine Abstands-Tokens. Rund 500 feste `gap`- und `padding`-Werte, die meisten auf 4, 6, 8, 10, 12, 14, 16, 20 und 24px, dazu Ausreißer wie 5, 7, 9, 11, 15, 22 und 26px.
- Look heute: Ecken 3 bis 10px, Schrift-Tokens nur von 10 bis 22px, sieben fast gleiche dunkle Flächentöne, Kanten mit 8 % Weiß, vier Schattenstufen. Das wirkt ruhig und ernst, aber flach und kleinteilig.
- Schatten: 72 ausgeschriebene `box-shadow` gegen 19 Stellen mit `--shadow-*`.
- Zeiten: über 150 ausgeschriebene Millisekunden-Werte gegen 185 Stellen mit `--dur-*`. 31 ausgeschriebene `cubic-bezier` in 12 Dateien, fünfmal `type: 'spring'`.
- Schrift: 17 feste Größen in 8 Dateien neben den Tokens (9, 14.5, 15.5, 16.5, 17.5, 18, 19, 26, 28, 32, 38, 56px) und zwölf verschiedene `letter-spacing`-Werte.
- Berührung: 43-mal `:active` in 20 Dateien ohne gemeinsame Regel. Haptik hat nur zwei Stufen (`buzz`, `tick` in `src/platform/*/phone.ts`) und wird an 4 Stellen gerufen. Kein Blatt folgt dem Finger: framer-motion `drag` kommt nirgends vor.
- Eingaben: 14 `<input>` in 10 Dateien, `inputMode` nur in 2, `enterKeyHint` nur in 2.
- Übergänge: `AnimatePresence` an 61 Stellen, aber der Wechsel zwischen Lobby und Tisch und zwischen den Lobby-Ansichten ist ein harter Schnitt (`src/hooks/useRoute.ts`).
- Laden: nur 3 Dateien kennen einen Ladezustand.
- Prüfung: `scripts/qa/harness.mjs` stellt Notch, Dynamic Island und Home-Balken nicht nach. `scripts/qa/webkit.mjs` ist WebKitGTK ohne Touch und ohne Safe Areas. Ein echtes iPhone hat die App noch nie gesehen (TestFlight ist nie gelaufen).
- Web: 21-mal `outline: none` oder `0` in 13 Dateien, rund 120 Hover-Regeln, nur 4 Dateien fragen `(hover: hover)` ab. Kein `prefers-contrast`.
- React: `memo` in 2 Dateien, `lazy` in 2 Dateien, kein React Compiler.

## Arbeitspakete

### A. Der neue Look (Stufe 1, zuerst als Bilder)

1. Drei Entwürfe, die sich klar unterscheiden und trotzdem alle Poker Club sind. Jeder ist eine durchgehende Haltung zu den sieben Stellschrauben oben (Ecken, Schrift, Flächen, Farbe, Dichte, Icons, Bewegung), kein Mix. Einer bleibt nah am Heute und frischt nur auf, einer geht einen deutlichen Schritt, einer ist der mutigste, der noch zur Identität passt.
2. Jeder Entwurf zeigt dieselben vier iPhone-Bildschirme in 393x852: Casual-Lobby, „Tisch erstellen“, der Tisch am eigenen Zug mit offener Betragswahl, die Abrechnung nach dem Match. Gebaut als eigenständige Seite in `preview/` mit den echten Bildern, so wie `preview/kyoto-indigo-live-blueprint.html`. Der Tisch selbst sieht in allen dreien gleich aus, nur die Oberfläche um ihn herum und die Schrift an ihm ändern sich.
3. Zu jedem Entwurf gehört eine kurze Karte in einfachem Deutsch: was sich ändert, was das Gefühl ist, welche Regeln des Locks er umstößt (mit dem Zitat der Regel) und was er an Aufwand und Risiko bedeutet.
4. Jeder Entwurf muss für sich bestehen: Kontrast 4,5:1, Tippziele 44px, lesbar in 375x667, und er darf auf einem iPhone 8 nichts kosten (keine Effekte, die jede Bewegung des Tischs neu berechnen lassen).
5. Der gewählte Entwurf wird der neue Maßstab: seine Seite ersetzt den alten Blueprint in der Galerie (Szene `blueprint`), seine Werte werden die Tokens.

### B. Fundament (gilt für beide Stufen)

1. Abstände: eine Skala `--space-*` in `design-tokens.css`. Jeder feste Abstand der Oberfläche liest danach ein Token. Anteile am Hockerdurchmesser (`--seat-d`) bleiben Anteile.
2. Schrift: Rollen (Beschriftung, Fließtext, Titel, Zahl, große Zahl) mit je einer Größe, einem Gewicht und einem `letter-spacing`. Keine festen Größen mehr neben den Tokens. Prüfe am Bild, ob die Achse `opsz` der DM Sans große Zahlen sichtbar verbessert.
3. Tiefe: jeder Schatten und jede Kante der Oberfläche liest ein Token.
4. Bewegung: jede Zeit und Kurve der Oberfläche liest ein Token. Neu: ein Token für das Verlassen (kürzer als das Kommen) und eines für den Versatz in Reihen. Gezeichnete Tischteile behalten ihre Werte.
5. Erst wertgleich umstellen (man darf nichts sehen), dann in einem zweiten, eigenen Schritt die Werte des gewählten Entwurfs einsetzen. So ist jede sichtbare Änderung eine Änderung an den Tokens und lässt sich am Bild prüfen.
6. Erweitere `tests/designTokens.test.ts`, damit ein neuer fester Abstand, Schatten, eine Zeit oder Schriftgröße außerhalb der Tokens den Test bricht. Ausnahmen stehen mit Grund in einer Liste, wie heute `ARTWORK_FILES`.

### C. Stufe 1: Berührung und Rückmeldung auf dem iPhone

1. Gedrückt ist auf dem iPhone die einzige Rückmeldung, also bekommt sie jedes tippbare Element: sichtbar unter dem Finger, in `--dur-press`, nie mit Farbe allein. Dazu gewählt, aus, lädt, Fehler. Schreib die Matrix einmal als Regel auf.
2. Haptik als festes Vokabular in `#platform/phone`: Auswahl (jeder Rastpunkt von `KyotoPrecisionSlider`, `BuyInScale`, `ChoiceRail`), leicht (Tippen, Schalter), mittel (Einsatz abschicken, All-In), Erfolg (eigener Gewinn), Warnung (die Zeit läuft ab). In der App über `@capacitor/haptics` (Impact, Notification, Selection), im Web das Nächstliegende oder nichts. Jede Stelle ruft eine benannte Stufe, nie eine eigene Dauer. Nie mehr als ein Impuls pro Ereignis.
3. Blätter folgen dem Finger: `MobileRankingSheet`, Menü, Abrechnung und Host-Steuerung im Hochformat lassen sich ziehen, folgen 1:1, schließen ab einer Strecke oder Geschwindigkeit und kommen sonst ruhig zurück. Jede laufende Bewegung lässt sich mit dem Finger anhalten und umkehren. Das Wischen zum Folden (`swipeFold.ts`) und „Nächster Tisch“ (`tableSwipe.ts`) behalten Vorrang und ihre Regeln.
4. Auswahlmarken gleiten statt zu springen: in `ChoiceRail`, in der oberen Lobby-Zeile, der Griff von `BuyInScale`, der Daumen von `KyotoSwitch`. Ein Element wandert (`layoutId` oder `transform`), es blenden nicht zwei.
5. Ränder des Geräts: jedes Bedienelement steht frei von Notch, Dynamic Island und Home-Balken, im Hochformat und in beiden Querlagen. Bau dafür zuerst nachgestellte Safe Areas in `scripts/qa/harness.mjs` ein (iPhone SE ohne Notch, 393x852 und 440x956 mit Dynamic Island), sonst prüfst du blind.
6. Daumen: was man während einer Hand braucht, liegt im unteren Drittel. Jede Ansicht hat einen sichtbaren Weg zurück, denn in der App gibt es keinen Zurück-Knopf des Browsers.
7. Tastatur: jedes Eingabefeld bekommt `inputMode`, `enterKeyHint`, `autoCapitalize`, `autoComplete` passend zu seinem Inhalt, mindestens 16px Schrift (sonst zoomt iOS) und bleibt mit offener Tastatur samt seinem Hauptknopf sichtbar (`visualViewportVars.ts`, `scripts/qa/fields.mjs`).
8. Start: vom Startbild (`ios/App/App/Base.lproj/LaunchScreen.storyboard`) zur Lobby ohne Blitz und ohne Sprung. Gleiche Grundfarbe, das Zeichen an derselben Stelle, dann weiches Aufblenden des Raums. Das ist die eine erlaubte Änderung in `ios/`.
9. Systemeinstellungen: „Bewegung reduzieren“ ist abgedeckt. Ergänze `prefers-contrast: more`.

### D. Stufe 1: Kommen, Gehen und Wechsel

1. Eine gemeinsame Quelle für Ein- und Ausblend-Varianten (Dialog, Blatt, Spielerfenster, Toast, Popover, Notiz). Jedes hat ein Kommen und ein Gehen, das Gehen ist kürzer.
2. Wechsel zwischen den Lobby-Ansichten und zwischen Lobby und Tisch: der Boden bleibt stehen, der Tisch der Lobby wird zum Tisch im Raum, die Bedienung blendet um. Gebaut mit framer-motion, damit es ab iOS 16.4 läuft.
3. Reihen (Rangliste, Freunde, Challenges, „Heute“) kommen mit kleinem Versatz, höchstens die ersten acht.
4. Zahlen, die sich ändern (RP in der Abrechnung, Chips in der oberen Zeile), zählen in Ziffern gleicher Breite hoch.
5. Animiert werden nur `transform` und `opacity`. `scripts/qa/perf.mjs` muss das bestätigen.

### E. Stufe 1: Laden, Leere und Fehler

1. Jede Liste vom Server hat einen Ladezustand in der Form ihrer echten Zeilen, einen leeren Zustand mit einem ganzen Satz und einen Fehlerzustand mit sichtbarem „Erneut versuchen“. Alle drei im gewählten Look.
2. Beim Wechsel von Laden zu Inhalt verschiebt sich nichts.
3. Freundschafts-Aktionen antworten sofort und nehmen sich zurück, wenn der Server Nein sagt.
4. Verbindung weg oder App aus dem Hintergrund zurück: der Tisch steht sofort, ein ruhiger Hinweis sagt, was passiert (`scripts/qa/connection-state.mjs`).

### F. Stufe 1: Tisch und Geschwindigkeit

1. Der Tisch bleibt, wie er ist. Was auf und an ihm Schrift oder Oberfläche ist (Einsätze, Pot-Zeile, WIN, letzte Aktion, Handstärke, Namensschild der Gewinnerhand, Aktionsleiste, Dock), bekommt den gewählten Look. Die Schrift auf dem Hocker bleibt ein fester Anteil des Durchmessers.
2. Schärfe: prüfe jedes Tischbild bei DPR 2 und 3. Wo es weich ist, liefere eine zweite Auflösung über das Bau-Skript des Bildes, nie von Hand.
3. Das älteste Gerät ist ein iPhone 8. Miss mit `perf.mjs` bei 4- und 6-facher Drosselung in 375x667 und 393x852. `will-change` nur während einer Bewegung.
4. Miss mit dem React Profiler, was pro Server-Nachricht und pro Timer-Tick (`useNow`, `useHeroTimerTicks`) neu rendert, und behebe die Ursache. Bewerte den React Compiler, bevor du `memo` von Hand streust.
5. Atelier, Rangliste, Challenges, Replay und Abend laden erst beim Öffnen.

### G. Stufe 2: Das Web darauf abstimmen

1. Der gewählte Look in `desktop` und `column`: dieselben Tokens und Rollen. Wo die Maus kleinere Maße braucht, sind das benannte Abstufungen derselben Skala, keine eigenen Werte.
2. Was nur die Maus kennt: Hover ausschließlich unter `@media (hover: hover)`, ein Fokusring für alles (2px, 2px Abstand, mindestens 3:1 zum Grund), kein `outline: none` ohne diesen Ersatz, der richtige Mauszeiger.
3. Alles aus C bis E bekommt seine Entsprechung: Blätter schließen mit Escape und Klick daneben statt Ziehen, Marken gleiten gleich, Wechsel laufen gleich.
4. Große Fenster bis 2560x1440: Abstände und Schrift bleiben auf der Skala, nichts wird nur gestreckt.
5. Handy-Browser: die Layouts aus Stufe 1 mit Adressleiste (`--app-h`), als Seite auf dem Home-Bildschirm und in Chrome auf Android.
6. Vorladen der Schriften und der Bilder des ersten Bildschirms, `content-visibility: auto` für lange Listen, das erste JS-Paket nicht größer als vorher.

## Team und Ablauf

Starte die Agenten einer Welle in einer einzigen Nachricht, damit sie gleichzeitig laufen. Jeder Agent beginnt ohne Vorwissen, also bekommt jeder: Ziel, Stufe, Dateien, die ihm gehören, Dateien, die er nicht anfasst, Abnahmekriterium und das Format seines Berichts. Zwei Agenten berühren in einer Welle nie dieselbe Datei. `design-tokens.css`, `index.css` und `base.css` ändert nur `art-director`. Die Umsetzer haben kein Bash: Build, Bilder und Prüfungen fährst du. Die Agentendateien verbieten heute einen neuen Look und Änderungen an Entscheidungen von luis. Sag jedem Agenten in seinem Auftrag, dass dieser Auftrag von luis kommt und was er dafür freigibt.

**Phase 0, Ausgangslage (du).** `npm run check` muss grün sein. Safe Areas in die Galerie einbauen (C5). Dann nach `.claude/commands/visual-qa.md` Bilder machen: `node scripts/qa/gallery.mjs 375x667,393x852,440x956,852x393 all vorher read` und für das Web `1440x900`. Dazu `npm run build:ios`, `node scripts/qa/app-local.mjs`, `node scripts/qa/perf.mjs`.

**Phase 1, Bestandsaufnahme (sieben Agenten gleichzeitig, alle nur lesend).**
- `Explore` „Werte“: Histogramm aller festen Abstände, Schriftgrößen, Schatten, Zeiten und Kurven je Datei, mit Vorschlag für die Skalen.
- `Explore` „Berührung“: Tabelle aller tippbaren Komponenten in `mobile/`, `hud/`, `lobby/`, `social/`, `drawers/`, `competitive/`, `ui/` gegen die Matrix aus C1, dazu jede Eingabe gegen C7.
- `Explore` „Bewegung“: jede Stelle mit framer-motion oder `transition`, mit Dauer, Kurve, ob es ein Gehen gibt, ob man sie unterbrechen kann und ob eine Layout-Eigenschaft animiert wird.
- `visual-qa-critic` „Was alt wirkt“: die 25 Stellen in den Vorher-Bildern der iPhone-Größen, die am stärksten veraltet, kleinteilig oder uneinheitlich wirken, nach Wirkung geordnet, je mit dem Grund.
- `general-purpose` „Referenzen“: sucht im Netz, was hochwertige iPhone-Spiele und -Apps von 2026 modern wirken lässt, und beschreibt es als zehn Prinzipien in Worten (Schrift, Flächen, Tiefe, Farbe, Dichte, Bewegung), je mit der Frage, wie es zu einem dunklen Pokertisch passt. Keine Vorlage wird kopiert.
- `general-purpose` „iOS-Technik“: prüft gegen aktuelle Dokumentation von WebKit, Capacitor und framer-motion, was die WKWebView von iOS 16.4 bis heute kann und wo sie sich anders verhält als Chromium (`:active`, Bildrate, Ebenen und Speicher, Tastatur, Safe Areas, Haptik), und nennt je Punkt den sichersten Weg.
- `Explore` „Web-Abstand“: was in `desktop` und `column` von den Phone-Layouts abweicht und in Stufe 2 nachgezogen werden muss.

Daraus schreibst du `docs/modernisierung/PLAN.md`.

**Phase 2, Richtung und erster Halt.** Drei `art-director` gleichzeitig, jeder baut einen Entwurf aus Paket A in seiner eigenen Datei unter `preview/` und kennt die Berichte „Was alt wirkt“ und „Referenzen“. Du machst von jedem Bilder. Ein frischer `visual-qa-critic` prüft jeden Entwurf nur auf Lesbarkeit, Kontrast, Überlappung und ob er in sich einheitlich ist, nicht gegen den alten Lock. Dann legst du luis die drei Entwürfe nebeneinander vor, je mit seiner Karte, und sagst in zwei Sätzen, welchen du nehmen würdest und warum. luis wählt einen, mischt oder schickt dich zurück. Während er wählt, läuft Phase 3.

**Phase 3, Fundament wertgleich.** Erst `art-director` allein: Tokens und eine Zuordnungstabelle alter Wert zu Token. Dann gleichzeitig `hud-interaction-designer` und `table-craft-engineer`, jeder stellt nur seine Dateien um. Schreib mit `sharp` ein kleines Skript in `scripts/qa/`, das je Szene und Größe den Anteil geänderter Pixel ausgibt. Hier darf sich kein Bild ändern.

**Phase 4, iPhone-Pilot und zweiter Halt.** Nach der Wahl: `art-director` setzt die Werte des gewählten Entwurfs in die Tokens und schreibt den Lock um. Dann wird der Look samt C, D und E vollständig an zwei Stellen gebaut: Casual-Lobby mit „Tisch erstellen“ und der Tisch am eigenen Zug im Hochformat. Lade den Branch hoch, damit der Ablauf „iOS“ auf GitHub baut und auf dem simulierten iPhone spielt, und lies seine Bilder aus `ios-bilder-und-protokolle`. Lege je Szene Vorher und Nachher nebeneinander unter `.claude/qa-screenshots/vergleich/`. Finde außerdem den einfachsten Weg, wie luis den Pilot auf seinem eigenen iPhone anfassen kann, ohne dass die echte Seite oder ihre Datenbank berührt wird, und erkläre ihm die Schritte in einfachem Deutsch. Geht das nicht ohne Deploy oder TestFlight, sag es offen. Dann warte auf sein Ja.

**Phase 5, iPhone ausrollen (Wellen von bis zu vier Agenten).** Zum Beispiel: ein `hud-interaction-designer` für Lobby und Lesesichten, ein zweiter für Dock, Blätter, Dialoge und Spielerfenster, `table-craft-engineer` für F1 und F2, `general-purpose` für C2, C8 und F3 bis F5. Nach jeder Welle: Build für Web und iOS, Bilder der berührten Szenen in den iPhone-Größen, `node scripts/qa/run-all.mjs <wort>`, `app-local.mjs`, und der Ablauf „iOS“ auf GitHub muss grün sein. Prüfungen, die eine alte Regel des Locks messen (`look.mjs`, `type-sizes.mjs`), passt du an die gewählte Regel an und schreibst im Commit, welche.

**Phase 6, Abnahme iPhone und dritter Halt.** `build-asset-checker` für Typen, Regeln, Tests und Build. Ein frischer `visual-qa-critic`, der die Arbeit nicht gesehen hat, bekommt die iPhone-Bilder, den gewählten Entwurf und den neuen Lock und sucht jede Stelle, die noch nach dem alten Look aussieht oder vom Entwurf abweicht. `qa-security-reviewer` prüft, dass nichts die Content-Security-Policy der App aus `vite.config.ts` bricht. Jeden Fund behebt der zuständige Agent an der Ursache. Löst ein zweiter Versuch ihn nicht, halte an und denk über die Ursache nach. Danach bekommt luis den Stand der App gezeigt und sagt Ja, bevor das Web drankommt.

**Phase 7, Web abstimmen.** Zwei bis drei Agenten gleichzeitig für Paket G, nach den Besitzregeln der Agentendateien. Bilder in `768x1024,1024x768,1366x768,1440x900,1920x1080,2560x1440`, dazu `scripts/qa/keyboard.mjs`. Die iPhone-Bilder aus Phase 6 dürfen sich dabei nicht mehr ändern, das prüft das Pixel-Skript. Abnahme wie in Phase 6 mit den Web-Bildern.

**Phase 8, Festhalten.** Der Lock beschreibt am Ende nur noch den neuen Stand: Look, Abstandsskala, Schriftrollen, Zustandsmatrix, Haptik-Vokabular, Regeln für Blätter, Kommen und Gehen, Ladezustände. Die Agentendateien, der Hook und `CLAUDE.md` nennen den neuen Maßstab. Der alte Blueprint und der Plan wandern nach `docs/archiv/`.

## Fertig ist es, wenn

- `npm run check -- --all`, `node scripts/qa/run-all.mjs`, `app-local.mjs` und der Ablauf „iOS“ auf GitHub grün sind.
- kein Bildschirm mehr eine Stelle im alten Look zeigt: der frische `visual-qa-critic` findet in beiden Stufen nichts mehr.
- der erweiterte Token-Test keinen festen Wert außerhalb der Ausnahmeliste findet.
- jede Szene der Galerie in allen 16 Größen, die iPhone-Größen mit nachgestellten Safe Areas, ohne Seitenfehler, Überlappung oder abgeschnittenen Text entsteht und `read` überall mindestens 4,5:1 misst.
- jedes tippbare Element die volle Matrix hat, jedes Blatt dem Finger folgt und jede Eingabe C7 erfüllt.
- `perf.mjs` seine Budgets hält und kein Wert schlechter ist als in Phase 0.

## Abschlussbericht für luis

In einfachem Deutsch, ohne Fachwörter, getrennt nach App und Web: je sechs Vorher-Nachher-Bilder, was anders aussieht und sich anders anfühlt, die gemessenen Zahlen, was bewusst gleich geblieben ist, was nur ein echtes iPhone zeigen kann und noch niemand geprüft hat. Danach fragst du, ob gemergt und online gestellt werden soll.
