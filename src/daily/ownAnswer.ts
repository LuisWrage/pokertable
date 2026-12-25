import type { DailyAnswer } from '../../shared/daily/dailySpot';
import { deviceStore, readObject } from '../utils/browserStorage';

/** What this browser answered to the last hand of the day it saw. */
interface OwnAnswer {
  day: number;
  answer: DailyAnswer;
}

const KEY = 'pokerclub:daily';

export function answerOf(day: number): DailyAnswer | null {
  const kept = readObject<OwnAnswer>(deviceStore, KEY, (v) => typeof v.day === 'number' && ['fold', 'call', 'check', 'bet'].includes(v.answer ?? ''));
  return kept?.day === day ? kept.answer : null;
}

export const keepAnswer = (own: OwnAnswer): void => deviceStore.setItem(KEY, JSON.stringify(own));
