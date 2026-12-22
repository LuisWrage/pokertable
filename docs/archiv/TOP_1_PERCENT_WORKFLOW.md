# Top-1% Claude Code Workflow — So holst du Studio-Qualität heraus

Dieses Paket setzt die bewährten Ende-2026-Workflows der besten Claude-Code-Teams direkt im Repo um:

1. **Deterministische Harness-Hooks statt Hoffnung (`.claude/settings.json` + `scripts/anti-slop-guard.mjs`):**
   - `CLAUDE.md` ist nur probabilistischer Kontext; nach Compaction driften Modelle sonst zurück zu Glassmorphism, Pillen oder alten Farben.
   - Unser `PostToolUse`-Hook prüft jede bearbeitete Datei in `src/components/**` und `src/styles/**` automatisch und blockiert Verstöße mit **Exit Code 2**, sodass Claude sie sofort korrigieren muss.
2. **Closed-Loop Visual Verification — „Give Claude Eyes“ (`scripts/visual-verify.mjs` + `/visual-qa`):**
   - Claude prüft UI nicht blind im Code, sondern rendert per Playwright `blueprint-1440.png` und die Live-App auf `1440×900`, `1280×720` und `844×390` (Mobile Landscape), prüft auf kaputte Bilder sowie Karten-/Hocker-Kollisionen und lässt `visual-qa-critic` (`opus`) die PNGs multimodal nebeneinander bewerten.
3. **Schlanke `CLAUDE.md` (< 100 Zeilen) + path-gescopte `.claude/rules/`:**
   - Hält den Basis-Kontext klein und verhindert „Context Rot“ ab 65 % Kontext-Auslastung.
4. **Sektion-für-Sektion-Slash-Commands + `/clear`-Hygiene:**
   - Statt eines riesigen One-Shot-Prompts arbeitest du gezielt in 3 kurzen, prüfbaren Durchgängen:
     1. **Plan Mode** (`Shift+Tab`) → `/kyoto-pass-1` → `/visual-qa` → Commit → **`/clear`**
     2. **Plan Mode** (`Shift+Tab`) → `/kyoto-pass-2` → `/visual-qa` → Commit → **`/clear`**
     3. **Plan Mode** (`Shift+Tab`) → `/kyoto-pass-3` → `/visual-qa` → Commit
   - **2-Korrekturen-Regel:** Wenn ein visuelles Detail nach 2 Nachbesserungen nicht sitzt, nicht weiterdiskutieren — `/rewind` oder `/clear`, Ursache in `.claude/rules/kyoto-visual-lock.md` ergänzen („Compounding Engineering“) und frisch ausführen.
