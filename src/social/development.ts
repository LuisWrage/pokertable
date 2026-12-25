/** One sentence about how the last week differed from the one before. */
import type { TwoWeeks } from '../../shared/social/weeks';
import { weekNumber } from '../../shared/utils/germanTime';
import { deviceStore } from '../utils/browserStorage';

/** The week in which this device showed the sentence last. */
const SEEN = 'pokerclub:week-seen';
export const isWeekSeen = (now: number): boolean => deviceStore.getItem(SEEN) === String(weekNumber(now));
export const markWeekSeen = (now: number): void => deviceStore.setItem(SEEN, String(weekNumber(now)));

/** With fewer hands in one of the weeks everything looks like a change. */
const LEAST_HANDS = 40;
const LEAST_CASES = 8;
/** A change counts from the size on that luck alone reaches in one of three weeks. */
const NOTICED = 1;

const CLAIMS = [
  { part: 'played', of: 'hands', more: 'steigst öfter ein', less: 'steigst seltener ein' },
  { part: 'showdownsWon', of: 'showdowns', more: 'gewinnst mehr Showdowns', less: 'gewinnst weniger Showdowns' },
  { part: 'goodFolds', of: 'folds', more: 'legst öfter im richtigen Moment weg', less: 'legst seltener im richtigen Moment weg' },
  { part: 'won', of: 'hands', more: 'gewinnst mehr Hände', less: 'gewinnst weniger Hände' },
] as const;

/** Null: too few hands to say anything. */
export function developmentOf({ last, before }: TwoWeeks): string | null {
  if (Math.min(last.hands, before.hands) < LEAST_HANDS) return null;
  const changes = CLAIMS.flatMap(({ part, of, more, less }) => {
    const [n, m] = [last[of], before[of]];
    if (Math.min(n, m) < LEAST_CASES) return [];
    const usual = (last[part] + before[part]) / (n + m);
    const change = last[part] / n - before[part] / m;
    // How far apart two weeks of the same player lie by luck.
    const luck = Math.sqrt(usual * (1 - usual) * (1 / n + 1 / m));
    return luck > 0 && Math.abs(change) >= NOTICED * luck ? [{ words: change > 0 ? more : less, size: Math.abs(change) / luck }] : [];
  });
  const [first, second] = changes.sort((a, b) => b.size - a.size).map((c) => c.words);
  if (!first) return 'Du spielst genauso wie in der Woche davor.';
  return `Du ${second ? `${first} und ${second}` : first}.`;
}
