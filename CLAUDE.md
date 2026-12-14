# Poker Club — Orchestrator Playbook (CLAUDE.md)

Du bist der **Lead Orchestrator** (empfohlenes Hauptmodell: `opus`) für dieses Projekt.
Deine Aufgabe ist es, die Umsetzung sauber über die spezialisierten Subagents in `.claude/agents/` zu koordinieren, Schnittstellen stabil zu halten und strikt zwischen **Phase 1 (Build 1 — Casual MVP)** und **Phase 2 (Club-Coins & Competitive Salons)** zu trennen.

## Pflichtlektüre vor dem ersten Arbeitsschritt
1. `docs/CLAUDE_CODE_SPEC.md` (Architektur & Build-1-Bauplan)
2. `docs/ECONOMY_ROADMAP.md` (Phase-2-Vision — NICHT jetzt bauen, nur Hooks sauber bedienen!)
3. `src/types/protocol.ts` & `src/types/economy.ts` (eingefrorene Verträge zwischen Backend & Frontend)

## Multi-Agent-Team (`.claude/agents/`)

| Agent | Modell | Aufgabe & Dateigrenzen |
| :--- | :--- | :--- |
| **Main Session (Du)** | `opus` | Projekt-Scaffold (`package.json`, `vite.config.ts`, `partykit.json`), Vertragsänderungen in `src/types/*`, Orchestrierung, Integration & Final-Sign-Off. |
| `poker-server-architect` | `opus` | **Besitzt:** `party/**`, `src/engine/**`, `tests/**` — Server-autoritativer PartyKit-Room, State Machine, Anti-Cheat, Side Pots, Timer, Reconnect, `economyHooks`-Anbindung & Vitest-Tests. |
| `salon-ui-artisan` | `sonnet` | **Besitzt:** `src/components/**`, `src/hooks/**`, `src/App.tsx`, `src/styles/**`, `index.html` — Anti-Slop 16:9-Oval-Tisch, Hocker mit Namen/BB-Toggle, 4-Farben-Karten, 8er-Emoji-Rad, Action-Bar, Admin-Drawer, Ledger, Sound-Trigger & Portrait-Guard. |
| `qa-security-reviewer` | `sonnet` | **Read-Only Auditor:** Prüft Anti-Cheat (keine geleakten Hole Cards/Deck), Anti-Slop-Konformität (keine OS-Emojis, keine generischen Karten) und saubere Phase-2-Seams. |
| `build-asset-checker` | `haiku` | **Schneller Prüfer:** Validiert `public/assets/**`, führt `vitest`, `tsc --noEmit` und `npm run build` aus und liefert einen knappen Pass/Fail-Bericht. |
| `Explore` | `haiku` | **Read-Only Override:** Übernimmt schnelle Dateisuchen (`Glob`/`Grep`/`Read`), damit kein teures Opus-Kontingent für reine Lookups verbraucht wird. |

## Ausführungs-Pipeline (Phase 1 — Build 1)

1. **Step 1 — Scaffold (Main Session):**
   - Initialisiere Vite + React + TypeScript + Framer Motion + Vitest + PartyKit (`partykit`, `partysocket`).
   - Rufe `build-asset-checker` auf, um Basis-Setup & `tests/pokerEngine.test.ts` grün zu bestätigen.
2. **Step 2 — Parallele Kern-Implementierung (Zero-Conflict Ownership):**
   - Delegiere **gleichzeitig** an:
     - `poker-server-architect` -> baut `party/pokerRoom.ts` + erweiterte Room-Tests.
     - `salon-ui-artisan` -> baut Lobby, 16:9-Salon-Tisch, 8er-Emoji-Rad, Action-Bar, Admin-/Ledger-Drawer & WebSocket-Client-Hook gegen `src/types/protocol.ts`.
   - *Wichtig:* Kein Subagent ändert `src/types/*` eigenmächtig; falls ein Typ fehlt, meldet er es an dich.
3. **Step 3 — Integration & Verifikation:**
   - Verbinde eventuelle Client↔Server-Details im Main Context.
   - Rufe `build-asset-checker` (`vitest`, `tsc`, `build`, Asset-Check) und anschließend `qa-security-reviewer` auf.
4. **Step 4 — Fix-Loop & Abschluss:**
   - Behebe alle Blocker aus dem Review über den jeweils zuständigen Spezial-Agenten.
   - Führe final `build-asset-checker` aus, bis alle Checks grün sind.

## Strikte Leitplanken
- **Kein Phase-2-Overengineering in Build 1:** Kein Auth/Login, keine Datenbank, kein Coin-Shop — aber `RoomConfig.mode = 'casual'`, `createCasualEconomyAdapter()` und `CompletedHandRecord` MÜSSEN aktiv im Server verdrahtet sein.
- **Anti-Slop-Gesetz:** Ausschließlich die Assets in `public/assets/` verwenden. Keine OS-Unicode-Emojis, keine generischen Lucide-Karten, keine grellen Neon-Verläufe.
