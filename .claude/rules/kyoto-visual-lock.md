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
  - NO `rounded-full` status pills (`CASUAL`, `POT 30`, `24s`, `Check`) — use `2px–3px` corners + `1px solid var(--hairline)`.
  - NO dashed circular timer ring — use flush `2.2px` SVG `stroke-dashoffset` arc (`.kyoto-turn-svg`).
  - NO native OS emojis — use Washi Sumi `.webp` stickers only.
- **Typography & Numbers:** `Shippori Mincho` (display), `Instrument Sans` (UI), `IBM Plex Mono` with `font-variant-numeric: tabular-nums` on every stack, bet, pot, and timer.
