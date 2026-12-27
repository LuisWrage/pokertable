import { AnimatePresence, motion, type MotionStyle } from 'framer-motion';
import type { CSSProperties } from 'react';
import type { CardCode, PublicSeatState } from '../../../shared/types/protocol';
import { CARD_FADE_S, CARD_GLIDE_EASE, CARD_THROW_EASE, CLEAR_S, DEAL_GLIDE_S, FOLD_LEAVE_S, REVEAL_STAGGER_S, dealDelayS } from '../../config/cardMotion';
import { cssAt, type MPt, type PortraitGeometry } from '../../config/mobileSeatAnchors';
import { SeatDeck } from '../../hooks/useCardBack';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { shownCardKey, useDealLedger } from '../../utils/dealLedger';
import { DUR } from '../ui/motion';
import { holePlace } from '../table/HoleCards';
import PtCard, { type CardLook } from '../table/PtCard';

/** A folded hand leaves for the middle: a third of the way, solid at first, gone before it reaches the board. */
const MUCK_WAY = 0.34;
const MUCK = { duration: FOLD_LEAVE_S, ease: CARD_THROW_EASE, opacity: { duration: DUR.snap, delay: DUR.snap, ease: 'easeInOut' } } as const;

/** Small opponent card backs (or the shown faces at showdown, a little larger). */
export default function PortraitOppCards({ seat, at, shownAt, mask, lookOf, handId, g, order, lead }: {
  seat: PublicSeatState;
  at: MPt;
  /** Where the hand lies once it is shown (geometry: clear of every other shown hand and of the board). */
  shownAt?: MPt;
  mask: boolean[];
  lookOf: (code: CardCode) => CardLook;
  handId: string;
  g: PortraitGeometry;
  /** Position of this seat in the deal (0 = first card). */
  order: number;
  /** Seconds the deal waits for the cards of the last hand to leave. */
  lead: number;
}) {
  const reduce = useReducedMotion();
  const isFreshDeal = useDealLedger();
  const folded = seat.status === 'folded';
  const hasCards = seat.hasCards || (seat.holeCards !== null && seat.holeCards.length > 0);
  const shown = mask.some(Boolean);
  // Same event keys as the landscape table (HoleCards): one deal per hand, seat and card.
  const dealt = [0, 1, 2].map((i) => isFreshDeal(`hole:${handId}:${seat.seatIndex}:${i}`));
  /** Way (cqw) from the seat to the deck in the middle of the board: the deal comes from there, a fold leaves for it. */
  const toDeck = { x: g.board.cx - at.x, y: g.board.cy - at.y };
  // A fold leaves for the middle; at the end of the hand the cards fade where they lie, together with the board.
  // `custom` is read when the pair leaves, so it knows which of the two it is.
  const leave = {
    leave: (byFold: boolean) =>
      byFold && !reduce
        ? { opacity: 0, transform: `translate(${toDeck.x * MUCK_WAY}cqw, ${toDeck.y * MUCK_WAY}cqw) rotate(14deg)`, transition: MUCK }
        : { opacity: 0, transition: { duration: reduce ? DUR.calm : CLEAR_S } },
  };
  // Shown hands get a short forward pitch onto the felt (toward the board, clear of the stool) while they turn.
  const to = shownAt ?? at;
  const throwTo = { '--tx': `${to.x - at.x}cqw`, '--ty': `${to.y - at.y}cqw` } as CSSProperties;
  return (
    <SeatDeck deck={seat.deck}>
    <div className={`pt-at ${shown ? 'kyoto-z-shown' : 'kyoto-z-cards'}`} style={{ ...cssAt(at), ...throwTo }} data-cards-seat={seat.seatIndex}>
      <AnimatePresence custom={folded}>
        {hasCards && !folded && (
          <motion.div
            key={`seat-${seat.seatIndex}-hole-${handId}`}
            className={`m-opp-cards ${shown ? 'is-shown' : ''}`}
            data-qa="opp-cards"
            initial={reduce && dealt.some(Boolean) ? { opacity: 0 } : false}
            animate={{ opacity: 1, transform: 'translate(0cqw, 0cqw) rotate(0deg)' }}
            variants={leave}
            exit="leave"
            transition={{ duration: DUR.calm }}
          >
            {(seat.threeCards ? [0, 1, 2] : [0, 1]).map((i) => {
              const code = mask[i] ? seat.holeCards?.[i] ?? null : null;
              return (
                <motion.div
                  key={`seat-${seat.seatIndex}-hole-${i}`}
                  className="m-opp-card"
                  style={{ '--i': holePlace(i, seat.threeCards) } as MotionStyle}
                  // card by card out of the deck, on its back, like on the desktop table
                  initial={dealt[i] && !reduce ? { opacity: 0, transform: `translate(${toDeck.x}cqw, ${toDeck.y}cqw)` } : false}
                  animate={{ opacity: 1, transform: 'translate(0cqw, 0cqw)' }}
                  transition={{ duration: DEAL_GLIDE_S, delay: lead + dealDelayS(order, i), ease: CARD_GLIDE_EASE, opacity: { duration: CARD_FADE_S, delay: lead + dealDelayS(order, i) } }}
                >
                  <PtCard code={code} look={code ? lookOf(code) : 'normal'} flipDelay={0.04 + i * REVEAL_STAGGER_S} mini instant={!isFreshDeal(code ? shownCardKey(handId, seat.seatIndex, i) : `hole:${handId}:${seat.seatIndex}:${i}:back`)} />
                </motion.div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </SeatDeck>
  );
}
