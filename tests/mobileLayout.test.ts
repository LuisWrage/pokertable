import { describe, expect, it } from 'vitest';
import { detectMobileLayout } from '../src/hooks/useMobileLayout';
import {
  BET_MIN_GAP_PX,
  BOARD_CARD_W,
  MIN_STAGE_H,
  betDistancePx,
  puckInsideBetLine,
  puckOnFelt,
  TILE,
  betBox,
  boardBox,
  boxInsideBetLine,
  boxesOverlap,
  heroCardsBox,
  mobileLayoutFor,
  oppCardsBox,
  portraitGeometry,
  potBox,
  puckBox,
  tileBox,
  toStagePct,
  type MobileSlot,
  type PortraitGeometry,
} from '../src/config/mobileSeatAnchors';

describe('detectMobileLayout', () => {
  it('desktop 1440x900 with a fine pointer is not mobile', () => {
    const l = detectMobileLayout({ width: 1440, height: 900, coarse: false });
    expect(l.isMobile).toBe(false);
    expect(l.orientation).toBe('landscape');
  });

  it('a small desktop window (fine pointer) wider than 680px stays desktop', () => {
    expect(detectMobileLayout({ width: 821, height: 700, coarse: false }).isMobile).toBe(false);
    expect(detectMobileLayout({ width: 760, height: 900, coarse: false }).isMobile).toBe(false);
  });

  it('iPhone / Android portrait 390x844 (coarse) is mobile portrait', () => {
    const l = detectMobileLayout({ width: 390, height: 844, coarse: true });
    expect(l.isMobile).toBe(true);
    expect(l.orientation).toBe('portrait');
  });

  it('compact phone 360x740 is mobile portrait (also without a coarse pointer)', () => {
    expect(detectMobileLayout({ width: 360, height: 740, coarse: true })).toMatchObject({ isMobile: true, orientation: 'portrait' });
    expect(detectMobileLayout({ width: 360, height: 740, coarse: false })).toMatchObject({ isMobile: true, orientation: 'portrait' });
  });

  it('phone landscape 844x390 (coarse) is mobile landscape', () => {
    const l = detectMobileLayout({ width: 844, height: 390, coarse: true });
    expect(l.isMobile).toBe(true);
    expect(l.orientation).toBe('landscape');
  });

  it('standalone: display-mode, iOS home-screen app or an active fullscreen element', () => {
    const base = { width: 390, height: 844, coarse: true };
    expect(detectMobileLayout(base).isStandalone).toBe(false);
    expect(detectMobileLayout({ ...base, standaloneDisplay: true }).isStandalone).toBe(true);
    expect(detectMobileLayout({ ...base, iosStandalone: true }).isStandalone).toBe(true);
    expect(detectMobileLayout({ ...base, fullscreen: true }).isStandalone).toBe(true);
    expect(detectMobileLayout({ ...base, fullscreenApi: true }).canRequestFullscreen).toBe(true);
    expect(detectMobileLayout(base).canRequestFullscreen).toBe(false);
  });
});

/** Stage heights (cqw) of real phones: compact 360x740, Safari with bars, 390x844, 430x932 standalone, very tall. */
const HEIGHTS = [MIN_STAGE_H, 150, 158, 166, 175, 187, 200];
/** Pixel width of one cqw on the narrowest supported phone (360px). */
const PX_360 = 3.6;

/** Every layout 2..9 of this stage (seats that are on the table together). */
function layouts(g: PortraitGeometry): MobileSlot[][] {
  const ns = [2, 3, 4, 5, 6, 7, 8, 9];
  return [...ns.map((n) => mobileLayoutFor(n, g)), ...ns.map((n) => mobileLayoutFor(n, g, true))];
}
function all(g: PortraitGeometry): MobileSlot[] {
  return [g.hero, g.spectatorBottom, ...Object.values(g.opponents)];
}

const pairs = (n: number) => {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) out.push([i, j]);
  return out;
};

describe('portrait geometry (Kyoto seat tiles, 6-max and 9-max)', () => {
  it('has the hero plus 8 opponents for 9-max, clockwise from the hero', () => {
    const nine = mobileLayoutFor(9);
    expect(nine).toHaveLength(9);
    expect(nine.map((s) => s.clock)).toEqual([6, 8, 9, 10, 11, 1, 2, 3, 4]);
  });

  it('6-max puts the opponents at 8, 10, 12, 2 and 4 o\'clock', () => {
    expect(mobileLayoutFor(6).map((s) => s.clock)).toEqual([6, 8, 10, 12, 2, 4]);
  });

  it('every layout 2..9 has one slot per seat', () => {
    for (let n = 2; n <= 9; n++) expect(mobileLayoutFor(n)).toHaveLength(n);
  });

  for (const h of HEIGHTS) {
    describe(`stage ${h.toFixed(1)}cqw tall`, () => {
      const g = portraitGeometry(h);

      it('the oval is wide and compact (92 wide, 108..118 tall)', () => {
        const th = g.table.bottom - g.table.top;
        expect(g.table.right - g.table.left).toBe(92);
        expect(th).toBeGreaterThanOrEqual(108);
        expect(th).toBeLessThanOrEqual(118.001);
      });

      it('every seat tile keeps at least 6px to the screen edges (even at 360px) and stays in the stage', () => {
        for (const s of all(g)) {
          const b = tileBox(s);
          const w = s.heroTile ? b.right - b.left : Math.max(TILE.w, 72 / PX_360);
          const left = s.stool.x - w / 2;
          const right = s.stool.x + w / 2;
          expect(left * PX_360, `tile ${s.clock} left`).toBeGreaterThanOrEqual(6);
          expect((100 - right) * PX_360, `tile ${s.clock} right`).toBeGreaterThanOrEqual(6);
          expect(b.top, `tile ${s.clock} top`).toBeGreaterThanOrEqual(0);
          expect(b.bottom, `tile ${s.clock} bottom`).toBeLessThanOrEqual(g.h);
        }
      });

      it('no two seat tiles overlap in any 2..9 layout', () => {
        for (const slots of layouts(g)) {
          const n = slots.length;
          for (const [i, j] of pairs(slots.length)) {
            expect(boxesOverlap(tileBox(slots[i]), tileBox(slots[j]), 1), `n=${n} ${slots[i].clock}/${slots[j].clock}`).toBe(false);
          }
        }
      });

      it('the 5 board slots lie strictly inside the white betting line with >= 14px air at the sides', () => {
        const b = boardBox(g);
        expect(boxInsideBetLine(g, b, 14 / 3.9)).toBe(true);
        expect(b.right - b.left).toBeCloseTo(5 * BOARD_CARD_W + 4 * 1.03, 1);
      });

      it('no tile touches the board or the pot', () => {
        for (const s of all(g)) {
          expect(boxesOverlap(tileBox(s), boardBox(g), 1), `tile ${s.clock} vs board`).toBe(false);
          expect(boxesOverlap(tileBox(s), potBox(g), 1), `tile ${s.clock} vs pot`).toBe(false);
        }
      });

      it('no bet anchor collides with the board, the pot, a tile, card backs or another bet', () => {
        for (const slots of layouts(g)) for (const s of slots) {
          expect(boxesOverlap(betBox(s), boardBox(g), 1), `bet ${s.clock} vs board`).toBe(false);
          expect(boxesOverlap(betBox(s), potBox(g), 1), `bet ${s.clock} vs pot`).toBe(false);
          expect(boxInsideBetLine(g, betBox(s)), `bet ${s.clock} inside the betting line`).toBe(true);
          for (const o of slots) {
            expect(boxesOverlap(betBox(s), tileBox(o)), `bet ${s.clock} vs tile ${o.clock}`).toBe(false);
            if (!o.heroTile) expect(boxesOverlap(betBox(s), oppCardsBox(o)), `bet ${s.clock} vs cards ${o.clock}`).toBe(false);
            if (o !== s) expect(boxesOverlap(betBox(s), betBox(o), 1), `bet ${s.clock} vs bet ${o.clock}`).toBe(false);
          }
          if (!s.heroTile && !slots.some((x) => x === g.spectatorBottom)) expect(boxesOverlap(betBox(s), heroCardsBox(g), 0.5), `bet ${s.clock} vs hero cards`).toBe(false);
        }
      });

      it('card backs sit on the felt, clear of the board, the pot, the hero cards and every tile', () => {
        for (const slots of layouts(g)) for (const s of slots.filter((x) => !x.heroTile)) {
          expect(boxesOverlap(oppCardsBox(s), boardBox(g)), `cards ${s.clock} vs board`).toBe(false);
          expect(boxesOverlap(oppCardsBox(s), potBox(g)), `cards ${s.clock} vs pot`).toBe(false);
          if (!slots.includes(g.spectatorBottom)) expect(boxesOverlap(oppCardsBox(s), heroCardsBox(g)), `cards ${s.clock} vs hero cards`).toBe(false);
          for (const o of slots) expect(boxesOverlap(oppCardsBox(s), tileBox(o)), `cards ${s.clock} vs tile ${o.clock}`).toBe(false);
          for (const o of slots.filter((x) => x !== s && !x.heroTile)) {
            expect(boxesOverlap(oppCardsBox(s), oppCardsBox(o)), `cards ${s.clock} vs cards ${o.clock}`).toBe(false);
          }
        }
      });

      it('dealer pucks cover no tile, cards, bet, board or pot', () => {
        for (const slots of layouts(g)) for (const s of slots) {
          expect(boxesOverlap(puckBox(s), boardBox(g)), `puck ${s.clock} vs board`).toBe(false);
          expect(boxesOverlap(puckBox(s), potBox(g)), `puck ${s.clock} vs pot`).toBe(false);
          for (const o of slots) {
            expect(boxesOverlap(puckBox(s), tileBox(o)), `puck ${s.clock} vs tile ${o.clock}`).toBe(false);
            expect(boxesOverlap(puckBox(s), betBox(o)), `puck ${s.clock} vs bet ${o.clock}`).toBe(false);
            if (!o.heroTile) expect(boxesOverlap(puckBox(s), oppCardsBox(o)), `puck ${s.clock} vs cards ${o.clock}`).toBe(false);
          }
          if (!slots.includes(g.spectatorBottom)) expect(boxesOverlap(puckBox(s), heroCardsBox(g)), `puck ${s.clock} vs hero cards`).toBe(false);
        }
      });

      it('every dealer puck lies strictly on the blue felt: >= 4px clear of the wood rail, inside the white line', () => {
        for (const s of all(g)) {
          expect(puckOnFelt(g, s, 4 / PX_360), `puck ${s.clock} on the felt`).toBe(true);
          expect(puckInsideBetLine(g, s, 0.25), `puck ${s.clock} inside the betting line`).toBe(true);
        }
      });

      it('the dealer puck sits right beside the dealer\'s own cards', () => {
        for (const s of all(g)) {
          const cards = s.heroTile ? heroCardsBox(g) : oppCardsBox(s);
          const p = puckBox(s);
          const gapX = Math.max(0, p.left - cards.right, cards.left - p.right);
          const gapY = Math.max(0, p.top - cards.bottom, cards.top - p.bottom);
          expect(Math.hypot(gapX, gapY), `puck ${s.clock} near its cards`).toBeLessThanOrEqual(3.5);
        }
      });

      it(`any two bet anchors are >= ${BET_MIN_GAP_PX}px apart on a 360px phone`, () => {
        for (const slots of layouts(g)) {
          for (const [i, j] of pairs(slots.length)) {
            expect(betDistancePx(slots[i], slots[j], 360), `n=${slots.length} bet ${slots[i].clock}/${slots[j].clock}`).toBeGreaterThanOrEqual(BET_MIN_GAP_PX);
          }
        }
      });

      it('every bet stays on its owner\'s side of the table (never clumped in the middle)', () => {
        const o = g.opponents;
        expect(o[12].bet.x).toBe(50);
        expect(o[10].bet.x).toBeGreaterThanOrEqual(27);
        expect(o[10].bet.x).toBeLessThanOrEqual(31);
        expect(o[2].bet.x).toBeCloseTo(100 - o[10].bet.x, 6);
        expect(o[8].bet.x).toBeGreaterThanOrEqual(26);
        expect(o[8].bet.x).toBeLessThanOrEqual(30);
        expect(o[4].bet.x).toBeCloseTo(100 - o[8].bet.x, 6);
        for (const c of [8, 9, 10, 11]) expect(o[c].bet.x, `bet ${c} left half`).toBeLessThan(46);
        for (const c of [1, 2, 3, 4]) expect(o[c].bet.x, `bet ${c} right half`).toBeGreaterThan(54);
        // 12 o'clock: between its card backs and the board. 10: below its cards, above the board.
        expect(betBox(o[12]).top).toBeGreaterThanOrEqual(oppCardsBox(o[12]).bottom);
        expect(betBox(o[12]).bottom).toBeLessThan(boardBox(g).top);
        expect(betBox(o[10]).top).toBeGreaterThanOrEqual(oppCardsBox(o[10]).bottom);
        expect(betBox(o[10]).bottom).toBeLessThan(boardBox(g).top);
        // 8: above its own cards (between the seat and the pot), well above the hero's cards.
        expect(betBox(o[8]).bottom).toBeLessThanOrEqual(oppCardsBox(o[8]).top);
        expect(betBox(o[8]).top).toBeGreaterThan(potBox(g).bottom);
        expect(heroCardsBox(g).top - betBox(o[8]).bottom).toBeGreaterThan(10);
      });

      it('9-max: the 8 o\'clock bet is clearly closer to its own cards than to the 9 o\'clock cards above it', () => {
        const o = g.opponents;
        const own = oppCardsBox(o[8]).top - betBox(o[8]).bottom;
        const other = betBox(o[8]).top - oppCardsBox(o[9]).bottom;
        expect(own).toBeLessThan(1.5);
        expect(other).toBeGreaterThanOrEqual(3.5);
        // The same lane rule on the right side.
        expect(betBox(o[4]).top - oppCardsBox(o[3]).bottom).toBeGreaterThanOrEqual(3.5);
      });

      it('the hero bet sits between pot and hole cards with >= 18px of free felt above the cards', () => {
        const bet = betBox(g.hero);
        expect(g.hero.bet.x).toBe(50);
        expect(bet.top).toBeGreaterThan(potBox(g).bottom + 1);
        expect((heroCardsBox(g).top - bet.bottom) * PX_360).toBeGreaterThanOrEqual(18);
        expect(g.hero.bet.y).toBeLessThan(g.hero.cards.y);
      });

      it('the hero zone (cards, status tile, hand strength) stays inside the stage, below the pot', () => {
        expect(heroCardsBox(g).top).toBeGreaterThan(potBox(g).bottom);
        expect(g.heroHand.y + 3.5).toBeLessThanOrEqual(g.h + 0.01);
        expect(tileBox(g.hero).top).toBeGreaterThan(heroCardsBox(g).bottom);
      });
    });
  }

  it('converts cqw anchors to stage percent', () => {
    expect(toStagePct({ x: 50, y: 90 }, 180)).toEqual({ x: 50, y: 50 });
  });
});

describe('quick seat (spectator CTA)', () => {
  it('prefers the free or bot-held 6 o\'clock seat, then free seats, then bots', async () => {
    const { pickQuickSeat } = await import('../src/components/mobile/quickSeat');
    const bot = { isBot: true, reservedForPlayerId: null };
    const human = { isBot: false, reservedForPlayerId: null };
    expect(pickQuickSeat([null, human, null])).toBe(0);
    expect(pickQuickSeat([human, bot, null])).toBe(2);
    expect(pickQuickSeat([bot, null, human])).toBe(0);
    expect(pickQuickSeat([human, bot, human])).toBe(1);
    expect(pickQuickSeat([human, { isBot: true, reservedForPlayerId: 'x' }, human])).toBe(null);
  });
});

describe('spectator thumb zone (portrait phone)', () => {
  it('renders one quick-seat button with one quiet hint', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { default: QuickSeat } = await import('../src/components/mobile/QuickSeat');
    const bot = { isBot: true, reservedForPlayerId: null } as never;
    const html = renderToStaticMarkup(createElement(QuickSeat, { seats: [bot, bot, null], onSeat: () => {} }));
    expect(html.match(/data-qa="quick-seat"/g)).toHaveLength(1);
    expect(html).toContain('Mitspielen');
    expect(html).toContain('Oder tippe direkt auf einen Platz am Tisch');
    const free = renderToStaticMarkup(createElement(QuickSeat, { seats: [null, bot], onSeat: () => {} }));
    expect(free).toContain('Platz nehmen');
  });

  it('the old spectator banners are gone from the phone layout', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync('src/components/hud/RoomShell.tsx', 'utf8');
    // Only the phone portrait branch of RoomShell (the desktop spectator line stays as it is).
    const start = src.indexOf('if (mobilePortrait) {');
    const shell = src.slice(start, src.indexOf('</BetDraftProvider>', start));
    expect(start).toBeGreaterThan(0);
    const table = fs.readFileSync('src/components/mobile/MobilePortraitTable.tsx', 'utf8');
    expect(src).not.toMatch(/Tippe auf einen Bot-Platz/);
    expect(shell).not.toMatch(/Du schaust zu — tippe/);
    expect(shell).toMatch(/<QuickSeat /);
    expect(table).not.toMatch(/Bot-Platz/);
  });
});
