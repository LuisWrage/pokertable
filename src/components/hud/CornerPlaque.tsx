import Emblem from '../common/Emblem';
import HudIcon from './HudIcon';

interface Props {
  roomCode: string;
  blindsLabel: string;
  showBB: boolean;
  /** True for a moment after the invite link has been copied. */
  copied: boolean;
  onCopy: () => void;
  onToggleBB: () => void;
  onHome: () => void;
}

/** Floating top-left plate: kamon, room code (1-click invite copy), blinds, BB toggle. */
export default function CornerPlaque({ roomCode, blindsLabel, showBB, copied, onCopy, onToggleBB, onHome }: Props) {
  const shortCode = roomCode.replace(/^CLUB-/, '');
  return (
    <div className="kyoto-hud-tl">
      <button type="button" className="kyoto-hud-kamon" onClick={onHome} aria-label="Zur Lobby" title="Zur Lobby">
        <Emblem size={22} />
      </button>
      <button
        type="button"
        className={`kyoto-hud-room ${copied ? 'is-copied' : ''}`}
        onClick={onCopy}
        aria-label={`Einladungslink für ${roomCode} kopieren`}
        title="Einladungslink kopieren"
      >
        <span>KYOTO · {shortCode}</span>
        <HudIcon name={copied ? 'check' : 'copy'} size={13} />
      </button>
      <span className="kyoto-hud-blinds">{blindsLabel}</span>
      <button
        type="button"
        className={`kyoto-preset-btn ${showBB ? 'is-active' : ''}`}
        aria-pressed={showBB}
        onClick={onToggleBB}
        title="Zwischen Chips und BB umschalten"
      >
        BB
      </button>
    </div>
  );
}
