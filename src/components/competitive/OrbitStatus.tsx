import { useState } from 'react';
import type { CompetitiveSeatState } from '../../../shared/types/protocol';
import { fmtInt } from '../../../shared/utils/format';
import Icon from '../ui/Icon';

function signedRp(n: number): string {
  return `${n > 0 ? '+' : n < 0 ? '−' : '±'}${fmtInt(Math.abs(n))} RP`;
}

/** Beside the blinds of a ranked table: how many hands are still owed, or that leaving costs nothing. A press spells it out. */
export default function OrbitStatus({ comp, compact = false }: { comp: CompetitiveSeatState; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const missing = Math.max(0, comp.requiredActiveHands - comp.activeHandsPlayed);
  const free = comp.commitmentFulfilled;
  const info = free
    ? `Deine ${comp.requiredActiveHands} Hände sind gespielt. Du kannst gehen, ohne RP zu verlieren. Bisher ${signedRp(comp.escrowRp)}.`
    : `Noch ${missing} ${missing === 1 ? 'Hand' : 'Hände'}, dann kannst du gehen, ohne RP zu verlieren. Bisher ${signedRp(comp.escrowRp)}.`;
  return (
    <button
      type="button"
      className={`kc-orbit ui-tool${free ? ' is-free' : ''}`}
      data-qa="orbit-status"
      aria-label={info}
      aria-expanded={open}
      onClick={() => setOpen((v) => !v)}
      onBlur={() => setOpen(false)}
    >
      <Icon name={free ? 'check' : 'orbit'} size={16} />
      {free ? (
        <span>
          {!compact && 'Bisher '}
          <b className="num">{signedRp(comp.escrowRp)}</b>
        </span>
      ) : (
        <span>
          {!compact && 'Hände '}
          <b className="num">
            {comp.activeHandsPlayed}/{comp.requiredActiveHands}
          </b>
        </span>
      )}
      <span className="ui-hint is-below" aria-hidden="true">
        {info}
      </span>
    </button>
  );
}
