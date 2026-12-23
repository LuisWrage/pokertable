import { useEffect, useState } from 'react';
import { askServer } from '../utils/ownServer';
import type { LineId } from './handbook';

export interface TaskProgress {
  id: string;
  count: number;
}

/** What the server counted for the signed-in account. */
export interface ChallengeProgress {
  day: TaskProgress;
  dayEndsAt: number;
  week: TaskProgress[];
  weekEndsAt: number;
  /** Wins of this season, missing = none. */
  season: Partial<Record<LineId, number>>;
}

/** Progress of this account: undefined while it is asked, null when there is none to show. Guests have none. */
export function useChallengeProgress(signedIn: boolean): ChallengeProgress | null | undefined {
  const [progress, setProgress] = useState<ChallengeProgress | null | undefined>(undefined);
  useEffect(() => {
    if (!signedIn) return;
    let gone = false;
    void askServer('/api/challenges').then((a) => {
      if (!gone) setProgress(a.kind === 'ok' ? (a.body as unknown as ChallengeProgress) : null);
    });
    return () => {
      gone = true;
    };
  }, [signedIn]);
  return progress;
}
