import type { ReactNode } from 'react';

interface Props {
  roomCode: string;
  blindsLabel: string;
  showBB: boolean;
  /** True for a moment after the invite link has been copied. */
  copied: boolean;
  onInvite: (from: HTMLElement) => void;
  onToggleBB: () => void;
  /** Competitive: quiet orbit / escrow readout right beside the blinds. */
  status?: ReactNode;
  /** Competitive tables are matched from the lobby, not by invite link. */
  hideInvite?: boolean;
}

/**
 * The capsule in the top left corner, one line: blinds, the BB key, "Freunde einladen · CODE" for friends and the
 * invite link. Below 1200px of width the invitation is its sign alone (hud.css).
 */
export default function CornerPlaque({ roomCode, blindsLabel, showBB, copied, onInvite, onToggleBB, status, hideInvite = false }: Props) {
  return (
    <div className="kyoto-hud-tl">
      <div className="kyoto-hud-line">
        <span className="kyoto-hud-blinds">{blindsLabel}</span>
        <button
          type="button"
          className={`kyoto-hud-toggle ${showBB ? 'is-active' : ''}`}
          aria-pressed={showBB}
          data-qa="bb-toggle"
          onClick={onToggleBB}
          title="Zwischen Chips und BB umschalten"
        >
          BB
        </button>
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
        title="Freunde einladen"
      >
        <span className="kyoto-hud-invite-face is-idle" aria-hidden={copied}>
          <span className="kyoto-ui-icon kyoto-ui-icon--user-plus" aria-hidden="true" />
          <span>Freunde einladen</span>
          <span className="kyoto-hud-invite-dot" aria-hidden="true">·</span>
          <span className="kyoto-hud-code tabular-nums">{roomCode}</span>
        </span>
        <span className="kyoto-hud-invite-face is-done" aria-hidden={!copied} aria-live="polite">
          <span className="kyoto-ui-icon kyoto-ui-icon--check" aria-hidden="true" />
          {copied ? <span className="kyoto-hud-invite-done">Link kopiert</span> : null}
        </span>
      </button>
      )}
    </div>
  );
}
