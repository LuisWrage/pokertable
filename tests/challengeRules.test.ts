import { describe, expect, it } from 'vitest';
import { gainsOfCards, gainsOfResult, type HandResultFacts } from '../party/challengeRules';
import type { CardCode } from '../shared/types/protocol';

const cards = (text: string) => text.split(' ') as CardCode[];
const won = (hole: string, board = '', bluff = false) => gainsOfCards(cards(hole), board ? cards(board) : [], bluff);

describe('the cards of a won hand', () => {
  it('count as the best hand only', () => {
    expect(won('JS JH', 'JC 4D 4S 9H 2C').lines).toEqual(['fullHouse']);
    expect(won('AS KS', 'QS JS TS 2D 2C').lines).toEqual(['royalFlush']);
    expect(won('9D KD', 'QS JS TS 8S 2C').lines).toEqual(['straight']);
    expect(won('9S 7S', 'QS JS TS 8S 2C').lines).toEqual(['straightFlush']);
    expect(won('AS 9D', 'KS QD 7C 4S 2H').lines).toEqual([]);
  });

  it('count for nothing when the hand lies on the table', () => {
    expect(won('2H 7D', 'AS KS QS JS TS')).toEqual({ lines: [], tasks: [] });
    expect(won('AH 3H', '2H 9H KH 4H 8H').lines).toEqual(['flush']);
  });

  it('have no name before the flop, and still are what they are', () => {
    expect(won('8D 8S')).toEqual({ lines: [], tasks: ['pocket-pair', 'small-cards'] });
    expect(won('7S 2D').tasks).toEqual(['small-cards', 'seven-two']);
    expect(won('2S 7S').tasks).toEqual(['suited', 'small-cards', 'seven-two']);
    expect(won('TS 9D').tasks).toEqual([]);
    expect(won('AH KH').tasks).toEqual(['suited', 'ace']);
  });

  it('take trips or better for one challenge, a straight or a flush for the other', () => {
    expect(won('QS QD', 'QC 7H 2S').tasks).toContain('trips-three');
    expect(won('9H 8C', '7S 6D 5H').tasks).toContain('straight-or-flush');
    expect(won('JS JH', 'JC 4D 4S').tasks).not.toContain('straight-or-flush');
    expect(won('KS KD', '8C 7H 2S').tasks).not.toContain('trips-three');
  });
});

describe('the result of a hand', () => {
  const facts = (f: Partial<HandResultFacts>): HandResultFacts => ({ won: true, showdown: false, potBb: 3, knockouts: 0, streak: 1, handsHere: 1, ...f });

  it('counts a win by its pot', () => {
    expect(gainsOfResult(facts({})).tasks).toEqual(['win-three']);
    expect(gainsOfResult(facts({ potBb: 20, showdown: true })).tasks).toEqual(['win-three', 'showdown', 'pot-20']);
    expect(gainsOfResult(facts({ potBb: 100 })).tasks).toEqual(['win-three', 'pot-20', 'pot-100']);
  });

  it('counts every third win in a row and every eighteenth hand at one table', () => {
    expect([1, 2, 3, 4, 5, 6].map((streak) => gainsOfResult(facts({ streak })).lines)).toEqual([[], [], ['streak'], [], [], ['streak']]);
    expect(gainsOfResult(facts({ won: false, handsHere: 36 })).lines).toEqual(['stamina']);
    expect(gainsOfResult(facts({ won: false, handsHere: 17 })).lines).toEqual([]);
  });

  it('never counts a loss, whatever was in the pot', () => {
    expect(gainsOfResult(facts({ won: false, showdown: true, potBb: 200, knockouts: 0, streak: 0 }))).toEqual({ lines: [], tasks: [] });
  });
});
