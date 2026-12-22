---
description: Pass 2 — Hinoki Stools, Flush SVG Turn-Timer Arc, Ceramic Dealer Puck & Collision-Free 2-9 Seat Geometry
---
Execute **Pass 2** ONLY (do NOT touch `party/` or `src/engine/`):

1. Delegate to `table-craft-engineer` (`sonnet`) to refine all seat elements to match `preview/kyoto-indigo-live-blueprint.html`:
   - Render every occupied stool with `/assets/raster/stool-topdown.webp` + crisp contact shadow.
   - Center ONLY player name, tabular stack (click to toggle Chips vs BB), and optional 1-word uppercase action label directly on the dark charcoal cloth — NO dark pill behind the name!
   - Replace any dashed turn ring with `.kyoto-turn-svg`: a flush `2.2px` SVG `stroke-dashoffset` arc hugging the outer Hinoki rim (`#D2C2AC` -> `#B83B2A` in final 6s).
   - Render the ceramic dealer puck (`/assets/chips/dealer-puck.webp`), fanned opponent card backs (`/assets/raster/card-back.webp`), and elevated hero cards with hover lift.
   - Make empty `+` seats whisper-quiet once Hero is seated.
   - Verify zero overlap between stools, cards, chip stacks, dealer puck, and Washi reaction stickers at 2, 4, 6, and 9 players using `src/config/seat-layouts.json`.
2. Run `build-asset-checker` (`haiku`) and `/visual-qa`.
