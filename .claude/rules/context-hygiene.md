# Context Hygiene & Session Discipline

- Keep main session focused on orchestration; delegate verbose searches to `Explore` (`haiku`) and build/test runs to `build-asset-checker` (`haiku`).
- Between Passes (`/kyoto-pass-1` -> `/kyoto-pass-2` -> `/kyoto-pass-3`), prefer `/clear` once a pass is visually approved and committed, or steer `/compact` explicitly ("Preserve pass status and open visual QA blockers").
- Never guess whether CSS looks right from source code alone — ALWAYS verify with `node scripts/visual-verify.mjs` and inspect the screenshots in `.claude/qa-screenshots/`.
