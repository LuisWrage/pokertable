import { describe, expect, it } from 'vitest';
import { memoryStorage } from './support/memoryStorage';
import {
  SECOND_STRIKE_LOCK_MS,
  calculateRatholingMinBuyIn,
  calculateSessionRpDelta,
  canClaimDailyReload,
  createRatholingLock,
  evaluateEarlyLeavePenalty,
  hasKickMajority,
  kickVotesNeeded,
  msUntilDailyReload,
  nextTimeoutHands,
  strikesInWindow,
  type EarlyLeaveInput,
} from '../shared/competitive/competitiveEngine';
import { COMPETITIVE_TIERS, getRankForRp, getTier, rankProgress, rpRates } from '../shared/competitive/tiers';
import {
  START_BANKROLL,
  abandonOpenSession,
  applySettlement,
  claimDailyReload,
  createLocalProfileRepository,
  lastProfileDeadline,
  startSession,
  PROFILE_STORAGE_KEY,
} from '../src/competitive/profileStore';
import { buildSeasonLeaderboard, localPosition } from '../shared/competitive/seasonLeaderboard';
import { seasonFieldAt } from '../shared/competitive/seasonField';
import type { CompetitiveSessionSettlement } from '../shared/types/protocol';

const basalt = getTier('basalt');
const aizome = getTier('aizome');
const hinoki = getTier('hinoki');
const shogun = getTier('shogun');
const MIN = 60_000;
const HOUR = 60 * MIN;

describe('tiers and ranks', () => {
  it('defines the four 6-max tiers exactly as specified', () => {
    expect(COMPETITIVE_TIERS.map((t) => [t.id, t.smallBlind, t.bigBlind, t.minBuyIn, t.maxBuyIn, t.unlockRp])).toEqual([
      ['basalt', 10, 20, 1000, 2000, 0],
      ['aizome', 25, 50, 2500, 5000, 300],
      ['hinoki', 100, 200, 10000, 20000, 800],
      ['shogun', 250, 500, 25000, 50000, 1600],
    ]);
    expect(COMPETITIVE_TIERS.map((t) => [t.rpMultiplier, t.lossMultiplier, t.requiredOrbits, t.requiredActiveHands, t.leaveRpPenalty])).toEqual([
      [2.0, 0.2, 3, 18, 15],
      [2.0, 0.5, 3, 18, 25],
      [2.2, 0.8, 4, 24, 40],
      [3.0, 1.0, 4, 24, 60],
    ]);
    for (const t of COMPETITIVE_TIERS) {
      expect(t.iconPath).toBe(`/assets/competitive/tier-${t.id}.svg`);
      expect(t.requiredActiveHands).toBe(t.requiredOrbits * 6);
    }
  });

  it('maps RP to season ranks; Meister needs Diamant RP and a top-25 place', () => {
    expect(getRankForRp(0).name).toBe('Bronze');
    expect(getRankForRp(299).name).toBe('Bronze');
    expect(getRankForRp(300).name).toBe('Silber');
    expect(getRankForRp(800).name).toBe('Gold');
    expect(getRankForRp(1600).name).toBe('Platin');
    expect(getRankForRp(2600).name).toBe('Diamant');
    expect(getRankForRp(2600, 26).name).toBe('Diamant');
    expect(getRankForRp(2600, 25).name).toBe('Meister');
    expect(getRankForRp(2599, 1).name).toBe('Platin');
    expect(getRankForRp(5000, 3).iconPath).toBe('/assets/competitive/rank-meister.svg');
    expect(rankProgress(550)).toMatchObject({ fraction: 0.5, missingRp: 250 });
    expect(rankProgress(3000).next).toBeNull();
  });
});

describe('calculateSessionRpDelta', () => {
  it('scales won big blinds by 0.5 × tier multiplier', () => {
    expect(calculateSessionRpDelta(50 * 50, 50, aizome)).toBe(50); // +50 BB on Aizome 2.0×
    expect(calculateSessionRpDelta(40 * 20, 20, basalt)).toBe(40);
    expect(calculateSessionRpDelta(10 * 200, 200, hinoki)).toBe(11);
    expect(calculateSessionRpDelta(10 * 500, 500, shogun)).toBe(15);
    expect(calculateSessionRpDelta(0, 20, basalt)).toBe(0);
  });

  it('takes a fifth of what a win brings at Basalt, and more with every stake', () => {
    expect(calculateSessionRpDelta(-40 * 20, 20, basalt)).toBe(-8); // -40 × 0.5 × 2.0 × 0.2
    expect(calculateSessionRpDelta(-40 * 50, 50, aizome)).toBe(-20); // -40 × 0.5 × 2.0 × 0.5
    expect(calculateSessionRpDelta(-40 * 200, 200, hinoki)).toBe(-35); // -40 × 0.5 × 2.2 × 0.8
    expect(calculateSessionRpDelta(-40 * 500, 500, shogun)).toBe(-60);
  });

  it('a good run that is lost again within the session keeps part of its RP', () => {
    // 100 BB ahead (+100 RP), then everything back to the buy-in: only a fifth of it is gone.
    expect(calculateSessionRpDelta(0, 20, basalt, 100 * 20)).toBe(80);
    expect(calculateSessionRpDelta(-100 * 20, 20, basalt, 100 * 20)).toBe(60);
    expect(calculateSessionRpDelta(0, 50, aizome, 40 * 50)).toBe(20); // 40 - 20
    // Shogun gives nothing away: only the end of the session counts.
    expect(calculateSessionRpDelta(0, 500, shogun, 100 * 500)).toBe(0);
    // The best moment is never below the present one, and the cap holds for it too.
    expect(calculateSessionRpDelta(40 * 20, 20, basalt, 10 * 20)).toBe(40);
    expect(calculateSessionRpDelta(0, 20, basalt, 900 * 20)).toBe(96);
  });

  it('is never kinder below the own league than at the own table', () => {
    expect(rpRates(basalt, 299)).toEqual({ rpMultiplier: 2, lossMultiplier: 0.2 });
    expect(rpRates(basalt, 300)).toEqual({ rpMultiplier: 1, lossMultiplier: 0.5 });
    expect(rpRates(basalt, 5000)).toEqual({ rpMultiplier: 1, lossMultiplier: 1 });
    expect(rpRates(hinoki, 1000)).toEqual({ rpMultiplier: 2.2, lossMultiplier: 0.8 });
    // The league fell while the seat was taken: the table still counts by its own rules.
    expect(rpRates(aizome, 100)).toEqual({ rpMultiplier: 2, lossMultiplier: 0.5 });
  });

  it('caps the session at ±120 BB', () => {
    expect(calculateSessionRpDelta(500 * 20, 20, basalt)).toBe(120);
    expect(calculateSessionRpDelta(-500 * 20, 20, basalt)).toBe(-24);
    expect(calculateSessionRpDelta(10_000 * 500, 500, shogun)).toBe(180);
    expect(calculateSessionRpDelta(100, 0, basalt)).toBe(0);
  });
});

describe('evaluateEarlyLeavePenalty', () => {
  const base: EarlyLeaveInput = {
    tier: aizome,
    commitmentFulfilled: false,
    isBroke: false,
    activePlayersCount: 6,
    strikesInLast24h: 0,
    escrowRp: 14,
    currentRp: 400,
  };

  it('1st early leave: escrow forfeits, -leaveRpPenalty, no lock', () => {
    const r = evaluateEarlyLeavePenalty(base);
    expect(r).toMatchObject({
      penaltyApplied: true,
      nextStrikeCount: 1,
      escrowForfeited: 14,
      escrowCredited: 0,
      rpDeduction: 25,
      nextRp: 375,
      rpDelta: -25,
      lockDurationMs: 0,
      severity: 'warning_first',
    });
  });

  it('2nd early leave: escrow forfeits, -leaveRpPenalty, exactly 5 minutes lock', () => {
    const r = evaluateEarlyLeavePenalty({ ...base, strikesInLast24h: 1 });
    expect(r).toMatchObject({ penaltyApplied: true, nextStrikeCount: 2, rpDeduction: 25, nextRp: 375, severity: 'lock_5m' });
    expect(r.lockDurationMs).toBe(5 * 60 * 1000);
    expect(r.lockDurationMs).toBe(SECOND_STRIKE_LOCK_MS);
  });

  it('3rd and 4th early leave: 1.5× RP penalty, no lock, ranking warning', () => {
    for (const strikes of [2, 3]) {
      const r = evaluateEarlyLeavePenalty({ ...base, strikesInLast24h: strikes });
      expect(r).toMatchObject({
        penaltyApplied: true,
        nextStrikeCount: strikes + 1,
        rpDeduction: 38, // round(25 × 1.5)
        nextRp: 362,
        lockDurationMs: 0,
        severity: 'ranking_warning',
        escrowForfeited: 14,
      });
    }
  });

  it('never forgives a negative escrow and never drops RP below 0', () => {
    const r = evaluateEarlyLeavePenalty({ ...base, escrowRp: -20, currentRp: 30 });
    expect(r.escrowCredited).toBe(-20);
    expect(r.escrowForfeited).toBe(0);
    expect(r.nextRp).toBe(0);
    expect(r.rpDelta).toBe(-30);
  });

  it('is penalty-free when the commitment is met, the player is broke or fewer than 3 are active', () => {
    for (const input of [
      { ...base, commitmentFulfilled: true },
      { ...base, isBroke: true, escrowRp: -40 },
      { ...base, activePlayersCount: 2 },
    ]) {
      const r = evaluateEarlyLeavePenalty({ ...input, strikesInLast24h: 1 });
      expect(r.penaltyApplied).toBe(false);
      expect(r.nextStrikeCount).toBe(1);
      expect(r.lockDurationMs).toBe(0);
      expect(r.rpDeduction).toBe(0);
      expect(r.nextRp).toBe(Math.max(0, 400 + input.escrowRp));
      expect(r.severity).toBe('none');
    }
  });

  it('keeps the strike window rolling over 24 hours', () => {
    const now = 100 * HOUR;
    expect(strikesInWindow([now - 25 * HOUR, now - 23 * HOUR, now - MIN], now)).toEqual([now - 23 * HOUR, now - MIN]);
  });
});

describe('ratholing floor', () => {
  it('sets the exit stack as minimum buy-in for 30 minutes after a profitable penalty-free exit', () => {
    const now = 1_000_000;
    const lock = createRatholingLock(basalt, 1800, 1200, now)!;
    expect(lock).toEqual({ minBuyIn: 1800, expiresAt: now + 30 * MIN });
    expect(calculateRatholingMinBuyIn(basalt, { basalt: lock }, now + 29 * MIN)).toBe(1800);
    expect(calculateRatholingMinBuyIn(basalt, { basalt: lock }, now + 30 * MIN)).toBe(1000);
    expect(calculateRatholingMinBuyIn(basalt, { basalt: lock }, now + 31 * MIN)).toBe(1000);
    expect(calculateRatholingMinBuyIn(aizome, { basalt: lock }, now)).toBe(2500); // per tier
  });

  it('clamps the floor to the tier range and ignores break-even or losing exits', () => {
    expect(createRatholingLock(basalt, 3500, 2000, 0)!.minBuyIn).toBe(2000);
    expect(createRatholingLock(basalt, 1200, 1200, 0)).toBeNull();
    expect(createRatholingLock(basalt, 900, 1200, 0)).toBeNull();
  });
});

describe('daily reload', () => {
  it('is available below 1,000 chips once 24 h have passed', () => {
    const now = 50 * HOUR;
    expect(canClaimDailyReload(999, null, now)).toBe(true);
    expect(canClaimDailyReload(999, now - 24 * HOUR, now)).toBe(true);
    expect(canClaimDailyReload(999, now - 23 * HOUR, now)).toBe(false);
    expect(canClaimDailyReload(1000, null, now)).toBe(false);
    expect(msUntilDailyReload(now - 23 * HOUR, now)).toBe(HOUR);
  });

  it('tops the bankroll up to 1,500 chips', () => {
    const repo = createLocalProfileRepository(memoryStorage(), () => 0);
    const p = { ...repo.load(), bankroll: 400 };
    const next = claimDailyReload(p, 10);
    expect(next.bankroll).toBe(1500);
    expect(next.lastDailyReloadAt).toBe(10);
    expect(claimDailyReload(next, 20)).toBe(next); // second claim blocked
  });

  it('names the end of the last countdown, so the lobby can stop looking at the clock', () => {
    const fresh = createLocalProfileRepository(memoryStorage(), () => 0).load();
    expect(lastProfileDeadline(fresh)).toBe(0);
    expect(lastProfileDeadline({ ...fresh, competitiveLockedUntil: 5000 })).toBe(5000);
    expect(lastProfileDeadline({ ...fresh, ratholingLocks: { basalt: { minBuyIn: 900, expiresAt: 7000 }, hinoki: { minBuyIn: 900, expiresAt: 6000 } } })).toBe(7000);
    // The reload wait only counts while the button is on the screen, with a small bankroll.
    expect(lastProfileDeadline({ ...fresh, lastDailyReloadAt: 10 })).toBe(0);
    expect(lastProfileDeadline({ ...fresh, bankroll: 40, lastDailyReloadAt: 10 })).toBe(10 + 24 * HOUR);
  });
});

describe('AFK and kick-vote helpers', () => {
  it('counts consecutive timeout hands and resets on a normal hand', () => {
    expect(nextTimeoutHands(0, true)).toBe(1);
    expect(nextTimeoutHands(1, true)).toBe(2);
    expect(nextTimeoutHands(2, false)).toBe(0);
  });

  it('needs a strict majority', () => {
    expect(kickVotesNeeded(5)).toBe(3);
    expect(kickVotesNeeded(4)).toBe(3);
    expect(hasKickMajority(2, 5)).toBe(false);
    expect(hasKickMajority(3, 5)).toBe(true);
    expect(hasKickMajority(2, 4)).toBe(false);
    expect(hasKickMajority(0, 0)).toBe(false);
  });
});

describe('profile store and leaderboard', () => {
  it('persists a stable profile in localStorage with the default bankroll', () => {
    const storage = memoryStorage();
    const repo = createLocalProfileRepository(storage, () => 0);
    const a = repo.load();
    expect(a.bankroll).toBe(START_BANKROLL);
    expect(a.rp).toBe(0);
    expect(a.seasonId).toBe('S1');
    expect(repo.load().playerId).toBe(a.playerId);
    expect(storage.data.has(PROFILE_STORAGE_KEY)).toBe(true);
  });

  it('books buy-in, settlement, strikes, lock and ratholing floor', () => {
    const now = 10 * HOUR;
    const repo = createLocalProfileRepository(memoryStorage(), () => now);
    let p = startSession(repo.load(), { roomCode: 'COMP-BASALT-ABCDE', tierId: 'basalt', buyIn: 1500, startedAt: now });
    expect(p.bankroll).toBe(3500);
    const settled: CompetitiveSessionSettlement = {
      roomCode: 'COMP-BASALT-ABCDE',
      tierId: 'basalt',
      reason: 'leave',
      buyInTotal: 1500,
      payoutChips: 1900,
      netChips: 400,
      activeHandsPlayed: 18,
      requiredActiveHands: 18,
      commitmentFulfilled: true,
      escrowRp: 10,
      escrowForfeited: 0,
      rpDeduction: 0,
      rpDelta: 10,
      penaltyApplied: false,
      severity: 'none',
      strikeCount: 0,
      newLockDurationMs: 0,
    };
    p = applySettlement(p, settled, now);
    expect(p.bankroll).toBe(5400);
    expect(p.rp).toBe(10);
    expect(p.openSession).toBeNull();
    expect(p.ratholingLocks.basalt).toEqual({ minBuyIn: 1900, expiresAt: now + 30 * MIN });

    p = startSession(p, { roomCode: settled.roomCode, tierId: 'basalt', buyIn: 1500, startedAt: now });
    p = applySettlement(p, { ...settled, payoutChips: 0, netChips: -1500, penaltyApplied: true, rpDelta: -10, newLockDurationMs: SECOND_STRIKE_LOCK_MS }, now);
    expect(p.earlyLeaveTimestamps).toEqual([now]);
    expect(p.competitiveLockedUntil).toBe(now + SECOND_STRIKE_LOCK_MS);
    expect(p.rp).toBe(0);
  });

  it('books a settlement once, however often the table sends it', () => {
    const now = 10 * HOUR;
    const code = 'COMP-BASALT-ABCDE';
    const repo = createLocalProfileRepository(memoryStorage(), () => now);
    const won: CompetitiveSessionSettlement = {
      id: 'first', roomCode: code, tierId: 'basalt', reason: 'leave', buyInTotal: 1500, payoutChips: 1900, netChips: 400, activeHandsPlayed: 18,
      requiredActiveHands: 18, commitmentFulfilled: true, escrowRp: 10, escrowForfeited: 0, rpDeduction: 0, rpDelta: 10, penaltyApplied: false,
      severity: 'none', strikeCount: 0, newLockDurationMs: 0,
    };
    const session = { roomCode: code, tierId: 'basalt' as const, buyIn: 1500, startedAt: now };
    let p = applySettlement(startSession(repo.load(), session), won, now);
    expect(p.bankroll).toBe(5400);
    // Browser "back" opens the table again: it repeats the settlement, nothing is open any more.
    expect(applySettlement(p, won, now)).toBe(p);
    // Same table, next session: the old settlement comes first and must not close the new one.
    p = startSession(p, session);
    expect(applySettlement(p, won, now)).toBe(p);
    p = applySettlement(p, { ...won, id: 'second', payoutChips: 1000, netChips: -500, rpDelta: 0 }, now);
    expect(p.bankroll).toBe(4900);
    expect(p.openSession).toBeNull();
    // The list of booked settlements survives a reload.
    repo.save(p);
    expect(repo.load().bookedSettlements).toEqual(['first', 'second']);
  });

  it('books the buy-in back when a session never settled', () => {
    const repo = createLocalProfileRepository(memoryStorage(), () => 0);
    const p = startSession(repo.load(), { roomCode: 'COMP-BASALT-X1Y2Z', tierId: 'basalt', buyIn: 2000, startedAt: 0 });
    expect(abandonOpenSession(p).bankroll).toBe(START_BANKROLL);
  });

  it('sorts the local player live into the season field', () => {
    const field = seasonFieldAt(Date.UTC(2026, 11, 22));
    const rows = buildSeasonLeaderboard({ playerId: 'me', name: 'Luis', rp: 1000, netBb: 812, hands: 5400 }, field);
    expect(rows).toHaveLength(field.length + 1);
    const at = rows.findIndex((r) => r.isYou);
    const me = rows[at];
    expect(localPosition(rows)).toBe(me.position);
    expect(rows[at - 1].rp).toBeGreaterThan(1000);
    expect(rows[at + 1].rp).toBeLessThanOrEqual(1000);
    expect(me.rank.name).toBe('Gold');
    expect(rows[0].position).toBe(1);
  });

  it('equal RP share a place, and nobody is placed before the first ranked hand', () => {
    const p = (name: string, rp: number) => ({ id: name, name, rp, netBb: 0, hands: 40, placeYesterday: null });
    const field = [p('a', 300), p('b', 120), p('c', 120), p('d', 90)];
    const you = { playerId: 'me', name: 'Luis', rp: 120, netBb: 0, hands: 30 };
    expect(buildSeasonLeaderboard(you, field).map((r) => r.position)).toEqual([1, 2, 2, 2, 5]);
    expect(buildSeasonLeaderboard(you, field)[1].isYou).toBe(true);
    expect(localPosition(buildSeasonLeaderboard({ ...you, rp: 0, hands: 0 }, field))).toBeNull();
    expect(buildSeasonLeaderboard({ ...you, name: 'B' }, field)).toHaveLength(4);
  });
});
