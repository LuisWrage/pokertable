import { useEffect, useEffectEvent, useState } from 'react';
import { generateCompetitiveRoomCode } from '../competitive/clientSession';
import { cancelMatchSeat, fetchMatchListing, requestMatchSeat, type MatchListing, type MatchPreference } from '../competitive/matchClient';
import type { TierId } from '../competitive/tiers';

const LIST_EVERY_MS = 5000;
const ASK_AGAIN_MS = 3000;
/** Unanswered requests in a row before the player is told to try again. */
const TRIES = 3;

export interface SeatWish {
  tierId: TierId;
  buyIn: number;
  displayName: string;
  strikes: number;
}

export interface SeatFound {
  roomCode: string;
  /** Missing at an own fresh table, when this server has no matchmaker. */
  reservationId?: string;
}

/** `waiting`: every table is full, a seat after a hand is promised. `retrying` / `failed`: the matchmaker does not answer. */
export type SearchPhase = 'idle' | 'asking' | 'waiting' | 'retrying' | 'failed';

interface Input {
  active: boolean;
  tierId: TierId;
  rating: number;
  onSeat: (wish: SeatWish, seat: SeatFound) => void;
}

const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, Math.max(0, ms));
    signal.addEventListener('abort', done);
  });

/**
 * The way to a public Competitive table: what is open at the chosen stake, and one search for a seat at a time.
 * Nothing is asked while another lobby view is in front; a running search goes on when the player comes back.
 */
export function useMatchmaking({ active, tierId, rating, onSeat }: Input) {
  const [listing, setListing] = useState<{ tierId: TierId; is: MatchListing } | null>(null);
  /** Unknown (null) until the server has answered once. */
  const [offered, setOffered] = useState<boolean | null>(null);
  const [pausedUntil, setPausedUntil] = useState(0);
  const [search, setSearch] = useState<{ wish: SeatWish; preference: MatchPreference } | null>(null);
  const [phase, setPhase] = useState<SearchPhase>('idle');
  const [waitMs, setWaitMs] = useState<number | null>(null);

  const limit = (seconds: number) => {
    setOffered(true);
    setPausedUntil(Date.now() + seconds * 1000);
  };

  const listOpen = active && offered !== false;
  useEffect(() => {
    if (!listOpen) return;
    const stop = new AbortController();
    void (async () => {
      await pause(pausedUntil - Date.now(), stop.signal);
      while (!stop.signal.aborted) {
        const answer = await fetchMatchListing(tierId, { signal: stop.signal });
        if (stop.signal.aborted) return;
        if (answer.status === 'limited') return limit(answer.seconds); // starts over after the pause
        if (answer.status === 'off') return setOffered(false);
        if (answer.status === 'open') {
          setOffered(true);
          setListing({ tierId, is: answer.listing });
        }
        await pause(LIST_EVERY_MS, stop.signal);
      }
    })();
    return () => stop.abort();
  }, [listOpen, tierId, pausedUntil]);

  const seat = useEffectEvent((wish: SeatWish, found: SeatFound) => onSeat(wish, found));
  const currentRating = useEffectEvent(() => rating);

  useEffect(() => {
    if (!search || !active) return;
    const stop = new AbortController();
    const end = (last: SearchPhase) => {
      setPhase(last);
      setSearch(null);
    };
    void (async () => {
      const { wish } = search;
      let { preference } = search;
      let unanswered = 0;
      while (!stop.signal.aborted) {
        const answer = await requestMatchSeat({ tierId: wish.tierId, rating: currentRating(), preference }, { signal: stop.signal });
        if (stop.signal.aborted) return;
        if (answer.status === 'reserved') {
          end('idle');
          return seat(wish, { roomCode: answer.roomCode, reservationId: answer.reservationId });
        }
        if (answer.status === 'off') {
          end('idle');
          return seat(wish, { roomCode: generateCompetitiveRoomCode(wish.tierId) });
        }
        if (answer.status === 'limited') {
          limit(answer.seconds);
          return end('idle');
        }
        if (answer.status === 'waiting') {
          unanswered = 0;
          preference = 'existing'; // keeps the place in the queue
          setWaitMs(answer.waitMs);
          setPhase('waiting');
        } else {
          unanswered += 1;
          if (unanswered >= TRIES) return end('failed');
          setPhase('retrying');
        }
        await pause(answer.status === 'waiting' ? ASK_AGAIN_MS : unanswered * 1000, stop.signal);
      }
    })();
    return () => stop.abort();
  }, [search, active]);

  return {
    /** False while this server has no matchmaker, and until it has answered for the first time. */
    offered: offered === true,
    listing: listing?.tierId === tierId ? listing.is : null,
    pausedUntil,
    phase,
    waitMs,
    searching: search !== null,
    find: (wish: SeatWish, preference: MatchPreference) => {
      setPhase('asking');
      setSearch({ wish, preference });
    },
    cancel: () => {
      setSearch(null);
      setPhase('idle');
      void cancelMatchSeat();
    },
  };
}
