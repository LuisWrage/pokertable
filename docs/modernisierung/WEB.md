# Paket G: der Look auf Tablet und Computer

Das iPhone ist fertig. Hier steht, wie dieselben Teile auf einem breiten Fenster aussehen. Maßstab bleibt
`.claude/rules/kyoto-visual-lock.md`, das Rezept jedes Teils `docs/modernisierung/AUSROLLEN.md`.

**Unantastbar:** Die Bilder in 393x852, 852x393, 375x667, 440x956, 320x568 und 667x375 ändern sich nicht
(`scripts/qa/pixel-diff.mjs` gegen die Bilder aus Phase 6). Was nur die breite Ansicht betrifft, steht hinter der
Bedingung, die es heute schon gibt; ein niedriges Querformat (`max-height: 520px` und quer) bleibt, wie es ist.

## Drei Bereiche
| Name | Bedingung | Beispiele |
| --- | --- | --- |
| aufrecht | `(max-width: 767px) and (orientation: portrait)` | iPhone |
| flach | `(max-height: 520px) and (orientation: landscape)` | iPhone quer |
| breit | alles andere, in der Regel `(min-width: 768px) and (min-height: 521px)` | Tablet, Computer |

## 1. Der Fuß der Lobby ist auch breit eine Scheibe aus Glas
- `.lc-dock-wrap` ist überall außer flach dieselbe Scheibe: `--glass-tray`, `--shadow-glass-tray`, `--glass-blur`,
  Ecken `--radius-float`. Breit schwebt sie 16px über dem Rand, ab 1200px Breite 24px, steht in der Mitte und ist nie
  breiter als 1180px. Innen 24px an den Seiten, 20px oben und unten. Kein Schatten-Verlauf mehr unter dem Menü: der Boden
  läuft hinter dem Glas weiter wie auf dem iPhone (`.lc-melt`).
- Der Tisch steht ganz zwischen Kopfzeile und Scheibe, kein Hocker berührt die Scheibe oder einen Satz.
- Auf der Scheibe trennt Abstand, keine Haarlinie zwischen Spalten.
- **Der Hauptknopf steht in Casual und Competitive an derselben Stelle: rechts unten**, der leise Satz dazu darüber.
- **Casual**, ab 1000px drei Spalten in der Reihenfolge des iPhones: „Heute“, „Eigener Tisch“, öffentliche Runde. Titel auf
  einer Linie, Knöpfe auf einer Linie. „Heute“ ist so hoch wie das, was es sagt (Luis: „nicht so unnötig leer“). Darunter,
  768 bis 999px: „Heute“ in einer Zeile über die ganze Breite, darunter die beiden Wege.
- **Competitive** ist dieselbe Leiste mit vier gleichen Feldern (Emblem über Name) wie auf dem iPhone, daneben Blinds, Buy-In
  und Hauptknopf, ab 1000px in einer Reihe. Die Liste mit Haarlinien gibt es nur noch flach.
- **Tisch erstellen**: oben links der Titel, oben rechts „Privat | Öffentlich“, darunter die Einstellungen in zwei Spalten,
  unten rechts der Hauptknopf.

## 2. Die Ecken am Tisch sind Kapseln
- Oben links eine Kapsel: Blinds, „BB“, „Freunde einladen“ mit dem Code. Oben rechts eine Kapsel mit den Zeichen. Dieselbe
  Kapsel wie auf dem iPhone quer (`landscape.css`), 44px hoch; das Rezept steht danach nur noch einmal, in `hud.css`.
  Unter 1200px Breite bleibt von der Einladung nur das Zeichen, damit die Statuszeile Platz hat.
- Die Statuszeile steht auf der Mittellinie der Kapseln, und diese auf der Mittellinie der Lobby-Leiste (10px vom Rand).
- Schublade und Fenster schließen mit demselben Zeichen, ohne Kreis darum.

## 3. Seiten zum Lesen
- Rangliste, Challenges, Atelier, Freunde und Konto beginnen auf derselben Höhe und an derselben linken Kante: eine Breite
  für alle, 960px. Hinter ihnen steht nur der dunkle Raum, kein Schemen des Tisches.
- Lange Listen zeichnen nur, was man sieht (`content-visibility: auto`).

## 4. Maus und Tastatur
- Hover nur unter `@media (hover: hover)`. Ein Ring für alles, er steht in `base.css`; wer an seinen Rändern abgeschnitten
  wird, nimmt ihn nach innen (`outline-offset: -2px`), sonst sagt kein Teil etwas dazu.
- Kleinere Maße für die Maus nur als benannte Stufe der Skala.
