# CLAUDE CODE PRODUCTION BLUEPRINT (v5 — Multi-Agent Ready + Build 1 & Phase 2)

Du baust eine produktionsreife, hochästhetische Echtzeit-Multiplayer-Poker-Webapp (No-Limit Texas Hold'em) für private Freundesrunden.

---

## 0. SCOPE-ABGRENZUNG (ZUERST LESEN!)

Dieses Projekt hat zwei klar getrennte Ausbaustufen:
- **PHASE 1 (JETZT BAUEN — Build 1 MVP):** Vollständig spielbare, polierte **Casual-Multiplayer-App** ohne Login-Zwang, ohne Datenbank, ohne Coin-Shop. Ziel: Freunde schicken sich einen Link und spielen sofort fehlerfrei und ästhetisch Poker.
- **PHASE 2 (SPÄTER — siehe `docs/ECONOMY_ROADMAP.md`):** Persistente **Club-Coins**, **Competitive Salons** (5 Stakes-Tiers), Daily-Rewards, GTO-Spot-Mini-Game, Session-Skill-Boni, Club-Jackpot-Rake und kosmetischer Shop.

**Wichtig für Build 1:** Baue KEIN Auth-System, KEINE Datenbank und KEINEN Shop in Build 1 — aber nutze von Anfang an die vorbereiteten Weichen (`RoomConfig.mode = 'casual'`, `createCasualEconomyAdapter()`, `CompletedHandRecord`), damit Phase 2 später ohne Engine-Rewrite andocken kann.

---

## 0b. Multi-Agent-Orchestrierung (`.claude/agents/` + `CLAUDE.md`)

Dieses Projekt ist nativ für Claude Codes Subagent-System vorkonfiguriert:
- **Lead Orchestrator (`CLAUDE.md`, Hauptsession auf `opus`):** Plant, hält `src/types/*` stabil und delegiert sauber an Spezialisten.
- **`poker-server-architect` (`opus`, `effort: high`):** Baut & testet `party/**`, `src/engine/**`, `tests/**` (höchste Logik- & Anti-Cheat-Präzision).
- **`salon-ui-artisan` (`sonnet`, `effort: high`):** Baut das komplette Anti-Slop-Frontend (`src/components/**`, `src/hooks/**`, `src/styles/**`) parallel zum Server-Agenten ohne Dateikonflikte.
- **`qa-security-reviewer` (`sonnet`, `effort: high`, Read-Only):** Prüft Anti-Cheat, Poker-Regeln, Anti-Slop-Design und Phase-2-Seams.
- **`build-asset-checker` (`haiku`, `effort: low`, Read-Only):** Führt `vitest`, `tsc`, `build` und Asset-Inventar extrem schnell & günstig aus.
- **`Explore` (`haiku`, `effort: low`, Read-Only):** Überschreibt den eingebauten Explore-Agenten, damit Dateisuchen kein Opus-Kontingent verbrennen.

## 1. Vorhandene Module im Paket (DIREKT NUTZEN — NICHT neu erfinden!)

| Datei | Zweck |
| :--- | :--- |
| `src/engine/pokerEngine.ts` | Server-autoritative Kern-Engine: kryptografisches Fisher-Yates-Mischen, 7-Card-Evaluator (inkl. Wheel Straight), Multi-Way-Side-Pots + Odd-Chip-Regel, Short-All-In/Min-Raise, Heads-Up-Regel, Idempotenz-Guard & Anti-Cheat-Filter (`sanitizeStateForPlayer`). |
| `src/engine/economyHooks.ts` | `EconomyAdapter`-Interface + `createCasualEconomyAdapter()` für Build 1 + geprüfte Phase-2-Helper (`calculateNoFlopNoDropRake`, `canEnterStakeTier`, `calculateHouseRefillAmount`). |
| `tests/pokerEngine.test.ts` | Vitest-Testsuite für Engine- & Economy-Edge-Cases (muss jederzeit grün sein!). |
| `src/types/protocol.ts` | Vollständiger Client↔Server-WebSocket-Vertrag (inkl. `mode`, `tierId`, `actions`-Log, Admin-Befehle, Ledger, Reconnect, Show One/Both, Emojis). |
| `src/types/economy.ts` | Phase-2-Datenmodelle (`GameMode`, `StakeTierConfig`, `WalletSummary`, `CompletedHandRecord`, `EconomyAdapter`). |
| `src/audio/soundEngine.ts` | Zero-Dependency Web-Audio-API-Soundmodul (8 trockene Salon-Sounds). |
| `src/utils/assetPreloader.ts` | Lobby-Preloader für flackerfreies Laden (WebP mit PNG/JPG-Fallback). |
| `src/config/seat-layouts.json` | Oval-kalibrierte Sitzkoordinaten (2–9 Spieler). |
| `src/config/emojis.json` | Symmetrisches 8er-Radialmenü (`0°..315°`, Shortcuts `1`–`8`). |
| `src/config/stake-tiers.json` | 5 Salon-Tiers für Phase 2 (in Build 1 optional nur als „Coming Soon“-Preview oder ungenutzt). |
| `src/styles/design-tokens.css` | Salon-Farbpalette, Keyframes, 44px-Touch-Targets & Mobile-Portrait-Guard. |
| `scripts/optimize-assets.mjs` | Konvertiert `raw-assets/` -> optimierte WebPs + `favicon.png`, `apple-touch-icon.png` und `og-share.jpg`. |
| `docs/ECONOMY_ROADMAP.md` | Vollständige Spezifikation für Phase 2 (Club-Coins & Competitive Mode). |

---

## 2. Schritt-für-Schritt-Umsetzungsplan für Claude Code (Build 1)

Arbeite exakt in dieser Reihenfolge:

1. **Projekt-Setup & Test-Baseline:**
   - Initialisiere Vite + React + TypeScript + Framer Motion + Vitest + PartyKit (`partykit`, `partysocket`).
   - Stelle sicher, dass `npx vitest run` auf `tests/pokerEngine.test.ts` sofort grün durchläuft.
2. **PartyKit-Multiplayer-Server (`party/pokerRoom.ts`):**
   - Implementiere den zustandsbehafteten Tisch-Room auf Basis von `src/engine/pokerEngine.ts` und `src/types/protocol.ts`.
   - Injiziere `createCasualEconomyAdapter()` in den Room:
     - `seat:join` / Rebuy -> ruft `economy.onPlayerBuyIn(...)` auf.
     - `seat:leave` -> ruft `economy.onPlayerCashOut(...)` auf.
     - Hand-Ende -> berechnet Rake via `economy.calculateRake(...)` (0 in Casual), baut ein `CompletedHandRecord` (inkl. `actions[]`, `sawFlop`, `winners`) und ruft `economy.onHandCompleted(record)` auf.
   - **Anti-Cheat:** Sende bei jedem Broadcast pro WebSocket-Verbindung ausschließlich `sanitizeStateForPlayer(state, connPlayerId)`.
   - **Idempotenz:** Verwerfe `game:action`, wenn `isActionIdempotentValid(...)` fehlschlägt.
   - **Turn-Timer & Disconnect:** Automatischer Check/Fold nach Timer-Ablauf; Spieler bleibt als `away` sitzen und kann via `playerId` + `seatToken` (`localStorage`) sofort in seine laufende Hand zurückkehren.
   - **Emoji-Rate-Limit:** Maximal 1 `emoji:send` alle 1,5 Sekunden pro Spieler.
3. **Visuelle Bühne & Lobby (Anti-Slop-Standard):**
   - **Keine** Neon-Verläufe, keine generischen Lucide-Karten, keine OS-Emojis. Nutze ausschließlich die Assets in `public/assets/`.
   - **Lobby:** Club-Wappen (`club-emblem.webp`), Modus-Badge (*Casual Tisch* aktiv; optional dezenter Hinweis *Competitive Club-Coins — demnächst*), Raum erstellen (Blinds, Startstack, Turn-Timer, optionales Passwort) -> Link `/room/CLUB-8K4P9` kopieren. Während der Lobby läuft `preloadClubAssets()`.
   - **16:9-Oval-Tisch:** `floor-wood.webp`, `table-topdown.webp`, Hocker (`stool-topdown.webp`) über `seat-layouts.json`. Spielername + Stack (per Klick zwischen Chips und `BB` umschaltbar) zentriert auf der Lederfläche. Aktiver Spieler erhält `turn-ring.svg`. Freie Plätze zeigen `empty-seat-marker.svg`.
   - **4-Farben-Karten & Chips:** `public/assets/cards/4color/{RANK}{SUIT}.svg`, Rückseite `card-back.webp`, Chips & Buttons aus `public/assets/chips/`.
   - **Action-Bar:** Kontext-Presets (Preflop `2.2x / 2.5x / 3x / All-In`; Postflop `33% / 50% / 75% / Pot / All-In`), Slider, Pre-Actions (`Check/Fold`, `Auto-Check`), Shortcuts (`F`, `C`, `R`, `E`, `1`–`8`), Sound-Feedback via `soundEngine.play(...)`.
   - **8er-Emoji-Rad:** Klick auf eigenen Hocker oder Taste `E` öffnet das Radialmenü aus `emojis.json`; Sticker poppen über `.emoji-bubble` am `emojiBubble`-Anker auf.
   - **Freundesrunden-Tools:** Host-Admin-Drawer (Pause/„Pizzapause“, Rebuy genehmigen, Blinds anpassen, Sit-Out, Kick), Session-Ledger-Drawer (Buy-In, Rebuys, Stack, Net-Profit + Letzte Hand), Show One / Show Both / Muck (4s Fenster nach Fold-Win), Sound- & Emoji-Mute im Header, Mobile `.portrait-guard`.
4. **Verifikation & Deployment-Vorbereitung:**
   - `npx vitest run` + `npm run build` ohne TypeScript-Fehler.
   - `index.html` mit `<link rel="icon" href="/favicon.png">`, `<link rel="apple-touch-icon" href="/apple-touch-icon.png">`, `<meta property="og:image" content="/og-share.jpg">`.
   - Kurze `README.md` mit den Befehlen für lokales Testen (`npm run dev` + `npx partykit dev`) und Deployment (`npx partykit deploy` + Vercel/Cloudflare Pages).
