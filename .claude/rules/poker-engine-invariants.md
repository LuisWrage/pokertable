---
paths:
  - "party/**"
  - "src/engine/**"
  - "tests/**"
---
# Poker Engine & Anti-Cheat Invariants

- Never expose `deck` or opponent `serverHoleCards` over WebSocket — ALWAYS pass state through `sanitizeStateForPlayer()`.
- Never bypass `isActionIdempotentValid(handId, actionSeq)` on `game:action`.
- Keep `RoomConfig.mode = 'casual'`, `createCasualEconomyAdapter()`, and `CompletedHandRecord` logging intact for Phase 2 (`docs/ECONOMY_ROADMAP.md`).
- Run `npx vitest run` after any change in `party/` or `src/engine/`.
