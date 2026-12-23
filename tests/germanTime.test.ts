import { describe, expect, it } from 'vitest';
import { seasonAt } from '../src/competitive/season';
import { dayNumber, startOfDay, startOfWeek, weekNumber } from '../src/utils/germanTime';

const at = (iso: string) => Date.parse(iso);

describe('German calendar', () => {
  it('starts the day at midnight in Germany, in winter and in summer', () => {
    expect(startOfDay(dayNumber(at('2026-12-23T12:00:00Z')))).toBe(at('2026-12-22T23:00:00Z'));
    expect(startOfDay(dayNumber(at('2027-07-10T12:00:00Z')))).toBe(at('2027-07-09T22:00:00Z'));
    expect(dayNumber(at('2026-12-22T23:00:00Z'))).toBe(dayNumber(at('2026-12-22T22:59:59Z')) + 1);
  });

  it('keeps midnight on the days the clocks change', () => {
    for (const day of ['2027-03-28', '2027-10-31']) {
      const n = dayNumber(at(`${day}T12:00:00Z`));
      const hours = (startOfDay(n + 1) - startOfDay(n)) / 3_600_000;
      expect(hours, day).toBe(day === '2027-03-28' ? 23 : 25);
      expect(dayNumber(startOfDay(n))).toBe(n);
      expect(dayNumber(startOfDay(n) - 1)).toBe(n - 1);
    }
  });

  it('starts the week on Monday', () => {
    const week = weekNumber(at('2026-12-23T12:00:00Z'));
    expect(startOfWeek(week)).toBe(at('2026-12-20T23:00:00Z'));
    expect(weekNumber(startOfWeek(week))).toBe(week);
    expect(weekNumber(startOfWeek(week) - 1)).toBe(week - 1);
  });
});

describe('seasons', () => {
  it('follow each other without a gap, three months each after the first', () => {
    expect(seasonAt(at('2026-12-23T12:00:00Z'))).toEqual({ id: 'S1', label: 'Saison 1', startMs: at('2026-08-01T00:00:00Z'), endMs: at('2027-03-31T22:00:00Z') });
    expect(seasonAt(at('2027-03-31T22:00:00Z'))).toEqual({ id: 'S2', label: 'Saison 2', startMs: at('2027-03-31T22:00:00Z'), endMs: at('2027-06-30T22:00:00Z') });
    expect(seasonAt(at('2028-01-15T12:00:00Z')).id).toBe('S5');
  });
});
