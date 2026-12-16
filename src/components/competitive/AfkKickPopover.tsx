import { useEffect, useRef } from 'react';
import type { PublicSeatState } from '../../types/protocol';
import { useNow } from '../../hooks/useNow';
import { LineIcon } from './CompIcon';

interface Props {
  seat: PublicSeatState;
  rect: DOMRect;
  myPlayerId: string | null;
  onVote: () => void;
  onClose: () => void;
}

/** Small basalt popover at an AFK seat: majority vote to free the seat. */
export default function AfkKickPopover({ seat, rect, myPlayerId, onVote, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const comp = seat.competitive;
  const grace = comp?.afkGraceDeadlineAt ?? null;
  const now = useNow(grace !== null);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && e.target instanceof Node && !ref.current.contains(e.target)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  if (!comp) return null;
  const votes = comp.kickVotes.length;
  const needed = comp.kickVotesNeeded;
  const voted = !!myPlayerId && comp.kickVotes.includes(myPlayerId);
  const left = grace !== null ? Math.max(0, Math.ceil((grace - now) / 1000)) : null;
  const x = Math.min(window.innerWidth - 120, Math.max(120, rect.left + rect.width / 2));
  const y = Math.min(window.innerHeight - 140, rect.bottom + 8);

  return (
    <div ref={ref} className="kc-popover" style={{ left: x, top: y }} role="dialog" aria-label={`${seat.name} ist AFK`} data-qa="afk-popover">
      <p className="kc-popover-title">
        <LineIcon name="afk" size={12} />
        {seat.name} ist AFK
      </p>
      {comp.pendingAfkKick || left !== null ? (
        <button type="button" className="kc-popover-btn" disabled>
          Platz freigeben{left !== null ? <span className="kc-num"> · {left}s</span> : null}
        </button>
      ) : (
        <button type="button" className="kc-popover-btn" data-qa="afk-kick" disabled={voted} onClick={onVote}>
          AFK-Kick{' '}
          <span className="kc-num">
            ({votes}/{needed})
          </span>
        </button>
      )}
      <p className="kc-popover-hint">{voted ? 'Deine Stimme zählt. Die Mehrheit entscheidet.' : 'Mehrheit der aktiven Spieler gibt den Platz frei.'}</p>
    </div>
  );
}
