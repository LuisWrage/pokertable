# Design Overhaul Plan — Step 1 output (art-director)

Status: **binding for step 2**. It goes with `docs/UI_ART_DIRECTION_SPEC.md`, which keeps the final say on intent. This plan gives the exact numbers, the file ownership and the checks.
Inputs that were revised in this step: `src/styles/design-tokens.css` (tokens v2 "Salon Noir") and `src/config/seat-layouts.json` (geometry contract v2). Both are **frozen** for the implementers. If a value is wrong, report it; do not patch it.

---

## 0. Audit of the current build (screenshots in `/tmp/shots/before`)

| # | Finding | Cause | Fix owner |
|---|---|---|---|
| A | The table fills only about 58–67 % of the viewport width at 1440×900, and the hand-end screenshot shrinks the stage further. | `.poker-stage` width is `(100dvh − 250px) × 16/9`. The 250 px is reserved for the navbar and the footer bar. | table-craft (stage sizing) + hud (no more reserved bars) |
| B | A SaaS top navbar: a full-width black strip with a pill badge and 4 text buttons. | `RoomHeader.tsx` | hud |
| C | A 70 %-wide "Nicht am Zug" form footer, flat buttons and a browser slider. | `ActionBar.tsx` | hud |
| D | No player chip stacks. The pot is a black `rounded-full` pill with no chips. | `common/ChipStack.tsx` + `chipBreakdown()` in `game.ts` (max 7 loose chips) | table-craft |
| E | Opponent cards sit on the walnut/leather rail. The SB/BB pucks sit on card corners. Hero cards cut into the hero stool. The emoji covers a stool rim. | Old anchors in `seat-layouts.json` and `blindMarkerPos()` | art-director (done) + table-craft |
| F | The dashed 128 % `turn-ring.svg` plus a `24s` pill badge that collides with the stool. | `Seat.tsx` | table-craft |
| G | Pill soup: `.status-pill`, `.chip-label`, `.pot-display`, `.turn-secs`, `.mode-badge`, `.pill`, `.host-tag`. | `app.css` | both (new namespaces) |
| H | Hand-end flags show English hand names ("Two Pair") on a German UI. | server `lastActionLabel` | table-craft (mapping in §4.3) |

---

## 1. File ownership (zero-conflict split)

No file has two writers in step 2. Each agent creates new files only inside its own namespace.

| Path | Owner in step 2 | Notes |
|---|---|---|
| `src/styles/design-tokens.css` | **art-director (frozen)** | Read-only for implementers. |
| `src/config/seat-layouts.json` | **art-director (frozen)** | Read-only. Run the validator in §9 to prove it. |
| `src/styles/app.css` | **frozen** (legacy) | Nobody edits it. Its rules become inert because new code uses new class names. It is pruned in the integration step. |
| `src/styles/table.css` (new) | table-craft-engineer | Imported **only** from `src/components/table/TableStage.tsx` (`import '../../styles/table.css'`). Classes are `.pt-*` only. |
| `src/styles/hud.css` (new) | hud-interaction-designer | Imported **only** from `src/App.tsx` (`import './styles/hud.css'`). Classes are `.hud-*`, plus the legacy lobby, drawer and modal classes that the HUD owner's components use. |
| `src/components/table/TableStage.tsx`, `Seat.tsx`, `layout.ts` | table-craft | Rebuild in place. |
| `src/components/table/*` (new): `ChipStack.tsx`, `PotCluster.tsx`, `BetTag.tsx`, `HoleCards.tsx`, `BoardSlots.tsx`, `TurnTimerRing.tsx`, `ChipFlightLayer.tsx`, `showdown.ts`, `seatFlag.ts` | table-craft | The names are a suggestion. Any new file goes under `src/components/table/`. |
| `src/components/common/CardView.tsx`, `src/components/common/ChipStack.tsx` | table-craft | You may delete `common/ChipStack.tsx` once nothing imports it. |
| `src/components/table/RoomView.tsx`, `ActionBar.tsx`, `RoomHeader.tsx`, `EmojiWheel.tsx`, `ShowCardsPanel.tsx`, `JoinDialog.tsx`, `PasswordGate.tsx` | **frozen legacy** | Nobody edits them. hud rebuilds their functionality in `src/components/hud/`. They are deleted in the integration step. They must keep compiling, so **every new `TableStage` prop must be optional** (§5). |
| `src/components/hud/**` (new): `RoomShell.tsx`, `CornerPlaque.tsx`, `CornerControls.tsx`, `HudIcon.tsx`, `ActionConsole.tsx`, `BetSlider.tsx`, `PreActions.tsx`, `EmojiTrigger.tsx`, `EmojiWheel.tsx`, `ShowCardsBar.tsx`, `HandStrengthCaption.tsx`, `handStrength.ts`, `ToastStack.tsx`, `JoinDialog.tsx`, `PasswordGate.tsx` | hud | `RoomShell` replaces `RoomView`. Copy its logic verbatim (sounds, emoji cooldown, keyboard handling, show-panel trigger) and change only the presentation. |
| `src/App.tsx` | hud | Route `room` → `hud/RoomShell`, and import `hud.css`. |
| `src/components/lobby/**`, `src/components/drawers/**`, `src/components/common/Drawer.tsx`, `src/components/common/Emblem.tsx` | hud | |
| `src/components/common/game.ts`, `format.ts`, `Sticker.tsx` | **frozen shared** | Import them, never edit them. New helpers go in your own files. |
| `src/hooks/**`, `src/audio/**`, `src/utils/**`, `src/types/**`, `src/engine/**`, `party/**`, `tests/**`, `index.html`, `src/main.tsx` | **frozen** | `src/engine/pokerEngine.ts` (`evaluateHand`) may be imported read-only. It is pure and client-safe. |

CSS cascade: `main.tsx` loads tokens, then `app.css`, then `App` (which loads `hud.css`), then `TableStage` (which loads `table.css`). Both new files load after `app.css`. Because they use **new class names**, neither depends on overriding legacy rules. Neither file may style the other's namespace. Content placed in a table slot (§5) is styled by the agent that renders that content.

---

## 2. Stage and layout geometry (from `seat-layouts.json` → `stage`)

All anchors are the **visual centre** of their element. `x` is a % of stage width and `y` is a % of stage height. The stage is a fixed **16:9** box and a size container, so `1cqw` = 1 % of the stage width. Sizes are in cqw and are mirrored by the `--pt-*` tokens.

### 2.1 Stage sizing (table-craft, `.pt-stage`)
```css
.pt-stage {
  position: relative; container-type: inline-size; aspect-ratio: 16 / 9;
  width: min(calc(100vw - 2 * var(--stage-pad) - var(--pt-stage-reserve-x)),
             calc((100dvh - 2 * var(--stage-pad)) * 16 / 9));
  user-select: none; touch-action: manipulation; /* overflow: visible (lamp may bleed) */
}
```
Positioning belongs to the HUD shell (§4.1). Desktop: the shell centres the stage. Compact (`max-height:520px` landscape): the shell left-aligns it, and `--pt-stage-reserve-x` frees a 176 px right-hand rail.

Resulting stage sizes: **1440×900 → 1424×801**, **1280×720 → 1252×704**, **844×390 → 656×369** (left-aligned; the rail is x 668–838).

### 2.2 Table
- Image: `table-topdown.webp` (1920×802, aspect 2.394). Centre at x 50 %, **y 44.44 %**; width **84cqw**; height **62.38 %** of the stage height. Filter: `var(--filter-table)`.
- Measured image zones, in cqw from the table centre: leather outer radius 17.55, walnut from 14.45, felt from 11.55. The **brass betting line** is a stadium with radius ≈7.18 and centres at x 25.86 and x 74.06, y 44.09 % (`stage.bettingLine`).
- Table plus stools span **84–92 % of the stage width**, which is ≥ 97 % of the viewport width on desktop.

### 2.3 Centre of the felt
- **Board slots** (`stage.board.slots`): 5 slots at x = 38.4 / 44.2 / 50 / 55.8 / 61.6, **y 44.27 %**. Card width 5.2cqw, pitch 5.8cqw.
- **Pot**: per-layout anchors in `center[n]`.
  - Odd n (3, 5, 7, 9), no top-centre seat: `potPlaque` (46.3, 34.79) and `potChips` (53.7, 34.26). This is the "[POT 30][●●]" row centred above the board.
  - Even n (2, 4, 6, 8): the top-centre opponent's bet occupies x≈43–52 directly above the board. The pot row moves right: `potPlaque` (55.9, 34.79) and `potChips` (63.3, 34.26). That seat's `betTagSide` is `left`, so its row reads "[20][●●] [POT 30][●●●]".
- **Watermark** (`stage.watermark`): `club-emblem.webp`, 16cqw, centred on the board, `opacity .07`, `mix-blend-mode: soft-light`.
- **Table overlay** (`stage.tableOverlay`) = board centre. Used for the waiting text, the "Hand starten" button and the pause plaque.

### 2.4 Per-seat anchors (arrays `"2"`…`"9"`, slot 0 = hero at the bottom, slots increase clockwise on screen)

| Field | Element and footprint (cqw, w×h) | Notes |
|---|---|---|
| `stool` | Stool Ø 7.4 (hero 8.4). With the timer ring: Ø 8.6 (hero 9.5). | The name, stack text, status flag and seconds badge all stay **inside** this circle. |
| `cards` | Fanned hole-card pair, opponents 6.0×4.9, hero 10.0×8.0 (+0.6 hover lift). | Never on the leather rail. Never touching the stool. |
| `betChips` | Bet chip pile (max 2 columns) 3.8×2.8. | Always inside the betting line. |
| `betTagSide` | `"right"` / `"left"` / `"below"` | The brass amount tag (4.6×1.5) attaches on that side. `right`/`left`: tag centre at chipEdge ± 0.15 + 2.3, y + 0.4. `below`: tag top overlaps the chip bottom by 0.5. |
| `stackChips` | Player stack, up to 3 columns, 5.4×3.1. | Next to the cards, on the felt edge or walnut. |
| `dealerButton` | Dealer puck Ø 2.5 | The dealer button slides between these anchors. |
| `blindPuck` | SB/BB puck Ø 2.1 | Separate from the dealer anchor, so heads-up (dealer = SB) never collides. |
| `emojiBubble` | Sticker Ø 5.8 (+0.8 upward drift) | Outside the stool's wood rim. |
| `handLabel` | Slot 0 only. Hero hand-strength caption box, `--pt-hand-label-maxw` (18) × 1.6, centred on the anchor; its left edge sits right of the hero-card footprint (x 55.9 in layouts 2–6). | Layouts 7–9 carry `handLabelMaxwCqw: 13` on slot 0 (the opponent stool ring at x ≈ 68.7 leaves only 13 cqw); TableStage sets it inline as `--pt-hand-label-maxw` on `.pt-slot-caption`. |
| `angleDeg`, `seatIndex` | Unchanged semantics. | |

Minimum clearance between any two footprints is **0.35cqw** (~5 px desktop). Verified for all 2–9 layouts (§9).

Win amount label: at the winner's `betChips` anchor (bets are already cleared at hand end).
Show/Muck bar: at the hero's `betChips` anchor, above the hero cards.

### 2.5 HUD safe zones (`stage.hudSafeZonesPct`; no seat element enters them)

| Zone | Stage % | Who lives there | Budget at 1280×720 |
|---|---|---|---|
| TL | x < 19, y < 9 | Salon plaque | ≤ 226 × 44 px at a 10 px edge |
| TR | x > 84, y < 8 | 4 round icon buttons | 4×42 + 3×6 = 186 px wide, 42 px tall |
| BR | x > 70, y > 82 | Action console / pre-actions | Console ≤ 360 × 116 px (1440×900: 380 × 128) |
| BL | x < 6, y > 90 | Emoji trigger | Ø 44 px |

The console box must lie inside BR, or entirely below y 91.5 %, where nothing but the floor exists. In compact mode the console, pre-actions and icon buttons live in the right rail outside the stage. Only the plaque (≤124×34 px) and the emoji trigger overlay the stage, inside TL and BL.

---

## 3. Z-order (tokens `--z-*`)

Inside `.pt-stage`, from bottom to top: table 1 → lamp + watermark 2 → board slot marks 3 → player stacks 4 → board cards 5 → pot 6 → bet chips + tags 7 → opponent cards 8 → stools (ring, halo below) 9 → pucks 11 → hero cards 12 → flying chips 14 → win label 15 → emoji 16 → table overlay 18 → pause plaque 20.

Page level: room background (floor, vignette) → stage 10 → HUD 100 → console 110 → wheel backdrop 150 / wheel 160 → drawer backdrop 200 / drawer 210 → modal 250 → toast 300 → portrait guard 9999.

The vignette sits **below** the stage. It darkens only the floor and never the side stools.

---

## 4. Component specs

### 4.1 hud — `RoomShell` (page frame)
- Root `.hud-room` is fixed and full-viewport with no scrolling.
- Background: `floor-wood.webp` + `--salon-floor-tint`, and `--salon-vignette` on a `::before` below the stage.
- Dock: `.hud-stage-dock { position:fixed; inset:0; display:grid; place-items:center; padding:var(--stage-pad) }`. In compact mode use `place-items:center start` and `padding-right: calc(var(--hud-sidebar-w) + var(--stage-pad))`.
- Renders `<TableStage …/>` (§5), `CornerPlaque` (TL), `CornerControls` (TR), the console area (BR, or the compact rail), `EmojiTrigger` (BL), the wheel, drawers, `JoinDialog`, `PasswordGate`, the toast stack and the portrait guard.
- **No** element spans more than 40 % of the viewport width at the top or the bottom.
- Connection state shows as a small top-centre plate ("Verbinde neu …") at `--z-toast`, not as a full-width banner.
- Spectator hint is quiet ivory-dim text, centred at viewport bottom − 6 px, ≤ 320 px wide.

### 4.2 hud — corner HUD
- **CornerPlaque (TL)**: fixed at `--hud-edge`, height `--hud-plaque-h`, max width `--hud-plaque-maxw`.
  - Background `--plate-espresso`, a 1px `--brass-border-soft` border plus a `--brass-hairline` top highlight, `--radius-md`, `--shadow-hud`.
  - Content: `Emblem` (32 px; 26 px compact). Line 1 is the room code (`--font-num`, brass-highlight, 13 px, tracking .06em) plus a 22 px copy icon button. Line 2 is the blinds "5/10" (`.tabular-nums`) · "Casual" in small caps ivory-dim. No pill.
  - Copy feedback: a small brass tag "Kopiert!" slides out to the right of the plaque for 1.6 s.
  - The emblem click goes home (existing behaviour).
  - Compact: emblem + code only (≤124 px).
- **CornerControls (TR)**: round `--hud-icon-btn` buttons (Ø 42; compact Ø 40, in the rail as a 2×2 grid).
  - Button: `--face-quiet`, 1px `--brass-border`, `--bevel-highlight`, a 20 px custom inline-SVG icon in `HudIcon.tsx`. Glyphs: speaker / speaker-off, sticker / sticker-off, ledger book, host key. Hand-drawn paths only, no icon library, no emoji.
  - On-state: icon `--brass-highlight` + inner glow. Off-state: `--ivory-dim` with a slash.
  - Tooltip: a plate below the button, 150 ms delay. Set `aria-pressed` and `aria-label`.
  - Hit area ≥ `--hud-hit-min` via `::before`. The host button renders only for the host.

### 4.3 table-craft — `Seat` (stool)
- Wrapper `.pt-seat` sits at the `stool` anchor. Diameter `--pt-stool-d` (hero `--pt-stool-d-hero`).
- Art: `stool-topdown.webp` (CSS fallback: leather radial + brass inner ring). Filter `--filter-stool`.
- Text: name at 30 % of the height (`--fs-stool-name`, ivory, 2-step text-shadow, max-width 74 %, ellipsis). Stack at 54 % (`--fs-stool-stack`, brass-highlight, `.tabular-nums`). The hero stack stays a button that toggles chips/BB.
- **Status flag (pennant)**: centred and fully inside the circle at 74–90 % of the height. Height `--pt-flag-h`, max-width `--pt-flag-maxw`, `--radius-flag`, colour face plus `--sheen-top` and a 1px top hairline. Map `lastActionLabel` by prefix:

  | Label prefix | Flag style |
  |---|---|
  | `Check` | `--flag-check` |
  | `Call` | `--flag-call` (dark ink) |
  | `Bet` / `Raise` | `--flag-raise` |
  | `All-In` | `--flag-allin` (dark ink) |
  | `Fold` | `--flag-fold`, text ivory-dim |
  | `SB …` / `BB …` | **hidden** (the puck and the bet chips already say it) |
  | `Gewinnt …` | **hidden** (the win label shows it) |
  | Showdown hand names | Brass flag, translated: Royal Flush → "Royal Flush", Straight Flush → "Straight Flush", Four of a Kind → "Vierling", Full House → "Full House", Flush → "Flush", Straight → "Straße", Three of a Kind → "Drilling", Two Pair → "Zwei Paare", One Pair → "Paar", High Card → "Höchste Karte" |

  Statuses "Abwesend" and "Sitzt aus" use a muted flag. "(Zeit)" suffix: keep the text.
- **Timer (active seat)**: no scale bump (footprints assume scale 1). Remove `turn-ring.svg` entirely.
  - `TurnTimerRing`: SVG with outer Ø = stool + 2·(`--pt-ring-gap` + `--pt-ring-stroke`), concentric with the stool. Track `--timer-track`, arc `stroke-linecap:round`, `stroke-dashoffset = C·(1−frac)`, `transform: rotate(-90deg) scaleY(-1)`. The arc always ends at 12 o'clock and its free end sweeps **clockwise**.
  - Update at 4 Hz via `useNow` with `transition: stroke-dashoffset var(--dur-timer-tick) linear`.
  - Colour: `--timer-gold` while frac > 0.5, `--timer-amber` below, `--timer-crimson` in the last 5 s (300 ms colour transition).
  - Halo: `--timer-halo` disc, 1.5 × stool, under the stool, opacity breathing 0.65↔1 over 2.4 s.
  - **Seconds badge** replaces the flag while active, same position. It is a small brass plate, `.tabular-nums`, `--fs-timer-secs`.
- States:
  - Folded: opacity .55, saturate .6.
  - Away / sitting out: grayscale .8, opacity .45.
  - Winner: `--glow-winner` for 2.4 s.
  - Host: a tiny brass "Host" engraving on the top rim inside the circle (0.75cqw small caps), not a pill.
- **Empty seat** (medallion Ø 0.82 × stool, `empty-seat-marker.svg` at the `stool` anchor):
  - Hero not seated: opacity .9, the word "Platz" inside under the plus, hover brightness 1.15, click → `onEmptySeat`.
  - Hero seated: opacity .16; on hover .75 with "Einladen". Click → `onInvite?.()` if provided, otherwise it stays inert.

### 4.4 table-craft — cards
- **Opponents**: card width `--pt-card-w-opp`. The second card is offset by `--pt-card-fan-opp`, tilt ∓`--pt-card-tilt`, transform-origin bottom centre, pair centred on `cards`. `--filter-card` (contact shadow on the felt). Backs use `card-back.webp`.
- **Hero**: width `--pt-card-w-hero`, fan `--pt-card-fan-hero`, tilt ∓5°.
  - Hover on the hero cards: `translateY(calc(-1 * var(--pt-hero-hover-lift)))` + `--filter-card-lift`.
  - Hero folded: keep the cards at opacity .4 until hand end. Opponents' folded cards slide 1cqw toward the board centre and fade out (0.25 s).
- **Deal**: from the board centre to `cards`. Spring 300/28, stagger 0.06 s per seat, 0.1 s per card. Flip `rotateY` over `--dur-flip`.
- **Board**: cards are absolutely positioned on the 5 slot centres (no flex), so they land on their slot marks. Flop stagger 0.13 s.
- **Slot marks** (`BoardSlots`): 4 corner brackets per slot (1px brass, arm `--pt-slot-mark-len`), opacity `--pt-slot-mark-opacity`. Always rendered.
- **Showdown**: `showdown.ts` finds each winner's best five by brute force over the 21 combinations with `evaluateHand`, matching the best score.
  - Those cards (hole and board): `translateY(calc(-1 * var(--pt-showdown-lift)))` + `--filter-winner-card`.
  - All other face-up cards: opacity .5, saturate .7.
  - 300 ms ease-out. Reset on the next `handId`.

### 4.5 table-craft — chips (`ChipStack`, uses `src/utils/chipBreakdown.ts`)
```ts
type ChipVariant = 'playerStack' | 'streetBet' | 'centerPot';
interface ChipStackProps { amount: number; variant: ChipVariant; className?: string }
```
- Use `buildPlayerStackChips` / `buildStreetBetChips` / `buildCenterPotChips` respectively.
- Columns are centred on the anchor. Pitch is `--pt-chip-col-pitch` (pot: `--pt-chip-col-pitch-pot`).
- Chip `j` of a column sits at `translateY(calc(-1 * j * var(--pt-chip-step)))`, `translateX(jitterX[j] px)`, and is `--pt-chip-d` wide.
- Clay rim: each chip wrapper has `box-shadow: 0 var(--pt-chip-edge) 0 0 <spec.edgeColor>` with radius 50 %, plus `--filter-chip`. `--filter-chip` now starts with `--chip-rim-light` (lamp light catching the upper rim, warm ivory at 50 %), so dark chips (black 100, purple 500) read against walnut and felt.
- Ground: a `::before` ellipse (`--chip-ground`, 120 % × 45 % of the pile) under the lowest chips.
- The footprint must stay within the §2.4 sizes, because the column caps in `chipBreakdown.ts` guarantee it.
- **Player stack** at `stackChips` for every seated player with `stack > 0`. It rerenders live: when the stack shrinks, top chips fade out over 150 ms.
- **Street bet** at `betChips` when `currentBet > 0`. Slide in from the `stool` anchor with spring 260/24.
  - `BetTag` attaches on `betTagSide`: brass face, ink text, `--fs-bet-tag`, `.tabular-nums`, height `--pt-bet-tag-h`, `--radius-plaque`, max 6 visible characters at the minimum size, "BB" unit at 0.7em.
  - **No black pill.**
- **Centre pot** (`PotCluster`):
  - Chips at `center[n].potChips` show the **collected** pot = `potTotal − Σ seats.currentBet` (hidden when 0).
  - The brass plaque at `center[n].potPlaque` shows `POT <potTotal>`: `--brass-face`, label `--fs-pot-label` tracking .14em, amount `--fs-pot-amount`, `--radius-plaque`, `--bevel-highlight`.
  - Side pots: suffix "+1 Side" inside the plaque, breakdown in a `title`.
  - Compact rule: `@container (max-width: 760px)` hides the word "POT".
- **Chip motion** (`ChipFlightLayer`, z `--z-chip-flight`, animating `left`/`top` in stage %, so no measuring):
  1. **Street end** (`street` changes or the Σ`currentBet` drops to 0): every previous bet pile flies from its `betChips` anchor to `potChips`. Tween `--dur-chip-to-pot` with ease [0.22,1,0.36,1], stagger 0.04 s. The pot chips update afterwards.
  2. **Hand end** (`lastHandLog.handId` changes with winners): pot chips fly to each winner's `stackChips` anchor (split pots go to several winners). Duration `--dur-pot-to-winner`, ease-in-out, with an optional −1.5cqw mid-arc. Then the win label "+N" (brass plate, `--fs-win-label`) shows at the winner's `betChips` for 1.8 s.
  3. Reduced motion: the token durations shrink automatically. Framer: read the `useReducedMotion()` flag and use a 0.12 s tween.

### 4.6 table-craft — pucks, emoji, overlays, light
- Dealer puck (`dealer-button.svg`, `--pt-puck-dealer-d`, `--filter-puck`) animates `left`/`top` to `dealerButton` with spring 150/20. SB/BB pucks sit at `blindPuck` only while the hand is live. Pop-in scale .4→1.
- Emoji bubbles at `emojiBubble`, `--pt-emoji-d`, `--filter-emoji`. CSS keyframes over `--dur-emoji`:
  - 0 %: scale .4, opacity 0
  - 14 %: scale 1.12 plus a gold ring pulse (`box-shadow` 0→0.6cqw rgba(240,214,147,.35)→0)
  - 26 %: scale 1
  - 82 %: hold
  - 100 %: opacity 0 with a `translateY(-var(--pt-emoji-drift))` drift
  - Only `Sticker` assets (never OS emoji).
- `overlay` (from the shell) at `stage.tableOverlay`. The pause plaque: a brass plaque at the same anchor, z 20, not a pill.
- Light: `.pt-lamp` at inset −12 % around the table with `--salon-lamp`, plus `--felt-lamp` over the felt (soft-light), z 2. Watermark at z 2, after the lamp in the DOM.

### 4.7 hud — action console (BR, `ActionConsole`)
- Visible only when `isMyTurn`. Box `--console-w` × `--console-h`, padding `--console-pad`.
- Material: `--plate-velvet`, 1px `--brass-border` + `--brass-hairline` top highlight (the "obere Lichtreflex"), `--radius-lg`, `--shadow-console`.
- Enter: y 12→0 with opacity, 0.22 s ease-out.
- Rows (desktop 116 px):
  1. **Presets** (`--console-preset-h`): `buildPresets()` gives `2.2x 2.5x 3x All-In` preflop and `33% 50% 75% Pot All-In` postflop. Each is a small brass-rimmed key in `--face-quiet` with mono labels. The active one uses `--brass-face` and ink.
  2. **Slider** (`--console-slider-h`): a − step key, then a custom range track (4 px walnut groove + brass fill + `--brass-face` knob Ø 18 px with `--bevel-highlight` and shadow), then a + step key, then a compact amount input (64 px, `.tabular-nums`) and a "x.x BB" whisper.
  3. **Actions** (`--console-btn-h`): `Fold` (`--face-fold`), `Check`/`Call N` (`--face-call`), `Raise/Bet N` (`--face-raise`; `--face-allin` at max).
- Each button:
  - Rest: `--btn-shadow-rest` + `--sheen-top` overlay.
  - Hover: `translateY(var(--btn-lift-hover))` + `--btn-shadow-hover`.
  - Active: `translateY(var(--btn-sink-press))` + `--btn-shadow-press` over `--dur-press`.
  - 1px rim `rgba(240,214,147,.22)`, text ivory 600–700 `--fs-hud-btn`, `.tabular-nums` for amounts.
  - Keycap hint (`F`/`C`/`R`) as a 14 px engraved mono cap at the right edge, opacity .55, hidden in compact mode.
- Behaviour, hotkeys, presets and idempotency stay exactly as in `ActionBar.tsx`. Copy the logic, then restyle.
- Compact rail (164 px wide), vertical: presets as a 2-column grid, then the slider, then the input row, then 3 stacked 44 px buttons.

### 4.8 hud — idle and secondary controls
- **PreActions** (not hero's turn, hero in hand): two slim toggles `Check / Fold` and `Auto-Check` (`--preaction-h`, ≤ 124 px each, right-aligned at the BR corner).
  - Off: `--face-quiet` + `--brass-border-soft`. On: a brass LED dot + brass text.
  - **The string "Nicht am Zug" must not exist anywhere.**
  - Hero all-in: a single whisper line "All-In — Karten werden aufgedeckt" in ivory-dim, same corner. Not a bar.
- **HandStrengthCaption** (`handStrength.ts`, rendered through the `heroCaption` slot):
  - Preflop: only pocket pairs ("Paar Achten").
  - From the flop: `evaluateHand(hole+board)` mapped to German:
    - "Höchste Karte Ass"
    - "Paar Achten"
    - "Zwei Paare, Asse und Achten"
    - "Drilling Siebenen"
    - "Straße bis zur Zehn"
    - "Flush, Ass hoch"
    - "Full House, Könige über Achten"
    - "Vierling Damen"
    - "Straight Flush"
    - "Royal Flush"
  - Optional draw suffix "· Flush-Draw" / "· Straßen-Draw".
  - Plurals: Zweien, Dreien, Vieren, Fünfen, Sechsen, Siebenen, Achten, Neunen, Zehnen, Buben, Damen, Könige, Asse.
  - Style: italic `--font-display` 500, `--fs-hand-label`, ivory-muted at 85 %, no box, a 1px brass hairline underline at 30 % opacity, left-aligned, max `--pt-hand-label-maxw`, ellipsis. Hidden when the hero is folded or has no cards.
- **EmojiTrigger** (BL): round Ø `--emoji-trigger-d`, velvet with a brass rim, a custom sticker-face glyph. Opens the wheel, as do a click on the own stool and the `E` key.
- **EmojiWheel**: 8 `Sticker`s on radius 112 px, around a velvet ring hub (`--plate-velvet`, a 2px brass ring, inner `--bevel-highlight`). Items Ø 68 on `--face-quiet` with a brass rim, hover scale 1.14 + gold glow. Shortcut keycaps. The cooldown state dims items and the hub reads "Kurz warten".
- **ShowCardsBar** (through the `heroOverlay` slot): a compact brass-rimmed velvet strip, ≤ 26cqw wide. Mini-card buttons (card art) "zeigen", then "Beide", then "Muck", with a 2px brass progress line. Same logic as `ShowCardsPanel`.
- **Drawers** (Ledger/Admin): `Drawer.tsx` restyled as an espresso velvet sheet with a brass hairline left edge, `--shadow-drawer`, Fraunces titles, small-caps section heads with brass hairline separators, `.tabular-nums` cells, and `--money-pos`/`--money-neg`. Buttons use the tactile button recipe. No grey cards.
- **Lobby**: velvet card (`--plate-velvet`, brass hairline, `--shadow-hud`). The blind presets become brass-rimmed keys (no `999px` pills). The `mode-badge` pill becomes engraved small caps. Tactile primary button. Fields get an inset walnut groove.
- **Toasts**: top-centre stacked plates (`--plate-espresso`, crimson left hairline for errors), at most 3, auto-dismiss after 5 s.

---

## 5. Interface between the two implementers

`src/components/table/TableStage.tsx` keeps its **default export and existing props** (`state, mySeatIndex, emojiEvents, emojiMuted, showBB, onToggleBB, onEmptySeat, onOwnSeat, overlay`). New props are **optional**, so the legacy `RoomView` still compiles:
```ts
heroCaption?: ReactNode;   // rendered at layout slot 0 `handLabel` (only when mySeatIndex !== null and hero has cards)
heroOverlay?: ReactNode;   // rendered centred at slot 0 `betChips` (Show/Muck bar), z --z-table-overlay
onInvite?: () => void;     // click on an empty-seat medallion while hero is seated
```
- Slot wrappers (`.pt-slot-caption`, `.pt-slot-hero-overlay`, `.pt-slot-overlay`) are positioned by table-craft, with `pointer-events:auto` on their content only. The content and its CSS belong to hud.
- `layout.ts` (table-craft) extends `SlotLayout` with `stackChips`, `blindPuck`, `betTagSide`, `handLabel?`. It exports `centerFor(n)` (from `center[n]`) and `STAGE` (from `stage`), and drops `blindMarkerPos` in favour of `slot.blindPuck`. The consumers of `seat-layouts.json` are `layout.ts` → `TableStage.tsx` only. **No field was renamed or removed.**
- Shared read-only imports: `EmojiEvent` from `hooks/useRoomConnection`, `fmtAmount`/`fmtChips` from `common/format`, `computeActionOptions`/`buildPresets`/`visibleCardMask`/`cardSrc` from `common/game`, `Sticker`, `evaluateHand`.
- The stage owns nothing outside `.pt-stage`. The shell owns nothing inside it except slot content.

---

## 6. Material rules (both)
1. No `border-radius: 999px` on text containers. Use `--radius-plaque` / `--radius-flag` / `--radius-md`. Circles (`--radius-round`) only for stools, pucks, chips and icon buttons.
2. No flat `rgba(0,0,0,.6+)` text capsules. Surfaces come from `--plate-*`, `--face-*` or `--brass-face`, always with a hairline or bevel.
3. Every number gets `.tabular-nums`: stacks, bet tags, pot, timer, blinds, console amounts, ledger cells, win label.
4. Use only `public/assets/**` art and hand-drawn inline SVG icons. No icon or emoji libraries, no Unicode emoji.
5. All table sizes are in `cqw` via the `--pt-*` tokens. HUD sizes are in px via `--hud-*` / `--console-*`. No `vw` inside the stage.

## 7. Motion (Framer equivalents)
| Motion | Value |
|---|---|
| Bet slide in | spring {stiffness 260, damping 24} |
| Chips to pot | tween 0.52 s [0.22,1,0.36,1], stagger 0.04 |
| Pot to winner | tween 0.76 s [0.65,0,0.35,1] |
| Deal | spring 300/28 |
| Flip | 0.30 s easeOut |
| Dealer puck | spring 150/20 |
| Showdown lift | 0.30 s easeOut |
| Console enter | 0.22 s easeOut |
| Button press | 90 ms |
| Wheel | spring 320/26 |
| Drawer | tween 0.26 s [0.22,1,0.36,1] |

CSS transitions use the `--dur-*` / `--ease-*` tokens. Respect `prefers-reduced-motion`.

---

## 8. 15-point rubric → owner → acceptance check

| # | Rubric point | Owner | Concrete acceptance check |
|---|---|---|---|
| 1 | No SaaS top navbar | hud | `grep -r "room-header\|RoomHeader" src/components/hud src/App.tsx` → 0. In the screenshots no top element is wider than 40 % of the viewport. Plaque ⊂ TL zone, buttons ⊂ TR zone. |
| 2 | No "Nicht am Zug" bar | hud | `grep -r "Nicht am Zug" src` → only legacy `table/ActionBar.tsx` until integration, 0 after. Idle BR shows ≤ 2 toggles, total ≤ 260 px wide. |
| 3 | Table + stools ≥ 78 % (target 84–92 %) | table-craft (geometry: art-director) | DOM: `.pt-table` width / viewport width ≥ 0.82 at 1440×900 and 1280×720. `.pt-stage` width ≥ 97 % of the viewport on desktop and ≥ 0.75 × viewport in compact. |
| 4 | Dynamic 3D player stacks | table-craft | Every seat with `stack>0` has `.pt-chips--player` at `stackChips` built from `buildPlayerStackChips`. Stack 1000 → 1 column of 1000. Stack 990 → 500/100×4/25×3. The column count changes after a bet. |
| 5 | Physical centre-pot chips | table-craft | After preflop 15 + calls the flop shows pot 30 → collected chips = one 25 + one 5 at `potChips`, and the plaque reads "POT 30". |
| 6 | Street-bet chips inside the brass line | table-craft | Preflop: SB/BB piles at their `betChips` anchors with brass tags (no pill). On street change the piles fly to the pot and unmount. |
| 7 | Zero overlaps (cards, stools, pucks, emoji) | table-craft (anchors: art-director) | (a) The §9 validator on `seat-layouts.json` → `TOTAL PROBLEMS 0`. (b) DOM rect audit at 3 viewports × {2, 6, 9} seats: no intersecting rects among `.pt-seat, .pt-cards, .pt-chips, .pt-puck, .pt-emoji, .pt-tag`. |
| 8 | Precise SVG timer arc | table-craft | No `turn-ring.svg` reference left. The ring's outer Ø equals stool + 1.1cqw, uses `stroke-dashoffset`, sweeps clockwise and turns gold → amber → crimson. The seconds badge sits inside the stool. |
| 9 | No `rounded-full bg-black` pill soup | both | `grep -n "999px" src/styles/table.css src/styles/hud.css` → 0. No text container with an alpha-black background. Flags, tags and plaques use tokens. |
| 10 | Tactile action buttons | hud | `.hud-act*` use `--face-*` + `--btn-shadow-rest/hover/press` + `--sheen-top`. `:active` sinks 2 px. Visible top highlight in the screenshot. |
| 11 | Felt watermark + 5 slot marks | table-craft | `.pt-watermark` uses `club-emblem.webp` at opacity .07 with soft-light at `stage.watermark`. 5 `.pt-slot` bracket sets at `stage.board.slots`, opacity .12, visible on the empty board. |
| 12 | `tabular-nums` everywhere | both | Every numeric node carries `.tabular-nums` (spot-check stack, tag, pot, timer, blinds, console, ledger). No width jump while the timer counts. |
| 13 | Hero hand strength | hud (text) + table-craft (slot) | Pocket 88 preflop → "Paar Achten" at slot 0 `handLabel`. Flop → German category. Hidden when folded or spectating. |
| 14 | Only own assets | both | `grep -rP "[\x{1F300}-\x{1FAFF}\x{2600}-\x{27BF}]" src` → 0. Cards come from `/assets/cards/4color`, stickers from `/assets/emojis`. No new icon or emoji dependency in `package.json`. |
| 15 | Clean at 1440×900, 1280×720, 844×390 | hud (shell, HUD), table-craft (stage internals) | Screenshots of lobby, empty table, preflop hero to act, flop with bet + emoji, and hand end at all three sizes: nothing clipped by the viewport, the console inside the BR zone or rail, the compact rail at 844×390, and the stage not overlapped by HUD except the TL/BL corners. |

---

## 9. Geometry validator (run with `python3 -I validate.py src/config/seat-layouts.json`)
It rebuilds every footprint from the anchors plus `stage.sizesCqw` and checks:
- pairwise clearance ≥ `minGapCqw`
- stage bounds
- HUD safe zones

for all 8 layouts. The current file passes with `TOTAL PROBLEMS 0`. The art-director also checked during generation that bets lie inside the betting line and opponent cards stay off the leather.
```python
import json, math, sys
d = json.load(open(sys.argv[1])); st = d['stage']; sz = st['sizesCqw']
def wu(p): return (p['x'], p['y']*0.5625)
def box(c, w, h, up=0.0): return (c[0]-w/2, c[1]-h/2-up, c[0]+w/2, c[1]+h/2)
def ov(a, b, g): return a[0] < b[2]+g and b[0] < a[2]+g and a[1] < b[3]+g and b[1] < a[3]+g
G = st['minGapCqw'] - 0.02; bad = 0
for n in map(str, range(2, 10)):
    L = d[n]; items = []; circles = []
    bw = 5*sz['cardBoard'] + 4*(st['board']['slotPitchCqw']-sz['cardBoard'])
    items.append(('board', box(wu(st['board']), bw, sz['cardBoard']*1.4)))
    c = d['center'][n]
    items.append(('potPlaque', box(wu(c['potPlaque']), *sz['footprintPotPlaque'])))
    items.append(('potChips', box(wu(c['potChips']), *sz['footprintPotChips'])))
    for s in L:
        k = s['seatIndex']; hero = k == 0
        circles.append((f's{k}.stool', wu(s['stool']), (sz['timerRingOuterHero'] if hero else sz['timerRingOuterOpp'])/2))
        items.append((f's{k}.cards', box(wu(s['cards']), *(sz['footprintHeroCards'] if hero else sz['footprintOppCards']), 0.6 if hero else 0)))
        bc = wu(s['betChips']); cb = box(bc, *sz['footprintBetChips']); tw, th = sz['footprintBetTag']; side = s['betTagSide']
        tc = (cb[2]+0.15+tw/2, bc[1]+0.4) if side == 'right' else (cb[0]-0.15-tw/2, bc[1]+0.4) if side == 'left' else (bc[0], cb[3]+th/2-0.5)
        items += [(f's{k}.betChips', cb), (f's{k}.betTag', box(tc, tw, th))]
        items.append((f's{k}.stack', box(wu(s['stackChips']), *sz['footprintStack'])))
        circles += [(f's{k}.dealer', wu(s['dealerButton']), sz['dealerButton']/2), (f's{k}.blind', wu(s['blindPuck']), sz['blindPuck']/2)]
        items.append((f's{k}.emoji', box(wu(s['emojiBubble']), sz['emoji'], sz['emoji'], 0.8)))
        if 'handLabel' in s: items.append(('s0.handLabel', box(wu(s['handLabel']), s.get('handLabelMaxwCqw', sz['footprintHandLabel'][0]), sz['footprintHandLabel'][1])))
    allb = [(nm, b, None) for nm, b in items] + [(nm, (p[0]-r, p[1]-r, p[0]+r, p[1]+r), (p, r)) for nm, p, r in circles]
    def hit(a, b):
        if a[2] and b[2]: return math.dist(a[2][0], b[2][0]) < a[2][1]+b[2][1]+G
        if a[2] or b[2]:
            (p, r), bx = (a[2], b[1]) if a[2] else (b[2], a[1])
            return math.dist(p, (min(max(p[0], bx[0]), bx[2]), min(max(p[1], bx[1]), bx[3]))) < r+G
        return ov(a[1], b[1], G)
    probs = []
    for i, a in enumerate(allb):
        if a[1][0] < 0 or a[1][1] < 0 or a[1][2] > 100 or a[1][3] > 56.25: probs.append(a[0]+' leaves stage')
        for z, zb in st['hudSafeZonesPct'].items():
            if ov(a[1], (zb['x0'], zb['y0']*0.5625, zb['x1'], zb['y1']*0.5625), 0): probs.append(f'{a[0]} in HUD {z}')
        for b in allb[i+1:]:
            pa, pb = a[0].split('.'), b[0].split('.')
            if pa[0] == pb[0] and {pa[-1], pb[-1]} == {'betChips', 'betTag'}: continue
            if hit(a, b): probs.append(f'{a[0]} x {b[0]}')
    bad += len(probs); print(n, 'OK' if not probs else probs)
print('TOTAL PROBLEMS', bad)
```

---

## 10. Sequencing and integration
1. **Step 2 (parallel)**: table-craft and hud work strictly inside §1. Neither touches the frozen files.
   - table-craft is done when `TableStage` renders everything in §4.3–4.6 from the v2 anchors, `tsc --noEmit` passes, and the legacy `RoomView` still compiles.
   - hud is done when `App` routes to `RoomShell` and every behaviour of `RoomView` / `ActionBar` / `RoomHeader` / `EmojiWheel` / `ShowCardsPanel` is preserved with the new presentation.
2. **Step 3 (main session)**:
   - Delete `table/RoomView.tsx`, `ActionBar.tsx`, `RoomHeader.tsx`, `EmojiWheel.tsx`, `ShowCardsPanel.tsx`, `JoinDialog.tsx`, `PasswordGate.tsx`, and `common/ChipStack.tsx` if it is still present.
   - Prune the dead legacy rules from `app.css` and the LEGACY block of `design-tokens.css` (art-director). **Done (fix round):** `app.css` keeps only the base reset and the `Emblem` rules; the legacy block and the unused `--shadow-table/-stool/-emoji` tokens are gone.
   - Then run `vitest`, `tsc` and `build`, and capture the 3-viewport screenshots.
3. **Step 4**: `visual-qa-critic` grades against §8. Blockers route to the owner in the table.
