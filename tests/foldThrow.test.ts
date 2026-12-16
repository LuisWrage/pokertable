import { describe, expect, it } from 'vitest';
import {
  HERO_FOLD,
  HERO_FOLD_LAND_SCALE,
  HERO_FOLD_RISE_CQW,
  HERO_FAN_CQW,
  OPP_FOLD,
  REDUCED_FOLD,
  foldRunForHand,
  foldStarted,
  heroCardThrow,
  heroFoldTotal,
  nextFoldRun,
  oppFoldTotal,
  oppMuck,
  pxToCqw,
  releaseImpulseX,
  type FoldThrowRun,
  type SeatCardsSnapshot,
} from '../src/utils/foldThrow';

const live = (handId: string): SeatCardsSnapshot => ({ handId, visible: true, folded: false });
const folded = (handId: string): SeatCardsSnapshot => ({ handId, visible: false, folded: true });
const heroStart = (release: FoldThrowRun['release'] = null) => ({ kind: 'hero' as const, cards: ['AS', 'KD'] as FoldThrowRun['cards'], release });
/** Hero cards anchor -> table centre (cqw) in the 9-max layout: up and a little right. */
const TO_CENTRE = { x: 6.7, y: -13 };

describe('fold throw lifecycle', () => {
  it('starts from a normal fold (button, shortcut, timeout) at the seat position', () => {
    const run = nextFoldRun(null, live('h1'), folded('h1'), heroStart());
    expect(run).toEqual({ handId: 'h1', kind: 'hero', cards: ['AS', 'KD'], release: null });
    const p = heroCardThrow(0, run!.release, TO_CENTRE);
    expect(p.releaseX[0]).toBe(0);
    expect(p.releaseY[0]).toBe(0);
    expect(p.releaseX.at(-1)).toBe(0);
  });

  it('starts from the exact drag release offset and carries a clamped part of the throw impulse', () => {
    const release = { x: 80, y: -150 };
    const run = nextFoldRun(null, live('h1'), folded('h1'), heroStart(release));
    expect(run?.release).toEqual(release);
    const p = heroCardThrow(1, run!.release, TO_CENTRE);
    // 0% keyframe = where the pointer let go: no snap back to the seat.
    expect(p.releaseX[0]).toBe(80);
    expect(p.releaseY[0]).toBe(-150);
    expect(p.releaseX.at(-1)).toBe(20);
    expect(releaseImpulseX(400)).toBe(28);
    expect(releaseImpulseX(-400)).toBe(-28);
    expect(releaseImpulseX(-40)).toBe(-10);
  });

  it('never starts on mount into an already folded seat (reload, reconnect, late join)', () => {
    expect(foldStarted(null, folded('h1'))).toBe(false);
    expect(nextFoldRun(null, folded('h1'), folded('h1'), heroStart())).toBeNull();
    // Folded in an earlier hand, seen for the first time in a new hand.
    expect(foldStarted(live('h1'), folded('h2'))).toBe(false);
  });

  it('drops a running throw at once when the hand changes (new hand, room reset)', () => {
    const run = nextFoldRun(null, live('h1'), folded('h1'), heroStart());
    expect(foldRunForHand(run, 'h1')).not.toBeNull();
    expect(foldRunForHand(run, 'h2')).toBeNull();
    expect(nextFoldRun(run, folded('h1'), live('h2'), heroStart())).toBeNull();
    expect(nextFoldRun(run, folded('h1'), { handId: '', visible: false, folded: false }, heroStart())).toBeNull();
  });

  it('keeps the run while other props change inside the same hand', () => {
    const run = nextFoldRun(null, live('h1'), folded('h1'), heroStart());
    expect(nextFoldRun(run, folded('h1'), { handId: 'h1', visible: false, folded: true }, heroStart({ x: 1, y: 1 }))).toBe(run);
  });
});

describe('hero throw choreography', () => {
  it('turns 180deg with a light forward tilt inside the first 270ms', () => {
    const p = heroCardThrow(0, null, TO_CENTRE);
    expect(p.flip.duration).toBe(0.27);
    expect(p.flip.rotateY).toEqual([0, 180]);
    expect(p.flip.rotateX).toEqual([0, 16, 0]);
  });

  it('lands scattered on the felt in front of the hero, then is swept toward the centre', () => {
    const a = heroCardThrow(0, null, TO_CENTRE);
    const b = heroCardThrow(1, null, TO_CENTRE);
    expect(a.delay).toBe(0);
    expect(b.delay).toBeCloseTo(0.045);
    // Upward travel: ~92px at a 1440 stage, inside the 90..130px band.
    expect(-a.y[4] * 14.4).toBeGreaterThanOrEqual(85);
    expect(-a.y[4] * 14.4).toBeLessThanOrEqual(130);
    expect(a.y[4]).toBeCloseTo(-HERO_FOLD_RISE_CQW, 5);
    // Absolute landing (slot ±fan/2 + path): the fan closes, card 1 lands left of card 2, 22px apart at 1440.
    const absA = -HERO_FAN_CQW / 2 + a.x[4];
    const absB = HERO_FAN_CQW / 2 + b.x[4];
    expect(absA).toBeLessThan(absB);
    expect((absB - absA) * 14.4).toBeCloseTo(22, 0);
    // Clear of the pot label: it starts at ~45% stage x, i.e. 1.7cqw right of the hero cards anchor (43.3%).
    const halfLanded = (5.5 * HERO_FOLD_LAND_SCALE) / 2;
    expect(absB + halfLanded + 0.5).toBeLessThan(1.7);
    expect(a.rotate[3]).toBe(-11);
    expect(b.rotate[3]).toBe(6);
    expect(a.scale[3]).toBe(HERO_FOLD_LAND_SCALE);
    // Sweep: 24px toward the centre (up-right from the hero) and out.
    const sweep = Math.hypot(a.x[5] - a.x[4], a.y[5] - a.y[4]);
    expect(sweep).toBeCloseTo(pxToCqw(24), 5);
    expect(a.x[5]).toBeGreaterThan(a.x[4]);
    expect(a.y[5]).toBeLessThan(a.y[4]);
    expect(a.opacity.at(-1)).toBe(0);
  });

  it('casts a high soft shadow at the peak and a tight flat one on touch-down', () => {
    const p = heroCardThrow(0, null, TO_CENTRE);
    expect(p.boxShadow[1]).toBe('0 16px 24px rgba(0, 0, 0, 0.36)');
    expect(p.boxShadow[2]).toBe('0 2px 5px rgba(0, 0, 0, 0.52)');
  });

  it('totals flight + rest + sweep (+ stagger); reduced motion is a short turn and fade', () => {
    expect(heroFoldTotal(false)).toBeCloseTo(HERO_FOLD.stagger + 0.44 + 0.38 + 0.26);
    expect(heroFoldTotal(true)).toBeCloseTo(REDUCED_FOLD.flip + REDUCED_FOLD.fade);
  });
});

describe('opponent muck', () => {
  it('glides ~35px toward the centre with a light turn, rests 180ms and fades in 200ms', () => {
    const m = oppMuck({ x: 0, y: 10 }, 1);
    expect(m.duration).toBeCloseTo(OPP_FOLD.glide + OPP_FOLD.rest + OPP_FOLD.fade);
    const dist = Math.hypot(m.x[1], m.y[1]) * 14.4;
    expect(dist).toBeGreaterThanOrEqual(28);
    expect(dist).toBeLessThanOrEqual(42);
    expect(m.y[1]).toBeGreaterThan(0);
    expect(m.rotate[1]).toBe(9);
    expect(m.opacity).toEqual([1, 1, 1, 0]);
    expect(m.times[1]).toBeCloseTo(0.34 / 0.72);
    expect(m.times[2]).toBeCloseTo(0.52 / 0.72);
    expect(oppFoldTotal(true)).toBe(REDUCED_FOLD.fade);
  });
});
