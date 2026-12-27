import { useEffect, useRef } from 'react';
import type { PublicSeatState } from '../../../shared/types/protocol';
import { useNow } from '../../hooks/useNow';
import Button from '../ui/Button';
import Window from '../ui/Window';

interface Props {
  seat: PublicSeatState;
  myPlayerId: string | null;
  onVote: () => void;
  onClose: () => void;
}

/** The vote about the chair of somebody who is away: with a majority it is given to the next player. */
export default function AfkKickPopover({ seat, myPlayerId, onVote, onClose }: Props) {
  const ref = useRef<HTMLElement>(null);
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
  const voted = !!myPlayerId && comp.kickVotes.includes(myPlayerId);
  const left = grace !== null ? Math.max(0, Math.ceil((grace - now) / 1000)) : null;
  const decided = comp.pendingAfkKick || left !== null;
  return (
    <Window
      ref={ref}
      className="table-window"
      role="dialog"
      data-qa="afk-popover"
      title={`${seat.name} ist nicht da`}
      onClose={onClose}
      actions={
        <Button data-qa="afk-kick" disabled={decided || voted} onClick={onVote}>
          {voted ? 'Du hast abgestimmt' : 'Platz freigeben'}
        </Button>
      }
    >
      <p>
        {decided ? (
          left !== null ? (
            <>
              Meldet sich {seat.name} nicht, wird der Platz in <b className="num">{left}</b> Sekunden frei.
            </>
          ) : (
            'Der Platz wird nach dieser Hand frei.'
          )
        ) : (
          <>
            <b className="num">
              {comp.kickVotes.length} von {comp.kickVotesNeeded}
            </b>{' '}
            nötigen Stimmen sind da.
          </>
        )}
      </p>
    </Window>
  );
}
