import { describe, expect, it } from 'vitest';
import { potDetail, potWord } from '../src/utils/potLine';

describe('pot line', () => {
  it('counts the pots as soon as there are side pots', () => {
    expect(potWord([])).toBe('Pot');
    expect(potWord([{ amount: 40 }])).toBe('Pot');
    expect(potWord([{ amount: 90 }, { amount: 60 }, { amount: 20 }])).toBe('3 Pots');
  });

  it('names every pot in the hint, in chips or big blinds', () => {
    const pots = [{ amount: 1500 }, { amount: 400 }];
    expect(potDetail([{ amount: 1500 }], 10, false)).toBeUndefined();
    expect(potDetail(pots, 10, false)).toBe('Main Pot: 1.500 · Side Pot 1: 400');
    expect(potDetail(pots, 10, true)).toBe('Main Pot: 150 BB · Side Pot 1: 40 BB');
  });
});
