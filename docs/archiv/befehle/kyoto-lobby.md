---
description: Rebuild the Start Screen / Lobby into the Kyoto Indigo 64/36 Architectural Split-Screen using the new textures, icons, and 1:1 blueprint
---
Setze das **Kyoto Indigo Lobby Overhaul** exakt gemäß `docs/KYOTO_LOBBY_SPEC.md`, `preview/kyoto-lobby-live-blueprint.html` und `docs/references/kyoto-lobby-target.webp` um:

1. Lies `docs/KYOTO_LOBBY_SPEC.md`, `src/styles/kyoto-lobby.css`, `src/config/lobby-presets.json` und inspiziere `docs/references/kyoto-lobby-target.webp` (via `Read`).
2. Lass `party/**`, `src/engine/**` und `tests/**` unberührt.
3. Delegiere an `hud-interaction-designer` (`sonnet`), die Lobby-Komponente pixelgenau auf Basis von `src/styles/kyoto-lobby.css`, `src/config/lobby-presets.json`, den neuen Texturen (`public/assets/textures/*.webp`) und Icons (`public/assets/ui/icons/*.svg`) neu aufzubauen — inklusive der live reagierenden Tisch-Vorschau links (Hocker & 2.5D-Ton-Chips reagieren auf Plätze & Blinds), eingeklappter `Feineinstellungen`, Smart-Paste beim Beitreten und Mobile-Responsive-Layout.
4. Prüfe alle geänderten Dateien mit `node scripts/anti-slop-guard.mjs <datei>`, `npx tsc --noEmit`, `npx vitest run` und `npm run build`.
5. Falls Playwright verfügbar ist, führe `node scripts/visual-verify-lobby.mjs http://localhost:5173` aus und lass `visual-qa-critic` (`opus`) `lobby-blueprint-1440.png` gegen `lobby-live-1440.png` & `lobby-live-mobile-390.png` vergleichen.
