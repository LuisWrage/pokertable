import { describe, expect, it } from 'vitest';
import { buildPresets, potShare, type ActionOptions } from '../src/components/common/game';
import type { PublicTableState } from '../shared/types/protocol';

/** Amounts and labels of the quick sizes at a 5/10 table ("50 % Pot" with a plain space). */
function sizes(state: Partial<PublicTableState>, opts: Partial<ActionOptions>) {
  const table = { street: 'flop', currentHighBet: 0, potTotal: 0, config: { smallBlind: 5, bigBlind: 10 }, ...state } as PublicTableState;
  const options = { isMyTurn: true, canRaise: true, toCall: 0, minTo: 10, maxTo: 1000, ...opts } as ActionOptions;
  return buildPresets(table, options).map((p) => [p.id, p.amount, p.label.replace('\u00A0', ' ')]);
}

describe('quick sizes', () => {
  it('first raise before the flop: 20, 25, 30', () => {
    expect(sizes({ street: 'preflop', currentHighBet: 10, potTotal: 15 }, { toCall: 10, minTo: 20 })).toEqual([
      ['x2.2', 20, '40 % Pot'],
      ['x2.5', 25, '60 % Pot'],
      ['x3', 30, '80 % Pot'],
      ['allin', 1000, 'All-In'],
    ]);
  });

  it('after the flop: shares of the pot', () => {
    expect(sizes({ potTotal: 200 }, {})).toEqual([
      ['p0.33', 65, '33 % Pot'],
      ['p0.5', 100, '50 % Pot'],
      ['p0.75', 150, '75 % Pot'],
      ['pot', 200, '100 % Pot'],
      ['allin', 1000, 'All-In'],
    ]);
  });

  it('a raise to the pot is the bet to beat plus the pot after the call', () => {
    expect(sizes({ potTotal: 150, currentHighBet: 50 }, { toCall: 50, minTo: 100 }).at(-2)).toEqual(['pot', 250, '100 % Pot']);
  });

  it('sizes that the minimum makes equal stand there once, with the share they really are', () => {
    expect(sizes({ potTotal: 20 }, {})).toEqual([
      ['p0.33', 10, '50 % Pot'],
      ['p0.75', 15, '75 % Pot'],
      ['pot', 20, '100 % Pot'],
      ['allin', 1000, 'All-In'],
    ]);
  });

  it('a short stack keeps only what is below it', () => {
    expect(sizes({ potTotal: 200 }, { maxTo: 100 }).map(([id]) => id)).toEqual(['p0.33', 'allin']);
    expect(sizes({ potTotal: 200 }, { minTo: 10, maxTo: 10 })).toEqual([['allin', 10, 'All-In']]);
  });

  it('a real fraction of the pot is called by its sign, everything else stays in percent', () => {
    const word = (amount: number, potTotal: number, toCall = 0, currentHighBet = 0) =>
      potShare({ id: 'x', label: 'in Prozent', amount }, { potTotal, currentHighBet }, toCall).replace('\u00A0', ' ');
    expect([25, 50, 75, 100].map((n) => word(n, 100))).toEqual(['in Prozent', '½ Pot', '¾ Pot', 'Pot']);
    expect(word(33, 100)).toBe('⅓ Pot'); // as near as whole chips come
    expect(word(396, 1200)).toBe('in Prozent'); // 33 %, a third would be 400
    expect(word(400, 1200)).toBe('⅓ Pot');
    expect(word(250, 150, 50, 50)).toBe('Pot'); // over the pot after the call
    expect(potShare({ id: 'allin', label: 'All-In', amount: 100 }, { potTotal: 100, currentHighBet: 0 }, 0)).toBe('All-In');
  });
});
