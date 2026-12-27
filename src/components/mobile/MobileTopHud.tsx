import type { ReactNode } from 'react';
import type { ChallengeSteps } from '../../hooks/useRoomConnection';
import type { PublicTableState } from '../../../shared/types/protocol';
import Blinds from '../hud/Blinds';
import TurnBanner from '../hud/TurnBanner';
import { pauseNotice } from '../../utils/pauseNotice';
import IconButton from '../ui/IconButton';

interface Props {
  state: PublicTableState | null;
  mySeatIndex: number | null;
  lost: boolean;
  smallBlind: number;
  bigBlind: number;
  showBB: boolean;
  onToggleBB: () => void;
  copied: boolean;
  onInvite: (from: HTMLElement) => void;
  onRanking: () => void;
  onMenu: () => void;
  /** Beside the blinds: the orbit of a ranked table, the clock of a tournament. */
  status?: ReactNode;
  /** Ranked tables have no invite link. */
  hideInvite?: boolean;
  challengeSteps?: ChallengeSteps | null;
}

/** The line at the top of a phone, straight on the floor: blinds and invite, whose turn it is, ranking and menu. */
export default function MobileTopHud({
  state, mySeatIndex, lost, smallBlind, bigBlind, showBB, onToggleBB, copied, onInvite,
  onRanking, onMenu, status, hideInvite = false, challengeSteps = null,
}: Props) {
  const pause = state && pauseNotice(state);
  // A halt that needs attention takes a whole sentence: it stands in the dock (RoomShell).
  const speaks = pause ? !pause.alert : !!state && (state.street !== 'waiting' || !!state.dealChoice);
  return (
    <header className="m-hud" data-qa="mobile-hud">
      <div className="m-hud-left">
        <Blinds className="m-hud-blinds" smallBlind={smallBlind} bigBlind={bigBlind} showBB={showBB} onToggleBB={onToggleBB} />
        {status}
        {!hideInvite && (
          <IconButton
            className={copied ? 'is-done' : undefined}
            icon={copied ? 'check' : 'friend-add'}
            label={copied ? 'Link kopiert' : 'Freunde einladen'}
            data-qa="invite"
            data-opens-invite=""
            onClick={(e) => onInvite(e.currentTarget)}
          />
        )}
      </div>
      <div className="m-hud-mid">{state && speaks && <TurnBanner state={state} mySeatIndex={mySeatIndex} lost={lost} showBB={showBB} challengeSteps={challengeSteps} />}</div>
      <nav className="m-hud-right" aria-label="Tischsteuerung">
        <IconButton icon="ranking" label="Stand am Tisch" data-qa="ranking" onClick={onRanking} />
        <IconButton icon="menu" label="Menü öffnen" data-qa="menu" onClick={onMenu} />
      </nav>
    </header>
  );
}
