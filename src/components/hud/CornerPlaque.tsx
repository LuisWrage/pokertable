interface Props {
  roomCode: string;
  blindsLabel: string;
  showBB: boolean;
  /** True for a moment after the invite link has been copied. */
  copied: boolean;
  onCopy: () => void;
  onToggleBB: () => void;
}

/**
 * Borderless top-left corner info lying directly on the basalt floor.
 * Line 1: blinds + BB toggle. Line 2: room code as a quiet text button that copies the invite link.
 */
export default function CornerPlaque({ roomCode, blindsLabel, showBB, copied, onCopy, onToggleBB }: Props) {
  return (
    <div className="kyoto-hud-tl">
      <div className="kyoto-hud-line">
        <span className="kyoto-hud-blinds">{blindsLabel}</span>
        <button
          type="button"
          className={`kyoto-hud-toggle ${showBB ? 'is-active' : ''}`}
          aria-pressed={showBB}
          onClick={onToggleBB}
          title="Zwischen Chips und BB umschalten"
        >
          BB
        </button>
      </div>
      <button
        type="button"
        className={`kyoto-hud-room ${copied ? 'is-copied' : ''}`}
        onClick={onCopy}
        aria-label={copied ? 'Link kopiert' : `Einladungslink für ${roomCode} kopieren`}
      >
        {copied ? (
          <span aria-live="polite">Link kopiert</span>
        ) : (
          <>
            <span className="kyoto-hud-code">{roomCode}</span>
            <span className="kyoto-hud-copy-hint" aria-hidden="true">
              · Link kopieren
            </span>
          </>
        )}
      </button>
    </div>
  );
}
