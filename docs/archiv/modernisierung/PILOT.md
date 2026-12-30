# Pilot auf dem iPhone (Phase 4): was gebaut wird

luis hat am 2026-12-29 Entwurf B „Klare Ebenen“ gewählt. Maßstab für jedes Aussehen ist `preview/modernisierung/entwurf-b.html` (CSS mit allen Werten, Skript mit der Bedienung), dazu `karte-b.md`. Gebaut wird an zwei Stellen: Casual-Lobby mit allen Schritten von „Tisch erstellen“ und der Tisch am eigenen Zug, beides auf dem Handy hochkant (`portrait`). Desktop und Querformat dürfen sich durch geteilte Bauteile mitändern, aber nicht kaputtgehen.

## Was die Wahl freigibt (sonst gilt der Lock weiter)
Ecken 14 und 24 statt 6 und 8. Ein Tablett am unteren Rand der Lobby statt schwebendem Menü. Schienen mit gleitender Fläche statt dickerer Haarlinie. Helligkeit statt Haarlinien trennt die Ebenen. Zahlen in DM Sans mit gleich breiten Ziffern, IBM Plex Mono nur noch für Raumcodes. Das Raise-Feld reicht am Tisch bis an die Ränder, solange es offen ist. Ein Haptik-Impuls pro Ereignis.

## Vertrag: diese Namen gibt es
Tokens in `design-tokens.css` (nur `art-director` schreibt sie):

| Name | Wert | Wofür |
|---|---|---|
| `--well` | `var(--surface-sheet)` = #101318 | Raum, Schienen, Reglerbahn, Felder |
| `--tray` | `var(--surface-2)` = #242832 | die eine große Fläche |
| `--tray-edge` | #5B5449 | Holzkante oben am Tablett |
| `--key`, `--key-press`, `--key-off` | #414754, #353A46, #2A2E39 | was man anfassen kann, unter dem Finger, aus |
| `--washi-bright`, `--washi-soft`, `--washi-quiet`, `--washi-off` | #F4EEE5, #CFC8BA, #B4AFA6, #858278 | Tinte auf Tablett und Schiene: Haupttext, zweiter Text, leise, ausgeschaltet |
| `--action-next`, `-press`, `-ink` | `var(--washi-ivory)`, #D5CCBB, #15181E | der eine helle Knopf |
| `--action-fold/-press`, `--action-call/-press`, `--action-raise/-press` | #9E3F37/#83332C, #2F6699/#265480, #AF521C/#924416 | Aktionen, ohne Rand |
| `--radius-ui`, `--radius-panel`, `--radius-sheet` | 10, 14, 24 | innen in der Schiene, Knopf und Feld, Tablett |
| `--radius-foot`, `--foot-side` | min(20px, …), min(16px, …) | wie bisher aus dem Home-Balken |
| `--size-rail`, `--size-row`, `--size-main`, `--size-action` | 40, 48, 56, 60 | Höhe von Schiene, Zeile, Hauptknopf, Aktionsknopf |
| `--shadow-tray`, `--shadow-raised` | `inset 0 1.5px 0 var(--tray-edge), 0 -12px 32px rgba(0,0,0,.5)`, `0 1px 2px rgba(0,0,0,.45)` | |
| `--text-name` | 17 (war 18) | Text auf Hauptknöpfen |
| `--text-headline` | 24 (war 22) | Titel klein; groß `--text-display` 28 |
| `--text-figure` | 34 (war 38) | der eigene Betrag; klein `--text-display-s` 26 |
| `--dur-slow`, `--dur-sheet` | 220, 280 | gleiten, Tablett (`DUR` in `config/motion.ts` ist schon angepasst) |
| `--font-figure`, `--font-mono` | DM Sans, IBM Plex Mono | alle Zahlen (Umstellung ist gemacht), nur Codes (`.lc-num.is-code`) |

Schon gebaut, benutzen und nicht ändern: `src/styles/rail.css` (`.rail`: Schiene, Zellen sind direkte `button`-Kinder) und `src/components/ui/GlideMark.tsx` (die gleitende Fläche, erstes Kind der Schiene, `at` = was gewählt ist; erkennt die Zelle an `aria-checked`, `aria-pressed` oder `aria-current`).

## Für alle
- Abstände nur aus `--space-1` bis `--space-13`; `--space-odd-*` in den eigenen Regeln auflösen. Keine festen Schriftgrößen, Schatten, Zeiten, Farben im CSS (`tests/designTokens.test.ts` bricht sonst).
- Kein `!important`, keine Korrekturschicht: die alte Regel wird ersetzt und das Überholte gelöscht. Keine Abfrage „ist das ein iPhone“.
- Muss ab iOS 16.4 laufen: kein `@starting-style`, keine CSS-Verschachtelung, kein `linear()`, kein `text-wrap: balance` als Bedingung, kein `backdrop-filter`.
- Bewegt werden nur `transform` und `opacity`. Kommen und Gehen, das Gehen kürzer (`--dur-leave`). „Bewegung reduzieren“ beachten.
- Jedes tippbare Element: 44x44px Tippfläche ohne den Nachbarn zu berühren, sichtbares Gedrückt in `--dur-press` mit Fläche oder Größe (nie nur Farbe), Fokusring, aus, lädt, Fehler.
- `data-qa`, `aria-*` und bestehende Klassennamen bleiben, Prüfungen hängen daran. Texte bleiben wortgleich, wenn hier nichts anderes steht.
- Nicht anfassen: `party/`, `worker/`, `migrations/`, `shared/engine/`, `ios/`, erzeugte Dateien, Plätze und Zeiten am Tisch (`seat-layouts.json`, `mobileSeatAnchors.ts`, `cardMotion.ts`).
- Kommentare sagen auf Englisch, was ist, nicht was war.
