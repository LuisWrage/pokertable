import type { ReactNode } from 'react';
import type { PublicTableState } from '../../types/protocol';
import TurnBanner from '../hud/TurnBanner';

interface Props {
  state: PublicTableState | null;
  mySeatIndex: number | null;
  blindsLabel: string;
  showBB: boolean;
  onToggleBB: () => void;
  copied: boolean;
  onInvite: () => void;
  canFullscreen: boolean;
  isFullscreen: boolean;
  onFullscreen: () => void;
  onRanking: () => void;
  onMenu: () => void;
  /** Competitive: orbit / escrow readout beside the blinds. */
  status?: ReactNode;
  /** Competitive tables have no invite link. */
  hideInvite?: boolean;
}

/**
 * One-line phone HUD (~40px + safe area), no plates, no boxes. Left: blinds (tap: chips / BB) and the invite icon.
 * Centre: whose turn it is. Right: at most three 36px icons (fullscreen, ranking, menu).
 */
export default function MobileTopHud({
  state, mySeatIndex, blindsLabel, showBB, onToggleBB, copied, onInvite,
  canFullscreen, isFullscreen, onFullscreen, onRanking, onMenu, status, hideInvite = false,
}: Props) {
  return (
    <header className="m-hud" data-qa="mobile-hud">
      <div className="m-hud-left">
        <button
          type="button"
          className={`m-hud-blinds tabular-nums ${showBB ? 'is-bb' : ''}`}
          aria-pressed={showBB}
          aria-label="Zwischen Chips und BB umschalten"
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
          aria-label={copied ? 'Link kopiert' : 'Einladungslink kopieren'}
          onClick={onInvite}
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
      <div className="m-hud-mid">{state && state.street !== 'waiting' && <TurnBanner state={state} mySeatIndex={mySeatIndex} />}</div>
      <nav className="m-hud-right" aria-label="Tischsteuerung">
        {canFullscreen && (
          <button
            type="button"
            className="m-icon"
            data-qa="fullscreen"
            aria-label={isFullscreen ? 'Vollbild verlassen' : 'Vollbild'}
            aria-pressed={isFullscreen}
            onClick={onFullscreen}
          >
            <span className={`kyoto-ui-icon ${isFullscreen ? 'kyoto-ui-icon--fullscreen-exit' : 'kyoto-ui-icon--fullscreen'}`} aria-hidden />
          </button>
        )}
        <button type="button" className="m-icon" data-qa="ranking" aria-label="Ranking öffnen" onClick={onRanking}>
          <span className="kyoto-ui-icon kyoto-ui-icon--ranking" aria-hidden />
        </button>
        <button type="button" className="m-icon" data-qa="menu" aria-label="Menü öffnen" onClick={onMenu}>
          <span className="kyoto-ui-icon kyoto-ui-icon--menu" aria-hidden />
        </button>
      </nav>
    </header>
  );
}
