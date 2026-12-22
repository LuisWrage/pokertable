import { describe, expect, it } from 'vitest';
import { presetFor, type ActionOptions } from '../src/components/common/game';
import type { DraggedBetResolution } from '../src/utils/betRounding';
import { TAP_GUARD_MS, boundsNotice, raiseButtonView } from '../src/utils/actionSession';
import { germanHandLabel } from '../src/components/hud/handReadoutText';

// The reference decision: 7d 7s, pot 40, call 25, minimum raise to 40, 1.000 behind.
const OPTS: ActionOptions = {
  isMyTurn: true, toCall: 25, canCheck: false, aggressiveKind: 'raise', minTo: 40, maxTo: 1000, canRaise: true, callAmount: 25, callIsAllIn: false,
};
const res = (p: Partial<DraggedBetResolution>): DraggedBetResolution => ({
  status: 'valid', actionType: 'raise', amount: 70, targetTotal: 70, minValidAmount: 70, minTotal: 70, label: 'RAISE 70', ...p,
} as DraggedBetResolution);
const fmt = (n: number) => String(n);

describe('raise button of the shared action session', () => {
  it('nothing staged: the button names the minimum raise', () => {
    expect(raiseButtonView({ opts: OPTS, draft: 0, total: 0, resolution: null })).toEqual({ word: 'Raise', total: 40, action: 'raise', short: false });
  });

  it('a staged legal amount is what the button shows and sends (the same in every layout)', () => {
    expect(raiseButtonView({ opts: OPTS, draft: 70, total: 70, resolution: res({ targetTotal: 70 }) })).toEqual({ word: 'Raise', total: 70, action: 'raise', short: false });
    expect(raiseButtonView({ opts: OPTS, draft: 75, total: 75, resolution: res({ targetTotal: 75 }) }).total).toBe(75);
  });

  it('first bet of a street reads "Bet"', () => {
    const v = raiseButtonView({ opts: { ...OPTS, aggressiveKind: 'bet', toCall: 0, canCheck: true, minTo: 10 }, draft: 0, total: 0, resolution: null });
    expect(v).toMatchObject({ word: 'Bet', total: 10, action: 'bet' });
  });

  it('chips below the minimum never send: the button points at the minimum', () => {
    const v = raiseButtonView({ opts: OPTS, draft: 30, total: 30, resolution: res({ status: 'below_min', targetTotal: 30 }) });
    expect(v).toEqual({ word: 'Raise', total: 40, action: 'raise', short: true });
  });

  it('the whole stack is an all-in', () => {
    expect(raiseButtonView({ opts: OPTS, draft: 1000, total: 1000, resolution: res({ actionType: 'allin', targetTotal: 1000 }) })).toEqual({ word: 'All-In', total: 1000, action: 'allin', short: false });
    expect(raiseButtonView({ opts: { ...OPTS, minTo: 1000 }, draft: 0, total: 0, resolution: null }).word).toBe('All-In');
  });
});

describe('limits that really changed while a draft was open', () => {
  it('an unchanged or still legal draft gets no notice (a repeated server state resets nothing)', () => {
    expect(boundsNotice(70, OPTS, fmt)).toBeNull();
    expect(boundsNotice(40, OPTS, fmt)).toBeNull();
    expect(boundsNotice(1000, OPTS, fmt)).toBeNull();
  });

  it('a raised minimum is explained and asks for a new confirmation', () => {
    const n = boundsNotice(70, { ...OPTS, minTo: 120 }, fmt);
    expect(n).toContain('Minimum jetzt 120');
    expect(n).toContain('neu bestätigen');
  });

  it('a lowered maximum is explained as well', () => {
    expect(boundsNotice(900, { ...OPTS, maxTo: 600 }, fmt)).toContain('Maximum jetzt 600');
  });

  it('the notice uses the display format it is given (BB is display only)', () => {
    expect(boundsNotice(70, { ...OPTS, minTo: 120 }, (n) => `${n / 10} BB`)).toContain('12 BB');
  });
});

describe('tap guard and ledger wording', () => {
  it('a freshly shown button ignores taps for a short, fixed time', () => {
    expect(TAP_GUARD_MS).toBeGreaterThanOrEqual(250);
    expect(TAP_GUARD_MS).toBeLessThanOrEqual(400);
  });

  it('the ledger uses the table\'s German hand names for the engine labels', () => {
    expect(germanHandLabel('One Pair')).toBe('Paar');
    expect(germanHandLabel('High Card')).toBe('Höchste Karte');
    expect(germanHandLabel('Two Pair')).toBe('Zwei Paare');
    expect(germanHandLabel('Three of a Kind')).toBe('Drilling');
    expect(germanHandLabel('Etwas Neues')).toBe('Etwas Neues');
  });
});

describe('presetFor', () => {
  const sizes = [{ id: 'x2.2', label: '2,2×', amount: 40 }, { id: 'x2.5', label: '2,5×', amount: 40 }, { id: 'allin', label: 'All-In', amount: 1000 }];
  it('marks the first of several sizes with the same amount', () => {
    expect(presetFor(sizes, 40)).toBe('x2.2');
    expect(presetFor(sizes, 41)).toBeUndefined();
  });
  it('marks All-In when a short stack turns every size into the whole stack', () => {
    expect(presetFor(sizes.map((p) => ({ ...p, amount: 90 })), 90)).toBe('allin');
  });
});
