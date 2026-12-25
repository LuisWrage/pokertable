import { useEffect, useState } from 'react';
import { readJoinIntent } from '../../competitive/clientSession';
import { strikesInWindow } from '../../../shared/competitive/competitiveEngine';
import { exitTerms } from '../../competitive/exitTerms';
import type { CompetitiveTier } from '../../../shared/competitive/tiers';
import { useCompetitiveProfile } from '../../hooks/useCompetitiveProfile';
import type { RoomConnection } from '../../hooks/useRoomConnection';
import type { PublicSeatState, PublicTableState } from '../../../shared/types/protocol';
import AfkKickPopover from './AfkKickPopover';
import CompetitiveExitModal from './CompetitiveExitModal';
import PresenceOverlay from './PresenceOverlay';

export interface AfkTarget {
  seatIndex: number;
  rect: DOMRect;
}

interface Props {
  roomCode: string;
  tier: CompetitiveTier;
  state: PublicTableState;
  me: PublicSeatState | null;
  conn: RoomConnection;
  exitOpen: boolean;
  onExitClose: () => void;
  afkTarget: AfkTarget | null;
  onAfkClose: () => void;
}

/** What a Competitive table lays over the room: leaving, the vote against an absent player, "Bist du noch da?". */
export default function CompetitiveLayer({ roomCode, tier, state, me, conn, exitOpen, onExitClose, afkTarget, onAfkClose }: Props) {
  const profile = useCompetitiveProfile();
  const [leaving, setLeaving] = useState(false);
  const { state: liveState, mySeatIndex, send } = conn;
  const myComp = me?.competitive ?? null;
  // The live server state, not the staged one: the dialog says what leaving means now.
  const terms = exitOpen && liveState && mySeatIndex !== null ? exitTerms(liveState, mySeatIndex, tier) : null;

  const seat = afkTarget ? state.seats[afkTarget.seatIndex] ?? null : null;
  const afkSeat = seat?.competitive?.isAfk ? seat : null;
  useEffect(() => {
    if (afkTarget && !afkSeat) onAfkClose();
  }, [afkTarget, afkSeat, onAfkClose]);

  return (
    <>
      {myComp && terms && (
        <CompetitiveExitModal
          tier={tier}
          comp={myComp}
          terms={terms}
          strikesInLast24h={strikesInWindow(profile.earlyLeaveTimestamps, Date.now()).length}
          leaving={leaving}
          onStay={onExitClose}
          onLeave={() => {
            setLeaving(true);
            conn.leaveSeat();
          }}
        />
      )}
      {afkTarget && afkSeat && me && (
        <AfkKickPopover
          seat={afkSeat}
          rect={afkTarget.rect}
          myPlayerId={conn.playerId}
          onVote={() => send({ type: 'table:voteKickAfk', targetSeatIndex: afkSeat.seatIndex })}
          onClose={onAfkClose}
        />
      )}
      {myComp?.isAfk && <PresenceOverlay comp={myComp} onConfirm={() => send({ type: 'table:confirmPresence' })} />}
      {!me && !readJoinIntent(roomCode) && (
        <p className="hud-spectator kc-spectator">Competitive-Tische startest du in der Lobby unter Competitive.</p>
      )}
    </>
  );
}
