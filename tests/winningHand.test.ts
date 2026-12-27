import { describe, expect, it } from 'vitest';
import { computeShowdown, lookFor } from '../src/components/table/showdown';
import { boxAt, placeHandName, rowsOf } from '../src/utils/handNamePlace';
import { stageShowdown } from '../src/utils/showdownStages';
import type { CardCode, PublicTableState } from '../shared/types/protocol';

const BOARD: CardCode[] = ['KH', '9H', '4H', 'TS', 'TC'];

/** A decided hand: hole cards per seat ('' folded), and who was paid, the biggest share first. */
function decided(hands: (CardCode[] | '')[], paid: number[], board = BOARD): PublicTableState {
  return {
    handId: 'h2', street: 'showdown', board,
    seats: hands.map((cards, i) => ({ seatIndex: i, playerId: `p${i}`, status: cards ? 'active' : 'folded', holeCards: cards || null })),
    lastHandLog: { handId: 'h2', board, winners: paid.map((i) => ({ playerId: `p${i}`, amount: 100 - i, handName: 'x' })) },
  } as unknown as PublicTableState;
}

describe('the hand somebody else wins with', () => {
  it('is named and framed in red, the beaten own hand in white', () => {
    const info = computeShowdown(decided([['KD', 'QC'], ['AH', '3H']], [1]), 0);
    expect(info.opponent?.hand).toBe('Flush');
    expect(lookFor(info, 'AH')).toBe('sd-opp');
    expect(lookFor(info, '9H')).toBe('sd-opp');
    expect(lookFor(info, 'KH')).toBe('sd-both');
    expect(lookFor(info, 'TS')).toBe('sd-hero');
    expect(lookFor(info, 'QC')).toBe('dim');
  });
  it('looks the same for whoever folded or only watches', () => {
    for (const viewer of [0, null]) {
      const info = computeShowdown(decided(['', ['AH', '3H'], ['8D', '8C']], [1]), viewer);
      expect(info.opponent?.hand).toBe('Flush');
      expect(lookFor(info, 'KH')).toBe('sd-opp');
      expect(lookFor(info, 'TS')).toBe('dim');
    }
  });
  it('is not marked when the viewer wins or shares the pot: then the own hand is named and framed', () => {
    const won = computeShowdown(decided([['AH', '3H'], ['KD', 'QC']], [0]), 0);
    expect(won.opponent).toBeUndefined();
    expect(won.own?.hand).toBe('Flush');
    expect([lookFor(won, 'AH'), lookFor(won, 'QC')]).toEqual(['lit', 'dim']);
    expect(computeShowdown(decided([['AS', 'KD'], ['AC', 'KS']], [0, 1]), 0).opponent).toBeUndefined();
  });
  it('is not marked before the result of this very hand is shown', () => {
    // Hands turn while the log still holds the hand before, which p1 won.
    const next = decided([['AH', '3H'], ['KD', 'QC']], [0]);
    const before = { handId: 'h1', board: BOARD, winners: [{ playerId: 'p1', amount: 50, handName: 'x' }] };
    const prev = { ...next, street: 'river', potTotal: 0, seats: next.seats.map((s, i) => (i ? { ...s!, holeCards: null } : s)), lastHandLog: before } as unknown as PublicTableState;
    const stages = stageShowdown(prev, { ...next, potTotal: 0 }, 0)!;
    expect(stages.map((s) => s.phase)).toEqual(['action', 'reveal', 'mark', 'paid']);
    expect(stages.map((s) => computeShowdown(s.state, 0).active)).toEqual([false, false, true, true]);
    expect(stages.every((s) => !computeShowdown(s.state, 0).opponent)).toBe(true);
  });
  it('frames both hands of a shared pot in red, and the winner of a side pot in white', () => {
    const shared = computeShowdown(decided(['', ['AS', 'KD'], ['AC', 'KS']], [1, 2]), null);
    expect(shared.opponent?.hand).toBe('Two Pair');
    expect([lookFor(shared, 'KD'), lookFor(shared, 'KS')]).toEqual(['sd-opp', 'sd-opp']);
    const side = computeShowdown(decided(['', ['AH', '3H'], ['TD', '8C']], [1, 2]), null);
    expect([lookFor(side, 'AH'), lookFor(side, 'TD')]).toEqual(['sd-opp', 'sd-hero']);
  });
});

describe('the place of that name', () => {
  // cards of 6 with gaps of 1: the second to the fourth place of the board have won
  const room = { w: 10, h: 3, bottom: 20, over: [[40, 60]] as Array<[number, number]>, beside: [] as Array<[number, number]>, cloth: { from: 20, to: 80 }, cards: [], chips: [] };
  it('is the middle of the cards that won while nothing lies there', () => {
    expect(placeHandName(room)).toEqual({ x: 50, y: 18.5, clear: true, above: true });
  });
  it('gives way to a shown hand only within the width of those cards', () => {
    const at = placeHandName({ ...room, cards: [boxAt(43, 18, 8, 6)] });
    expect(at.above).toBe(true);
    expect(at.x - 5).toBeGreaterThanOrEqual(47);
    expect(at.x + 5).toBeLessThanOrEqual(60);
  });
  it('covers all cards of a row that is narrower than itself', () => {
    expect(placeHandName({ ...room, w: 26, cards: [boxAt(35, 18, 3, 6)] })).toMatchObject({ above: true });
    expect(placeHandName({ ...room, w: 26, cards: [boxAt(35, 18, 3, 6)] }).x - 13).toBeGreaterThanOrEqual(36.5);
  });
  it('takes the next row of winning cards, then the nearest gap on the cloth', () => {
    const taken = boxAt(50, 18, 12, 6);
    expect(placeHandName({ ...room, over: [[40, 60], [66, 76]], cards: [taken] })).toMatchObject({ x: 71, above: true });
    const beside = placeHandName({ ...room, cards: [taken] });
    expect(beside).toMatchObject({ above: false, clear: true });
    expect(Math.abs(beside.x - 50)).toBeLessThanOrEqual(12.1); // half the hand, half the plate and a little cloth
  });
  it('goes off the board rather than above a card that did not win', () => {
    const taken = boxAt(50, 18, 20, 6);
    expect(placeHandName({ ...room, beside: [[60, 80]], cards: [taken] }).x).toBeLessThanOrEqual(35);
  });
  it('rather covers chips than cards', () => {
    const chips = [boxAt(30, 18, 40, 6), boxAt(70, 18, 40, 6)];
    expect(placeHandName({ ...room, cards: [boxAt(43, 18, 8, 6)], chips })).toMatchObject({ above: true });
  });
  it('says when it is too wide for every gap, and stays on the cloth', () => {
    expect(placeHandName({ ...room, cards: [boxAt(30, 18, 14, 6), boxAt(50, 18, 12, 6), boxAt(70, 18, 14, 6)] }).clear).toBe(false);
    expect(placeHandName({ ...room, over: [[10, 16]], cards: [boxAt(14, 18, 12, 6)] }).x).toBeGreaterThanOrEqual(25);
  });
  it('finds the longest row of neighbouring cards first', () => {
    expect(rowsOf([0, 1, 4])).toEqual([[0, 1], [4, 4]]);
    expect(rowsOf([0, 2, 3, 4])).toEqual([[2, 4], [0, 0]]);
  });
});
