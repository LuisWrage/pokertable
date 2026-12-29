import { useEffect, useRef } from 'react';
import type { PublicSeatState } from '../../../shared/types/protocol';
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
  const x = Math.min(window.innerWidth - 95, Math.max(95, rect.left + rect.width / 2));
  const y = Math.min(window.innerHeight - 110, rect.bottom + 8);

  return (
    <div ref={ref} className="kc-popover" style={{ left: x, top: y }} role="dialog" aria-label={`${seat.name} ist abwesend`} data-qa="afk-popover">
      <p className="kc-popover-title">
        <LineIcon name="afk" size={12} />
        <span>{seat.name} ist abwesend</span>
      </p>
      {comp.pendingAfkKick || left !== null ? (
        <button type="button" className="kc-popover-btn" disabled>
          {left === null ? 'Platz wird gleich frei' : <>Platz frei in <span className="kc-num">{left}</span> s</>}
        </button>
      ) : (
        <button type="button" className="kc-popover-btn" data-qa="afk-kick" disabled={voted} onClick={onVote}>
          Platz freigeben{' '}
          <span className="kc-num">
            ({votes}/{needed})
          </span>
        </button>
      )}
      <p className="kc-popover-hint">{voted ? 'Du hast abgestimmt. Die Mehrheit entscheidet.' : 'Die Mehrheit am Tisch entscheidet.'}</p>
    </div>
  );
}
