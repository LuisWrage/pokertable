import type { ReactNode } from 'react';
import type { ChallengeSteps } from '../../hooks/useRoomConnection';
import type { PublicTableState } from '../../../shared/types/protocol';
import TurnBanner from '../hud/TurnBanner';

interface Props {
  state: PublicTableState | null;
  mySeatIndex: number | null;
  lost: boolean;
  blindsLabel: string;
  showBB: boolean;
  onToggleBB: () => void;
  copied: boolean;
  onInvite: (from: HTMLElement) => void;
  onRanking: () => void;
  onMenu: () => void;
  /** Competitive: orbit / escrow readout beside the blinds. */
  status?: ReactNode;
  /** Competitive tables have no invite link. */
  hideInvite?: boolean;
  challengeSteps?: ChallengeSteps | null;
}

/**
 * One-line phone HUD (44px + safe area), no plates, no boxes. Left: blinds (tap: chips / BB) and the invite icon.
 * Centre: the status zone (whose turn it is, short table notes). Right: ranking and menu. Every control is a
 * 44px touch target; fullscreen lives in the menu.
 */
export default function MobileTopHud({
  state, mySeatIndex, lost, blindsLabel, showBB, onToggleBB, copied, onInvite,
  onRanking, onMenu, status, hideInvite = false, challengeSteps = null,
}: Props) {
  return (
    <header className="m-hud" data-qa="mobile-hud">
      <div className="m-hud-left">
        <button
          type="button"
          className={`m-hud-blinds tabular-nums ${showBB ? 'is-bb' : ''} ${blindsLabel.length > 11 ? 'is-long' : ''}`}
          aria-pressed={showBB}
          aria-label="Zwischen Chips und BB umschalten"
          data-qa="bb-toggle"
          onClick={onToggleBB}
        >
          {blindsLabel}
          {showBB && <span className="m-hud-unit">BB</span>}
        </button>
        {status}
        {!hideInvite && (
        <button
          type="button"
          className={`m-icon ${copied ? 'is-done' : ''}`}
          data-qa="invite"
          data-opens-invite=""
          aria-label={copied ? 'Link kopiert' : 'Freunde einladen'}
          onClick={(e) => onInvite(e.currentTarget)}
        >
          <span className={`kyoto-ui-icon ${copied ? 'kyoto-ui-icon--check' : 'kyoto-ui-icon--user-plus'}`} aria-hidden />
        </button>
        )}
        {copied && !hideInvite && (
          <span className="m-hud-copied" role="status">
            Kopiert
          </span>
        )}
      </div>
      {/* Waiting / spectating between hands: the centre stays empty instead of "Warte auf Spieler". */}
      <div className="m-hud-mid">{state && (lost || state.street !== 'waiting' || state.dealChoice) && <TurnBanner state={state} mySeatIndex={mySeatIndex} lost={lost} showPause challengeSteps={challengeSteps} />}</div>
      <nav className="m-hud-right" aria-label="Tischsteuerung">
        <button type="button" className="m-icon" data-qa="ranking" aria-label="Rangliste öffnen" onClick={onRanking}>
          <span className="kyoto-ui-icon kyoto-ui-icon--ranking" aria-hidden />
        </button>
        <button type="button" className="m-icon" data-qa="menu" aria-label="Menü öffnen" onClick={onMenu}>
          <span className="kyoto-ui-icon kyoto-ui-icon--menu" aria-hidden />
        </button>
      </nav>
    </header>
  );
}
