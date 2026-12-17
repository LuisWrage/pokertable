import { beforeEach, describe, expect, it } from 'vitest';
import { heroHandOf, heroMuckLanded, keepOnlyHeroHand, markHeroMuckLanded, rememberHeroHand, resetHeroMuck } from '../src/utils/heroMuck';

const k = { roomCode: 'CLUB-AAAAA', playerId: 'p1', seatIndex: 0, handId: 'h1' };

describe('own folded pair across layout changes', () => {
  beforeEach(resetHeroMuck);

  it('remembers the pair of this hand and seat only', () => {
    rememberHeroHand(k, ['7D', '7S']);
    expect(heroHandOf(k)).toEqual(['7D', '7S']);
    expect(heroHandOf({ ...k, handId: 'h2' })).toBeNull();
    expect(heroHandOf({ ...k, seatIndex: 3 })).toBeNull();
    expect(heroHandOf({ ...k, playerId: 'p2' })).toBeNull();
    expect(heroHandOf({ ...k, roomCode: 'CLUB-BBBBB' })).toBeNull();
  });

  it('keeps "landed" apart from the cards: a second tree places the pile without a throw', () => {
    rememberHeroHand(k, ['7D', '7S']);
    expect(heroMuckLanded(k)).toBe(false);
    markHeroMuckLanded(k);
    expect(heroMuckLanded(k)).toBe(true);
    // the same snapshot arriving again (new tree, same hand) does not reset it
    rememberHeroHand(k, ['7D', '7S']);
    expect(heroMuckLanded(k)).toBe(true);
  });

  it('is dropped with the hand, the seat or the room and never invents cards', () => {
    rememberHeroHand(k, ['7D', '7S']);
    keepOnlyHeroHand({ ...k, handId: 'h2' });
    expect(heroHandOf(k)).toBeNull();
    rememberHeroHand(k, ['7D', '7S']);
    keepOnlyHeroHand(null);
    expect(heroHandOf(k)).toBeNull();
    rememberHeroHand(k, ['7D']);
    expect(heroHandOf(k)).toBeNull();
  });
});
