import { AnimatePresence, motion, useReducedMotion, type MotionStyle } from 'framer-motion';
import type { CardCode, PublicSeatState } from '../../types/protocol';
import PtCard, { type CardLook } from './PtCard';
import type { Pt } from './layout';

interface Props {
  seat: PublicSeatState;
  isHero: boolean;
  handId: string;
  /** Which of the two cards are face-up for this viewer. */
  mask: boolean[];
  /** Whether the pair is on the table at all. */
  visible: boolean;
  folded: boolean;
  /** Offset (cqw) from the cards anchor to the board centre: deal origin. */
  dealFrom: Pt;
  /** Deal stagger index (slot order). */
  order: number;
  lookOf: (code: CardCode) => CardLook;
}

const SPRING = { type: 'spring', stiffness: 300, damping: 28 } as const;

/** Fanned hole-card pair centred on its anchor. Opponents slide toward the board when they fold. */
export default function HoleCards({ seat, isHero, handId, mask, visible, folded, dealFrom, order, lookOf }: Props) {
  const reduce = useReducedMotion();
  const tilt = isHero ? 5 : 6;
  const len = Math.hypot(dealFrom.x, dealFrom.y) || 1;
  const exit = { opacity: 0, x: `${(dealFrom.x / len) * 1}cqw`, y: `${(dealFrom.y / len) * 1}cqw` };
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key={`${handId}-${seat.playerId}`}
          className={`pt-cards ${isHero ? 'pt-cards--hero' : 'pt-cards--opp'} ${folded ? 'is-folded' : ''}`}
          data-qa="hole-cards"
          exit={{ ...exit, transition: { duration: 0.25 } }}
        >
          {[0, 1].map((i) => {
            const code: CardCode | null = seat.holeCards?.[i] ?? null;
            const faceUp = code !== null && mask[i] === true;
            const sign = i === 0 ? -1 : 1;
            const delay = order * 0.06 + i * 0.1;
            const style = { '--i': sign * 0.5, originX: 0.5, originY: 1 } as unknown as MotionStyle;
            return (
              <motion.div
                key={i}
                className="pt-hc"
                style={style}
                initial={{ opacity: 0, x: `${dealFrom.x}cqw`, y: `${dealFrom.y}cqw`, scale: 0.7, rotate: sign * tilt - 16 }}
                animate={{ opacity: 1, x: '0cqw', y: '0cqw', scale: 1, rotate: sign * tilt }}
                transition={reduce ? { duration: 0.12 } : { ...SPRING, delay }}
              >
                <PtCard code={faceUp ? code : null} look={faceUp && code ? lookOf(code) : 'normal'} flipDelay={delay + 0.05} />
              </motion.div>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
