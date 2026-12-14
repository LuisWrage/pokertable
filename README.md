# Poker Club (pokertable)

Echtzeit No-Limit Texas Hold'em für private Freundesrunden. Build 1 ist der Casual-MVP:
Tisch erstellen, Link teilen, sofort spielen. Kein Login, keine Datenbank.
Phase 2 (Club-Coins, Competitive Salons) ist in `docs/ECONOMY_ROADMAP.md` beschrieben.

## Lokal starten

```bash
npm install
npm run dev          # Vite (http://localhost:5173) + PartyKit (localhost:1999) parallel
```

Zum Testen mit mehreren Spielern den Tisch-Link in weiteren Browser-Fenstern öffnen
(für getrennte Identitäten ein privates Fenster oder ein anderes Browser-Profil nutzen,
da Sitzplatz-Token im `localStorage` liegen).

## Befehle

| Befehl | Zweck |
| :--- | :--- |
| `npm run dev` | Frontend und Multiplayer-Server lokal |
| `npm test` | Vitest (Engine- und Room-Tests) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | Typecheck + Produktions-Build nach `dist/` |
| `npm run optimize-assets` | Rohbilder aus `raw-assets/` in WebP, Favicon, Apple-Touch-Icon und OG-Bild umwandeln |
| `npm run deploy:party` | PartyKit-Server deployen (Schritt 4) |

## Aufbau

- `src/engine/` Server-autoritative Poker-Engine und Economy-Hooks (Phase-2-Weichen)
- `party/` PartyKit-Room: `pokerTable.ts` (Zustandsmaschine, Anti-Cheat, Timer, Reconnect, Limits), `pokerRoom.ts` (Transport)
- `src/types/` eingefrorene Verträge zwischen Client und Server
- `src/components/`, `src/hooks/`, `src/styles/` Salon-Oberfläche
- `public/assets/` alle Grafiken (nur diese verwenden)

## Rohbilder

Die 13 Rasterbilder (Tisch, Hocker, Kartenrücken, Boden, Wappen, 8 Sticker) gehören nach
`raw-assets/raster/` und `raw-assets/emojis/` (siehe `raw-assets/README.txt`), danach
`npm run optimize-assets`. Bis dahin zeigt die Oberfläche gestaltete CSS-Platzhalter.

## Konfiguration

- `VITE_PARTYKIT_HOST` Host des PartyKit-Servers (Standard: `<aktueller Host>:1999`)
