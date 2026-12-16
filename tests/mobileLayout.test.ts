import { describe, expect, it } from 'vitest';
import { detectMobileLayout } from '../src/hooks/useMobileLayout';
import {
  OPPONENT_POSITIONS,
  PORTRAIT_STAGE,
  PORTRAIT_TABLE,
  STOOL_D,
  betBox,
  boardBox,
  boxesOverlap,
  circlesOverlap,
  heroCardsBox,
  mobileLayoutFor,
  oppCardsBox,
  potBox,
  puckBox,
  stoolBox,
  toStagePct,
  type MBox,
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

const inStage = (b: MBox) => b.left >= 0 && b.right <= PORTRAIT_STAGE.w && b.top >= 0 && b.bottom <= PORTRAIT_STAGE.h;

describe('mobileSeatAnchors (portrait 9-max geometry)', () => {
  const nine = mobileLayoutFor(9);

  it('has the hero plus 8 opponents, clockwise from the hero', () => {
    expect(nine).toHaveLength(9);
    expect(nine.map((s) => s.clock)).toEqual([6, 8, 9, 10, 11, 1, 2, 3, 4]);
  });

  it('every layout 2..9 has one slot per seat', () => {
    for (let n = 2; n <= 9; n++) expect(mobileLayoutFor(n)).toHaveLength(n);
  });

  it('all 9 stools lie inside the stage (viewport)', () => {
    for (const s of nine) expect(inStage(stoolBox(s)), `stool ${s.clock}`).toBe(true);
    for (const s of Object.values(OPPONENT_POSITIONS)) expect(inStage(stoolBox(s)), `stool ${s.clock}`).toBe(true);
  });

  it('no two stools overlap in any 2..9 layout (with air)', () => {
    for (let n = 2; n <= 9; n++) {
      const slots = mobileLayoutFor(n);
      for (let i = 0; i < slots.length; i++) {
        for (let j = i + 1; j < slots.length; j++) {
          expect(circlesOverlap(slots[i].stool, slots[j].stool, STOOL_D, 3), `n=${n} ${slots[i].clock}/${slots[j].clock}`).toBe(false);
        }
      }
    }
  });

  it('no bet collides with the 5 community cards or the pot', () => {
    for (const s of Object.values(OPPONENT_POSITIONS).concat(nine[0])) {
      expect(boxesOverlap(betBox(s), boardBox(), 1), `bet ${s.clock} vs board`).toBe(false);
      expect(boxesOverlap(betBox(s), potBox(), 1), `bet ${s.clock} vs pot`).toBe(false);
    }
  });

  it('bets, card backs and dealer pucks stay clear of stools, board, pot and the hero cards', () => {
    const slots = nine;
    const hero = heroCardsBox();
    for (const s of slots.slice(1)) {
      expect(boxesOverlap(oppCardsBox(s), boardBox()), `cards ${s.clock} vs board`).toBe(false);
      expect(boxesOverlap(oppCardsBox(s), potBox()), `cards ${s.clock} vs pot`).toBe(false);
      expect(boxesOverlap(oppCardsBox(s), hero), `cards ${s.clock} vs hero cards`).toBe(false);
      expect(boxesOverlap(betBox(s), hero, 1), `bet ${s.clock} vs hero cards`).toBe(false);
    }
    for (const a of slots) {
      for (const b of slots) {
        expect(boxesOverlap(betBox(a), stoolBox(b)), `bet ${a.clock} vs stool ${b.clock}`).toBe(false);
        expect(boxesOverlap(puckBox(a), stoolBox(b)), `puck ${a.clock} vs stool ${b.clock}`).toBe(false);
        expect(boxesOverlap(puckBox(a), betBox(b)), `puck ${a.clock} vs bet ${b.clock}`).toBe(false);
        if (a !== b) expect(boxesOverlap(betBox(a), betBox(b), 1), `bet ${a.clock} vs bet ${b.clock}`).toBe(false);
      }
    }
  });

  it('bets sit inside the white betting line', () => {
    const t = PORTRAIT_TABLE;
    const r = t.r - t.betLineInset;
    for (const s of nine) {
      const cy = Math.min(t.y1, Math.max(t.y0, s.bet.y));
      expect(Math.hypot(s.bet.x - t.cx, s.bet.y - cy), `bet ${s.clock}`).toBeLessThan(r);
    }
  });

  it('converts cqw anchors to stage percent', () => {
    expect(toStagePct({ x: 50, y: PORTRAIT_STAGE.h / 2 })).toEqual({ x: 50, y: 50 });
  });
});
