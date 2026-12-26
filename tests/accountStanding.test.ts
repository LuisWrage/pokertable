/** RP and challenges of the account on their way into the lobby. */
import { describe, expect, it, vi } from 'vitest';
import { AveragePlayer } from '../shared/challenges/averagePlayer';
import { askProgress } from '../src/challenges/challengeStore';
import { EMPTY_PROGRESS, progressView } from '../shared/challenges/seasonProgress';
import { refillBooking } from '../shared/competitive/refill';
import { adoptStanding, applySettlement, createDefaultProfile, dropRefill, openRefill, startSession } from '../src/competitive/profileStore';
import type { CompetitiveSessionSettlement } from '../shared/types/protocol';
import type { ServerAnswer } from '../src/utils/ownServer';

const NOW = Date.UTC(2026, 11, 28, 19);
const standing = (booked: string[] = [], rp = 340) => ({
  ...progressView({ ...EMPTY_PROGRESS, competitive: { sessions: 4, hands: 90, netBb: 12.5 }, leaves: [NOW - 1000], booked }, rp, 'S1', NOW), keepsakes: [],
});
const settlement: CompetitiveSessionSettlement = {
  id: 's9', roomCode: 'COMP-BASALT-MPABCDEF', tierId: 'basalt', reason: 'leave', buyInTotal: 1500, payoutChips: 2100, netChips: 600, activeHandsPlayed: 20,
  requiredActiveHands: 18, commitmentFulfilled: true, escrowRp: 9, escrowForfeited: 0, rpDeduction: 0, rpDelta: 9, penaltyApplied: false,
  severity: 'none', strikeCount: 0, newLockDurationMs: 0,
};

describe('the profile of this browser', () => {
  it('shows what the account has and keeps what only lives here', () => {
    const before = { ...createDefaultProfile('Mina'), rp: 5000, bankroll: 4200, sessionsPlayed: 77 };
    const after = adoptStanding(before, standing(), NOW);
    expect(after).toEqual({ ...before, seasonId: 'S1', rp: 340, sessionsPlayed: 4, handsPlayed: 90, netBbTotal: 12.5, earlyLeaveTimestamps: [NOW - 1000] });
    expect(adoptStanding(after, standing(), NOW)).toBe(after);
  });

  it('hands out paid chips once, also when the answer got lost and the account names the refill later', () => {
    const asked = openRefill({ ...createDefaultProfile('Mina'), rp: 340, bankroll: 300 }, 'basalt');
    expect(openRefill(asked, 'basalt')).toBe(asked);
    const [{ id }] = asked.openRefills;
    expect(adoptStanding(asked, standing(['s1']), NOW)).toMatchObject({ bankroll: 300, openRefills: [{ id }] });
    const paid = adoptStanding(asked, { ...standing([refillBooking(id)], 330), refillsToday: 1 }, NOW);
    expect(paid).toMatchObject({ bankroll: 2000, rp: 330, refillsToday: 1, openRefills: [] });
    const played = { ...paid, bankroll: 0 };
    expect(adoptStanding(played, standing([refillBooking(id)], 330), NOW).bankroll).toBe(0);
    expect(dropRefill(asked, id)).toMatchObject({ bankroll: 300, openRefills: [] });
  });

  it('has no RP without an account', () => {
    const guest = adoptStanding({ ...createDefaultProfile('Mina'), rp: 5000, bankroll: 4200, earlyLeaveTimestamps: [NOW] }, null, NOW);
    expect(guest).toMatchObject({ rp: 0, sessionsPlayed: 0, handsPlayed: 0, netBbTotal: 0, earlyLeaveTimestamps: [], bankroll: 4200 });
  });

  it('takes the RP of a session from the table that knows the account', () => {
    const open = startSession({ ...createDefaultProfile('Mina'), rp: 12 }, { roomCode: settlement.roomCode, tierId: 'basalt', buyIn: 1500, startedAt: NOW });
    expect(applySettlement(open, { ...settlement, account: { rpBefore: 340, rpAfter: 354, challengeRp: 5 } }, NOW).rp).toBe(354);
    expect(applySettlement(open, settlement, NOW).rp).toBe(21);
  });
});

describe('asking the server', () => {
  const answers = (...list: ServerAnswer[]) => vi.fn(async () => list.length > 1 ? list.shift()! : list[0]);
  const ok = (body: unknown): ServerAnswer => ({ kind: 'ok', body });
  const { signal } = new AbortController();

  it('asks again until the session that just ended is in the account', async () => {
    const ask = answers(ok(standing([], 340)), ok(standing(['s9'], 354)));
    expect(await askProgress('s9', signal, ask, 0)).toMatchObject({ rp: 354 });
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('takes what there is when the session does not arrive, and does not wait without one', async () => {
    const never = answers(ok(standing()));
    expect(await askProgress('s9', signal, never, 0)).toMatchObject({ rp: 340 });
    expect(never).toHaveBeenCalledTimes(5);
    const once = answers(ok(standing()));
    await askProgress(undefined, signal, once, 0);
    expect(once).toHaveBeenCalledTimes(1);
  });

  it('has nothing to show while the server does not answer', async () => {
    expect(await askProgress('s9', signal, answers({ kind: 'unreachable' }), 0)).toBeNull();
  });
});

describe('what challenges bring on average', () => {
  it('grows with the hands, quickly at first, and ends with the last stage', () => {
    const season = (perDay: number) => {
      const player = new AveragePlayer();
      return Array.from({ length: 90 }, (_, day) => player.play(perDay, day)).reduce((a, b) => a + b, 0);
    };
    const [little, much, all] = [season(10), season(60), season(600)];
    expect(little).toBeLessThan(much);
    expect(much).toBeLessThan(all);
    expect(all).toBeLessThan(700);
    expect(all / 600).toBeLessThan(much / 60);
  });
});
