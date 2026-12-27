import { describe, expect, it } from 'vitest';
import seatLayouts from '../src/config/seat-layouts.json';
import { HOLE_GEOMETRY } from '../src/components/table/HoleCards';
import { BET_LINE, COMMUNITY, layoutFor, type SlotLayout } from '../src/components/table/layout';
import {
  BET_LINE_CENTER,
  BET_LINE_INNER,
  BET_LINE_OUTER,
  BOARD_BOX,
  CHIP_CORNER,
  FELT,
  FOOTPRINT,
  MARGIN,
  POT_BOX,
  POT_PARTS,
  STAGE_H,
  axisMarginReach,
  betFootprint,
  betParts,
  boxDepth,
  boxGap,
  partsGap,
  roundBoxReach,
  stadiumDistance,
  toCqw,
  type Box,
  type Pt,
} from '../scripts/tableZones';

const COUNTS = [2, 3, 4, 5, 6, 7, 8, 9];
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const stackBox = (slot: number): Box => (slot === 0 ? FOOTPRINT.heroStack : FOOTPRINT.oppStack);
const cardBox = (slot: number): Box => (slot === 0 ? FOOTPRINT.heroCards : FOOTPRINT.oppCards);
const betBox = (s: SlotLayout): Box => betFootprint(s.betPerColumn);
const TABLE_CENTRE: Pt = { x: 50, y: FELT.cy };

describe('table zones match the painted table', () => {
  it('felt contour and betting line are concentric stadiums, the line well inside the felt', () => {
    expect(FELT.r - BET_LINE_OUTER.r).toBeGreaterThan(5);
    expect(Math.abs(FELT.cy - BET_LINE_CENTER.cy)).toBeLessThan(0.1);
    // table centre = table frame centre of seat-layouts.json
    expect(FELT.cy).toBeCloseTo((seatLayouts.tableFrame.centerY * STAGE_H) / 100, 0);
  });

  it('the drop-zone rect of layout.ts is the same betting line', () => {
    const left = BET_LINE_CENTER.x0 - BET_LINE_CENTER.r;
    const right = BET_LINE_CENTER.x1 + BET_LINE_CENTER.r;
    expect(BET_LINE.left).toBeCloseTo(left, 1);
    expect(BET_LINE.left + BET_LINE.width).toBeCloseTo(right, 1);
    expect((BET_LINE.top * STAGE_H) / 100).toBeCloseTo(BET_LINE_CENTER.cy - BET_LINE_CENTER.r, 1);
  });

  it('board box covers the 5 community slots', () => {
    const w = 5 * COMMUNITY.cardWidthPct + 4 * COMMUNITY.gapPct;
    expect(BOARD_BOX.left).toBeLessThanOrEqual(COMMUNITY.centerX - w / 2);
    expect(BOARD_BOX.right).toBeGreaterThanOrEqual(COMMUNITY.centerX + w / 2);
    const cy = (COMMUNITY.centerY * STAGE_H) / 100;
    const h = COMMUNITY.cardWidthPct * 1.4;
    expect(BOARD_BOX.top).toBeLessThanOrEqual(cy - h / 2);
    expect(BOARD_BOX.bottom).toBeGreaterThanOrEqual(cy + h / 2);
  });
});

describe.each(COUNTS)('%i seats: 3-zone chip geometry', (n) => {
  const slots = layoutFor(n);
  const stools = slots.map((s) => toCqw(s.stool));

  it('has one slot per seat', () => {
    expect(slots).toHaveLength(n);
  });

  it('zone 2: every stack, card and dealer anchor lies inside the felt with the 1.4% rail margin', () => {
    for (const s of slots) {
      for (const p of [s.stackChips, s.cards, s.dealerButton]) {
        expect(axisMarginReach(FELT, p, MARGIN.felt), `slot ${s.seatIndex} ${JSON.stringify(p)}`).toBeLessThan(0);
      }
    }
  });

  it('zone 2: every personal stack stands fully on the felt, never on the rail, and outside the betting line', () => {
    slots.forEach((s, i) => {
      const at = toCqw(s.stackChips);
      expect(roundBoxReach(FELT, at, stackBox(i), CHIP_CORNER), `stack ${i} vs rail`).toBeLessThan(0);
      expect(boxDepth(BET_LINE_OUTER, at, stackBox(i), CHIP_CORNER), `stack ${i} vs line`).toBeGreaterThan(0);
    });
  });

  it('zone 2: the dealer puck lies fully on the felt', () => {
    for (const s of slots) expect(roundBoxReach(FELT, toCqw(s.dealerButton), FOOTPRINT.dealer, 1.05)).toBeLessThan(0);
  });

  it('zone 2: every stack is clearly closer to its own stool than to any other stool', () => {
    slots.forEach((s, i) => {
      const st = toCqw(s.stackChips);
      const own = dist(st, stools[i]);
      stools.forEach((o, j) => {
        if (j !== i) expect(dist(st, o), `stack ${i} vs stool ${j}`).toBeGreaterThan(own + 1);
      });
    });
  });

  it('zone 2: stacks never touch their own cards, other stacks or other cards', () => {
    slots.forEach((s, i) => {
      const st = toCqw(s.stackChips);
      expect(boxGap(st, stackBox(i), toCqw(s.cards), cardBox(i)), `stack ${i} vs own cards`).toBeGreaterThan(0.2);
      slots.forEach((o, j) => {
        if (j === i) return;
        expect(boxGap(st, stackBox(i), toCqw(o.stackChips), stackBox(j)), `stack ${i} vs stack ${j}`).toBeGreaterThan(0.2);
        expect(boxGap(st, stackBox(i), toCqw(o.cards), cardBox(j)), `stack ${i} vs cards ${j}`).toBeGreaterThan(0.2);
      });
    });
  });

  it('zone 2: hole cards of different seats never overlap', () => {
    slots.forEach((s, i) =>
      slots.forEach((o, j) => {
        if (j > i) expect(boxGap(toCqw(s.cards), cardBox(i), toCqw(o.cards), cardBox(j)), `cards ${i}/${j}`).toBeGreaterThan(0.2);
      }),
    );
  });

  it('zone 3: every bet anchor sits 1.6% inside the white betting line', () => {
    for (const s of slots) expect(axisMarginReach(BET_LINE_INNER, s.betChips, MARGIN.betLine), `bet ${s.seatIndex}`).toBeLessThan(0);
  });

  it('zone 3: chips and amount of a bet have the same air to the betting line and to the board', () => {
    for (const s of slots) {
      const at = toCqw(s.betChips);
      expect(roundBoxReach(BET_LINE_INNER, at, betBox(s), CHIP_CORNER), `bet ${s.seatIndex} vs line`).toBeLessThan(-0.3);
      expect(boxGap(at, betBox(s), { x: 0, y: 0 }, BOARD_BOX), `bet ${s.seatIndex} vs board`).toBeGreaterThan(0.3);
    }
  });

  it('zone 3: no bet touches the community cards or the pot', () => {
    for (const s of slots) {
      const at = toCqw(s.betChips);
      expect(boxGap(at, betBox(s), { x: 0, y: 0 }, BOARD_BOX), `bet ${s.seatIndex} vs board`).toBeGreaterThan(0);
      expect(boxGap(at, betBox(s), { x: 0, y: 0 }, POT_BOX), `bet ${s.seatIndex} vs pot`).toBeGreaterThan(0);
    }
  });

  it('zone 3: bets never overlap each other', () => {
    slots.forEach((s, i) =>
      slots.forEach((o, j) => {
        if (j > i) expect(boxGap(toCqw(s.betChips), betBox(s), toCqw(o.betChips), betBox(o)), `bets ${i}/${j}`).toBeGreaterThan(0.2);
      }),
    );
  });

  it('zone 3: amounts in millions on the smallest table touch neither each other nor board, pot or cards', () => {
    const origin = { x: 0, y: 0 };
    slots.forEach((s, i) => {
      const at = toCqw(s.betChips);
      expect(partsGap(at, betParts(s.betPerColumn), origin, [BOARD_BOX]), `bet ${i} vs board`).toBeGreaterThan(0.25);
      expect(partsGap(at, betParts(s.betPerColumn), origin, POT_PARTS), `bet ${i} vs pot`).toBeGreaterThan(0.2);
      slots.forEach((o, j) => {
        expect(partsGap(at, betParts(s.betPerColumn), toCqw(o.cards), [cardBox(j)]), `bet ${i} vs cards ${j}`).toBeGreaterThan(-0.1);
        if (j > i) expect(partsGap(at, betParts(s.betPerColumn), toCqw(o.betChips), betParts(o.betPerColumn)), `bets ${i}/${j}`).toBeGreaterThan(0.2);
      });
    });
  });

  it('zone 3: every bet sits on (or right beside) the radial line from its stool to the table centre', () => {
    slots.forEach((s, i) => {
      const st = stools[i];
      const bet = toCqw(s.betChips);
      const d = { x: TABLE_CENTRE.x - st.x, y: TABLE_CENTRE.y - st.y };
      const len = Math.hypot(d.x, d.y);
      const along = ((bet.x - st.x) * d.x + (bet.y - st.y) * d.y) / len;
      const off = Math.abs((bet.x - st.x) * d.y - (bet.y - st.y) * d.x) / len;
      expect(along, `bet ${i} heads to the centre`).toBeGreaterThan(0);
      // The own one stands clear of the pot, right of it. Beside the hero the lines run through the pot: there a bet moves aside, and is still nearest to its own player.
      const below = st.y > TABLE_CENTRE.y + FELT.r;
      expect(off, `bet ${i} offset from its radial line`).toBeLessThan(i === 0 ? 12.5 : below ? 6.2 : 4.5);
      const way = (o: SlotLayout) => dist(bet, toCqw(o.stool));
      if (below) slots.forEach((o, j) => {
        if (j !== i) expect(way(s), `bet of ${i} beside seat ${j}`).toBeLessThan(way(o));
      });
    });
  });

  it('a shown hand lies nearer to its player than to anybody else', () => {
    slots.forEach((s, i) => {
      const land = toCqw(s.showCards ?? s.betChips);
      const way = (o: SlotLayout) => dist(land, toCqw(o.stool)) + dist(land, toCqw(o.cards));
      slots.forEach((o, j) => {
        if (j !== i) expect(way(s), `hand of ${i} beside seat ${j}`).toBeLessThan(way(o));
      });
    });
  });

  it('the own shown hand is at least as large as the board cards, and no larger than in the hand', () => {
    expect(slots[0].showCards!.w).toBeGreaterThanOrEqual(COMMUNITY.cardWidthPct);
    expect(slots[0].showCards!.w).toBeLessThanOrEqual(HOLE_GEOMETRY.hero.width);
    expect(HOLE_GEOMETRY.hero.width).toBeGreaterThanOrEqual(1.25 * COMMUNITY.cardWidthPct);
  });

  it('a shown hand stays off the wooden rail and clear of the longest pot line', () => {
    // "9 Pots 12,35 Mio" on the smallest table (667px wide screen), measured by scripts/qa/shown-hands.mjs.
    const pot = { left: 50 - 7.1, right: 50 + 7.1, y: (seatLayouts.centerPot.y * STAGE_H) / 100, halfHeight: 1.1 };
    slots.forEach((s, i) => {
      const land = toCqw(s.showCards ?? s.betChips);
      const pair = { hw: (s.showCards!.fan + s.showCards!.w) / 2, hh: (s.showCards!.w * 1.4) / 2 };
      const besidePot = land.x + pair.hw < pot.left || land.x - pair.hw > pot.right || Math.abs(land.y - pot.y) > pair.hh + pot.halfHeight;
      expect(besidePot, `hand of ${i} at ${s.showCards?.x}/${s.showCards?.y} beside the pot line`).toBe(true);
      for (const dx of [-1, 1]) for (const dy of [-1, 1]) {
        const corner = { x: land.x + dx * pair.hw, y: land.y + dy * pair.hh };
        // the dark cushion between felt and wood is 1cqw wide
        expect(stadiumDistance(FELT, corner), `hand of ${i} off the wood`).toBeLessThan(1);
      }
    });
  });

  it('the anchors flights use are exactly these slots (stack -> bet -> pot -> winner stack)', () => {
    for (const s of slots) {
      expect(stadiumDistance(FELT, toCqw(s.stackChips))).toBeLessThan(0);
      expect(stadiumDistance(BET_LINE_INNER, toCqw(s.betChips))).toBeLessThan(0);
    }
  });
});
