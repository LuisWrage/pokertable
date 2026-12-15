import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { PublicTableState } from '../../types/protocol';

interface Props {
  state: PublicTableState;
  mySeatIndex: number | null;
}

interface Banner {
  key: string;
  text: string;
  tone: 'quiet' | 'hero' | 'phase';
}

function bannerFor(state: PublicTableState, mySeatIndex: number | null): Banner | null {
  const seated = state.seats.filter((s) => s !== null).length;
  if (state.street === 'showdown') return { key: `sd-${state.handId}`, text: 'Showdown', tone: 'phase' };
  if (state.street === 'waiting') return seated < 2 ? { key: 'wait', text: 'Warte auf Spieler', tone: 'phase' } : null;
  const active = state.activeSeatIndex;
  if (active === null || state.isPaused) return null;
  const seat = state.seats[active];
  if (!seat) return null;
  if (active === mySeatIndex) return { key: `hero-${state.handId}-${state.actionSeq}`, text: 'Du bist am Zug', tone: 'hero' };
  return { key: `opp-${seat.playerId}`, text: `${seat.name} ist am Zug`, tone: 'quiet' };
}

/**
 * Slim "who is on the clock" plate, top centre, on one line with the corner HUD (no full-width bar, 2px corners,
 * hairline, no blur). Quiet for other players, a clear vermilion-dot plate when it is the hero's turn,
 * a terse phase status between hands.
 */
export default function TurnBanner({ state, mySeatIndex }: Props) {
  const reduce = useReducedMotion();
  const b = bannerFor(state, mySeatIndex);
  return (
    <div className="kyoto-turn-banner-slot" aria-live="polite">
      <AnimatePresence mode="wait" initial={false}>
        {b && (
          <motion.div
            key={b.tone === 'hero' ? 'hero' : b.key}
            className={`kyoto-turn-banner is-${b.tone}`}
            data-qa="turn-banner"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: b.tone === 'hero' ? 1.06 : 1 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.14 } }}
            transition={{ duration: reduce ? 0.12 : 0.26, ease: [0.16, 1, 0.3, 1] }}
          >
            <span className="kyoto-turn-banner-dot" aria-hidden />
            <span className="kyoto-turn-banner-text">{b.text}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
