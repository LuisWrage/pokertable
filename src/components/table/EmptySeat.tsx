import { STOOL_SRC } from '../../../shared/config/assets';

interface EmptySeatProps {
  seatIndex: number;
  /** Nobody sits here and the viewer has no seat yet: take it. */
  canSit: boolean;
  onSit: (seatIndex: number) => void;
  /** Seated viewers fill a free stool with a friend; absent on tables without invitations. */
  onInvite?: (from: HTMLElement) => void;
}

/** Free stool on every table layout: "Platz" to sit down, a plus to invite a friend. */
export function EmptySeat({ seatIndex, canSit, onSit, onInvite }: EmptySeatProps) {
  const canInvite = !canSit && !!onInvite;
  return (
    <button
      type="button"
      className={`kyoto-empty ${canSit ? 'can-sit' : 'is-quiet'}`}
      data-qa={canSit ? 'empty-seat' : canInvite ? 'empty-seat-invite' : undefined}
      data-opens-invite={canInvite ? '' : undefined}
      disabled={!canSit && !canInvite}
      onClick={(e) => (canSit ? onSit(seatIndex) : onInvite?.(e.currentTarget))}
      aria-label={canSit ? `Platz ${seatIndex + 1} einnehmen` : canInvite ? 'Freund einladen' : `Platz ${seatIndex + 1} ist frei`}
      title={canInvite ? 'Freund einladen' : undefined}
    >
      <img className="kyoto-empty-stool" src={STOOL_SRC} alt="" draggable={false} />
      {canSit && <span className="kyoto-empty-word">Platz</span>}
      {canInvite && (
        <svg className="kyoto-empty-plus" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
          <path d="M12 6v12M6 12h12" />
        </svg>
      )}
    </button>
  );
}
