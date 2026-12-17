import { describe, expect, it } from 'vitest';
import {
  activityFactor, berlinHour, checkInvariants, initScheduler, normalizeName, runSlice, simulationSummary,
  type SchedulerState, type SimHand, type SliceResult,
} from '../party/simulation/scheduler';

const HOUR = 3_600_000;
const MIN = 60_000;
// 2027-03-10 00:00 UTC, a Wednesday in CET
const START = Date.UTC(2027, 2, 10);

function run(seed: number, until: number, step = 5 * MIN, opts = {}) {
  let state = initScheduler(seed, START);
  const hands: SimHand[] = [];
  const slices: SliceResult[] = [];
  for (let t = START + step; t <= until; t += step) {
    const r = runSlice(state, t, opts);
    expect(checkInvariants(r.state)).toEqual([]);
    hands.push(...r.hands);
    slices.push(r);
    state = r.state;
  }
  return { state, hands, slices };
}

describe('Europe/Berlin daily curve', () => {
  it('matches Intl for the local hour across both DST switches', () => {
    const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const samples = [
      Date.UTC(2027, 2, 28, 0, 59), Date.UTC(2027, 2, 28, 1, 0), Date.UTC(2027, 9, 31, 0, 59), Date.UTC(2027, 9, 31, 1, 0),
      Date.UTC(2027, 0, 1, 23, 30), Date.UTC(2027, 6, 15, 12, 0), Date.UTC(2028, 1, 29, 18, 0),
    ];
    for (let t = Date.UTC(2027, 0, 1); t < Date.UTC(2028, 0, 1); t += 7 * HOUR + 13 * MIN) samples.push(t);
    for (const t of samples) {
      const [h, m] = fmt.format(t).split(':').map(Number);
      expect(berlinHour(t)).toBeCloseTo(h! + m! / 60, 6);
    }
  });
  it('is high in the peak hours and low in the quiet hours', () => {
    expect(activityFactor(Date.UTC(2027, 2, 10, 20))).toBe(1); // 21:00 CET
    expect(activityFactor(Date.UTC(2027, 6, 10, 19))).toBe(1); // 21:00 CEST
    expect(activityFactor(Date.UTC(2027, 2, 10, 4))).toBe(0.15); // 05:00 CET
    expect(activityFactor(Date.UTC(2027, 2, 10, 11))).toBe(0.5);
  });
});

describe('simulation scheduler', () => {
  it('is deterministic and independent of how the time is sliced', () => {
    const a = run(42, START + 6 * HOUR, 5 * MIN);
    const b = run(42, START + 6 * HOUR, 5 * MIN);
    expect(b.state).toEqual(a.state);
    const c = run(42, START + 6 * HOUR, 2 * MIN);
    expect(c.state).toEqual(a.state);
    expect(c.hands).toEqual(a.hands);
    expect(run(43, START + 6 * HOUR).hands).not.toEqual(a.hands);
    // the input state is never mutated
    const frozen = structuredClone(a.state);
    runSlice(a.state, a.state.clockMs + 10 * MIN);
    expect(a.state).toEqual(frozen);
  });

  it('keeps every table at 15-40 hands per hour and follows the daily curve', () => {
    const { hands, slices } = run(7, START + 48 * HOUR);
    const byTable = new Map<string, number[]>();
    for (const h of hands) byTable.set(h.tableId, [...(byTable.get(h.tableId) ?? []), h.startedMs]);
    let gaps = 0;
    for (const times of byTable.values()) {
      for (let i = 1; i < times.length; i++) {
        const gap = times[i]! - times[i - 1]!;
        if (gap > 240_000 + 1) continue; // table paused below two players, then restarted
        expect(gap).toBeGreaterThanOrEqual(90_000 - 1);
        gaps += 1;
      }
    }
    expect(gaps).toBeGreaterThan(500);
    const seatedAt = (utcHour: number, day: number) => {
      const t = START + day * 24 * HOUR + utcHour * HOUR;
      const slice = slices.find(s => s.state.clockMs === t)!;
      return simulationSummary(slice.state).seatedProfiles;
    };
    // 21:00 CET peak vs 05:00 CET quiet on the second day
    expect(seatedAt(20, 1)).toBeGreaterThan(seatedAt(4, 1) * 2);
    expect(seatedAt(20, 1)).toBeLessThanOrEqual(30);
  });

  it('stays in the isolated simulation pool and never touches live profiles', () => {
    let state = initScheduler(5, START);
    state = runSlice(state, START + 1).state; // first planning tick creates profiles
    const live = Object.values(state.profiles).find(p => p.state === 'idle')!;
    live.state = 'live'; // e.g. borrowed by a practice table
    const { hands, events } = (() => {
      const hs: SimHand[] = [];
      const ev: SliceResult['events'] = [];
      for (let t = START + 5 * MIN; t <= START + 30 * HOUR; t += 5 * MIN) {
        const r = runSlice(state, t);
        state = r.state;
        hs.push(...r.hands);
        ev.push(...r.events);
      }
      return { hands: hs, events: ev };
    })();
    expect(hands.length).toBeGreaterThan(100);
    expect(hands.every(h => h.pool === 'simulation' && h.results.every(r => r.kind === 'ai'))).toBe(true);
    expect(hands.some(h => h.results.some(r => r.profileId === live.id))).toBe(false);
    expect(events.some(e => 'profileId' in e && e.profileId === live.id)).toBe(false);
    expect(state.profiles[live.id]!.state).toBe('live');
    const summary = simulationSummary(state);
    expect(summary).toMatchObject({ pool: 'simulation', countsAsHumanOnline: false, countsForSales: false,
      countsForBadges: false, countsForRanked: false });
    // chips are conserved inside every hand (refills happen between hands)
    for (const h of hands) {
      expect(h.results.reduce((s, r) => s + r.endChips - r.startChips, 0)).toBe(0);
    }
    // session limits and breaks within the configured ranges
    const joins = events.filter(e => e.type === 'joined').length;
    const lefts = events.filter(e => e.type === 'left');
    expect(joins).toBeGreaterThan(20);
    expect(new Set(lefts.map(l => (l.type === 'left' ? l.reason : '')))).toEqual(new Set(['switch', 'pause', 'logout']));
  });

  it('caps the backlog after an outage instead of catching up', () => {
    const warm = run(9, START + 20 * HOUR).state; // 20:00 UTC = 21:00 CET, busy
    const outage = 6 * HOUR;
    const r = runSlice(warm, warm.clockMs + outage);
    expect(r.skippedMs).toBe(outage - 15 * MIN);
    expect(r.truncated).toBe(false);
    expect(r.hands.every(h => h.startedMs >= warm.clockMs + outage - 15 * MIN)).toBe(true);
    // 15 minutes at <= 40 hands/hour per table
    const tables = new Set(r.hands.map(h => h.tableId)).size;
    expect(r.hands.length).toBeLessThanOrEqual(tables * 11);
    expect(r.state.clockMs).toBe(warm.clockMs + outage);
    // clock going backwards is a no-op
    expect(runSlice(r.state, r.state.clockMs - 1000)).toMatchObject({ hands: [], events: [], skippedMs: 0 });
  });

  it('bounds the work per call and resumes from the last processed event', () => {
    const warm = run(9, START + 20 * HOUR).state;
    const r = runSlice(warm, warm.clockMs + 10 * MIN, { maxEventsPerSlice: 3 });
    expect(r.truncated).toBe(true);
    expect(r.state.clockMs).toBeLessThan(warm.clockMs + 10 * MIN);
    const rest = runSlice(r.state, warm.clockMs + 10 * MIN);
    const whole = runSlice(warm, warm.clockMs + 10 * MIN);
    expect([...r.hands, ...rest.hands]).toEqual(whole.hands);
    expect(rest.state).toEqual(whole.state);
  });

  it('retires exhausted or expired profiles and locks their names for 90 days', () => {
    let state: SchedulerState = run(3, START + 20 * HOUR).state;
    const seated = Object.values(state.profiles).find(p => p.state === 'simulating')!;
    const idle = Object.values(state.profiles).find(p => p.state === 'idle')!;
    seated.handLimit = seated.handsDone + 1;
    idle.expiresMs = state.clockMs;
    const r = runSlice(state, state.clockMs + 10 * MIN);
    state = r.state;
    expect(state.profiles[seated.id]!.state).toBe('retired');
    expect(state.profiles[idle.id]!.state).toBe('retired');
    expect(r.events.filter(e => e.type === 'retired').map(e => e.profileId).sort()).toEqual([seated.id, idle.id].sort());
    expect(state.nameLocks[seated.nameKey]).toBeGreaterThanOrEqual(state.clockMs + 89 * 24 * HOUR);
    // the pool is restocked without reusing the locked names
    const live = Object.values(state.profiles).filter(p => p.state !== 'retired');
    expect(live.length).toBe(48);
    expect(live.some(p => p.nameKey === seated.nameKey || p.nameKey === idle.nameKey)).toBe(false);
    // hands never exceed the limit
    expect(Object.values(state.profiles).every(p => p.handsDone <= p.handLimit)).toBe(true);
    expect(Object.values(state.profiles).filter(p => p.id !== seated.id)
      .every(p => p.handLimit >= 400 && p.handLimit <= 1000)).toBe(true);
  });

  it('honours externally taken names', () => {
    const taken = new Set(['lukas', 'mina', 'jana', 'kuroi', 'minttea']);
    const r = runSlice(initScheduler(1, START), START + 1, { isNameTaken: k => taken.has(k) });
    const names = Object.values(r.state.profiles).map(p => p.nameKey);
    expect(names).toHaveLength(6); // maxCreatesPerPlan bounds a single tick
    expect(names.some(n => taken.has(n))).toBe(false);
    expect(names.every(n => n === normalizeName(n))).toBe(true);
  });
});
