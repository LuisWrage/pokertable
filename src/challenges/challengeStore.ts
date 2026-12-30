import type { TwoWeeks } from '../../shared/social/weeks';
import { useEffect, useState } from 'react';
import type { AccountState } from '../account/accountSync';
import { adoptStanding } from '../competitive/profileStore';
import { updateProfile } from '../hooks/useCompetitiveProfile';
import { askServer, type ServerAnswer } from '../utils/ownServer';
import { pause } from '../utils/pause';
import type { ChallengeProgress } from '../../shared/challenges/seasonProgress';

/** What the server has of the signed-in account (GET /api/challenges). */
export type AccountProgress = ChallengeProgress & { keepsakes: readonly string[]; weeks?: TwoWeeks | null };

const ASK_AGAIN_MS = 1000;
const TRIES = 5;

/**
 * The state of the account. The table hands a finished session to the account and to the player at the same moment, so
 * the first answer may still be without `settled`: then the server is asked again for a few seconds.
 */
export async function askProgress(
  settled: string | undefined, signal: AbortSignal, ask: () => Promise<ServerAnswer> = () => askServer('/api/challenges', { signal }), waitMs = ASK_AGAIN_MS,
): Promise<AccountProgress | null> {
  for (let tries = 1; ; tries++) {
    const answer = await ask();
    if (answer.kind !== 'ok') return null;
    const progress = answer.body as AccountProgress;
    if (!settled || progress.booked.includes(settled) || tries === TRIES || signal.aborted) return progress;
    await pause(waitMs, signal);
  }
}

const retries = new Set<() => void>();
/** "Erneut versuchen": asks once more after an answer that did not come. */
export const askProgressAgain = () => retries.forEach((retry) => retry());

/**
 * RP and challenges of this player for the lobby; the profile takes them over. Asked again with every `view`, when the
 * day is over and on askProgressAgain(). Undefined while an answer is on its way and nothing is known, null when there
 * is none to show. Guests have none.
 */
export function useAccountProgress(status: AccountState['status'], view: string, settled: string | undefined): AccountProgress | null | undefined {
  const [progress, setProgress] = useState<AccountProgress | null | undefined>(undefined);
  const dayEndsAt = progress?.dayEndsAt ?? 0;
  const [today, setToday] = useState(0);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const retry = () => {
      setProgress((known) => known ?? undefined);
      setAttempt((n) => n + 1);
    };
    retries.add(retry);
    return () => void retries.delete(retry);
  }, []);

  useEffect(() => {
    if (status === 'guest') {
      setProgress(null);
      updateProfile((p) => adoptStanding(p, null, Date.now()));
    }
    if (status === 'off' || status === 'unreachable') setProgress((known) => known ?? null);
    if (status !== 'signed-in') return;
    const stop = new AbortController();
    void askProgress(settled, stop.signal).then((next) => {
      if (stop.signal.aborted) return;
      setProgress((known) => next ?? known ?? null);
      if (next) updateProfile((p) => adoptStanding(p, next, Date.now()));
    });
    return () => stop.abort();
  }, [status, view, settled, today, attempt]);

  useEffect(() => {
    if (!dayEndsAt) return;
    const timer = setTimeout(() => setToday(dayEndsAt), Math.max(ASK_AGAIN_MS, dayEndsAt - Date.now()));
    return () => clearTimeout(timer);
  }, [dayEndsAt]);

  return progress;
}
