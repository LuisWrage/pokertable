import type { ReactNode } from 'react';
import Icon from '../ui/Icon';
import Blinds from './Blinds';

interface Props {
  roomCode: string;
  smallBlind: number;
  bigBlind: number;
  showBB: boolean;
  /** True for a moment after the invite link has been copied. */
  copied: boolean;
  onInvite: (from: HTMLElement) => void;
  onToggleBB: () => void;
  /** Beside the blinds: the orbit of a ranked table, the clock of a tournament. */
  status?: ReactNode;
  /** Ranked tables are matched from the lobby, not by invite link. */
  hideInvite?: boolean;
}

/** Top left, straight on the floor: the blinds, below them the way to ask friends over. */
export default function CornerPlaque({ roomCode, smallBlind, bigBlind, showBB, copied, onInvite, onToggleBB, status, hideInvite = false }: Props) {
  return (
    <div className="kyoto-hud-tl">
      <div className="kyoto-hud-line">
        <Blinds className="kyoto-hud-blinds kyoto-hud-toggle" smallBlind={smallBlind} bigBlind={bigBlind} showBB={showBB} onToggleBB={onToggleBB} />
        {status}
      </div>
      {!hideInvite && (
        <button
          type="button"
          className={`kyoto-hud-invite ${copied ? 'is-copied' : ''}`}
          data-qa="invite"
          data-opens-invite=""
          onClick={(e) => onInvite(e.currentTarget)}
          aria-label={copied ? 'Link kopiert' : `Freunde einladen, Tisch ${roomCode}`}
        >
          <Icon name={copied ? 'check' : 'friend-add'} size={20} />
          {copied ? (
            <span className="kyoto-hud-invite-words">Link kopiert</span>
          ) : (
            <span className="kyoto-hud-invite-words">
              Freunde einladen <span className="kyoto-hud-code num">{roomCode}</span>
            </span>
          )}
        </button>
      )}
    </div>
  );
}
