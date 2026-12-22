---
description: Take pictures of the screens that changed and judge them against the visual rules
---
1. `npx vite build`, then serve it: `npx vite preview --port 4173` (in the background; stop it at the end).
2. Pictures: `node scripts/qa/gallery.mjs 393x852,852x393,1440x900 <scenes> now`. Scene names stand in the script; `blueprint`
   takes the drawn benchmark. They land in `.claude/qa-screenshots/now/<scene>/<size>.png`.
3. Let `visual-qa-critic` read them against `.claude/rules/kyoto-visual-lock.md`.
4. Fix the cause of every finding, take the same pictures again and compare. If a second try does not solve it, stop and
   think about the cause instead of adding a third correction.
5. Run the checks of the area you touched: `node scripts/qa/run-all.mjs <word>`.
