import { describe, expect, it } from 'vitest';
import { buildPresets, type ActionOptions, type Preset } from '../src/components/common/game';
import type { PublicTableState } from '../shared/types/protocol';

/** The quick sizes at a 5/10 table: label (with a plain space) and amount, or why there is none. */
function sizes(state: Partial<PublicTableState>, opts: Partial<ActionOptions>) {
  const table = { street: 'flop', currentHighBet: 0, potTotal: 0, config: { smallBlind: 5, bigBlind: 10 }, ...state } as PublicTableState;
  const options = { isMyTurn: true, canRaise: true, toCall: 0, minTo: 10, maxTo: 1000, ...opts } as ActionOptions;
  return buildPresets(table, options).map((p) => [p.label.replace('\u00A0', ' '), p.amount ?? p.off]);
}

describe('quick sizes', () => {
  it('first raise before the flop: the same shares as on every other street', () => {
    // Pot 15 and a call of 10 make 25; half of it over the big blind is 22,50.
    expect(sizes({ street: 'preflop', currentHighBet: 10, potTotal: 15 }, { toCall: 10, minTo: 20 })).toEqual([
      ['½ Pot', 25],
      ['¾ Pot', 30],
      ['Pot', 35],
      ['All-In', 1000],
    ]);
  });

  it('after the flop: shares of the pot', () => {
    expect(sizes({ potTotal: 200 }, {})).toEqual([['½ Pot', 100], ['¾ Pot', 150], ['Pot', 200], ['All-In', 1000]]);
  });

  it('a raise to the pot is the bet to beat plus the pot after the call', () => {
    expect(sizes({ potTotal: 150, currentHighBet: 50 }, { toCall: 50, minTo: 100 })[2]).toEqual(['Pot', 250]);
  });

  it('whole small blinds, never a crooked number', () => {
    expect(sizes({ potTotal: 205 }, {})).toEqual([['½ Pot', 105], ['¾ Pot', 155], ['Pot', 205], ['All-In', 1000]]);
  });

  it('a size below the least that is allowed becomes that least', () => {
    expect(sizes({ potTotal: 20, currentHighBet: 10 }, { toCall: 10, minTo: 40 })).toEqual([['Minimum', 40], ['¾ Pot', 'zu klein'], ['Pot', 'zu klein'], ['All-In', 1000]]);
    expect(sizes({ potTotal: 90, currentHighBet: 30 }, { toCall: 30, minTo: 100 })).toEqual([['Minimum', 100], ['¾ Pot', 120], ['Pot', 150], ['All-In', 1000]]);
  });

  it('a short stack: what is above it keeps its place and says so', () => {
    expect(sizes({ potTotal: 200 }, { maxTo: 120 })).toEqual([['½ Pot', 100], ['¾ Pot', 'zu hoch'], ['Pot', 'zu hoch'], ['All-In', 120]]);
    expect(sizes({ potTotal: 200 }, { maxTo: 100 })[0]).toEqual(['½ Pot', 'zu hoch']);
  });

  it('always four in the same order, every amount once and inside the limits', () => {
    for (let pot = 0; pot <= 400; pot += 7) {
      for (const minTo of [10, 25, 63, 200]) {
        for (const maxTo of [201, 340, 5000]) {
          const table = { potTotal: pot, currentHighBet: minTo - 10, config: { smallBlind: 5 } } as PublicTableState;
          const all: Preset[] = buildPresets(table, { toCall: 10, minTo, maxTo });
          expect(all.map((p) => p.id)).toEqual(['p0.5', 'p0.75', 'pot', 'allin']);
          const amounts = all.flatMap((p) => (p.amount === null ? [] : [p.amount]));
          expect(new Set(amounts).size).toBe(amounts.length);
          expect(amounts.every((n) => n >= minTo && n <= maxTo)).toBe(true);
          expect(amounts).toEqual([...amounts].sort((a, b) => a - b));
        }
      }
    }
  });
});
