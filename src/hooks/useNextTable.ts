import { useEffect, useRef, useState } from 'react';
import { introRoundFor } from '../croupier/introRound';
import { pictureOfRoom, startRide } from '../room/tableRide';
import { watchCasual } from '../utils/publicCasual';
import type { Navigate } from './useRoute';

/** "Nächster Tisch": looks for another public table and rides there (room/tableRide.ts). One search at a time; leaving the room ends it. */
export function useNextTable(roomCode: string, disconnect: () => void, navigate: Navigate) {
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const search = useRef<AbortController | null>(null);
  useEffect(() => () => search.current?.abort(), []);

  async function next() {
    if (search.current) return;
    const controller = new AbortController();
    search.current = controller;
    setSearching(true);
    setError('');
    try {
      const code = introRoundFor('casual') ?? (await watchCasual(roomCode, controller.signal));
      if (!controller.signal.aborted) {
        const leaving = pictureOfRoom();
        disconnect();
        navigate('/room/' + code);
        if (leaving) startRide(code, leaving);
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : 'Bitte erneut versuchen.');
    } finally {
      search.current = null;
      if (!controller.signal.aborted) setSearching(false);
    }
  }
  return { searching, error, next };
}
