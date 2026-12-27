import { describe, expect, it } from 'vitest';
import {
  betResolutionText,
  getCoarseSliderStep,
  parseChipAmount,
  resolveDraggedBetAction,
  sliderAmount,
  sliderFraction,
  snapBetAmountUp,
  pageBetAmount,
  stepBetAmount,
} from '../src/utils/betRounding';
import { pointInBetZone } from '../src/utils/betZone';
import { baseBettingDenom } from '../src/utils/chipBreakdown';

describe('parseChipAmount', () => {
  it('reads German notation', () => {
    for (const [text, chips] of [['1200', 1200], ['1.200', 1200], ['1.2000', 12000], ['1.250.000', 1_250_000], ['1,200', 1200], ['12,5', 13], [' 1 200 ', 1200], ['0', 0]] as const) {
      expect(parseChipAmount(text), text).toBe(chips);
    }
  });
  it('says no to everything that is not an amount', () => {
    for (const text of ['', ' ', 'abc', '-50', '1e5', '1,2,3', ',', '99999999999999999999']) expect(parseChipAmount(text), text).toBeNull();
  });
});

describe('getCoarseSliderStep', () => {
  it('maps blind levels to clean steps', () => {
    expect(getCoarseSliderStep(2)).toBe(5);
    expect(getCoarseSliderStep(4)).toBe(5);
    expect(getCoarseSliderStep(5)).toBe(10);
    expect(getCoarseSliderStep(10)).toBe(10);
    expect(getCoarseSliderStep(20)).toBe(25);
    expect(getCoarseSliderStep(25)).toBe(25);
    expect(getCoarseSliderStep(40)).toBe(50);
    expect(getCoarseSliderStep(50)).toBe(50);
    expect(getCoarseSliderStep(100)).toBe(100);
  });

  it('rounds big blinds above 100 up to a clean half-magnitude', () => {
    expect(getCoarseSliderStep(150)).toBe(150);
    expect(getCoarseSliderStep(120)).toBe(150);
    expect(getCoarseSliderStep(200)).toBe(200);
    expect(getCoarseSliderStep(1000)).toBe(1000);
    expect(getCoarseSliderStep(1200)).toBe(1500);
  });

  it('falls back to the smallest step for broken input', () => {
    expect(getCoarseSliderStep(0)).toBe(5);
    expect(getCoarseSliderStep(Number.NaN)).toBe(5);
  });
});

describe('snapBetAmountUp — coarse mode', () => {
  it('rounds up to even multiples of the step', () => {
    expect(snapBetAmountUp(21, 20, 1000, 10, false)).toBe(30);
    expect(snapBetAmountUp(29.4, 20, 1000, 10, false)).toBe(30);
    expect(snapBetAmountUp(131, 20, 1000, 25, false)).toBe(150);
  });

  it('keeps exact multiples where they are', () => {
    expect(snapBetAmountUp(30, 20, 1000, 10, false)).toBe(30);
    expect(snapBetAmountUp(150, 20, 1000, 25, false)).toBe(150);
    expect(snapBetAmountUp(0.3 * 3 * 100, 20, 1000, 10, false)).toBe(90);
  });

  it('min (far left) and max / all-in (far right) stay exactly reachable', () => {
    expect(snapBetAmountUp(23, 23, 997, 10, false)).toBe(23);
    expect(snapBetAmountUp(5, 23, 997, 10, false)).toBe(23);
    expect(snapBetAmountUp(997, 23, 997, 10, false)).toBe(997);
    expect(snapBetAmountUp(992, 23, 997, 10, false)).toBe(997); // ceil to 1000 is clamped to all-in
    expect(snapBetAmountUp(5000, 23, 997, 10, false)).toBe(997);
  });

  it('returns the all-in when it is smaller than the minimum', () => {
    expect(snapBetAmountUp(50, 120, 80, 10, false)).toBe(80);
    expect(snapBetAmountUp(50, 120, 80, 10, true)).toBe(80);
  });

  it('treats a non-positive step as 1 and NaN as min', () => {
    expect(snapBetAmountUp(37.2, 20, 100, 0, false)).toBe(38);
    expect(snapBetAmountUp(Number.NaN, 20, 100, 10, false)).toBe(20);
  });
});

describe('snapBetAmountUp — fine mode', () => {
  it('has exact one-chip precision', () => {
    expect(snapBetAmountUp(37.4, 20, 1000, 25, true)).toBe(37);
    expect(snapBetAmountUp(37.6, 20, 1000, 25, true)).toBe(38);
    expect(snapBetAmountUp(123, 20, 1000, 100, true)).toBe(123);
  });

  it('clamps to [min, max]', () => {
    expect(snapBetAmountUp(3, 20, 1000, 10, true)).toBe(20);
    expect(snapBetAmountUp(1203, 20, 1000, 10, true)).toBe(1000);
  });
});

describe('slider scale', () => {
  it('small amounts get as much room as big ones', () => {
    expect(sliderFraction(20, 20, 2000)).toBe(0);
    expect(sliderFraction(200, 20, 2000)).toBeCloseTo(0.5);
    expect(sliderFraction(2000, 20, 2000)).toBe(1);
  });

  it('on a phone (180px) one step at the bottom takes more than a finger tremble', () => {
    const at = (px: number) => sliderAmount(px / 180, 20, 1000, 10);
    expect(at(0)).toBe(20);
    expect(at(5)).toBe(20);
    expect(at(15)).toBe(30);
    expect(at(30)).toBe(40);
  });

  it('never runs backwards, stays inside the limits and reaches both ends exactly', () => {
    for (const [min, max, step] of [[20, 995, 10], [23, 997, 10], [100, 4_987, 50], [10_000, 1_250_000, 10_000], [40, 55, 25], [1, 3, 5]] as const) {
      let last = min as number;
      for (let i = 0; i <= 1000; i++) {
        const v = sliderAmount(i / 1000, min, max, step);
        expect(v).toBeGreaterThanOrEqual(last);
        last = v;
      }
      expect(sliderAmount(0, min, max, step)).toBe(min);
      expect(last).toBe(max);
      expect(sliderAmount(-0.2, min, max, step)).toBe(min);
      expect(sliderAmount(1.2, min, max, step)).toBe(max);
    }
  });

  it('big amounts move in bigger clean steps', () => {
    const near = (amount: number) => sliderAmount(sliderFraction(amount, 20, 100_000), 20, 100_000, 10);
    expect(near(147)).toBe(150);
    expect(near(1_234)).toBe(1_250);
    expect(near(12_345)).toBe(12_500);
  });

  it('a stack below the minimum leaves only the all-in', () => {
    expect(sliderFraction(80, 120, 80)).toBe(1);
    expect(sliderAmount(0, 120, 80, 10)).toBe(80);
  });
});

describe('stepBetAmount (keyboard)', () => {
  it('coarse arrows move to the next / previous grid value', () => {
    expect(stepBetAmount(20, 1, 20, 995, 10, false)).toBe(30);
    expect(stepBetAmount(23, 1, 20, 995, 10, false)).toBe(30);
    expect(stepBetAmount(30, -1, 20, 995, 10, false)).toBe(20);
    expect(stepBetAmount(37, -1, 20, 995, 10, false)).toBe(30);
  });

  it('coarse arrows reach both ends exactly', () => {
    expect(stepBetAmount(990, 1, 20, 995, 10, false)).toBe(995);
    expect(stepBetAmount(995, -1, 20, 995, 10, false)).toBe(990);
    expect(stepBetAmount(25, -1, 20, 995, 10, false)).toBe(20);
    expect(stepBetAmount(20, -1, 20, 995, 10, false)).toBe(20);
  });

  it('page up / page down moves by a tenth of the way and reaches both ends', () => {
    const way = [20];
    while (way.at(-1)! < 995) way.push(pageBetAmount(way.at(-1)!, 1, 20, 995, 10));
    expect(way.length).toBeLessThanOrEqual(12);
    expect(way.every((v, i) => i === 0 || v > way[i - 1])).toBe(true);
    expect(pageBetAmount(995, 1, 20, 995, 10)).toBe(995);
    expect(pageBetAmount(995, -1, 20, 995, 10)).toBeLessThan(800);
    expect(pageBetAmount(20, -1, 20, 995, 10)).toBe(20);
  });

  it('page up is never smaller than one step, and a stack below the minimum stays the all-in', () => {
    expect(pageBetAmount(20, 1, 20, 24, 10)).toBe(24);
    expect(pageBetAmount(80, -1, 120, 80, 10)).toBe(80);
  });

  it('shift + arrow moves one chip', () => {
    expect(stepBetAmount(30, 1, 20, 995, 10, true)).toBe(31);
    expect(stepBetAmount(30, -1, 20, 995, 10, true)).toBe(29);
    expect(stepBetAmount(995, 1, 20, 995, 10, true)).toBe(995);
  });
});

const base = { currentBet: 0, currentHighBet: 0, minRaiseTo: 10, heroStack: 1000 };

describe('resolveDraggedBetAction — opening bet', () => {
  it('a bet at or above the minimum is a valid bet', () => {
    const r = resolveDraggedBetAction({ ...base, amount: 150 });
    expect(r).toMatchObject({ status: 'valid', actionType: 'bet', targetTotal: 150, hintText: 'BET 150' });
    expect(resolveDraggedBetAction({ ...base, amount: 10 })).toMatchObject({ status: 'valid', actionType: 'bet', targetTotal: 10 });
  });

  it('below the minimum bet stays staged', () => {
    const r = resolveDraggedBetAction({ ...base, amount: 5 });
    expect(r).toMatchObject({ status: 'below_min', actionType: 'bet', minValidAmount: 10, minTotal: 10, hintText: 'MIN BET 10' });
  });

  it('nothing staged is never valid', () => {
    expect(resolveDraggedBetAction({ ...base, amount: 0 }).status).toBe('below_min');
  });
});

describe('resolveDraggedBetAction — facing a bet (call vs. raise)', () => {
  const facing = { currentBet: 0, currentHighBet: 60, minRaiseTo: 120, heroStack: 1000 };

  it('exactly the call amount is a call', () => {
    expect(resolveDraggedBetAction({ ...facing, amount: 60 })).toMatchObject({
      status: 'valid', actionType: 'call', targetTotal: 60, hintText: 'CALL 60',
    });
  });

  it('less than the call is below the minimum (call)', () => {
    expect(resolveDraggedBetAction({ ...facing, amount: 25 })).toMatchObject({
      status: 'below_min', actionType: 'call', minValidAmount: 60, hintText: 'MIN CALL 60',
    });
  });

  it('between call and min-raise is below the minimum (raise)', () => {
    expect(resolveDraggedBetAction({ ...facing, amount: 100 })).toMatchObject({
      status: 'below_min', actionType: 'raise', minValidAmount: 120, minTotal: 120, hintText: 'MIN RAISE 120',
    });
  });

  it('min-raise and above are raises to the street total', () => {
    expect(resolveDraggedBetAction({ ...facing, amount: 120 })).toMatchObject({ status: 'valid', actionType: 'raise', targetTotal: 120 });
    expect(resolveDraggedBetAction({ ...facing, amount: 150 })).toMatchObject({ status: 'valid', actionType: 'raise', hintText: 'RAISE 150' });
  });

  it('counts chips already in front of the hero (big blind preflop)', () => {
    const bb = { currentBet: 10, currentHighBet: 30, minRaiseTo: 50, heroStack: 990 };
    expect(resolveDraggedBetAction({ ...bb, amount: 20 })).toMatchObject({ status: 'valid', actionType: 'call', targetTotal: 30, hintText: 'CALL 20' });
    expect(resolveDraggedBetAction({ ...bb, amount: 30 })).toMatchObject({ status: 'below_min', actionType: 'raise', minValidAmount: 40, minTotal: 50 });
    expect(resolveDraggedBetAction({ ...bb, amount: 40 })).toMatchObject({ status: 'valid', actionType: 'raise', targetTotal: 50 });
  });

  it('big blind option preflop (nothing to call) raises, it never bets', () => {
    const option = { currentBet: 10, currentHighBet: 10, minRaiseTo: 20, heroStack: 990 };
    expect(resolveDraggedBetAction({ ...option, amount: 10 })).toMatchObject({ status: 'valid', actionType: 'raise', targetTotal: 20 });
    expect(resolveDraggedBetAction({ ...option, amount: 5 })).toMatchObject({ status: 'below_min', actionType: 'raise', minTotal: 20 });
  });
});

describe('resolveDraggedBetAction — all-in', () => {
  it('the whole stack is always an all-in', () => {
    expect(resolveDraggedBetAction({ ...base, amount: 1000 })).toMatchObject({ status: 'valid', actionType: 'allin', targetTotal: 1000, hintText: 'ALL-IN' });
  });

  it('more than the stack is clamped to the all-in', () => {
    expect(resolveDraggedBetAction({ ...base, amount: 5000 })).toMatchObject({ status: 'valid', actionType: 'allin', amount: 1000 });
  });

  it('all-in smaller than the min-raise is valid', () => {
    const short = { currentBet: 0, currentHighBet: 60, minRaiseTo: 120, heroStack: 90 };
    expect(resolveDraggedBetAction({ ...short, amount: 90 })).toMatchObject({ status: 'valid', actionType: 'allin', targetTotal: 90 });
    // A call is still possible below the all-in.
    expect(resolveDraggedBetAction({ ...short, amount: 60 })).toMatchObject({ status: 'valid', actionType: 'call' });
    // Between call and all-in: the min-raise is out of reach, so the next valid size is the all-in.
    expect(resolveDraggedBetAction({ ...short, amount: 75 })).toMatchObject({
      status: 'below_min', actionType: 'allin', minValidAmount: 90, minTotal: 90, hintText: 'MIN ALL-IN 90',
    });
  });

  it('all-in smaller than the call is valid; less is below the minimum', () => {
    const tiny = { currentBet: 0, currentHighBet: 200, minRaiseTo: 400, heroStack: 80 };
    expect(resolveDraggedBetAction({ ...tiny, amount: 80 })).toMatchObject({ status: 'valid', actionType: 'allin', targetTotal: 80 });
    expect(resolveDraggedBetAction({ ...tiny, amount: 50 })).toMatchObject({ status: 'below_min', actionType: 'allin', minValidAmount: 80 });
  });
});

describe('betResolutionText', () => {
  it('formats plaque and hint with the given formatter', () => {
    const fmt = (n: number) => `${n / 10} BB`;
    const below = resolveDraggedBetAction({ currentBet: 0, currentHighBet: 60, minRaiseTo: 120, heroStack: 1000, amount: 100 });
    expect(betResolutionText(below, fmt)).toEqual({ plaque: 'MIN 12 BB', hint: 'MIN RAISE 12 BB' });
    const raise = resolveDraggedBetAction({ currentBet: 0, currentHighBet: 60, minRaiseTo: 120, heroStack: 1000, amount: 150 });
    expect(betResolutionText(raise, String)).toEqual({ plaque: 'RAISE 150', hint: 'RAISE 150' });
  });
});

describe('pointInBetZone (stadium betting line)', () => {
  const rect = { left: 100, top: 100, width: 400, height: 100 };
  it('accepts the centre and the straight middle section edges', () => {
    expect(pointInBetZone(rect, 300, 150)).toBe(true);
    expect(pointInBetZone(rect, 160, 105)).toBe(true); // inside the straight band near the top edge
  });
  it('rejects the rect corners outside the round ends', () => {
    expect(pointInBetZone(rect, 104, 104)).toBe(false);
    expect(pointInBetZone(rect, 496, 196)).toBe(false);
  });
  it('accepts points inside the round ends', () => {
    expect(pointInBetZone(rect, 110, 150)).toBe(true);
  });
  it('rejects everything outside the rect', () => {
    expect(pointInBetZone(rect, 300, 99)).toBe(false);
    expect(pointInBetZone(rect, 510, 150)).toBe(false);
    expect(pointInBetZone({ left: 0, top: 0, width: 0, height: 0 }, 0, 0)).toBe(false);
  });
});

describe('step of the amount bar', () => {
  it('is the largest chip not above the big blind', () => {
    expect(baseBettingDenom(10)).toBe(5);
    expect(baseBettingDenom(2)).toBe(1);
    expect(baseBettingDenom(25)).toBe(25);
    expect(baseBettingDenom(200)).toBe(100);
  });
});
