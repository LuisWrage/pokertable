import { describe, expect, it } from 'vitest';
import { createProfile } from '../party/botProfile';
import { lostAsFavorite, planReaction, potReaction, ReactionBudget, reactionDelay, shownBluff } from '../party/botReactions';
import type { HandLogEntry } from '../shared/types/protocol';

describe('public reactions', () => {
  it('distinguishes pot thresholds and applies conditional odds only after the event rolls', () => {
    expect([149, 150, 249, 250].map(c => potReaction(c, 10))).toEqual(['smallPot','mediumPot','mediumPot','bigPot']);
    const lag = createProfile(() => .65, 0, false);
    expect(lag.archetype).toBe('lag');
    expect(planReaction('badBeat', lag, () => .29)).toBe('tomato');
    expect(planReaction('badBeat', lag, () => .30)).toBe('sweat');
    // 2026-12-18 (luis: bots emote more often): lag badBeat 55 -> 60 %, mediumPot now answers.
    expect(planReaction('badBeat', lag, () => .59)).toBe('sweat');
    expect(planReaction('badBeat', lag, () => .60)).toBeNull();
    expect(planReaction('mediumPot', lag, () => 0)).toBe('cool');
    expect(planReaction('welcome', lag, () => 0)).toBe('clap');
    expect(planReaction('emoteReply', lag, () => 0, 'laugh')).toBe('laugh');
    expect(planReaction('emoteReply', lag, () => .99)).toBeNull();
    expect(reactionDelay('joined', () => 0)).toBe(4500);
    expect(reactionDelay('hit', () => 0)).toBe(2800);
  });

  it('rechecks both individual limits, the table budget and the rolling throw limit', () => {
    const make = () => createProfile(() => .4, 0, false);
    const a = make(), b = make(), c = make();
    const budget = new ReactionBudget();
    // 2026-12-18 tuning: table gap 3 s, 3 per hand, per bot 20 s and 1 hand apart.
    const d = make();
    expect(budget.take(a, 1, 0, true)).toBe(true);
    expect(budget.take(b, 1, 2999, false)).toBe(false);
    expect(budget.take(b, 1, 3000, false)).toBe(true);
    expect(budget.take(c, 1, 6000, false)).toBe(true);
    expect(budget.take(d, 1, 9000, false)).toBe(false); // fourth in the same hand
    a.hands = 0;
    expect(budget.take(a, 3, 20000, false)).toBe(false); // no hand played since
    a.hands = 1;
    expect(budget.take(a, 4, 19999, false)).toBe(false);
    expect(budget.take(a, 4, 20000, false)).toBe(true);
    a.hands = 9;
    expect(budget.take(a, 10, 100000, true)).toBe(false);
    a.hands = 10;
    expect(budget.take(a, 11, 100000, true)).toBe(true);
  });

  it('measures a favorite from the public board at lock, ignoring the eventual river', () => {
    const favorite = lostAsFavorite;
    expect(favorite(['AS','AH'], ['KC','KD'], [])).toBe(true);
    expect(favorite(['AS','AH'], ['KC','KD'], ['2H','6D','8S'])).toBe(true);
    expect(favorite(['AS','AH'], ['KC','KD'], ['2H','6D','8S','3H'])).toBe(true);
    expect(favorite(['KC','KD'], ['AS','AH'], ['2H','6D','8S','3H'])).toBe(false);
    expect(favorite([], ['AS','AH'], [])).toBe(false);
  });

  it('requires both hole cards and a real high-card river bluff', () => {
    const action = { seq: 1, street: 'river', seatIndex: 1, playerId: 'p', action: 'bet', amount: 10,
      potBefore: 30, isAllIn: false, ts: 1 } as const;
    const log: HandLogEntry = { handId: 'hand', timestamp: 0, sawFlop: true, rakeCollected: 0, summary: '',
      actions: [action, { ...action, seq: 2, playerId: 'q', action: 'fold' }],
      winners: [{ playerId: 'p', name: 'P', amount: 40 }], board: ['AH','7D','9S','3H','5C'],
      revealedHoleCards: { p: ['KC', null] } };
    expect(shownBluff(log,'p')).toBe(false);
    log.revealedHoleCards!.p = ['KC','8D'];
    expect(shownBluff(log,'p')).toBe(true);
    log.revealedHoleCards!.p = ['KC','KD'];
    expect(shownBluff(log,'p')).toBe(false);
  });
});
