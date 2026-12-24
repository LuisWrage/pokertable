import { describe, expect, it } from 'vitest';
import { addSession, countTally, EMPTY_PROGRESS, isBooked, progressView, withBooking, type SeasonProgress, type Tally } from '../shared/challenges/seasonProgress';
import { TASKS, tasksAt } from '../shared/challenges/tasks';

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-12-23T18:00:00Z');
const tally = (t: Partial<Tally>): Tally => ({ hands: 1, lines: [], tasks: [], ...t });
/** A day / week on which this challenge is asked for. */
const dayOf = (id: string) => [...Array(8).keys()].map((d) => NOW + d * DAY).find((t) => tasksAt(t).day.id === id)!;
const weekOf = (id: string) => [...Array(8).keys()].map((w) => NOW + w * 7 * DAY).find((t) => tasksAt(t).week.some((x) => x.id === id))!;
const countAll = (p: SeasonProgress, tallies: Tally[], now: number) => tallies.reduce((at, t) => countTally(at, t, now).progress, p);

describe('challenges of the calendar', () => {
  it('brings each of the day once in eight days, never the same twice in a row', () => {
    const ids = [...Array(8).keys()].map((d) => tasksAt(NOW + d * DAY).day.id);
    expect([...ids].sort()).toEqual(TASKS.filter((t) => t.kind === 'day').map((t) => t.id).sort());
    expect(tasksAt(NOW + 7 * DAY).day.id).not.toBe(tasksAt(NOW).day.id);
  });

  it('asks for one of each kind in the week and uses all of them', () => {
    const seen = new Set<string>();
    for (let w = 0; w < 12; w++) {
      const { week } = tasksAt(NOW + w * 7 * DAY);
      expect(week.map((t) => t.kind)).toEqual(['effort', 'skill', 'dare']);
      week.forEach((t) => seen.add(t.id));
    }
    expect(seen.size).toBe(TASKS.filter((t) => t.kind !== 'day').length);
  });
});

describe('counting', () => {
  it('pays a stage when it is full and shows it full', () => {
    const first = countTally(EMPTY_PROGRESS, tally({ lines: ['pair'] }), NOW);
    expect(first).toMatchObject({ rp: 1, steps: [{ name: 'Paar', count: 1, goal: 1, rp: 1 }], progress: { lines: { pair: 1 } } });
    const second = countTally(first.progress, tally({ lines: ['pair'] }), NOW);
    expect(second).toMatchObject({ rp: 0, steps: [{ name: 'Paar', count: 1, goal: 5, rp: 0 }] });
  });

  it('counts two knockouts of one hand twice, over the end of a stage', () => {
    const r = countTally(EMPTY_PROGRESS, tally({ lines: ['knockout', 'knockout'] }), NOW);
    expect(r.progress.lines.knockout).toBe(2);
    expect(r.rp).toBe(2);
  });

  it('goes on counting the wins of a finished line without RP and without a note', () => {
    const r = countTally({ ...EMPTY_PROGRESS, lines: { royalFlush: 1 } }, tally({ lines: ['royalFlush'] }), NOW);
    expect(r).toMatchObject({ rp: 0, steps: [], progress: { lines: { royalFlush: 2 } } });
  });

  it('pays the challenge of the day once and starts again the next day', () => {
    const now = dayOf('win-three');
    const win = tally({ tasks: ['win-three'] });
    const two = countAll(EMPTY_PROGRESS, [win, win], now);
    const third = countTally(two, win, now);
    expect(third.rp).toBe(2);
    expect(third.steps).toEqual([{ name: 'Gewinne drei Hände', count: 3, goal: 3, rp: 2 }]);
    expect(countTally(third.progress, win, now)).toMatchObject({ rp: 0, steps: [] });
    expect(progressView(third.progress, 0, 'S1', now).day.count).toBe(3);
    expect(progressView(third.progress, 0, 'S1', now + DAY).day.count).toBe(0);
  });

  it('counts nothing for a challenge that is not asked for', () => {
    const now = dayOf('ace');
    expect(countTally(EMPTY_PROGRESS, tally({ tasks: ['suited'] }), now)).toMatchObject({ rp: 0, steps: [] });
  });

  it('adds up hands of the week and mentions them only at the end', () => {
    const now = weekOf('hands-100');
    const before = countAll(EMPTY_PROGRESS, Array.from({ length: 9 }, () => tally({ hands: 10 })), now);
    expect(countTally(before, tally({ hands: 9 }), now).steps).toEqual([]);
    expect(countTally(before, tally({ hands: 10 }), now)).toMatchObject({ rp: 3, steps: [{ name: 'Spiele 100 Hände', count: 100, goal: 100, rp: 3 }] });
  });

  it('counts a day of play once', () => {
    const now = weekOf('days-4');
    const monday = tasksAt(now).weekEndsAt - 7 * DAY + 12 * 60 * 60 * 1000;
    let p = EMPTY_PROGRESS;
    for (const d of [0, 0, 1, 2]) p = countTally(p, tally({}), monday + d * DAY).progress;
    expect(progressView(p, 0, 'S1', monday + 2 * DAY).week[0]).toEqual({ id: 'days-4', count: 3 });
    expect(countTally(p, tally({}), monday + 4 * DAY).rp).toBe(3);
  });

  it('pays no challenge twice when a hand of an earlier day or week arrives late', () => {
    const now = dayOf('ace');
    const { id } = tasksAt(now).day;
    const goal = tasksAt(now).day.goal;
    const full = countAll(EMPTY_PROGRESS, Array.from({ length: goal }, () => tally({ tasks: [id] })), now);
    for (const late of [now - DAY, now - 8 * DAY]) {
      const after = countTally(full, tally({ lines: ['pair'] }), late).progress;
      expect(after).toMatchObject({ day: full.day, week: { n: full.week.n }, playedOn: full.playedOn, lines: { pair: 1 } });
      expect(countTally(after, tally({ tasks: [id] }), now).rp).toBe(0);
    }
  });

  it('adds a late hand of the same week to the week', () => {
    const now = weekOf('hands-100');
    const thursday = tasksAt(now).weekEndsAt - 4 * DAY + 12 * 60 * 60 * 1000;
    const before = countTally(EMPTY_PROGRESS, tally({ hands: 10 }), thursday).progress;
    expect(countTally(before, tally({ hands: 5 }), thursday - DAY).progress.week.counts['hands-100']).toBe(15);
  });
});

describe('Competitive sessions in the season', () => {
  it('adds the result, never below 0, and remembers an early leave for a day', () => {
    const won = addSession(EMPTY_PROGRESS, 10, { rpDelta: 12, hands: 20, netBb: 24.04, early: false }, NOW);
    expect(won).toMatchObject({ rp: 22, progress: { competitive: { sessions: 1, hands: 20, netBb: 24 }, leaves: [] } });
    const left = addSession(won.progress, 5, { rpDelta: -15, hands: 3, netBb: -10, early: true }, NOW);
    expect(left).toMatchObject({ rp: 0, progress: { leaves: [NOW] } });
    expect(progressView(left.progress, 0, 'S1', NOW + DAY).leaves).toEqual([]);
  });
});

describe('bookings', () => {
  it('are known by their id for long enough and not for ever', () => {
    let p = EMPTY_PROGRESS;
    for (let i = 0; i < 30; i++) p = withBooking(p, `b${i}`);
    expect(isBooked(p, 'b29') && isBooked(p, 'b10')).toBe(true);
    expect(p.booked.length).toBeLessThan(30);
  });
});
