# Poker Club

Real-time No-Limit Texas Hold'em in the browser for 2 to 9 players, German interface, live at
https://pokertable.pokertable.workers.dev. The owner, luis, does not program: explain in simple German, decide technical
questions yourself, and ask only where money, law, deleting data or his own decisions are touched.

## What wins when two things disagree
1. `DESIGN.md`: how everything looks, reads and moves. The only truth about the interface.
2. Dated decisions by luis in `.claude/rules/table-behaviour.md`: where things lie, what they do, in what order.
3. `.claude/rules/poker-engine-invariants.md`: what the server must never do.
4. The code. When a document says something else, correct the document.

`docs/ARCHITEKTUR.md` explains how the parts fit together. `docs/audit/AUDIT.md` holds the known weak spots and the
one list of questions still open for luis, `AUDIT-2.md` the second round. `docs/archiv/` is history: never take a rule from there.

## Commands
- `npm run dev`: the whole site on this computer (pages, server, login stand-in), http://localhost:5173
- `npm run check`: types, code rules, tests, build, the most important browser checks. GitHub runs it on every push.
- `npm run lint`: oxlint with types (forgotten awaits, imports across folders) and knip (unused files and exports), 5 s
- `npm test`, or one file: `npx vitest run tests/pokerEngine.test.ts`
- `node scripts/qa/run-all.mjs [word]`: browser checks on the finished build in `dist/`
- `node scripts/qa/gallery.mjs [sizes] [scenes] [tag] [read]`: a picture of every screen, into `.claude/qa-screenshots/`;
  `read` also measures the contrast of every text

## How to work here
- Code that the page and the server both need lives in `shared/`; `src/` never imports from `party/` or `worker/` and the other
  way round. Random numbers with a seed come from `shared/utils/seededRandom.ts` only.
- Engine and server first get a test that shows the bug, then the fix.
- Look at pictures before and after a visual change, on a phone upright, a phone on its side and a desktop.
- Fix the cause where it arises. No correction layers, no `!important`, no timer as a patch, no special case for one
  screen size. A rule for a thing belongs into the file of that thing.
- One component per job, from `src/components/ui/`. Colours, spacing, corners, type and durations only as tokens from
  `src/styles/design-tokens.css`. All components in all states: `/preview/bausteine.html` while `npm run dev` runs.
- Tests and files are named after what they contain. Comments explain what is, not what used to be broken.
- Never edit generated files: `src/config/seat-layouts.json` (`scripts/compute-zone-anchors.ts`, then
  `scripts/compute-show-landing.mjs`), the phone table pictures (`scripts/build-portrait-table.py`),
  the table skins (`scripts/build-table-skins.py`), the cards (`scripts/build-cards.py`), stools, floor and house table (`scripts/build-materials.py`), the type of the privacy page (`scripts/build-privacy-fonts.py`), Floppy's pictures (`scripts/build-floppy.py`), the pieces of the chat picture (`scripts/build-hand-preview.mjs`) and the league rims (`scripts/build-stool-rims.py`).
- Migrations that ran are never changed; a change is a new file in `migrations/`.
- Small commits, one topic each. Deploying (`npm run deploy`), migrations with `--remote` and merging need a clear yes
  from luis. A deploy ends the hands that are running at that moment.

## Agents in `.claude/agents/`
- `Explore`, `build-asset-checker`, `qa-security-reviewer`, `visual-qa-critic` only read and report.
- `poker-server-architect` changes `party/`, `worker/`, `migrations/`, `shared/engine/` and their tests.
- `table-craft-engineer` changes the table, `hud-interaction-designer` everything around it, `art-director` the design values.
