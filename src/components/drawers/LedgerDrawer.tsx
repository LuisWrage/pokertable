import { useEffect, useState, type ReactNode } from 'react';
import type { ClientMessage, PublicSeatState, PublicTableState } from '../../../shared/types/protocol';
import type { RoomConnection } from '../../hooks/useRoomConnection';
import Drawer from '../common/Drawer';
import { isHandLive } from '../common/game';
import PlayedHands from '../replay/PlayedHands';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import LastHand from './LastHand';
import MySeat from './MySeat';
import OwnTime from './OwnTime';
import Settlement from './Settlement';

interface Props {
  open: boolean;
  onClose: () => void;
  state: PublicTableState;
  me: PublicSeatState | null;
  send: (msg: ClientMessage) => void;
  /** Gets up from the seat and watches. */
  onLeave: () => void;
  /** Leave the room and return to the start lobby. */
  onExitToLobby: () => void;
  /** Phone layout: a sheet from below, with a quiet note at its very end. */
  sheet?: boolean;
  /** The settings of a phone, where the tools of the corner live in here. */
  extras?: ReactNode;
  /** The settings of a wide screen; on a phone the note at the end. */
  note?: ReactNode;
  /** Ranked tables: no rebuy, no sitting out, and leaving opens the window that settles. */
  competitive?: { onLeaveTable: () => void };
  /** The own hands at this table, for whoever sits here. */
  hands?: Pick<RoomConnection, 'keptHands' | 'shareHand'>;
}

/** What somebody gives up who goes right now, or null when nothing is lost. */
function losesBy(state: PublicTableState, me: PublicSeatState | null): string | null {
  if (!me) return null;
  // In a tournament whoever gets up is out, also between two hands.
  if (!me.place && state.tournament && !state.tournament.over) return 'Wenn du jetzt gehst, bist du aus dem Turnier raus.';
  const inHand = isHandLive(state) && me.hasCards && (me.status === 'active' || me.status === 'allin');
  return inHand ? 'Die Hand läuft noch. Wenn du jetzt gehst, foldest du.' : null;
}

/** The menu at the table: the own place first, then the settings, then everybody's chips and the hands so far. */
export default function LedgerDrawer({ open, onClose, state, me, send, onLeave, onExitToLobby, sheet = false, extras, note, competitive, hands: own }: Props) {
  const loss = competitive ? null : losesBy(state, me);
  const [ask, setAsk] = useState<'stand-up' | 'exit' | null>(null);
  useEffect(() => {
    if (!open || !loss) setAsk(null);
  }, [open, loss]);

  const standUp = () => {
    onLeave();
    onClose();
  };
  const go = ask === 'stand-up' ? standUp : onExitToLobby;

  return (
    <>
      {/* Escape closes what lies on top: the question first, then the menu. */}
      <Drawer open={open} title="Menü" onClose={() => (ask ? setAsk(null) : onClose())} sheet={sheet} pinned={<OwnTime state={state} playerId={me?.playerId} />}>
        <MySeat
          state={state}
          me={me}
          send={send}
          onStandUp={competitive ? undefined : () => (loss ? setAsk('stand-up') : standUp())}
          onExit={competitive && me ? competitive.onLeaveTable : () => (loss ? setAsk('exit') : onExitToLobby())}
          exitQa={competitive ? 'competitive-exit-open' : 'exit-lobby'}
        />
        {extras ?? (sheet ? null : note)}
        <Settlement state={state} myPlayerId={me?.playerId} />
        <LastHand log={state.lastHandLog} competitive={!!competitive} />
        {own && <PlayedHands hands={own.keptHands} lastHandId={state.lastHandLog?.handId ?? null} send={send} share={own.shareHand} />}
        {sheet && note}
      </Drawer>
      <Dialog
        open={open && !!ask && !!loss}
        onClose={() => setAsk(null)}
        onTop
        className="kd-exit-confirm"
        title={ask === 'stand-up' ? 'Jetzt aufstehen?' : 'Tisch verlassen?'}
        actions={
          <>
            <Button kind="main" onClick={() => setAsk(null)}>
              Hier bleiben
            </Button>
            <Button kind="quiet" data-qa="exit-confirm" onClick={go}>
              {ask === 'stand-up' ? 'Aufstehen' : 'Tisch verlassen'}
            </Button>
          </>
        }
      >
        <p>{loss}</p>
      </Dialog>
    </>
  );
}
