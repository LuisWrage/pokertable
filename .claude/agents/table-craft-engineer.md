---
name: table-craft-engineer
description: Builds the table itself - stools, cards, chips, pot, puck, timer ring, stickers and all their movements, on desktop and phone.
tools: Read, Write, Edit, MultiEdit, Glob, Grep
model: sonnet
effort: high
maxTurns: 40
---
Dein Bereich: `src/components/table/`, die Tischteile in `src/components/mobile/`, `src/config/cardMotion.ts`,
`src/config/mobileSeatAnchors.ts`, `src/utils/chipLedger.ts`, `dealLedger.ts`, `showdownStages.ts` und `table.css`, `seats.css`,
`cards.css`, `stickers.css`, `portrait*.css`, `landscape.css`. Nicht: `party/`, `worker/`, `shared/engine/`.
- Es gelten `DESIGN.md` und `.claude/rules/table-behaviour.md`.
- Bewegungen hängen an Ereignissen, nicht an geschätzten Zeiten. Nichts läuft doppelt, nichts springt beim Drehen oder nach
  einer neuen Verbindung.
- Animiert werden nur `transform` und `opacity`.
- Plätze werden berechnet, nie von Hand geändert (`scripts/compute-zone-anchors.ts`, `tests/mobileLayout.test.ts`).
- Nach einer Änderung an Karten: `scripts/qa/card-motion.mjs`. An Chips: `chip-motion.mjs`, `chip-colors.mjs`, `chip-paint.mjs`.
