# AAA Salon UI & Visual Overhaul Spec (Zero-AI-Slop Standard)

Dieses Dokument adressiert die konkreten visuellen Schwachstellen des ersten Builds und definiert verbindliche Studio-Qualitätsstandards für den visuellen Umbau.

---

## 1. Diagnose des aktuellen Builds (Was sofort weg muss!)

1. **SaaS-Top-Navbar statt Game-HUD:** Der vollbreite schwarze Balken oben mit 1px-Trennlinie, `CASUAL`-Badge und 4 identischen Rechteck-Buttons (`Ton an`, `Sticker an`, `Ledger`, `Host`) wirkt wie ein Tailwind-Admin-Dashboard.
2. **Riesiger toter Boden-Leerraum:** Der Pokertisch nutzt aktuell nur ~58 % der Viewport-Breite; fast die Hälfte des Bildschirms ist leerer Holzboden. Dadurch wirken Tisch, Karten und Hocker klein und verloren.
3. **Leerer Riesen-Balken unten (`Nicht am Zug`):** Ein 70 % breites dunkles Kasten-Overlay unten mit grauem Text „Nicht am Zug“ wirkt wie ein Formular-Footer. Auch die aktive Action-Bar nutzt flache Standard-Buttons und einen simplen Browser-Slider.
4. **Fehlende physische Chips am Tisch:**
   - Spieler haben **keine eigenen Chip-Stapel** vor sich am Tisch — nur eine kleine Zahl auf dem Hocker.
   - Im Pot liegt **kein einziger Chip** — nur eine generische dunkle CSS-Pille `POT 30`.
5. **Kollisionen & schlampige Ankerpunkte:**
   - Gegnerkarten überlappen die Holz-Racetrack-Kante; `SB`/`BB`-Buttons kleben über den Kartenecken.
   - Hero-Karten schneiden den oberen Rand des eigenen Hockers an.
   - Der aktive Timer-Ring (`turn-ring.svg`) ist ein zu großer, gestrichelter Kreis mit kollidierendem `24s`-Badge.
   - Das Lach-Emoji überlappt den Hocker-Rand statt sauber freigestellt daneben/darüber zu schweben.
6. **Pill-Soup & fehlende Material-Integration:** Zu viele generische `rounded-full bg-black/70 border`-Kapseln (`Check`, `POT 30`, `24s`, `CASUAL`), keine realistischen Kontaktschatten auf dem Filz, kein dezentes Club-Wasserzeichen auf dem Tuch.

---

## 2. Verbindliche Ziel-Architektur (Studio-Qualität)

### A. Bühnen-Proportionen & Tiefenwirkung
- **Tischgröße drastisch aufwerten:** Der ovale Tisch inkl. Hocker-Ring nutzt ~82–88 % der verfügbaren Breite (sauber zentriert im 16:9- oder Vollbild-Salon-Viewport) statt verloren im Raum zu schwimmen.
- **Tisch-Licht & Tiefe:**
  - Warmer radialer Deckenlampen-Lichtkegel (`radial-gradient`) subtil über Tischmitte + weiche Vignette an den Bildschirmrändern.
  - Dezentes Filz-Wasserzeichen in der Tischmitte: `club-emblem.webp` bei `opacity: 0.07` mit `mix-blend-mode: soft-light` direkt ins grüne Tuch eingearbeitet.
  - Realistische mehrstufige Kontaktschatten (`filter: drop-shadow(...)`) unter Tisch, Hockern, Karten und jedem Chip-Stapel.

### B. Physische Chip-Stapel überall (`src/utils/chipBreakdown.ts`)
Baue eine wiederverwendbare `<ChipStack />`-Komponente auf Basis von `buildPlayerStackChips`, `buildStreetBetChips` und `buildCenterPotChips`:
- **3D-Stapel-Rendering:** Jeder Chip im Stapel wird um `-2.5px` vertikal nach oben versetzt, erhält ein `2px` hohes farbiges Clay-Profil (`spec.edgeColor`) an der Unterkante, einen minimalen organischen X-Versatz (`jitterX`) und einen weichen Bodenschatten unter dem untersten Chip.
- **3 klare Chip-Zonen am Tisch:**
  1. **Spieler-Chip-Stapel (`playerStack`):** Jeder sitzende Spieler hat 1–3 ordentliche, seiner tatsächlichen Stack-Größe entsprechende Chip-Säulen direkt am Tischrand neben seinen Karten (auf der Walnuss-Racetrack / inneren Kante). Nimmt der Stack ab, schrumpft der sichtbare Stapel live mit.
  2. **Einsatz-Chips der laufenden Street (`streetBet`):** Sobald jemand SB/BB postet, callt oder raist, sliden passende Chips vor den Spieler innerhalb der Messing-Betting-Linie — begleitet von einem schlichten, direkt angehängten Messing-Betragsschild (keine losgelöste schwarze Pille).
  3. **Center-Pot-Chips (`centerPot`):** Direkt über oder neben den Community Cards liegt der physische **Pot-Chip-Stapel** (z. B. bei Pot `30` genau ein 25er- und ein 5er-Chip gestapelt auf dem Filz!) zusammen mit einer edlen, flachen **Messing-Pot-Plakette** (`POT 30` in `tabular-nums`, ohne generische `rounded-full`-Optik). Am Ende jeder Street fliegen die Einsatz-Chips per Framer Motion in den Center-Pot; am Hand-Ende fliegen die Pot-Chips zum Gewinner.

### C. Saubere Sitz-, Karten-, Timer- & Emoji-Geometrie (Null Kollisionen!)
- **Strikte Zonen-Trennung pro Sitzplatz:**
  - **Hocker:** Name + Stack zentriert auf der glatten Espresso-Lederfläche. Bei aktivem Spieler KEIN gestrichelter Riesen-Kreis, sondern ein **präziser, eng am Holzrand anliegender SVG-Fortschrittsring** (`stroke-dashoffset`), der geschmeidig im Uhrzeigersinn abläuft (warmes Gold → Bernstein → Karmesin in den letzten 5 Sekunden) plus dezenter warmer Boden-Halo. Restsekunden sauber als kleine Messing-Anzeige am unteren Rand des Hockers.
  - **Hole Cards:** Liegen klar **vor** dem Hocker auf dem Tisch — schneiden niemals die Hocker-Lederfläche an. Gegnerkarten liegen sauber aufgefächert mit Kontaktschatten auf dem Filz; Hero-Karten schweben leicht erhaben über dem unteren Rand mit edlem Lift-Hover und einem flüsterleisen **Handstärke-Hinweis** darunter (z. B. *„Paar Achten“*).
  - **Dealer / SB / BB Pucks:** Bekommen eigene feste Positionen seitlich versetzt — berühren NIEMALS die Karten!
  - **Action-Status (Check / Call / Raise / Fold):** Keine generische schwarze HTML-Pille unter dem Hocker! Stattdessen ein kompaktes, farbcodiertes Messing-/Samt-Fähnchen direkt an der unteren Kante des Hockers (Check = Smaragd, Call = warmes Messing, Raise = Karmesin, Fold = gedimmt).
  - **Freie Plätze (`+`):** Solange Hero noch nicht sitzt, dezent als edles Messing-Medaillon sichtbar. Sobald Hero sitzt, stark zurückgenommen (sehr subtil, erst bei Hover deutlich mit „Einladen / Platz“), damit halbvolle Runden nicht leer wirken.
  - **Emojis:** Sauberer Abstand zum Hocker (keine Überlappung mit dem Holzrand!), weicher Schatten + feiner goldener Pop-Impuls.

### D. Game-HUD statt SaaS-Website
- **Oben links (schwebend, KEINE durchgehende Leiste!):** Kompakte Salon-Plakette mit `club-emblem.webp`, Raumcode & Blinds (`5/10`), kleinem Copy-Icon (mit „Kopiert!“-Toast) und kleinem Casual-Hinweis.
- **Oben rechts (schwebend):** 4 kompakte runde **Icon-Buttons im gebürsteten Messing-/Espresso-Look** mit Hover-Tooltip (Ton, Sticker-Mute, Kassenbuch/Ledger, Host-Admin). Kein vollbreiter schwarzer Balken mehr!
- **Unten (Taktische Konsole):**
  - **Wenn Hero NICHT am Zug ist:** KEIN riesiger Balken mit „Nicht am Zug“! Stattdessen unten rechts nur 2 schlanke, dezente Pre-Action-Toggles (`Check / Fold`, `Auto-Check`) und unten links ein unaufdringlicher runder **Emoji-Trigger-Button** (oder Klick auf eigenen Hocker / `E`).
  - **Wenn Hero am Zug ist:** Kompakte, hochwertig gearbeitete Konsole unten rechts/mittig mit feiner Messing-Haarlinie, oberem Lichtreflex, taktilen 3D-Action-Buttons (tiefes Espresso für Fold, edles Smaragd-Samt für Check/Call, tiefes Bordeaux-Karmesin für Raise — mit subtilen bevel-highlights & active-press-Tiefe), griffigem Messing-Knopf-Slider und fein integrierten Pot-Presets (`2.2x`, `2.5x`, `3x`, `All-In` bzw. `33%`, `50%`, `75%`, `Pot`, `All-In`).

### E. Community Cards & Showdown-Polish
- **5 dezente Karten-Slots auf dem Filz:** Extrem subtile, hauchdünne Messing-Eckmarkierungen (ca. 12 % Deckkraft) zeigen die 5 Board-Plätze an, sodass der Flop/Turn räumlich sofort geankert wirkt.
- **Showdown-Highlight:** Gewinner-Karten heben sich sanft um `6px` an mit warmem Goldschimmer; nicht beteiligte Karten dimmen leicht ab.

---

## 3. 15-Punkte Studio-QA-Rubrik (Abnahmekriterium für `visual-qa-critic`)

Kein Build wird freigegeben, solange auch nur einer dieser Punkte durchfällt:
1. Keine durchgehende SaaS-Top-Navbar mehr — nur schwebende Corner-HUD-Elemente.
2. Kein riesiger „Nicht am Zug“-Balken im Idle-Zustand.
3. Tisch + Hocker füllen mindestens ~78 % der Bühnenbreite harmonisch aus.
4. Jeder sitzende Spieler hat sichtbare, dynamische 3D-Chip-Stapel (`buildPlayerStackChips`).
5. Im Center-Pot liegen physische, zum Pot passende Chip-Stapel (`buildCenterPotChips`).
6. Laufende Street-Bets zeigen physische Einsatz-Chips innerhalb der Messinglinie.
7. Null Überlappungen zwischen Karten, Hockern, SB/BB/Dealer-Pucks und Emoji-Stickern.
8. Aktiver Timer ist ein präziser, geschmeidig ablaufender SVG-Kreisbogen am Hocker-Rand (kein klobiger gestrichelter Riesenring).
9. Keine generischen Tailwind-`rounded-full bg-black`-Pillen-Sammlungen.
10. Action-Buttons wirken taktil-plastisch (Schicht-Tiefe, subtiler Top-Highlight, kein flaches Flat-UI).
11. Dezentes Filz-Wasserzeichen + 5 feine Board-Slot-Anker im Tuch integriert.
12. Alle Zahlen nutzen `tabular-nums` ohne Layout-Springen.
13. Hero sieht dezent seine aktuelle Handstärke (ab Flop bzw. Preflop-Paar).
14. Ausschließlich eigene Assets aus `public/assets/` (0 System-Emojis, 0 Standard-Karten).
15. Saubere Darstellung auf `1440x900`, `1280x720` und Mobile-Landscape (`844x390`) ohne Clipping.
