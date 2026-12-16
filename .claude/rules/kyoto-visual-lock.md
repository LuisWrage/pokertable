---
paths:
  - "src/components/**"
  - "src/styles/**"
  - "src/App.tsx"
  - "index.html"
---
# Kyoto Indigo (03) — Non-Negotiable Visual Rules

- **Golden Benchmark:** Every screen MUST match `preview/kyoto-indigo-live-blueprint.html` in color, spacing, shadow weight, and restraint.
- **2.5D Photoreal Sprites Only:** Floor (`/assets/raster/floor-stone.webp`), Table (`/assets/raster/table-topdown.webp`), Stool (`/assets/raster/stool-topdown.webp`), Card Back (`/assets/raster/card-back.webp`), Kamon (`/assets/raster/club-emblem.webp`), Clay Chips (`/assets/chips/clay-{1,5,25,100,500,1000}.webp`), Dealer Puck (`/assets/chips/dealer-puck.webp`), Washi Cards (`/assets/cards/4color/*.svg`), Washi Sumi Stickers (`/assets/emojis/*.webp`).
- **Hard Ban List (enforced by hook `scripts/anti-slop-guard.mjs`):**
  - NO green felt, walnut wood, brass, gold gradients, or neon glow.
  - NO `backdrop-filter` / `backdrop-blur` glassmorphism.
  - NO full-width top navbar and NO bottom "Nicht am Zug" footer box.
  - NO `rounded-full` status pills (`CASUAL`, `POT 30`, `24s`, `Check`) — use calm `6px` (controls, plaques, banners) / `8px` (panels, modals, popovers) corners, `4px` only for tiny felt tags, on tonal surfaces (`#161920` / `#1D212B` / active `#24344C`) with a near-invisible `rgba(255,255,255,0.08)` edge (luis, 2026-12-15).
  - NO dashed circular timer ring — use flush `2.2px` SVG `stroke-dashoffset` arc (`.kyoto-turn-svg`).
  - NO native OS emojis — use Washi Sumi `.webp` stickers only.
- **Typography & Numbers:** Fonts are self-hosted via `@fontsource` (imported in `src/main.tsx`), never Google Fonts. `Cormorant Garamond` only for the brand name, `DM Sans Variable` for every word (sentence case, no `text-transform: uppercase`, no wide tracking), `IBM Plex Mono` with `tabular-nums` only for real numbers and room codes (stack, bet, pot, timer).
- **No terminal tells:** no `[ CASUAL ]` bracket labels, no ALL-CAPS mono field labels, no box-in-box 1px frames around groups, no greyed-out Phase-2 teaser buttons in the lobby.
- **Light & motion:** every action light (check/call aizome, bet/raise vermilion `#C03D2B`, win jade `#34C77B`) uses the soft bell `0% 0/0.88 → 20% 0.92/1.03 → 100% 0/1.24` with multi-stop radial gradients; urgency phases cross-fade constant wave layers (450ms) and never restart an animation.
- **Shown cards are thrown onto the felt** (`TableShowCards`, landing spots from `scripts/compute-show-landing.mjs`); never flip them in place at the seat.
- **Hero sticker orbit:** stickers open only by clicking the hero's own name circle (never on hover), as a full 8-disc ring every 45deg from -67.5deg, and close when the mouse leaves the outer hit circle (130ms tolerance); the ranking treats the hero stool plus its orbit and every stool (+8px air) as no-go zones (luis, 2026-12-15).
- **3-zone table geometry:** cards, personal stacks and the dealer puck live on the felt ring between rail and betting line, bets inside the line on the seat's radial line, clear of board + pot; never hand-edit those anchors in `seat-layouts.json`, rerun `node --experimental-strip-types scripts/compute-zone-anchors.ts` (then `compute-show-landing.mjs`) and keep `tests/tableChipGeometry.test.ts` green (luis, 2026-12-16).
- **Settings toggles:** every on/off setting uses `KyotoSwitchRow`/`KyotoSwitch` (`src/components/ui/KyotoSwitch.tsx`, 44x26 capsule, jade `#3D946B` when on); the capsule is the one deliberate exception to the no-pill rule, never build a boxy switch again (luis, 2026-12-16).
- **Drawers (Host-Steuerung, Session-Ledger):** solid `#111318` basalt side sheet without texture, DM Sans 700 20px titles, 32px icon close, section labels 12px `#858E9D`, grouped content in `#171A21` cards (10px radius, `rgba(255,255,255,0.06)` edge) on a 20px gap instead of `<hr>` rules, one light primary button per group; styles live in `src/styles/kyoto-drawers.css` (luis, 2026-12-16).
- Mobile portrait: every street bet stays on its owner's side right at the owner's cards (never clumped mid-table, any two bet anchors >= 44px apart at 360px); the dealer puck lies fully on the blue felt inside the white line.
- Mobile portrait: seat callouts float above the tile (never over card backs); the sticker menu is a solid 4x2 tray above the hero cards (z-index 90) with its own 38px trigger beside the hero tile.
- Small opponent card backs (<= 45px) use `/assets/cards/card-back-mini.svg` (`PtCard mini`), never the detailed kumiko raster; turn rings stay mounted and cross-fade (`utils/turnHandoff.ts`), never mount/unmount hard.
- Screen-edge glow pulses swell softly (>=220ms sine rise, >=600ms exhale) and overlay instead of restarting; never a hard switch (luis 2026-12-16: the short pulse looked jerky and cheap on the phone).
