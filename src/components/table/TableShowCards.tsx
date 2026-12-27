import type { CSSProperties } from 'react';
import { AnimatePresence, motion, type Easing } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { CardCode } from '../../../shared/types/protocol';
import { CARD_THROW_EASE, CLEAR_S, SHOW_THROW_S, SHOW_THROW_STAGGER_S } from '../../config/cardMotion';
import { dealPlayed, shownCardKey, useDealLedger } from '../../utils/dealLedger';
import { DUR, EASE } from '../ui/motion';
import PtCard, { type CardLook } from './PtCard';
import type { Pt } from './layout';

interface Props {
  handId: string;
  seatIndex: number;
  /** Hole cards of the seat (`''` / null where the card is not visible to this viewer). */
  cards: Array<CardCode | '' | null>;
  /** Which hole cards are tabled right now (thrown onto the felt). */
  tabled: boolean[];
  /** Offset (cqw) from the landing anchor to the seat's hole-card anchor: the throw origin. */
  from: Pt;
  /** Fan (cqw) of the seat's hole cards at the seat (HOLE_GEOMETRY). */
  holeFan: number;
  /** Width (cqw) of the seat's hole cards: sets the start size. */
  holeWidth: number;
  /** Fan and card width (cqw) of the landed pair. */
  fan: number;
  width: number;
  /** The viewer's own cards: they start face up (the hero has seen them), no turn. */
  isHero: boolean;
  lookOf: (code: CardCode) => CardLook;
}

/** A card in the air is a little larger than where it lands, one on its way up a little smaller. */
const PEAK = 1.07;
const LIFT_OFF = 0.78;
/** Up to the peak, then down onto the felt. */
const ARC_EASE: Easing[] = ['easeOut', 'easeInOut'];
/** Natural resting tilt on the felt. */
const REST_TILT = [-4, 5] as const;

/**
 * Table show: every card a seat tables (Show One / Show Both after a fold-win, the all-in runout, the showdown)
 * is thrown from the hole-card position onto a collision-free landing spot on the indigo felt in front of the
 * player, for every viewer at once (driven by the broadcast table state): it starts small on its back, rises and
 * turns on its way and settles with a natural tilt. The cards stay on the felt until the next deal, then they leave
 * together with the board.
 */
export default function TableShowCards({ handId, seatIndex, cards, tabled, from, holeFan, holeWidth, fan, width, isHero, lookOf }: Props) {
  const reduce = useReducedMotion();
  const isFreshThrow = useDealLedger();
  // Cards already on the felt keep their place; only newly tabled ones are staggered among themselves.
  const leaving = [0, 1].filter((i) => tabled[i] && !dealPlayed(shownCardKey(handId, seatIndex, i)));

  const any = tabled.some(Boolean);
  return (
    <AnimatePresence>
      {any && (
        <motion.div
          key={`${handId}-${seatIndex}`}
          className="kyoto-throw"
          data-qa="table-show"
          exit={
            reduce
              ? { opacity: 0, transition: { duration: DUR.calm } }
              : { opacity: 0, transition: { duration: CLEAR_S, ease: EASE.in } }
          }
        >
          {[0, 1].map((i) => {
            const raw = cards[i];
            const code = tabled[i] && raw ? (raw) : null;
            if (!code) return null;
            const sign = i === 0 ? -1 : 1;
            const landX = sign * fan * 0.5;
            const holeX = sign * holeFan * 0.5;
            const fx = from.x + holeX - landX;
            const fy = from.y;
            const startScale = isHero ? holeWidth / width : LIFT_OFF;
            const startRot = sign * (isHero ? 5 : 6);
            const rest = REST_TILT[i];
            const thrown = isFreshThrow(shownCardKey(handId, seatIndex, i));
            const order = Math.max(0, leaving.indexOf(i));
            const delay = order * SHOW_THROW_STAGGER_S;
            const style = { left: `${landX}cqw`, '--w': `${width}cqw` } as CSSProperties;
            const look = lookOf(code);
            if (reduce) {
              return (
                <motion.div
                  key={`${handId}-${i}`}
                  className="kyoto-throw-card"
                  style={style}
                  initial={thrown ? { opacity: 0, rotate: rest } : false}
                  animate={{ opacity: 1, rotate: rest }}
                  transition={{ duration: DUR.calm }}
                >
                  <PtCard code={code} look={look} handHl={isHero} instant />
                </motion.div>
              );
            }
            return (
              <motion.div
                key={`${handId}-${i}`}
                className="kyoto-throw-card"
                style={style}
                initial={thrown && { x: `${fx}cqw`, y: `${fy}cqw`, scale: startScale, rotate: startRot, opacity: 0 }}
                animate={{
                  x: '0cqw',
                  y: '0cqw',
                  scale: [startScale, isHero ? Math.max(startScale, PEAK) : PEAK, 1],
                  rotate: [startRot, rest + sign * 9, rest],
                  opacity: 1,
                }}
                transition={{
                  duration: SHOW_THROW_S,
                  delay,
                  ease: CARD_THROW_EASE,
                  // height and swing rest at their peak, the way over the felt runs through
                  scale: { duration: SHOW_THROW_S, delay, times: [0, 0.52, 1], ease: ARC_EASE },
                  rotate: { duration: SHOW_THROW_S, delay, times: [0, 0.52, 1], ease: ARC_EASE },
                  opacity: { duration: 0.08, delay },
                }}
              >
                <motion.span
                  className="kyoto-air-shadow"
                  aria-hidden
                  initial={false}
                  animate={{ opacity: thrown ? [0, 1, 0] : 0 }}
                  transition={{ duration: SHOW_THROW_S, delay, ease: ARC_EASE, times: [0, 0.52, 1] }}
                />
                <PtCard
                  code={code}
                  look={look}
                  handHl={isHero}
                  instant={isHero || !thrown}
                  flipDuration={SHOW_THROW_S * 0.7}
                  flipDelay={delay + SHOW_THROW_S * 0.12}
                />
              </motion.div>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
