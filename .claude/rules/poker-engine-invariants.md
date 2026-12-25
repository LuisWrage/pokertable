---
paths:
  - "party/**"
  - "worker/**"
  - "migrations/**"
  - "shared/engine/**"
  - "tests/**"
---
# What the server must never do

- Never send the deck or another player's hidden cards. Every state goes through `sanitizeStateForPlayer()`, every public board and showdown through the code that already hides cards nobody has shown.
- Never act on a `game:action` that fails `isActionIdempotentValid(handId, actionSeq)`.
- Every message from a browser is checked in `party/clientMessages.ts` before it reaches the table: type, whole numbers, limits, right seat, right person.
- Chips are never created or lost: the sum of stacks and pot is the same after every action (`tests/handSimulation.test.ts`).
- A settled hand reaches the ledger exactly once. The guard (files 0005 to 0007 in `migrations/global/`) and the receipts in the room outbox stay in place.
- Migrations that ran are never changed.
- Buy-ins and finished hands keep going through the `EconomyAdapter` (`createCasualEconomyAdapter()`, `CompletedHandRecord`), the seam for the plans in `docs/ECONOMY_ROADMAP.md`.
- After a change in `party/`, `worker/` or `shared/engine/`: `npm test`.
