import { describe, expect, it } from 'vitest';
import { winnerLine } from '../src/utils/winnerLine';

const w = (playerId: string, name: string, amount: number, handName?: string) => ({ playerId, name, amount, handName });

describe('winner line in the status area', () => {
  it('names the winner and the hand in German', () => {
    expect(winnerLine({ winners: [w('s', 'Sora', 80, 'Two Pair')] }, 'h')).toBe('Sora gewinnt · Zwei Paare');
  });
  it('speaks to the hero directly', () => {
    expect(winnerLine({ winners: [w('h', 'Hero', 80, 'Flush')] }, 'h')).toBe('Du gewinnst · Flush');
  });
  it('a win without showdown has no hand', () => {
    expect(winnerLine({ winners: [w('s', 'Sora', 30)] }, 'h')).toBe('Sora gewinnt');
  });
  it('a split pot names every winner once and the shared hand', () => {
    expect(winnerLine({ winners: [w('s', 'Sora', 40, 'Straight'), w('m', 'Mara', 40, 'Straight')] }, 'h')).toBe('Geteilter Pot · Sora und Mara · Straße');
    expect(winnerLine({ winners: [w('s', 'Sora', 30, 'Straight'), w('m', 'Mara', 30, 'Straight'), w('h', 'Hero', 30, 'Straight')] }, 'h')).toBe('Geteilter Pot · Sora, Mara und Du · Straße');
  });
  it('main pot and side pot of the same player count once', () => {
    expect(winnerLine({ winners: [w('s', 'Sora', 300, 'Full House'), w('s', 'Sora', 120, 'Full House')] }, 'h')).toBe('Sora gewinnt · Full House');
  });
  it('side pots with different hands name the winners without one hand', () => {
    expect(winnerLine({ winners: [w('s', 'Sora', 300, 'Full House'), w('m', 'Mara', 120, 'Pair')] }, 'h')).toBe('Sora und Mara gewinnen');
  });
  it('nothing to say without a result', () => {
    expect(winnerLine(null, 'h')).toBeNull();
    expect(winnerLine({ winners: [] }, 'h')).toBeNull();
    expect(winnerLine({ winners: [w('s', 'Sora', 0, 'Pair')] }, 'h')).toBeNull();
  });
});
