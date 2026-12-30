import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { AnimatePresence } from 'framer-motion';
import { recapOf } from '../../evening/recap';
import type { RoomConnection } from '../../hooks/useRoomConnection';
import type { Navigate } from '../../hooks/useRoute';
import { goToParty } from '../../hooks/useSocialLink';
import { createTable } from '../lobby/createTable';
import { DEFAULT_SETUP } from '../lobby/tableSetup';
import { Plate } from '../social/SocialNotices';
import EveningRecap from './EveningRecap';

/** Whoever opens the next table a moment later joins the first one: the server says which that is. */
const ANSWER_MS = 3000;

interface EveningEnd {
  /** Something to look back at. */
  worth: boolean;
  /** Gets up and looks back. */
  lookBack: () => void;
  recap: ReactNode;
  /** For whoever still sits here when somebody opens the next table. */
  notice: ReactNode;
}

/** The end of a private round. `toLobby` leaves the page of the table. */
export function useEvening(conn: RoomConnection, navigate: Navigate, toLobby: () => void): EveningEnd {
  const { state, playerId, mySeatIndex, send, leaveSeat, disconnect } = conn;
  /** Who looks back: the seat, and with it the way to know the own row, is given up at that moment. */
  const [who, setWho] = useState<string | null>(null);
  const [waitsFor, setWaitsFor] = useState<string | null>(null);
  const [stayed, setStayed] = useState<string | null>(null);
  const others = state?.seats.filter((s) => s && s.playerId !== who && s.isConnected).length ?? 0;
  const over = state?.tournament ? state.tournament.over : others < 2;
  const recap = state && recapOf(state, over);
  const next = state?.evening?.next;
  const played = !!playerId && !!state?.ledger.some((l) => l.playerId === playerId);

  const goTo = (code: string) => {
    disconnect();
    goToParty(code, navigate);
  };
  const onNext = async () => {
    if (next) return goTo(next.code);
    const { config } = state!;
    const code = await createTable({
      ...DEFAULT_SETUP,
      stake: { id: 'same', smallBlind: config.smallBlind, bigBlind: config.bigBlind },
      stackBB: config.startingStack / config.bigBlind,
      seats: config.maxSeats,
      timer: config.turnTimerSec,
      fast: !!config.fastPace,
      runTwice: !!config.runTwice || !!config.tournament,
      tournament: config.tournament?.levelMin ?? null,
      tableSkin: config.tableSkinId,
    });
    send({ type: 'evening:next', code });
    setWaitsFor(code);
  };
  const go = useEffectEvent(goTo);
  const answer = next?.code;
  useEffect(() => {
    if (!waitsFor) return;
    if (answer) return go(answer);
    const late = window.setTimeout(() => go(waitsFor), ANSWER_MS);
    return () => window.clearTimeout(late);
  }, [waitsFor, answer]);

  return {
    worth: !!recap && played,
    lookBack: () => {
      setWho(playerId);
      if (mySeatIndex !== null) leaveSeat();
    },
    recap: who && recap && <EveningRecap recap={recap} me={who} next={next} over={over} tournament={!!state.tournament} onNext={onNext} onLobby={toLobby} />,
    notice: (
      <AnimatePresence>
        {!who && next && played && stayed !== next.code && (
          <Plate key={next.code} text={`${next.name} hat die nächste Runde eröffnet`} qa="evening-notice" onGone={() => setStayed(next.code)}>
            <button type="button" className="friend-btn" data-qa="evening-follow" onClick={() => goTo(next.code)}>
              Mitkommen
            </button>
            <button type="button" className="friend-btn is-quiet" onClick={() => setStayed(next.code)}>
              Hier bleiben
            </button>
          </Plate>
        )}
      </AnimatePresence>
    ),
  };
}
