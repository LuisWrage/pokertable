import { describe, expect, it } from 'vitest';
import type { CardCode } from '../shared/types/protocol';
import { isGoodHandForTomato } from '../shared/utils/tomatoTrigger';

const c = (s: string) => s.split(' ').filter(Boolean) as CardCode[];
const fold = (hole: string, board = '') => isGoodHandForTomato({ kind: 'fold', holeCards: c(hole), board: c(board) });
const lost = (hole: string, board: string, potBB = 10, netResult = -100) =>
  isGoodHandForTomato({ kind: 'showdown', holeCards: c(hole), board: c(board), netResult, potTotal: potBB * 20, bigBlind: 20 });

describe('isGoodHandForTomato — painful preflop fold', () => {
  it('99+ pocket pairs qualify, 88 and below do not', () => {
    expect(fold('9S 9D')).toBe(true);
    expect(fold('AS AD')).toBe(true);
    expect(fold('TS TH')).toBe(true);
    expect(fold('8S 8D')).toBe(false);
    expect(fold('2S 2D')).toBe(false);
  });
  it('AK any, AQ / KQ only suited', () => {
    expect(fold('AS KD')).toBe(true);
    expect(fold('KH AH')).toBe(true);
    expect(fold('AS QS')).toBe(true);
    expect(fold('AS QD')).toBe(false);
    expect(fold('KC QC')).toBe(true);
    expect(fold('KC QD')).toBe(false);
    expect(fold('AS JS')).toBe(false);
    expect(fold('7S 2D')).toBe(false);
  });
});

describe('isGoodHandForTomato — painful postflop fold', () => {
  it('top pair and overpair qualify', () => {
    expect(fold('KS 9D', 'KH 7C 2D')).toBe(true); // top pair
    expect(fold('QS QD', 'JH 7C 2D')).toBe(true); // overpair
    expect(fold('9S 9D', 'JH 7C 2D')).toBe(false); // underpair
    expect(fold('7S 3D', 'KH 7C 2D')).toBe(false); // middle pair
    expect(fold('AS 4D', 'KH 7C 2D')).toBe(false); // ace high
  });
  it('two pair or better with a hole card qualifies on every street', () => {
    expect(fold('KS 7D', 'KH 7C 2D')).toBe(true); // two pair (flop)
    expect(fold('2S 2H', 'KH 7C 2D')).toBe(true); // set
    expect(fold('5S 6S', 'KH 7C 3D 4H')).toBe(true); // straight (turn)
    expect(fold('AH 3H', 'KH 7H 2D 4C 9H')).toBe(true); // flush (river)
    expect(fold('7S 7H', 'KH 7C KD')).toBe(true); // full house
  });
  it('a pair or two pair that lies entirely on the board does not count', () => {
    expect(fold('AS 3D', 'KH KC 7D 7H 2C')).toBe(false); // board two pair, ace kicker only
    expect(fold('4S 3D', 'QH QC 9D')).toBe(false); // board pair, nothing else
  });
});

describe('isGoodHandForTomato — bad beat at showdown', () => {
  it('two pair or better that loses qualifies regardless of pot size', () => {
    expect(lost('KS 7D', 'KH 7C 2D 9S 3C', 2)).toBe(true);
    expect(lost('2S 2H', 'KH 7C 2D 9S 3C', 2)).toBe(true);
  });
  it('top pair / overpair needs a pot of at least 20 BB', () => {
    expect(lost('KS 9D', 'KH 7C 2D 4S 3C', 20)).toBe(true);
    expect(lost('KS 9D', 'KH 7C 2D 4S 3C', 19)).toBe(false);
    expect(lost('QS QD', 'JH 7C 2D 4S 3C', 25)).toBe(true);
  });
  it('premium starting hands (JJ+, AK) qualify even when they missed', () => {
    expect(lost('JS JD', 'AH KC 2D 4S 3C', 2)).toBe(true);
    expect(lost('AS KD', 'QH 8C 2D 4S 3C', 2)).toBe(true);
    expect(lost('TS TD', 'AH KC 2D 4S 3C', 2)).toBe(false);
    expect(lost('AS QD', 'KH 8C 2D 4S 3C', 2)).toBe(false);
  });
  it('never when the hero did not lose (split pot / win)', () => {
    expect(lost('KS 7D', 'KH 7C 2D 9S 3C', 30, 0)).toBe(false);
    expect(lost('AS AD', 'KH 7C 2D 9S 3C', 30, 150)).toBe(false);
  });
  it('rejects incomplete input', () => {
    expect(isGoodHandForTomato({ kind: 'fold', holeCards: [], board: [] })).toBe(false);
  });
});
