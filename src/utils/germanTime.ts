/** Days and weeks as people in Germany live them, whatever clock the server or the device runs on. */
const DAY_MS = 24 * 60 * 60 * 1000;

const berlin = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Berlin', hourCycle: 'h23',
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
});

/** Wall clock in Berlin, written as if it were UTC. */
function wallClock(ms: number): number {
  const p = Object.fromEntries(berlin.formatToParts(ms).map(({ type, value }) => [type, Number(value)]));
  return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
}

/** Days since 1 January 1970 on the German calendar. */
export const dayNumber = (ms: number): number => Math.floor(wallClock(ms) / DAY_MS);

/** Weeks on the German calendar, counted from Monday. */
export const weekNumber = (ms: number): number => Math.floor((dayNumber(ms) + 3) / 7);

/** The moment a day begins in Germany. */
export function startOfDay(day: number): number {
  const midnight = day * DAY_MS;
  // The offset of the evening before still holds at midnight: the clocks change at two or three in the morning.
  const evening = midnight - 6 * 60 * 60 * 1000;
  return midnight - (wallClock(evening) - evening);
}

export const startOfWeek = (week: number): number => startOfDay(week * 7 - 3);
