# Kyoto Indigo — Architectural Split-Screen Lobby Spec (1:1 Blueprint)

## Goldene Referenzen im Repo
1. **Interaktive 1:1-Code-Vorlage:** `preview/kyoto-lobby-live-blueprint.html`
2. **Visuelle Art-Direction-Referenz:** `docs/references/kyoto-lobby-target.webp`
3. **Fertiges Stylesheet & Presets:** `src/styles/kyoto-lobby.css` & `src/config/lobby-presets.json`

## Neue Lobby-Assets im Paket (`public/assets/`)
- `public/assets/textures/sumi-plaster-tile.webp` — nahtlos kachelbare matte japanische *Shikkui*-Putz-Mikrotextur für das rechte 36-%-Panel (und optional für In-Game-Drawers).
- `public/assets/textures/aizome-weave-tile.webp` — nahtlos kachelbare gewebte *Aizome*-Leinen-Textur für aktive Modus-/Blind-Kacheln.
- `public/assets/textures/washi-grain-overlay.webp` — ultrafeine Washi-Faser-Textur.
- `public/assets/ui/icons/*.svg` — 8 maßgeschneiderte `1.4px`-Architektur-Haarlinien-Icons (`chevron-down`, `copy`, `check`, `lock`, `clock`, `users`, `arrow-right`, `sliders`) statt generischer Lucide-Icons.

## Verbindliche Umsetzungsregeln
- **KEINE** zentrierte SaaS-Modal-Card, **KEIN** `backdrop-filter`, **KEINE** `rounded-full`-Pillen, **KEIN** Gold/Messing/Smaragd.
- **Links 64 %:** Echter, angeschnittener Kyoto-Tisch aus den vorhandenen Raster-WebPs (`floor-stone.webp`, `table-topdown.webp`, `stool-topdown.webp`, `club-emblem.webp`, `card-back.webp`, `cards/4color/AS.svg`, `KD.svg`, `chips/clay-*.webp`), der live und geschmeidig auf `Plätze (2/4/6/8/9)` und `Blinds (5/10..50/100)` reagiert.
- **Rechts 36 %:** Randloses Vollhöhen-Panel mit `sumi-plaster-tile.webp` + `1px`-Hinoki-Trennlinie links, zwei Haarlinien-Tabs (`NEUER TISCH` / `BEITRETEN`), `CASUAL` / `COMPETITIVE · PHASE 2`, 4 Blind-Kacheln aus `lobby-presets.json`, zusammenhängender Sitz-Segmentleiste, eingeklappten `Feineinstellungen` (Start-Stack, Zug-Timer, Passwort) und genau einem Kyoto-Zinnober-CTA (`#B83B2A`).
- **Tab `BEITRETEN`:** Großes Code-Feld mit Smart Paste (extrahiert `CLUB-XXXXX` automatisch aus eingefügten Einladungs-URLs) + max. 2 `Zuletzt gespielt`-Zeilen aus `localStorage`.
- **Kompatibilität:** Alle bestehenden Raum-Erstellungs-, Beitritts-, Passwort- und `/room/CLUB-XXXXX`-Routen bleiben 100 % intakt.
