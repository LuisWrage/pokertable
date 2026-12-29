import { useState } from 'react';
import type { CompetitiveSeatState } from '../../../shared/types/protocol';
import { LineIcon } from './CompIcon';
import { fmtInt } from '../../../shared/utils/format';

function signedRp(n: number): string {
  return `${n > 0 ? '+' : n < 0 ? '−' : ''}${fmtInt(Math.abs(n))} RP`;
}

/** Borderless orbit commitment / escrow readout beside the blinds (desktop corner and phone HUD). */
export default function OrbitStatus({ comp, compact = false }: { comp: CompetitiveSeatState; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const missing = Math.max(0, comp.requiredActiveHands - comp.activeHandsPlayed);
  const soFar = `Diese Runde bringt bisher ${signedRp(comp.escrowRp)}.`;
  const info = comp.commitmentFulfilled
    ? `Du kannst ohne Strafe gehen. ${soFar}`
    : `${missing === 1 ? 'Dir fehlt noch 1 Pflicht-Hand' : `Dir fehlen noch ${missing} Pflicht-Hände`}. ${soFar}`;
  return (
    <button
      type="button"
      className={`kc-orbit${comp.commitmentFulfilled ? ' is-free' : ''}${compact ? ' is-compact' : ''}`}
      data-qa="orbit-status"
      title={info}
      aria-label={info}
      aria-expanded={open}
      onClick={() => setOpen((v) => !v)}
      onBlur={() => setOpen(false)}
    >
      <LineIcon name="orbit" size={14} />
      {comp.commitmentFulfilled ? (
        <>
          <span className="kc-orbit-word">Freier Ausstieg</span>
          <span className="kc-num kc-orbit-rp">{signedRp(comp.escrowRp)}</span>
        </>
      ) : (
        <span>
          <span className="kc-orbit-word">Pflicht-Hände </span>
          <span className="kc-num">{comp.activeHandsPlayed}/{comp.requiredActiveHands}</span>
        </span>
      )}
      {open && (
        <span className="kc-orbit-tip" role="tooltip">
          {info}
        </span>
      )}
    </button>
  );
}
