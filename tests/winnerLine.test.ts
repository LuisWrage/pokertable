import { describe, expect, it } from 'vitest';
import { buildSidePots, distributeShowdownPots, evaluateHand } from '../shared/engine/pokerEngine';
import type { CardCode } from '../shared/types/protocol';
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
    const board: CardCode[] = ['5C', '6D', '7H', '8S', '9C'];
    const two = { board, revealedHoleCards: { s: ['AS', 'KD'], m: ['AH', 'QC'] } as Record<string, CardCode[]> };
    expect(winnerLine({ ...two, winners: [w('s', 'Sora', 40, 'Straight'), w('m', 'Mara', 40, 'Straight')] }, 'h')).toBe('Geteilter Pot · Sora und Mara · Straße');
    const three = { board, revealedHoleCards: { ...two.revealedHoleCards, h: ['2S', '2D'] } as Record<string, CardCode[]> };
    expect(winnerLine({ ...three, winners: [w('s', 'Sora', 30, 'Straight'), w('m', 'Mara', 30, 'Straight'), w('h', 'Hero', 30, 'Straight')] }, 'h')).toBe('Geteilter Pot · Sora, Mara und Du · Straße');
  });
  it('the same hand category is not a split: aces take the main pot, kings the side pot (100 / 300 / 300)', () => {
    const board: CardCode[] = ['2C', '4D', '7H', '9S', 'JC'];
    const holes: Record<string, CardCode[]> = { a: ['AS', 'AH'], k: ['KS', 'KH'], q: ['QS', 'QH'] };
    const names: Record<string, string> = { a: 'Asta', k: 'Kai', q: 'Quinn' };
    const committed: Record<string, number> = { a: 100, k: 300, q: 300 };
    const ids = ['a', 'k', 'q'];
    const pots = buildSidePots(ids.map((id, i) => ({ playerId: id, seatIndex: i, committed: committed[id], folded: false })));
    const evals = new Map(ids.map((id) => [id, evaluateHand([...holes[id], ...board])]));
    const payouts = distributeShowdownPots(pots, new Map(ids.map((id) => [id, evals.get(id)!.score])), new Map(ids.map((id, i) => [id, i])), 0, 6);
    // The engine's own result: 300 to the aces, 400 to the kings, both hands are called "Pair".
    expect(Object.fromEntries(payouts.map((p) => [p.playerId, p.amount]))).toEqual({ a: 300, k: 400 });
    expect(evals.get('a')!.name).toBe(evals.get('k')!.name);
    const winners = payouts.map((p) => w(p.playerId, names[p.playerId], p.amount, evals.get(p.playerId)!.name));
    const log = { winners, board, revealedHands: ids.map((id, i) => ({ seatIndex: i, playerId: id, playerName: names[id], cards: holes[id], isWinner: id !== 'q', handRankLabel: evals.get(id)!.name })) };
    const line = winnerLine(log, 'q');
    expect(line).toBe('Asta und Kai gewinnen');
    expect(line).not.toMatch(/Geteilt/);
    expect(winnerLine(log, 'a')).toBe('Du und Kai gewinnt');
  });
  it('never claims a split without tabled cards for every winner', () => {
    expect(winnerLine({ winners: [w('s', 'Sora', 40, 'Pair'), w('m', 'Mara', 40, 'Pair')] }, 'h')).toBe('Sora und Mara gewinnen');
    expect(winnerLine({ winners: [w('s', 'Sora', 40, 'Pair'), w('m', 'Mara', 40, 'Pair')], board: ['2C', '4D', '7H', '9S', 'JC'], revealedHoleCards: { s: ['AS', 'AH'] } }, 'h')).toBe('Sora und Mara gewinnen');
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
