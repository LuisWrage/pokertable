import { useEffect, useEffectEvent, useState } from 'react';
import { saveSummary, type CompetitiveSummary } from '../competitive/clientSession';
import { askLeftTable, type LeftTableAnswer } from '../competitive/leftTable';
import { abandonOpenSession } from '../competitive/profileStore';
import { whenTableIsFree } from '../competitive/tableLock';
import { bookSettlement, readProfile, updateProfile, useCompetitiveProfile } from './useCompetitiveProfile';
import { loadSession } from '../room/roomSession';

/** The table settles a seat 90 s after its player went away (`reconnectGraceMs`); then its settlement is waiting. */
const ASK_AGAIN_MS = 95_000;

/** What the lobby knows about the table of the open buy-in. */
export type LeftTable =
  /** Asking the table; also while it does not answer. */
  | { kind: 'asking'; roomCode: string }
  /** Another tab plays there. */
  | { kind: 'elsewhere'; roomCode: string }
  /** The seat is still ours, the player can go back. */
  | { kind: 'seated'; roomCode: string };

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const id = window.setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (window.clearTimeout(id), resolve()), { once: true });
  });

/** Clears up a competitive buy-in that is still at a table while the lobby is open. `onSettled`: its summary arrived. */
export function useLeftTable(onSettled: (s: CompetitiveSummary) => void): LeftTable | null {
  const roomCode = useCompetitiveProfile().openSession?.roomCode ?? null;
  const [known, setKnown] = useState<LeftTable | null>(null);
  const settled = useEffectEvent(onSettled);

  useEffect(() => {
    if (!roomCode) return;
    const abort = new AbortController();
    const { signal } = abort;
    const isOpen = () => !signal.aborted && readProfile().openSession?.roomCode === roomCode;

    const act = (answer: LeftTableAnswer) => {
      if (answer.kind === 'seated') return setKnown({ kind: 'seated', roomCode });
      if (answer.kind === 'unknown') return void updateProfile((p) => (p.openSession?.roomCode === roomCode ? abandonOpenSession(p) : p));
      const summary = bookSettlement(answer.settlement);
      if (!summary) return;
      saveSummary(summary);
      settled(summary);
    };
    const ask = async () => {
      if (!isOpen()) return;
      const session = loadSession(roomCode);
      // No identity: this browser never got as far as a seat there.
      const answer = session ? await askLeftTable(roomCode, session, readProfile, signal) : ({ kind: 'unknown' } as const);
      if (answer && isOpen()) act(answer);
    };
    const follow = async () => {
      while (isOpen()) {
        await whenTableIsFree(roomCode, signal, () => setKnown({ kind: 'elsewhere', roomCode }), ask);
        await pause(ASK_AGAIN_MS, signal);
      }
    };
    void follow();
    return () => abort.abort();
  }, [roomCode]);

  if (!roomCode) return null;
  return known?.roomCode === roomCode ? known : { kind: 'asking', roomCode };
}
