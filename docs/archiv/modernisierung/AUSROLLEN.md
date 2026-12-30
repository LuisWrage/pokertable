# Ausrollen auf die ganze iPhone-App (Phase 5): der Vertrag

luis am 2026-12-30: „bisschen in eine Art Liquid Glass Design anpassen“, „Ja, aber zarter“, zu den Bildern „Ja, passt“, danach „Bilder reichen, weiterbauen“. Der Auftrag (`AUFTRAG.md`) kommt von luis und gibt den neuen Look frei. Vorbild im Code: `lobbyMenu.css` (`.lc-dock-wrap`, `.lc-cta`, `.lc-ghost`), `rail.css`, `tableSetup.css`, `portraitDock.css`, `portrait.css` (`.m-hud-left`). Dieselbe Handschrift, keine zweite. Der Lock (`.claude/rules/kyoto-visual-lock.md`, Absatz „Glass“) gilt.

## Rezept
| Ding | So sieht es aus |
|---|---|
| Blatt von unten | schwebt 8px über Fuß und Seiten, Ecken wie `.lc-dock-wrap` (`--radius-float`, unten parallel zum Bildschirm), `--glass-window`, `--shadow-glass-tray`, Weichzeichner |
| Fenster, Dialog, Hinweis | `--radius-window`, `--glass-window`, `--shadow-glass-tray`, Weichzeichner. Einzeiliger Hinweis: `--radius-window` oder rund |
| Gruppe von Zeilen in einem Blatt | `--glass-well`, Ecken `--radius-window` minus Abstand oder `--radius-panel`, Haarlinien (`--line`) nur zwischen den Zeilen |
| Der eine helle Knopf | `--action-next`, `--radius-round`, mindestens 48px |
| Zweiter Knopf | `--glass-key`, `--shadow-glass-key`, `--radius-round`, ohne Rand |
| Farbiger Knopf (Freunde grün, Rauswerfen rot) | volle Farbe, `background-image: var(--glass-sheen)`, `--shadow-glass-key`, `--radius-round` |
| Kleine Tat in einer Zeile (Tragen, Zuschauen, Zur Spitze) | Kapsel: gemalt 32 bis 36px hoch, `--glass-key`, `--text-note`, `--weight-strong`; Tippfläche 44px über `::after` |
| Eines von wenigen | Schiene `.rail` mit `GlideMark` (`components/ui/GlideMark.tsx`), nie zwei Striche, die umblenden |
| Getragen, eigener Platz, gewählt in einer langen Liste | die Zeile liegt auf `--glass-chosen` mit `--radius-panel`, der Text steht weiter in der Linie der anderen. Kein Strich links mehr |
| Feld | `--glass-well`, `--shadow-glass-well`, `--radius-round`, mindestens 16px Schrift |
| Schließen-Kreuz | 44px, rund, im Ruhezustand ohne Fläche, gedrückt `--glass-key-press` |
| Regler | runde Bahn `--glass-well`, Griff ein heller Tropfen wie `.m-slider .kyoto-pslider-thumb` |
| Fortschritt | runde Bahn, 4 bis 6px |
| Titel | Ansicht `--text-display`, Fenster und Blatt `--text-headline`, Abschnitt `--text-field` mit `--weight-title`. Zweiter Text `--washi-soft`, leiser `--washi-quiet` |

Listen, die man liest (Rangliste, Challenges, Atelier, Freunde), stehen weiter frei im abgedunkelten Raum, ohne Glasplatte darunter: Glas ist für das, was man bedient. Weichzeichner nur auf dem Behälter, nie auf Dingen darin. Kein Glas auf dem Tisch selbst.

## Für alle
- Nur Tokens aus `design-tokens.css`; diese Datei, `index.css`, `base.css`, `rail.css`, `GlideMark.tsx` ändert ihr nicht. Fehlt ein Wert, schreib es in den Bericht. `tests/designTokens.test.ts` bricht bei festen Farben, Abständen, Schriftgrößen, Schatten, Zeiten. `--space-odd-*` in euren Regeln auflösen.
- Weichzeichner genau so, beide Zeilen: `-webkit-backdrop-filter: var(--glass-blur);` und `backdrop-filter: var(--glass-blur);` (der Hook lässt nur das durch). Achtung: ein Element mit `backdrop-filter` ist Bezug für `position: fixed` darin.
- Die alte Regel wird ersetzt, Überholtes gelöscht. Kein `!important`, keine Korrekturschicht, keine Abfrage „iPhone“. Geteilte Teile ändern sich am Desktop mit, dort darf nur nichts kaputtgehen.
- iOS 16.4: kein `@starting-style`, keine CSS-Verschachtelung, kein `linear()`. Bewegt werden nur `transform` und `opacity`; Kommen und Gehen aus `src/config/motion.ts`, was fehlt bekommt eines, das Gehen kürzer.
- Jedes tippbare Element: 44x44px ohne den Nachbarn zu berühren, sichtbares Gedrückt in `--dur-press` (Fläche oder Größe), Fokusring 2px, aus, lädt, Fehler. Hover nur unter `@media (hover: hover)`.
- Listen vom Server: Laden in der Form der echten Zeilen (`--key` als Balken wie `.lc-today-wait`), leer ein ganzer Satz, Fehler mit „Erneut versuchen“. Nichts verschiebt sich beim Wechsel. Reihen kommen mit kleinem Versatz (`--stagger-row`), höchstens acht.
- Eingaben: passendes `inputMode`, `enterKeyHint`, `autoCapitalize`, `autoComplete`.
- `data-qa`, `aria-*`, Klassennamen und Texte bleiben. Prüfungen hängen daran. Passt eine Prüfung in `scripts/qa/` nicht mehr zur neuen Regel, nenne sie im Bericht.
- Nicht anfassen: `party/`, `worker/`, `migrations/`, `shared/`, `ios/`, erzeugte Dateien, Plätze, Geometrie und Zeiten am Tisch, Texte auf Hockern.
- Kontrast mindestens 4,5:1, auch auf Glas über hellem Boden. Breiten 320 bis 440px, Höhe ab 568px, dazu quer 667x375 bis 956x440. Notch und Home-Balken über `env(safe-area-inset-*)`.
- Kommentare auf Englisch, sagen was ist.
- Bericht: höchstens 25 Zeilen. Was geändert, was offen, welche Prüfungen betroffen, was ich am Bild ansehen soll.
