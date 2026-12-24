import { describe, expect, it } from 'vitest';
import { careerOfHand, handShown, type CareerFacts } from '../party/careerRules';
import { evaluateHand } from '../shared/engine/pokerEngine';
import { addCareer, bestFive, EMPTY_CAREER } from '../shared/social/career';
import type { HandActionRecord } from '../shared/types/economy';
import type { CardCode, PlayerActionType } from '../shared/types/protocol';

const BOARD: CardCode[] = ['2H', '9H', 'KH', '4S', '8D'];
const did = (street: HandActionRecord['street'], action: PlayerActionType, playerId = 'me') => ({ street, action, playerId }) as HandActionRecord;
const hand = (over: Partial<CareerFacts>): CareerFacts => ({ playerId: 'me', won: false, potBb: 0, actions: [], board: BOARD, hole: ['2S', '7D'], shown: new Map(), ...over });
const against = (...hole: CardCode[]) => new Map([['other', hole]]);

describe('career of one hand', () => {
  it('counts a hand somebody was only dealt', () => {
    expect(careerOfHand(hand({ actions: [did('preflop', 'fold')] }))).toEqual({ ...EMPTY_CAREER, hands: 1 });
    expect(careerOfHand(hand({ actions: [did('preflop', 'check'), did('preflop', 'raise', 'other')] })).played).toBe(0);
    expect(careerOfHand(hand({ actions: [did('preflop', 'call')] })).played).toBe(1);
  });

  it('calls a fold good only when a hand on the table would have beaten it', () => {
    const fold = [did('preflop', 'call'), did('turn', 'fold')];
    expect(careerOfHand(hand({ actions: fold, shown: against('AH', '3H') }))).toMatchObject({ folds: 1, goodFolds: 1 });
    expect(careerOfHand(hand({ actions: fold, shown: against('JS', 'TD') }))).toMatchObject({ folds: 1, goodFolds: 0 });
    // The same hand: half of the pot was given away.
    expect(careerOfHand(hand({ actions: fold, shown: against('2D', '7C') }))).toMatchObject({ folds: 1, goodFolds: 0 });
    // Nobody showed anything, or the cards went away before the flop: there is nothing to judge.
    expect(careerOfHand(hand({ actions: fold }))).toMatchObject({ folds: 0, goodFolds: 0 });
    expect(careerOfHand(hand({ actions: [did('preflop', 'fold')], shown: against('AH', '3H') }))).toMatchObject({ folds: 0 });
  });

  it('keeps the pot and the hand of a win at the showdown', () => {
    const hole: CardCode[] = ['AH', '3H'];
    const shown = new Map([['me', hole], ['other', ['KS', 'KD'] as CardCode[]]]);
    const won = careerOfHand(hand({ won: true, potBb: 42.4, hole, shown }));
    expect(won).toMatchObject({ won: 1, showdowns: 1, showdownsWon: 1, potBb: 42, best: { cards: ['AH', 'KH', '9H', '3H', '2H'] } });
    expect(careerOfHand(hand({ hole, shown }))).toMatchObject({ showdowns: 1, showdownsWon: 0, potBb: 0, best: null });
  });
});

describe('best hand', () => {
  it('is five cards, the made ones first, and as strong as the engine says', () => {
    expect(bestFive(['2S', '7D'], BOARD)).toEqual(['2S', '2H', 'KH', '9H', '8D']);
    for (const [hole, board] of [[['AS', 'KD'], ['QS', 'JS', 'TS', 'TD', '2C']], [['9C', '9D'], ['9H', '4S', '4D', 'KC', 'KD']], [['3C', 'AD'], ['2H', '4S', '5D', '5C', 'KD']]] as Array<[CardCode[], CardCode[]]>) {
      const five = bestFive(hole, board);
      expect(five).toHaveLength(5);
      expect(evaluateHand(five).score).toBe(evaluateHand([...hole, ...board]).score);
    }
  });

  it('is nobody\'s when it lies on the table', () => {
    expect(handShown(['2C', '3D'], ['AS', 'KS', 'QS', 'JS', 'TS'])).toBeNull();
    expect(handShown(['2C', '3D'], [])).toBeNull();
  });

  it('stays when weaker ones follow', () => {
    const flush = { ...EMPTY_CAREER, best: handShown(['AH', '3H'], BOARD) };
    const pair = { ...EMPTY_CAREER, best: handShown(['2S', '7D'], BOARD) };
    expect(addCareer(flush, pair).best).toEqual(flush.best);
    expect(addCareer(pair, flush).best).toEqual(flush.best);
    expect(addCareer(EMPTY_CAREER, pair).best).toEqual(pair.best);
  });
});
