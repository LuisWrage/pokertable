import { describe, expect, it } from 'vitest';
import { createProfile, profileName, shouldLeave, thinkMs, varyMove } from '../party/botProfile';
import { createSeededRng, type BotDecisionContext } from '../src/engine/botBrain';

const context: BotDecisionContext = {
  style: 'tag', holeCards: ['AS','KS'], board: [], street: 'preflop', pot: 500,
  currentBet: 0, currentHighBet: 100, minRaiseTo: 200, stack: 1000, bigBlind: 20,
  canRaise: true, position: 'late', playersInHand: 3, raisesThisStreet: 1, wasPreflopAggressor: false,
};
describe('table personas', () => {
  it('draws the configured mix, unique cosmetics and session lifetimes', () => {
    const rng = createSeededRng(70);
    const mix = { tag: 0, lag: 0, nit: 0, casual: 0 };
    const seen = new Set<string>();
    for (let i = 0; i < 3000; i++) {
      const p = createProfile(rng, 1, false);
      mix[p.archetype]++;
      if (p.frame) {
        expect(p.items.has(p.frame)).toBe(true);
        seen.add(p.frame);
      }
      expect(p.items.has('emote_nod')).toBe(true);
      expect(p.handLimit).toBeGreaterThanOrEqual(18);
      expect(p.handLimit).toBeLessThanOrEqual(65);
    }
    expect(seen.size).toBe(3);
    for (const [k,v] of Object.entries({ tag: .35, lag: .25, nit: .2, casual: .2 }))
      expect(Math.abs(mix[k as keyof typeof mix] / 3000 - v)).toBeLessThan(.035);
  });

  it('avoids collisions even after the primary name pool runs out', () => {
    const normalize = (s: string) => s.toLowerCase();
    const used = new Set(['mina']);
    for (let n = 0; n < 100; n++) used.add(normalize(profileName(used, normalize, () => .2)));
    expect(used.size).toBe(101);
  });

  it('protects the shot clock and does not change all-in intent or reopen betting', () => {
    const rng = createSeededRng(27);
    const p = createProfile(rng, 0, true);
    const move = { action: 'raise', amount: 300, weight: 'hard' } as const;
    expect(thinkMs(move, context, p, 1000, rng)).toBe(750);
    expect(varyMove(move, { ...context, canRaise: false }, p, rng).action).toBe('call');
    expect(varyMove({ ...move, amount: 1000 }, context, p, rng).amount).toBe(1000);
    const sizes = new Set(Array.from({ length: 60 }, () => varyMove(move, context, p, rng).amount));
    expect(sizes.size).toBeGreaterThan(1);
    expect(shouldLeave(p, 0, 2490, 10)).toBe(false);
    expect(shouldLeave(p, 0, 2500, 10)).toBe(true);
    expect(shouldLeave(p, 0, 0, 10)).toBe(true);
    expect(shouldLeave(p, p.expiresAt, 100, 10)).toBe(true);
    expect(shouldLeave({ ...p, hands: p.handLimit }, 0, 100, 10)).toBe(true);
  });
});

describe('shared seat appearance', () => {
  it('keeps individual labels out and gives gameplay rings priority over cosmetics', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { default: Seat } = await import('../src/components/table/Seat');
    const render = (active: boolean, won: boolean, isBot = true, isExplicitBot = false) => renderToStaticMarkup(createElement(Seat, {
      seat: { seatIndex: 2, playerId: 'p', name: 'Sora', stack: 1200, currentBet: 0, totalCommitted: 0,
        isHost: false, isConnected: true, isBot, isExplicitBot, isSimulatedOpponent: isBot, status: 'active', hasCards: false,
        holeCards: null, frame: 'frame_bamboo' },
      isMe: false, isActive: active, isWinner: won, deadlineTs: null, timerSec: 20,
      bigBlind: 20, showBB: false, onOwnClick: () => {},
    }));
    const normal = render(false, false);
    expect(normal).toEqual(render(false, false, false));
    expect(normal).not.toContain('data-qa="classic-bot"');
    expect(render(false, false, true, true)).toContain('data-qa="classic-bot">BOT');
    expect(normal).toContain('data-finish="frame_bamboo"');
    expect(render(true, false)).not.toContain('data-finish');
    expect(render(false, true)).not.toContain('data-finish');
    expect(render(false, true)).toContain('data-qa="winner"');
  });
});
