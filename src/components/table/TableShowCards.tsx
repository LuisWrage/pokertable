import type { CSSProperties } from 'react';
import { AnimatePresence, motion, type Easing } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { CardCode } from '../../../shared/types/protocol';
import { CARD_THROW_EASE } from '../../config/cardMotion';
import { dealPlayed, shownCardKey, useDealLedger } from '../../utils/dealLedger';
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
  /** Fan (cqw) of the seat's hole cards at the seat (opponent 2.3, hero 5.85). */
  holeFan: number;
  /** Width (cqw) of the seat's hole cards (opponent 3.15, hero 5.5): sets the start size. */
  holeWidth: number;
  /** Fan (cqw) of the landed pair. */
  fan: number;
  /** The viewer's own cards: they start face up (the hero has seen them), no turn. */
  isHero: boolean;
  lookOf: (code: CardCode) => CardLook;
}

/** Landed card width (cqw) before the landing scale; 3.5 x 1.08 = +20 % over a 3.15cqw opponent card. */
export const THROW_CARD_W = 3.5;
const EASE_THROW = [0.22, 1, 0.36, 1] as const;
const THROW_S = 0.46;
/** Up to the peak, then down onto the felt. */
const ARC_EASE: Easing[] = ['easeOut', 'easeInOut'];
/** Card 2 of a pair leaves 90ms after card 1. */
const STAGGER_S = 0.09;
/** Natural resting tilt on the felt. */
const REST_TILT = [-4, 5] as const;

const SHADOW = {
  // tight contact at the seat -> far, soft floating shadow -> two-stage contact on the felt
  start: '0 0.3cqw 0.5cqw rgba(4, 8, 14, 0.5), 0 0.06cqw 0.12cqw rgba(4, 8, 14, 0.6)',
  mid: '0 1.7cqw 2.4cqw rgba(4, 8, 14, 0.36), 0 0.6cqw 0.9cqw rgba(4, 8, 14, 0.26)',
  land: '0 0.42cqw 0.8cqw rgba(4, 8, 14, 0.58), 0 0.07cqw 0.14cqw rgba(4, 8, 14, 0.8)',
};

/**
 * Table show: every card a seat tables (Show One / Show Both after a fold-win, the all-in runout, the showdown)
 * is thrown from the hole-card position onto a collision-free landing spot on the indigo felt in front of the
 * player, for every viewer at once (driven by the broadcast table state). 460ms: start small on the kumiko back,
 * lift and turn mid-flight, settle at 1.08 with a natural tilt. The cards stay on the felt until the next deal,
 * then glide away.
 */
export default function TableShowCards({ handId, seatIndex, cards, tabled, from, holeFan, holeWidth, fan, isHero, lookOf }: Props) {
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
              ? { opacity: 0, transition: { duration: 0.12 } }
              : { opacity: 0, scale: 0.9, y: '-0.8cqw', transition: { duration: 0.32, ease: EASE_THROW } }
          }
        >
          {[0, 1].map((i) => {
            const raw = cards[i];
            const code = tabled[i] && raw ? (raw as CardCode) : null;
            if (!code) return null;
            const sign = i === 0 ? -1 : 1;
            const landX = sign * fan * 0.5;
            const holeX = sign * holeFan * 0.5;
            const fx = from.x + holeX - landX;
            const fy = from.y;
            const startScale = isHero ? holeWidth / THROW_CARD_W : 0.84;
            const startRot = sign * (isHero ? 5 : 6);
            const rest = REST_TILT[i];
            const thrown = isFreshThrow(shownCardKey(handId, seatIndex, i));
            const order = Math.max(0, leaving.indexOf(i));
            const delay = order * STAGGER_S;
            const style = { left: `${landX}cqw` } as CSSProperties;
            const look = lookOf(code);
            if (reduce) {
              return (
                <motion.div
                  key={`${handId}-${i}`}
                  className="kyoto-throw-card"
                  style={style}
                  initial={thrown ? { opacity: 0, scale: 1.08, rotate: rest } : false}
                  animate={{ opacity: 1, scale: 1.08, rotate: rest }}
                  transition={{ duration: 0.12 }}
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
                  scale: [startScale, 1.16, 1.08],
                  rotate: [startRot, rest + sign * 9, rest],
                  opacity: 1,
                }}
                transition={{
                  duration: THROW_S,
                  delay,
                  ease: CARD_THROW_EASE,
                  // height and swing rest at their peak, the way over the felt runs through
                  scale: { duration: THROW_S, delay, times: [0, 0.52, 1], ease: ARC_EASE },
                  rotate: { duration: THROW_S, delay, times: [0, 0.52, 1], ease: ARC_EASE },
                  opacity: { duration: 0.08, delay },
                }}
              >
                <motion.span
                  className="kyoto-throw-shadow"
                  aria-hidden
                  initial={thrown && { boxShadow: SHADOW.start }}
                  animate={{ boxShadow: [SHADOW.start, SHADOW.mid, SHADOW.land] }}
                  transition={{ duration: THROW_S, delay, ease: ARC_EASE, times: [0, 0.52, 1] }}
                />
                <PtCard
                  code={code}
                  look={look}
                  handHl={isHero}
                  instant={isHero || !thrown}
                  flipDuration={THROW_S * 0.7}
                  flipDelay={delay + THROW_S * 0.12}
                />
              </motion.div>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
