---
description: Closed-Loop Multimodal Visual QA — Capture Playwright screenshots and compare side-by-side against Kyoto Blueprint
---
Execute the mandatory visual verification loop:

1. Ensure the Vite dev server is running (or start it briefly in background) and run:
   `node scripts/visual-verify.mjs http://localhost:5173`
   (If Playwright is not yet installed, run `npm i -D playwright && npx playwright install chromium` once.)
2. Spawn `visual-qa-critic` (`opus`, Read-Only) and instruct it to:
   - Read `.claude/qa-screenshots/report.json`
   - Visually inspect `.claude/qa-screenshots/blueprint-1440.png` side-by-side with `.claude/qa-screenshots/live-1440.png`, `live-1280.png`, and `live-mobile-844.png` using the `Read` tool!
   - Grade against the 10-point Kyoto Indigo Visual Lock rubric.
3. If `visual-qa-critic` returns `REJECT`, route every blocker directly to `table-craft-engineer` or `hud-interaction-designer`, re-run `node scripts/visual-verify.mjs`, and repeat until `APPROVE`.
