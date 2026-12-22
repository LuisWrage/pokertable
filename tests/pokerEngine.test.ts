import { afterEach, describe, it, expect, vi } from 'vitest';
import {
  buildSidePots,
  computeBlindAndFirstActorSeats,
  createShuffledDeck,
  distributeShowdownPots,
  evaluateHand,
  evaluateRaiseLegality,
  isActionIdempotentValid,
  sanitizeStateForPlayer,
  type ServerTableState,
} from '../src/engine/pokerEngine';
import {
  calculateHouseRefillAmount,
  calculateNoFlopNoDropRake,
  canEnterStakeTier,
  createCasualEconomyAdapter,
} from '../src/engine/economyHooks';

describe('createShuffledDeck', () => {
  afterEach(() => vi.restoreAllMocks());

  it('repeats draws from the uneven rest of the 32-bit range, so every card order stays equally likely', () => {
    let draws = 0;
    vi.spyOn(crypto, 'getRandomValues').mockImplementation((array) => {
      // The first draw for 52 cards lands in the last 48 values, which would favour the low positions.
      (array as unknown as Uint32Array)[0] = draws++ === 0 ? 2 ** 32 - 1 : 0;
      return array;
    });
    const deck = createShuffledDeck();
    expect(new Set(deck).size).toBe(52);
    expect(draws).toBe(52); // 51 swaps and one repeated draw
  });

  it('puts every card on every position about equally often', () => {
    const rounds = 20_000;
    const seen = new Map<string, number>();
    for (let i = 0; i < rounds; i++) {
      const deck = createShuffledDeck();
      for (const pos of [0, 25, 51]) seen.set(`${pos}${deck[pos]}`, (seen.get(`${pos}${deck[pos]}`) ?? 0) + 1);
    }
    expect(seen.size).toBe(3 * 52);
    const expected = rounds / 52;
    const chi2 = [...seen.values()].reduce((sum, n) => sum + (n - expected) ** 2 / expected, 0);
    expect(chi2).toBeLessThan(250); // 153 degrees of freedom: a fair shuffle stays below 250 with p > 0.999999
  });
});

describe('Poker Engine — Core Edge Cases', () => {
  it('evaluates Wheel Straight (A-2-3-4-5) properly and loses to 6-high Straight', () => {
    const wheel = evaluateHand(['AS', '2H', '3D', '4C', '5S', 'KD', '9C']);
    const sixHigh = evaluateHand(['6S', '2H', '3D', '4C', '5S', 'KD', '9C']);
    expect(wheel.name).toBe('Straight');
    expect(wheel.tiebreakers[0]).toBe(5);
    expect(sixHigh.score).toBeGreaterThan(wheel.score);
  });

  it('resolves Kicker tiebreakers accurately on shared board', () => {
    const ak = evaluateHand(['AS', 'KH', 'AD', '9C', '7S', '4D', '2C']);
    const aq = evaluateHand(['AC', 'QH', 'AD', '9C', '7S', '4D', '2C']);
    expect(ak.name).toBe('One Pair');
    expect(ak.score).toBeGreaterThan(aq.score);
  });

  it('splits multi-way Side Pots accurately and awards Odd Chip left of Dealer Button', () => {
    const pots = buildSidePots([
      { playerId: 'A', seatIndex: 0, committed: 100, folded: false },
      { playerId: 'B', seatIndex: 2, committed: 300, folded: false },
      { playerId: 'C', seatIndex: 4, committed: 300, folded: false },
      { playerId: 'D', seatIndex: 5, committed: 50,  folded: true },
    ]);
    expect(pots).toEqual([
      { amount: 350, eligiblePlayerIds: ['A', 'B', 'C'] },
      { amount: 400, eligiblePlayerIds: ['B', 'C'] },
    ]);

    const oddPayout = distributeShowdownPots(
      [{ amount: 101, eligiblePlayerIds: ['B', 'C'] }],
      new Map([['B', 5000], ['C', 5000]]),
      new Map([['B', 2], ['C', 4]]),
      3,
      6
    );
    const byId = Object.fromEntries(oddPayout.map((p) => [p.playerId, p.amount]));
    expect(byId['C']).toBe(51);
    expect(byId['B']).toBe(50);
  });

  it('enforces Short All-In rule (does NOT reopen betting if raise < minRaise)', () => {
    const shortAllIn = evaluateRaiseLegality({
      currentHighBet: 100,
      lastFullRaiseSize: 100,
      bigBlind: 20,
      newTotalBet: 140,
      isAllIn: true,
    });
    expect(shortAllIn.isValid).toBe(true);
    expect(shortAllIn.reopensAction).toBe(false);
    expect(shortAllIn.nextMinRaiseTo).toBe(240);
  });

  it('enforces Official Heads-Up Blind Rule (Dealer = SB, acts 1st preflop & 2nd postflop)', () => {
    const hu = computeBlindAndFirstActorSeats([0, 3], 0);
    expect(hu.sbSeat).toBe(0);
    expect(hu.bbSeat).toBe(3);
    expect(hu.preflopFirstSeat).toBe(0);
    expect(hu.postflopFirstSeat).toBe(3);
  });

  it('rejects stale/double-clicked client actions via handId + actionSeq idempotency', () => {
    expect(isActionIdempotentValid('hand-7', 4, 'hand-7', 4)).toBe(true);
    expect(isActionIdempotentValid('hand-7', 4, 'hand-7', 3)).toBe(false);
    expect(isActionIdempotentValid('hand-7', 4, 'hand-6', 4)).toBe(false);
  });

  it('STRICT ANTI-CHEAT: strips deck and opponent hidden cards before sending state', () => {
    const mockState = {
      roomCode: 'CLUB-9999',
      config: {
        roomCode: 'CLUB-9999',
        mode: 'casual',
        maxSeats: 6,
        smallBlind: 10,
        bigBlind: 20,
        startingStack: 2000,
        turnTimerSec: 25,
        allowRabbitHunt: false, fillEmptySeatsWithBots: false,
      },
      isPaused: false,
      handId: 'h1',
      actionSeq: 1,
      street: 'flop',
      board: ['AS', 'KD', '2C'],
      potTotal: 120,
      sidePots: [],
      dealerSeatIndex: 0,
      sbSeatIndex: 1,
      bbSeatIndex: 2,
      activeSeatIndex: 0,
      turnDeadlineTs: null,
      currentHighBet: 20,
      minRaiseTo: 40,
      ledger: [],
      lastHandLog: null,
      pendingRebuys: [],
      deck: createShuffledDeck(),
      seats: [
        { seatIndex: 0, playerId: 'hero', name: 'Ben', stack: 1980, currentBet: 20, totalCommitted: 20, status: 'active', isHost: true, isConnected: true, hasCards: true, holeCards: null, serverHoleCards: ['AH', 'AC'] },
        { seatIndex: 1, playerId: 'villain', name: 'Lukas', stack: 1980, currentBet: 20, totalCommitted: 20, status: 'active', isHost: false, isConnected: true, hasCards: true, holeCards: null, serverHoleCards: ['7S', '2D'] },
      ],
    } as ServerTableState;

    const payloadForHero = sanitizeStateForPlayer(mockState, 'hero');
    expect((payloadForHero as unknown as Record<string, unknown>).deck).toBeUndefined();
    expect(payloadForHero.seats[0]?.holeCards).toEqual(['AH', 'AC']);
    expect(payloadForHero.seats[1]?.holeCards).toBeNull();
    expect(payloadForHero.seats[1]?.hasCards).toBe(true);
  });
});

describe('Economy Hooks — Build 1 Casual & Phase 2 Competitive Math', () => {
  it('casualEconomyAdapter charges 0 rake and approves buy-ins cleanly', async () => {
    const adapter = createCasualEconomyAdapter();
    const buyIn = await adapter.onPlayerBuyIn({ playerId: 'p1', roomCode: 'CLUB-1', requestedAmount: 2000 });
    expect(buyIn).toEqual({ approved: true, grantedStack: 2000 });
    expect(adapter.calculateRake({ potTotal: 1000, bigBlind: 20, sawFlop: true })).toEqual({
      rakeAmount: 0,
      netPotAfterRake: 1000,
    });
  });

  it('enforces No Flop No Drop and 2 BB rake cap in Competitive mode', () => {
    // Preflop fold -> 0 rake
    expect(calculateNoFlopNoDropRake({ mode: 'competitive', potTotal: 500, bigBlind: 50, sawFlop: false }).rakeAmount).toBe(0);
    // Postflop moderate pot -> 2.5%
    expect(calculateNoFlopNoDropRake({ mode: 'competitive', potTotal: 2000, bigBlind: 50, sawFlop: true })).toEqual({
      rakeAmount: 50,
      netPotAfterRake: 1950,
    });
    // Huge postflop pot -> capped at 2 BB (100)
    expect(calculateNoFlopNoDropRake({ mode: 'competitive', potTotal: 10000, bigBlind: 50, sawFlop: true })).toEqual({
      rakeAmount: 100,
      netPotAfterRake: 9900,
    });
  });

  it('validates bankroll unlock thresholds and anti-frustration House Refill', () => {
    const tier2 = {
      id: 'tier-2-green-salon' as const,
      order: 2,
      name: 'Grüner Salon',
      smallBlind: 25,
      bigBlind: 50,
      buyIn: 5000,
      unlockBankroll: 12000,
      rakePercent: 0.025,
      rakeCapBB: 2,
      prestigeReward: 'Exklusive Kartenrücken',
      feltTheme: 'emerald-velvet',
    };
    expect(canEnterStakeTier(8000, tier2).allowed).toBe(false);
    expect(canEnterStakeTier(12000, tier2).allowed).toBe(true);

    const now = 1_700_000_000_000;
    // Below 1000 -> tops up to exactly 1000
    expect(calculateHouseRefillAmount({ currentCoins: 250, lastRefillTs: null, nowTs: now }).topUpAmount).toBe(750);
    // Still in 12h cooldown -> blocked
    expect(calculateHouseRefillAmount({ currentCoins: 0, lastRefillTs: now - 3600_000, nowTs: now }).eligible).toBe(false);
    // Rich player -> never gets refill
    expect(calculateHouseRefillAmount({ currentCoins: 5000, lastRefillTs: null, nowTs: now }).eligible).toBe(false);
  });
});
