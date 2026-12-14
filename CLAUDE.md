# Kyoto Indigo Poker Club — Orchestrator Playbook

## Rule Precedence (Strict — Never Violate)
1. **Visual Truth:** `preview/kyoto-indigo-live-blueprint.html` + `docs/KYOTO_INDIGO_VISUAL_LOCK.md`
2. **Engine & Protocol Truth:** `src/types/protocol.ts` + `src/engine/pokerEngine.ts` (DO NOT rewrite working server/engine logic during UI passes!)
3. **Phase Scope:** Build 1 = Casual Multiplayer MVP only (`RoomConfig.mode = 'casual'`, `createCasualEconomyAdapter()`). Phase 2 (Club-Coins) lives in `docs/ECONOMY_ROADMAP.md` — keep hooks intact, do NOT build Auth/DB/Shop yet.

## Core Commands
- Unit tests: `npx vitest run`
- Typecheck: `npx tsc --noEmit`
- Build: `npm run build`
- Visual Verification (Golden Blueprint vs Live App): `node scripts/visual-verify.mjs http://localhost:5173`
- Deterministic Anti-Slop Check: runs automatically via `.claude/settings.json` PostToolUse hook (`exit 2` blocks banned slop patterns).

## Top-1% Workflow Protocol
1. **Plan Mode First (`Shift+Tab`):** Before writing UI code, inspect `preview/kyoto-indigo-live-blueprint.html` and confirm the exact file plan.
2. **Section-by-Section Passes (NO One-Shot Overhaul):**
   - Run `/kyoto-pass-1` (Tabletop, Basalt Floor, Hinoki Oval, Board Slots, Washi 4-Color Cards & Real 2.5D Clay `<ChipStack/>` in all 3 zones).
   - Run `/visual-qa` -> inspect `.claude/qa-screenshots/blueprint-1440.png` vs `live-1440.png` side-by-side -> fix deltas -> **`/clear`**.
   - Run `/kyoto-pass-2` (Hinoki Stools, Flush SVG Turn-Timer Arc, Ceramic Dealer Puck, Collision-Free 2–9 Geometry) -> `/visual-qa` -> **`/clear`**.
   - Run `/kyoto-pass-3` (Delete SaaS Navbar & "Nicht am Zug" Footer, Floating Corner HUD, Compact Action Console, Pre-Actions, Hand Strength, 8-Sticker Washi Emoji Tray) -> `/visual-qa`.
3. **Two-Correction Reset Rule:** If a visual bug takes more than 2 tweaks, stop, switch to Plan Mode or `/clear` with a crisp spec instead of accumulating noisy history.
4. **Compounding Engineering:** After any human visual correction, add a 1-line rule to `.claude/rules/kyoto-visual-lock.md` so the mistake never recurs.

## Subagent Roster (`.claude/agents/`)
- `art-director` (`opus`) — Enforces Kyoto Indigo tokens, geometry & pass plans.
- `table-craft-engineer` (`sonnet`) — Owns `src/components/table/**` (table, `<ChipStack/>`, stools, cards, timer).
- `hud-interaction-designer` (`sonnet`) — Owns `src/components/hud/**`, `src/components/lobby/**`, `src/App.tsx`.
- `visual-qa-critic` (`opus`, Read-Only) — Compares actual Playwright PNG screenshots against `blueprint-1440.png`.
- `poker-server-architect` (`opus`) — Owns `party/**`, `src/engine/**`, `tests/**` (untouched during UI passes).
- `build-asset-checker` (`haiku`, Read-Only) — Fast asset, Vitest, `tsc` & build verification.
- `Explore` (`haiku`, Read-Only) — Fast codebase search preserving Opus quota.
