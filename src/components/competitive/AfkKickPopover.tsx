import { useEffect, useRef } from 'react';
import { motion, useIsPresent } from 'framer-motion';
import type { PublicSeatState } from '../../../shared/types/protocol';
import { WINDOW } from '../../config/motion';
import { useDialog } from '../../hooks/useDialog';
import { useNow } from '../../hooks/useNow';
import { LineIcon } from './CompIcon';

interface Props {
  seat: PublicSeatState;
  rect: DOMRect;
  myPlayerId: string | null;
  onVote: () => void;
  onClose: () => void;
}

/** From the middle of the window to its edge, with the 8px it keeps from the screen (.kc-popover is 200px wide). */
const HALF = 108;

/** Small glass window at an AFK seat: majority vote to free the seat. */
export default function AfkKickPopover({ seat, rect, myPlayerId, onVote, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const comp = seat.competitive;
  const grace = comp?.afkGraceDeadlineAt ?? null;
  const now = useNow(grace !== null);
  const present = useIsPresent();
  useDialog(ref, present && !!comp, onClose);
  // After useDialog, which has to remember the seat the focus came from: `autoFocus` would be there before it.
  const vote = useRef<HTMLButtonElement>(null);
  useEffect(() => vote.current?.focus({ preventScroll: true }), []);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (ref.current && e.target instanceof Node && !ref.current.contains(e.target)) onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [onClose]);

  if (!comp) return null;
  const votes = comp.kickVotes.length;
  const needed = comp.kickVotesNeeded;
  const voted = !!myPlayerId && comp.kickVotes.includes(myPlayerId);
  const left = grace !== null ? Math.max(0, Math.ceil((grace - now) / 1000)) : null;
  const x = Math.min(window.innerWidth - HALF, Math.max(HALF, rect.left + rect.width / 2));
  const y = Math.min(window.innerHeight - 136, rect.bottom + 8);

  return (
    <motion.div
      ref={ref}
      className="kc-popover"
      tabIndex={-1}
      role="dialog"
      aria-label={`${seat.name} ist abwesend`}
      data-qa="afk-popover"
      {...WINDOW}
      style={{ left: x, top: y, pointerEvents: present ? undefined : 'none' }}
    >
      <p className="kc-popover-title">
        <LineIcon name="afk" size={12} />
        <span>{seat.name} ist abwesend</span>
      </p>
      {comp.pendingAfkKick || left !== null ? (
        <button type="button" className="kc-popover-btn" disabled>
          {left === null ? 'Platz wird gleich frei' : <>Platz frei in <span className="kc-num tabular-nums">{left}</span> s</>}
        </button>
      ) : (
        <button ref={vote} type="button" className="kc-popover-btn" data-qa="afk-kick" disabled={voted} onClick={onVote}>
          Platz freigeben{' '}
          <span className="kc-num">
            ({votes}/{needed})
          </span>
        </button>
      )}
      <p className="kc-popover-hint">{voted ? 'Du hast abgestimmt. Die Mehrheit entscheidet.' : 'Die Mehrheit am Tisch entscheidet.'}</p>
    </motion.div>
  );
}
