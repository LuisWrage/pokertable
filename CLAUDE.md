# Poker Club

Real-time No-Limit Texas Hold'em in the browser for 2 to 9 players, German interface, live at
https://pokertable.pokertable.workers.dev. The owner, luis, does not program: explain in simple German, decide technical
questions yourself, and ask only where money, law, deleting data or his own decisions are touched.

## What wins when two things disagree
1. Dated decisions by luis in `.claude/rules/kyoto-visual-lock.md`.
2. `.claude/rules/poker-engine-invariants.md`: what the server must never do.
3. The code. When a document says something else, correct the document.

`docs/ARCHITEKTUR.md` explains how the parts fit together. `docs/audit/AUDIT.md` holds the known weak spots and the
questions still open for luis. `docs/archiv/` is history: never take a rule from there.

## Commands
- `npm run dev`: the whole site on this computer (pages, server, login stand-in), http://localhost:5173
- `npm run check`: types, code rules, tests, build, the most important browser checks. GitHub runs it on every push.
- `npm test`, or one file: `npx vitest run tests/pokerEngine.test.ts`
- `node scripts/qa/run-all.mjs [word]`: browser checks on the finished build in `dist/`
- `node scripts/qa/gallery.mjs [sizes] [scenes] [tag]`: a picture of every screen, into `.claude/qa-screenshots/`

## How to work here
- Engine and server first get a test that shows the bug, then the fix.
- Look at pictures before and after a visual change, on a phone upright, a phone on its side and a desktop.
- Fix the cause where it arises. No correction layers, no `!important`, no timer as a patch, no special case for one
  screen size. A rule for a thing belongs into the file of that thing.
- Tests and files are named after what they contain. Comments explain what is, not what used to be broken.
- Never edit generated files: `src/config/seat-layouts.json` (`scripts/compute-zone-anchors.ts`, then
  `scripts/compute-show-landing.mjs`), the phone table pictures (`scripts/build-portrait-table.py`),
  the table skins (`scripts/build-table-skins.py`), the classic card faces (`scripts/build-classic-faces.mjs`), Floppy's pictures (`scripts/build-floppy.py`) and the league rims (`scripts/build-stool-rims.py`).
- Migrations that ran are never changed; a change is a new file in `migrations/`.
- Small commits, one topic each. Deploying (`npm run deploy`), migrations with `--remote` and merging need a clear yes
  from luis. A deploy ends the hands that are running at that moment.

## Agents in `.claude/agents/`
- `Explore`, `build-asset-checker`, `qa-security-reviewer`, `visual-qa-critic` only read and report.
- `poker-server-architect` changes `party/`, `worker/`, `migrations/`, `src/engine/` and their tests.
- `table-craft-engineer` changes the table, `hud-interaction-designer` everything around it, `art-director` the design values.
