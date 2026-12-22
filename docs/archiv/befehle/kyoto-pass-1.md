---
description: Pass 1 — Kyoto Tabletop, Basalt Floor, Hinoki Table, Board Slots, Washi 4-Color Cards & Real 2.5D Clay ChipStacks
---
Execute **Pass 1** ONLY (do NOT touch top HUD or Action Console yet — leave those for Pass 3, and do NOT touch `party/` or `src/engine/`):

1. Open and read `docs/KYOTO_INDIGO_VISUAL_LOCK.md`, `src/styles/design-tokens.css`, `src/styles/kyoto-indigo.css`, `src/config/seat-layouts.json`, and `src/utils/chipBreakdown.ts`.
2. Delegate to `table-craft-engineer` (`sonnet`) to implement:
   - Full-viewport Basalt stone floor (`/assets/raster/floor-stone.webp`) + subtle radial gallery spotlight (`::before`).
   - 16:9 stage with Hinoki + Aizome Indigo oval table (`/assets/raster/table-topdown.webp`, `width: 74%`) + subtle Kamon felt watermark (`opacity: 0.065`, `mix-blend-mode: soft-light`).
   - 5 hairline community card slots (`.kyoto-card-slot`) rendering the new Washi 4-color SVGs (`/assets/cards/4color/*.svg`).
   - Reusable `<ChipStack />` powered by `src/utils/chipBreakdown.ts` rendering real 2.5D stacked stoneware clay sprites (`/assets/chips/clay-{1,5,25,100,500,1000}.webp` with `2.3px` clay edge color + `-2.6px` vertical step + soft multiply ground shadow) in ALL 3 zones:
     1) Seated player stacks (`seat.stackChips`)
     2) Active street bets (`seat.betChips` + compact hairline `.kyoto-bet-amount`)
     3) Center pot (`centerPot` + architectural `.kyoto-pot-plate`, NO rounded pill).
3. Run `build-asset-checker` (`haiku`) to verify `tsc --noEmit`, `vitest`, and `npm run build`.
4. Run `/visual-qa` to inspect Pass 1 side-by-side against `preview/kyoto-indigo-live-blueprint.html`.
