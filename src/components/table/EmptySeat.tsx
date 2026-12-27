import Icon from '../ui/Icon';

interface EmptySeatProps {
  seatIndex: number;
  /** Nobody sits here and the viewer has no seat yet: take it. */
  canSit: boolean;
  onSit: (seatIndex: number) => void;
  /** Seated viewers fill a free stool with a friend; absent on tables without invitations. */
  onInvite?: (from: HTMLElement) => void;
}

/** Free stool on every table layout (`.seat-empty`): with a plus and "Platz nehmen" for whoever can sit down there, bare for
 *  everybody else. A seated player asks a friend over with it. */
export function EmptySeat({ seatIndex, canSit, onSit, onInvite }: EmptySeatProps) {
  const canInvite = !canSit && !!onInvite;
  return (
    <button
      type="button"
      className={`kyoto-empty seat-empty${canSit ? ' can-sit' : canInvite ? ' can-invite' : ''}`}
      data-qa={canSit ? 'empty-seat' : canInvite ? 'empty-seat-invite' : undefined}
      data-opens-invite={canInvite ? '' : undefined}
      disabled={!canSit && !canInvite}
      onClick={(e) => (canSit ? onSit(seatIndex) : onInvite?.(e.currentTarget))}
      aria-label={canSit ? `Platz ${seatIndex + 1} nehmen` : canInvite ? 'Freund einladen' : `Platz ${seatIndex + 1} ist frei`}
      title={canInvite ? 'Freund einladen' : undefined}
    >
      {canSit && <Icon name="plus" size={24} />}
      {canInvite && <Icon name="friend-add" size={24} />}
      {canSit && <span className="kyoto-empty-word">Platz nehmen</span>}
    </button>
  );
}
