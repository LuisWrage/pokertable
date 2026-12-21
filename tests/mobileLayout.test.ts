import { describe, expect, it } from 'vitest';
import { detectMobileLayout } from '../src/hooks/useMobileLayout';
import {
  BET_MIN_GAP_PX,
  BOARD_CARD_W,
  MIN_STAGE_H,
  ROOMY_TABLE_MIN,
  minStageH,
  heroStackBox,
  betDistancePx,
  puckInsideBetLine,
  puckOnFelt,
  SEAT_D,
  TABLE_H,
  cardsOnFelt,
  seatBox,
  seatHitsBox,
  seatsTouch,
  betBox,
  boardBox,
  boxInsideBetLine,
  boxesOverlap,
  heroCardsBox,
  heroShownBox,
  shownCardsBox,
  stickerWingBox,
  mobileLayoutFor,
  oppCardsBox,
  portraitGeometry,
  potBox,
  puckBox,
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
  const ns = g.roomy ? [2, 3, 4, 5, 6] : [7, 8, 9];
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

describe('portrait geometry (round stools along the stadium, 2..9 seats)', () => {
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

  for (const seats of [6, 9]) for (const h of [minStageH(seats), ...HEIGHTS.filter((x) => x > minStageH(seats))]) {
    describe(`${seats === 6 ? '2 to 6' : '7 to 9'} seats, stage ${h.toFixed(1)}cqw tall`, () => {
      const g = portraitGeometry(h, seats);

      it('the table is the desktop stadium on its long axis (94 wide, half-round caps, 106..140 tall)', () => {
        const th = g.table.bottom - g.table.top;
        expect(g.table.right - g.table.left).toBe(94);
        expect(th).toBeGreaterThanOrEqual((g.roomy ? ROOMY_TABLE_MIN : TABLE_H.min) - 0.001);
        expect(th).toBeLessThanOrEqual(TABLE_H.max + 0.001);
      });

      it('every stool keeps at least 4px to the screen edges (even at 360px) and stays in the stage', () => {
        for (const s of all(g)) {
          const b = seatBox(s);
          expect(b.left * PX_360, `stool ${s.clock} left`).toBeGreaterThanOrEqual(4);
          expect((100 - b.right) * PX_360, `stool ${s.clock} right`).toBeGreaterThanOrEqual(4);
          expect(b.top, `stool ${s.clock} top`).toBeGreaterThanOrEqual(0);
          expect(b.bottom, `stool ${s.clock} bottom`).toBeLessThanOrEqual(g.h);
        }
      });

      it('stools are large enough to read (>= 56px on a 360px phone)', () => {
        expect(SEAT_D * PX_360).toBeGreaterThanOrEqual(56);
      });

      it('no two stools touch in any 2..9 layout', () => {
        for (const slots of layouts(g)) {
          const n = slots.length;
          for (const [i, j] of pairs(slots.length)) {
            expect(seatsTouch(slots[i], slots[j], 1), `n=${n} ${slots[i].clock}/${slots[j].clock}`).toBe(false);
          }
        }
      });

      it('the 5 board slots lie strictly inside the betting line with >= 14px air at the sides', () => {
        const b = boardBox(g);
        expect(boxInsideBetLine(g, b, 14 / 3.9)).toBe(true);
        expect(b.right - b.left).toBeCloseTo(5 * BOARD_CARD_W + 4 * 1.03, 1);
      });

      it('the pot sits centred right below the board', () => {
        expect(g.pot.x).toBe(50);
        expect(potBox(g).top).toBeGreaterThan(boardBox(g).bottom);
        expect(potBox(g).top - boardBox(g).bottom).toBeLessThan(3);
      });

      it('no stool touches the board or the pot, and no side stool sits beside the board', () => {
        for (const s of all(g)) {
          expect(seatHitsBox(s, boardBox(g), 1), `stool ${s.clock} vs board`).toBe(false);
          expect(seatHitsBox(s, potBox(g), 1), `stool ${s.clock} vs pot`).toBe(false);
        }
        for (const c of [8, 9, 3, 4]) expect(seatBox(g.opponents[c]).top, `stool ${c} below the board`).toBeGreaterThan(boardBox(g).bottom);
        for (const c of [10, 2]) expect(g.opponents[c].stool.y, `stool ${c} above the board`).toBeLessThan(boardBox(g).top);
      });

      it('no bet anchor collides with the board, the pot, a stool, card backs or another bet', () => {
        for (const slots of layouts(g)) for (const s of slots) {
          expect(boxesOverlap(betBox(s), boardBox(g), 1), `bet ${s.clock} vs board`).toBe(false);
          expect(boxesOverlap(betBox(s), potBox(g), 1), `bet ${s.clock} vs pot`).toBe(false);
          expect(boxInsideBetLine(g, betBox(s)), `bet ${s.clock} inside the betting line`).toBe(true);
          for (const o of slots) {
            expect(seatHitsBox(o, betBox(s)), `bet ${s.clock} vs stool ${o.clock}`).toBe(false);
            if (!o.hero) expect(boxesOverlap(betBox(s), oppCardsBox(o)), `bet ${s.clock} vs cards ${o.clock}`).toBe(false);
            if (o !== s) expect(boxesOverlap(betBox(s), betBox(o), 1), `bet ${s.clock} vs bet ${o.clock}`).toBe(false);
          }
          if (!s.hero && !slots.some((x) => x === g.spectatorBottom)) expect(boxesOverlap(betBox(s), heroCardsBox(g), 0.5), `bet ${s.clock} vs hero cards`).toBe(false);
        }
      });

      it('card backs lie on the cloth, clear of the board, the pot, the hero cards and every stool', () => {
        for (const slots of layouts(g)) for (const s of slots.filter((x) => !x.hero)) {
          expect(cardsOnFelt(g, s), `cards ${s.clock} on the cloth`).toBe(true);
          expect(boxesOverlap(oppCardsBox(s), boardBox(g)), `cards ${s.clock} vs board`).toBe(false);
          expect(boxesOverlap(oppCardsBox(s), potBox(g)), `cards ${s.clock} vs pot`).toBe(false);
          if (!slots.includes(g.spectatorBottom)) expect(boxesOverlap(oppCardsBox(s), heroCardsBox(g)), `cards ${s.clock} vs hero cards`).toBe(false);
          for (const o of slots) expect(seatHitsBox(o, oppCardsBox(s)), `cards ${s.clock} vs stool ${o.clock}`).toBe(false);
          for (const o of slots.filter((x) => x !== s && !x.hero)) {
            expect(boxesOverlap(oppCardsBox(s), oppCardsBox(o)), `cards ${s.clock} vs cards ${o.clock}`).toBe(false);
          }
        }
      });

      it('dealer pucks cover no stool, cards, bet, board or pot', () => {
        for (const slots of layouts(g)) for (const s of slots) {
          expect(boxesOverlap(puckBox(s), boardBox(g)), `puck ${s.clock} vs board`).toBe(false);
          expect(boxesOverlap(puckBox(s), potBox(g)), `puck ${s.clock} vs pot`).toBe(false);
          for (const o of slots) {
            expect(seatHitsBox(o, puckBox(s)), `puck ${s.clock} vs stool ${o.clock}`).toBe(false);
            expect(boxesOverlap(puckBox(s), betBox(o)), `puck ${s.clock} vs bet ${o.clock}`).toBe(false);
            if (!o.hero) expect(boxesOverlap(puckBox(s), oppCardsBox(o)), `puck ${s.clock} vs cards ${o.clock}`).toBe(false);
          }
          if (!slots.includes(g.spectatorBottom)) expect(boxesOverlap(puckBox(s), heroCardsBox(g)), `puck ${s.clock} vs hero cards`).toBe(false);
        }
      });

      it('every dealer puck lies strictly on the blue cloth: >= 4px clear of the rail, inside the betting line', () => {
        for (const s of all(g)) {
          expect(puckOnFelt(g, s, 4 / PX_360), `puck ${s.clock} on the cloth`).toBe(true);
          expect(puckInsideBetLine(g, s, 0.25), `puck ${s.clock} inside the betting line`).toBe(true);
        }
      });

      it('the dealer puck sits right beside the dealer\'s own cards', () => {
        for (const s of all(g)) {
          const cards = s.hero ? heroCardsBox(g) : oppCardsBox(s);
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

      it('every seat has its own lane: cards in front of the stool, the bet further toward the centre', () => {
        const o = g.opponents;
        const centre = { x: 50, y: (g.table.top + g.table.bottom) / 2 };
        const d = (p: { x: number; y: number }) => Math.hypot(p.x - centre.x, (p.y - centre.y) * 0.8);
        for (const s of Object.values(o)) {
          expect(d(s.cards), `cards ${s.clock} in front of the stool`).toBeLessThan(d(s.stool));
          expect(d(s.bet), `bet ${s.clock} toward the centre`).toBeLessThan(d(s.cards));
        }
        expect(o[12].bet.x).toBe(50);
        expect(o[2].bet.x).toBeCloseTo(100 - o[10].bet.x, 6);
        expect(o[4].bet.x).toBeCloseTo(100 - o[8].bet.x, 6);
        for (const c of [8, 9, 10, 11]) if (o[c]) expect(o[c].bet.x, `bet ${c} left half`).toBeLessThan(46);
        for (const c of [1, 2, 3, 4]) if (o[c]) expect(o[c].bet.x, `bet ${c} right half`).toBeGreaterThan(54);
        // 12 and 10 o'clock: the bet stays above the board.
        expect(betBox(o[12]).top).toBeGreaterThanOrEqual(oppCardsBox(o[12]).bottom);
        expect(betBox(o[12]).bottom).toBeLessThan(boardBox(g).top);
        expect(betBox(o[10]).bottom).toBeLessThan(boardBox(g).top);
        if (g.roomy) {
          // Up to 6 seats: beside its own cards, one step toward the pot, never below the hero's bet.
          expect(betBox(o[8]).left).toBeGreaterThanOrEqual(oppCardsBox(o[8]).right);
          expect(betBox(o[8]).bottom).toBeLessThan(heroCardsBox(g).top);
          return;
        }
        // 8: above its own cards (between the seat and the pot), well above the hero's cards.
        expect(betBox(o[8]).bottom).toBeLessThanOrEqual(oppCardsBox(o[8]).top);
        expect(betBox(o[8]).top).toBeGreaterThan(potBox(g).bottom);
        expect(heroCardsBox(g).top - betBox(o[8]).bottom).toBeGreaterThan(10);
      });

      it.skipIf(g.roomy)('9-max: the 8 o\'clock bet is clearly closer to its own cards than to the 9 o\'clock cards above it', () => {
        const o = g.opponents;
        const own = oppCardsBox(o[8]).top - betBox(o[8]).bottom;
        const other = betBox(o[8]).top - oppCardsBox(o[9]).bottom;
        expect(own).toBeLessThan(1.5);
        expect(other).toBeGreaterThanOrEqual(3.5);
        // The same lane rule on the right side.
        expect(betBox(o[4]).top - oppCardsBox(o[3]).bottom).toBeGreaterThanOrEqual(3.5);
      });

      it('the hero bet sits between pot and hole cards with >= 18px of free cloth above the cards', () => {
        const bet = betBox(g.hero);
        expect(g.hero.bet.x).toBe(50);
        expect(bet.top).toBeGreaterThan(potBox(g).bottom + 1);
        expect((heroCardsBox(g).top - bet.bottom) * PX_360).toBeGreaterThanOrEqual(18);
        expect(g.hero.bet.y).toBeLessThan(g.hero.cards.y);
      });

      it.runIf(g.roomy)('up to 6 seats: the own stack stands on the cloth beside the hole cards, clear of every neighbour', () => {
        const b = heroStackBox(g.heroStack!);
        expect(b.left).toBeGreaterThan(betBox(g.hero).right);
        expect(b.top).toBeGreaterThan(potBox(g).bottom);
        for (const slots of layouts(g)) for (const s of slots.filter((x) => !x.hero)) {
          expect(seatHitsBox(s, b), `own stack vs stool ${s.clock}`).toBe(false);
          expect(boxesOverlap(b, oppCardsBox(s)), `own stack vs cards ${s.clock}`).toBe(false);
          expect(boxesOverlap(b, betBox(s)), `own stack vs bet ${s.clock}`).toBe(false);
          expect(boxesOverlap(b, puckBox(s)), `own stack vs puck ${s.clock}`).toBe(false);
        }
        expect(boxesOverlap(b, puckBox(g.hero))).toBe(false);
      });

      it('the hero sits bottom centre: cards in front, the stool below them, hand strength beside the stool', () => {
        expect(g.hero.stool.x).toBe(50);
        expect(heroCardsBox(g).top).toBeGreaterThan(potBox(g).bottom);
        expect(seatBox(g.hero).top).toBeGreaterThan(heroCardsBox(g).bottom);
        expect(seatBox(g.hero).bottom).toBeLessThanOrEqual(g.h + 0.01);
        // Hand strength: right end left of the stool, on the floor below the table contour.
        expect(g.heroHand.x).toBeLessThan(seatBox(g.hero).left - 2);
        expect(g.heroHand.y - 4).toBeGreaterThan(g.table.bottom);
        // Sticker trigger (44px): right of the stool, inside the stage.
        expect(g.stickerBtn.x - 5.6).toBeGreaterThan(seatBox(g.hero).right + 2);
        expect(g.stickerBtn.x + 6.2).toBeLessThanOrEqual(100);
      });

      it('the sticker wings lie beside the own hole cards and hide no stool, hand, bet or puck at 2..9 seats', () => {
        for (const widthPx of [343, 360, 393, 440]) {
          for (const side of ['left', 'right'] as const) {
            const wing = stickerWingBox(g, side, widthPx);
            expect(wing.left * (widthPx / 100), `${side} wing left @${widthPx}`).toBeGreaterThanOrEqual(2);
            expect((100 - wing.right) * (widthPx / 100), `${side} wing right @${widthPx}`).toBeGreaterThanOrEqual(2);
            expect(boxesOverlap(wing, heroCardsBox(g)), `${side} wing on the own cards @${widthPx}`).toBe(false);
            expect(boxesOverlap(wing, betBox(g.hero)), `${side} wing on the own bet @${widthPx}`).toBe(false);
            expect(boxesOverlap(wing, puckBox(g.hero)), `${side} wing on the own puck @${widthPx}`).toBe(false);
            for (const s of Object.values(g.opponents)) {
              expect(seatHitsBox(s, wing), `${side} wing on stool ${s.clock} @${widthPx}`).toBe(false);
              expect(boxesOverlap(wing, oppCardsBox(s)), `${side} wing on hand ${s.clock} @${widthPx}`).toBe(false);
              expect(boxesOverlap(wing, betBox(s)), `${side} wing on bet ${s.clock} @${widthPx}`).toBe(false);
              expect(boxesOverlap(wing, puckBox(s)), `${side} wing on puck ${s.clock} @${widthPx}`).toBe(false);
            }
          }
        }
      });

      it('an open sticker wing keeps at least 6px to every stool and never dips into the own stool row', () => {
        for (const widthPx of [343, 360, 375, 393, 440]) {
          const px = widthPx / 100;
          // The stage of a short phone has floor beside it; the right wing may use it to step past the button.
          for (const sideRoom of [0, 16]) {
            // A stage narrower than 360px only exists on a short phone, where it is fitted by height and
            // therefore has floor beside it (375 x 667: 343px stage, 16px each side).
            if (sideRoom === 0 && widthPx < 360) continue;
            for (const side of ['left', 'right'] as const) {
              const wing = stickerWingBox(g, side, widthPx, sideRoom);
              for (const s of Object.values(g.opponents)) expect(seatHitsBox(s, wing, 6 / px), `${side} wing near stool ${s.clock} @${widthPx}/${sideRoom}`).toBe(false);
              expect((g.hero.stool.y - wing.bottom) * px, `${side} wing above the stool row @${widthPx}`).toBeGreaterThanOrEqual(12 - 0.01);
              if (side === 'right') {
                const btnRight = g.stickerBtn.x + 22 / px;
                const btnTop = g.stickerBtn.y - 22 / px;
                expect(wing.left >= btnRight || wing.bottom <= btnTop, `right wing on the sticker button @${widthPx}/${sideRoom}`).toBe(true);
              }
            }
          }
        }
      });

      it('shown hands never lie on each other, on the board, on the pot or on the hero\'s shown hand', () => {
        for (const n of g.roomy ? [2, 3, 4, 5, 6] : [7, 8, 9]) {
          const opp = mobileLayoutFor(n, g).slice(1);
          const mine = heroShownBox(g);
          expect(mine.top).toBeGreaterThan(potBox(g).bottom);
          for (let i = 0; i < opp.length; i++) {
            const a = shownCardsBox(opp[i]);
            expect(boxesOverlap(a, boardBox(g), 0.3), `${n}-max ${opp[i].clock} on board`).toBe(false);
            expect(boxesOverlap(a, potBox(g)), `${n}-max ${opp[i].clock} on pot`).toBe(false);
            expect(boxesOverlap(a, mine, 0.3), `${n}-max ${opp[i].clock} on hero shown hand`).toBe(false);
            for (const other of opp) if (other !== opp[i]) expect(seatHitsBox(other, a), `${n}-max ${opp[i].clock} on stool ${other.clock}`).toBe(false);
            for (let j = i + 1; j < opp.length; j++) {
              expect(boxesOverlap(a, shownCardsBox(opp[j]), 0.3), `${n}-max ${opp[i].clock} / ${opp[j].clock}`).toBe(false);
            }
          }
        }
      });
    });
  }

  it('converts cqw anchors to stage percent', () => {
    expect(toStagePct({ x: 50, y: 90 }, 180)).toEqual({ x: 50, y: 50 });
  });
});

describe('quick seat (spectator CTA)', () => {
  it('prefers the free or bot-held 6 o\'clock seat, then free seats, then bots', async () => {
    const { pickQuickSeat } = await import('../src/components/mobile/pickQuickSeat');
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
