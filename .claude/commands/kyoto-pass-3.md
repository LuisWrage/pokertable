---
description: Pass 3 — Floating Corner HUD, Compact Action Console, Pre-Actions, Hand Strength & 8-Sticker Kyoto Washi Reaction Tray
---
Execute **Pass 3** ONLY (do NOT touch `party/` or `src/engine/`):

1. Delegate to `hud-interaction-designer` (`sonnet`) to replace all remaining SaaS chrome with the Kyoto Indigo Game HUD from `preview/kyoto-indigo-live-blueprint.html`:
   - **Delete** the full-width top navbar and **delete** the full-width bottom "Nicht am Zug" footer bar.
   - **Top-Left Floating Plate (`.kyoto-hud-tl`):** Kyoto Kamon (`/assets/raster/club-emblem.webp`), room code, blinds, 1-click invite copy with subtle toast, and `BB` toggle.
   - **Top-Right Floating Controls (`.kyoto-hud-tr`):** Compact `34px` architectural icon buttons (`2px` radius, `1px` hairline) for Audio, Sticker Mute, Ledger Drawer, and Host Drawer.
   - **Bottom-Left (`.kyoto-hud-bl`):** Washi sticker trigger button (`E` / click own stool / keys `1`–`8`) opening the 4×2 architectural tray with all 8 Washi Sumi stickers (`/assets/emojis/*.webp`), plus calm Hero Hand-Strength readout.
   - **Bottom-Right:** When Hero is idle -> ONLY two sleek pre-action toggles (`Check / Fold`, `Auto-Check`). When Hero acts -> compact `.kyoto-action-dock` with context bet presets, hairline Hinoki slider, and 3 crisp buttons (`Fold`, `Call`, and Vermilion `#B83B2A` `Raise`).
   - Update `index.html` with Google Fonts (`Shippori Mincho`, `Instrument Sans`, `IBM Plex Mono`), `/favicon.png`, `/apple-touch-icon.png`, and `/og-share.jpg`.
2. Run `build-asset-checker` (`haiku`) and final `/visual-qa`.
