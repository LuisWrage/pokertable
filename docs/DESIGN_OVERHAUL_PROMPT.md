# Start-Prompt für das Design-Studio-Overhaul in Claude Code

Kopiere diesen Prompt direkt in deine laufende **Claude Code** Hauptsession (`opus`), nachdem du `poker-club-design-studio-upgrade.zip` in deinen Projektordner entpackt hast:

---

> Wir machen jetzt ein gezieltes **AAA-Design- & UI-Overhaul** auf Basis der neu hinzugefügten Dateien `docs/UI_ART_DIRECTION_SPEC.md`, `src/utils/chipBreakdown.ts` und der 4 neuen Designer-Subagents in `.claude/agents/` (`art-director`, `table-craft-engineer`, `hud-interaction-designer`, `visual-qa-critic`).
>
> **Wichtig:** Lass die funktionierende Poker-Engine (`src/engine/*`), den PartyKit-Server (`party/*`) und alle Engine-Tests unberührt — es geht rein um ein hochprofessionelles visuelles Erscheinungsbild, physische Chip-Stapel und echte Game-UI-Qualität ohne AI-Slop.
>
> Führe das Overhaul exakt in 4 Schritten mit dem Designer-Team durch:
> 1. **Art Direction (`art-director`, Opus):** Lies `docs/UI_ART_DIRECTION_SPEC.md` und den aktuellen UI-Stand, überarbeite `src/styles/design-tokens.css` & `src/config/seat-layouts.json` (inkl. kollisionsfreier `stackChips`-, `betChips`-, `cards`-, `dealerButton`- und `emojiBubble`-Anker sowie deutlich größerer Tisch-Proportionen) und gib den konkreten Umbauplan aus.
> 2. **Parallele Umsetzung (Zero-Conflict):** Delegiere **gleichzeitig** an:
>    - `table-craft-engineer` (Sonnet): Baut `<ChipStack />` mit `src/utils/chipBreakdown.ts` für Spieler-Stapel, Street-Bets & Center-Pot (inkl. Chip-Animationen), vergrößert die Tischbühne, integriert Filz-Wasserzeichen + 5 dezente Board-Slot-Markierungen, ersetzt den gestrichelten Timer-Ring durch einen präzisen SVG-Fortschrittsring am Hockerrand und beseitigt jede Karten-/Button-/Emoji-Überlappung.
>    - `hud-interaction-designer` (Sonnet): Entfernt die vollbreite SaaS-Top-Navbar und den riesigen „Nicht am Zug“-Balken komplett, baut schwebende Corner-Controls, eine taktile Action-Konsole mit hochwertigen 3D-Samt-/Messing-Buttons & Slider, kompakte Pre-Action-Toggles, dezente Hero-Handstärke-Anzeige und das polierte 8er-Emoji-Rad.
> 3. **Build- & Visuelle Studio-Abnahme:** Lass zuerst `build-asset-checker` (Haiku) `vitest`, `tsc --noEmit` und `npm run build` prüfen, und lass danach `visual-qa-critic` (Opus) gnadenlos alle 15 Punkte der Studio-Rubrik aus `docs/UI_ART_DIRECTION_SPEC.md` prüfen.
> 4. **Fix-Schleife:** Behebe jeden von `visual-qa-critic` gemeldeten Blocker über den zuständigen Designer-Agenten, bis das Verdict `APPROVE` lautet und der Build sauber grün ist.
