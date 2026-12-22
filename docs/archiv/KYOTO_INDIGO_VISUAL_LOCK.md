# Kyoto Indigo (03) — Visual Lock & Pixel-Parity Contract

## Goldene 1:1-Referenz
Öffne `preview/kyoto-indigo-live-blueprint.html` im Browser (`1440×900`).
Die Live-React-App muss diesem Blueprint in Materialität, Licht, Proportionen, Chip-Stapeln und Zurückhaltung **1:1 entsprechen**.

## Warum 2.5D-Photoreal-Sprite-Compositing (und kein flat CSS / kein WebGL-Overhead)
- Alle physischen Materialien (Basalt-Boden, Hinoki-Holz, Aizome-Indigoleinen, unglasierte Steingut-Chips, Keramik-Dealer-Puck, handgepinselte Washi-Sumi-Sticker) werden als vorgerenderte, maßstabsgetreue Alpha-WebPs aus derselben diffusen Galerie-Lichtwelt geladen.
- Echte 2.5D-Chip-Tiefe entsteht durch `src/utils/chipBreakdown.ts` (`-2.6px` vertikaler Versatz je Chip + `2.3px` massive Ton-Kante + deterministischer Mikro-Versatz + weicher Bodenschatten).
- Ein subtiler radialer Deckenlicht-Overlay (`.kyoto-viewport::before`) + zweistufige Kontaktschatten verschmelzen alle Layer zu einem einzigen, stimmigen Studio-Bild.

## Komplette Asset-Liste (100 % optimiert in `public/`)
- `public/assets/raster/`: `floor-stone.webp` (+ `floor-wood.webp`), `table-topdown.webp`, `stool-topdown.webp`, `card-back.webp`, `club-emblem.webp`, `club-emblem.svg`
- `public/assets/chips/`: `clay-1.webp`, `clay-5.webp`, `clay-25.webp`, `clay-100.webp`, `clay-500.webp`, `clay-1000.webp`, `dealer-puck.webp` (+ SVG-Fallbacks)
- `public/assets/emojis/`: `laugh.webp`, `sweat.webp`, `thinking.webp`, `cool.webp`, `fire.webp`, `clap.webp`, `salt.webp`, `skull.webp`
- `public/assets/cards/4color/`: 52 Kyoto-Washi-4-Farben-Karten (`2C.svg` .. `AS.svg`)
- `public/`: `favicon.png`, `apple-touch-icon.png`, `og-share.jpg`
