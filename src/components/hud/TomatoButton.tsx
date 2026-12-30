import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { TomatoCharge } from '../../hooks/useRoomConnection';
import type { ThrowId } from '../../../shared/cosmetics/loadout';
import { DUR, EASE_GLIDE } from '../../config/motion';

/** Short words: on the phone the button stands right beside the sticker smiley. */
const NOUN: Record<ThrowId, string> = { tomato: 'Tomate', poop: 'Haufen', snowball: 'Schnee' };

interface Props {
  charge: TomatoCharge;
  /** What the hero throws. */
  motif: ThrowId;
  targeting: boolean;
  onToggle: () => void;
  /** Local deadline passed: drop the charge on this client (the server rejects late throws anyway). */
  onExpire: () => void;
}

/**
 * "Tomate werfen" (or whatever the hero wears as throw): appears only for the hero who earned a throw (bad beat / painful fold). Matte vermilion,
 * DM Sans, a 2px bottom bar runs down the remaining window. Click = choose a target, click again / Esc = cancel.
 */
export default function TomatoButton({ charge, motif, targeting, onToggle, onExpire }: Props) {
  const reduce = useReducedMotion();
  const [remaining] = useState(() => Math.max(0, charge.deadline - Date.now()));
  const startFrac = charge.windowMs > 0 ? Math.min(1, remaining / charge.windowMs) : 0;

  useEffect(() => {
    const id = window.setTimeout(onExpire, Math.max(0, charge.deadline - Date.now()));
    return () => window.clearTimeout(id);
  }, [charge.deadline, onExpire]);

  return (
    <motion.button
      type="button"
      className={`kyoto-tomato-btn ${targeting ? 'is-targeting' : ''}`}
      data-qa="tomato-button"
      aria-pressed={targeting}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      initial={reduce ? { opacity: 0 } : { opacity: 0, x: -10 }}
      animate={{ opacity: 1, x: 0 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, x: -8 }}
      transition={{ duration: DUR.enter, ease: EASE_GLIDE }}
    >
      <span className="kyoto-tomato-btn-icon" data-motif={motif} aria-hidden />
      <span className="kyoto-tomato-btn-label">
        {targeting ? (
          <>
            Spieler wählen<span className="kyoto-tomato-btn-hint"> · Esc zum Abbrechen</span>
          </>
        ) : (
          `${NOUN[motif]} werfen`
        )}
      </span>
      <span className="kyoto-tomato-btn-timer" aria-hidden>
        <span
          className="kyoto-tomato-btn-timer-fill"
          style={{ transform: `scaleX(${startFrac})`, animationDuration: `${remaining}ms`, ['--tomato-from' as string]: String(startFrac) }}
        />
      </span>
    </motion.button>
  );
}
