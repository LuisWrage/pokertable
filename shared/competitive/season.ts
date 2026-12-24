/** The ranked seasons: RP and the stages of the challenges belong to one and start again with the next. */
import { startOfDay } from '../utils/germanTime';

const FIRST_START_MS = Date.UTC(2026, 7, 1);
/** Season 2 begins with April 2027. From then on a season is a quarter of the year, like the seasons in the shop. */
const SECOND_START = { year: 2027, month: 3 };

export interface Season {
  /** Key of everything stored for this season. */
  id: string;
  label: string;
  startMs: number;
  endMs: number;
}

/** Start of season `n` (from 1): midnight in Germany, except for the first one. */
function startOf(n: number): number {
  if (n < 2) return FIRST_START_MS;
  return startOfDay(Date.UTC(SECOND_START.year, SECOND_START.month + (n - 2) * 3, 1) / 86_400_000);
}

export function seasonAt(now: number): Season {
  let n = 1;
  while (now >= startOf(n + 1)) n += 1;
  return { id: `S${n}`, label: `Saison ${n}`, startMs: startOf(n), endMs: startOf(n + 1) };
}
