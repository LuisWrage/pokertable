import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { CARD_FADE_S, CARD_GLIDE_EASE, CARD_THROW_EASE, DEAL_GLIDE_S, DEAL_TURN_AT_S, DEAL_TURN_S, LAY_DOWN_S, dealDelayS } from '../../config/cardMotion';
import { SeatDeck } from '../../hooks/useCardBack';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { ThreeCardHand } from '../../hooks/useThreeCardHand';
import type { PublicSeatState } from '../../../shared/types/protocol';
import { useDealLedger } from '../../utils/dealLedger';
import { germanCardName } from '../hud/handReadoutText';
import type { Pt } from './layout';
import PtCard from './PtCard';
import { DUR } from '../ui/motion';

interface Props {
  hand: ThreeCardHand;
  seat: PublicSeatState;
  handId: string;
  /** Card width, step between three cards and step of the pair that stays (cqw). */
  width: number;
  step: number;
  pairStep: number;
  /** Way from the own place to the deck (cqw) and the size of a card there. */
  dealFrom: Pt;
  deckScale: number;
  order: number;
  dealLead: number;
}

/** Three cards reach under the pot, so they lie this much (cqw) lower than the pair and its number stays whole. */
const LOWER = 0.5;

const pose = (x: number, y: number, scale: number, rotate: number, turn = 0): string =>
  `translate(${x}cqw, ${y}cqw) scale(${scale}) rotate(${rotate}deg) rotateY(${turn}deg)`;

/** The own hand while it has three cards: a tap lays one down, the other two close up to the pair. */
export default function ThreeCards({ hand, seat, handId, width, step, pairStep, dealFrom, deckScale, order, dealLead }: Props) {
  const { cards, gone, open, layDown } = hand;
  const reduce = useReducedMotion();
  const isFreshDeal = useDealLedger();
  const fresh = cards.map((_, i) => isFreshDeal(`hole:${handId}:${seat.seatIndex}:three:${i}`));
  const readableS = fresh.some(Boolean) && !reduce ? dealLead + dealDelayS(order, 2) + DEAL_TURN_AT_S + DEAL_TURN_S : 0;
  // A tap meant for a button that was there a moment ago must not cost a card nobody has seen yet.
  const [readable, setReadable] = useState(readableS === 0);
  useEffect(() => {
    if (readable) return;
    const t = window.setTimeout(() => setReadable(true), readableS * 1000);
    return () => window.clearTimeout(t);
  }, [readable, readableS]);

  return (
    <SeatDeck deck={seat.deck}>
      <div className={`three-cards${open ? ' is-open' : ''}`} data-hero-cards data-qa="three-cards" role="group" aria-label="Leg eine Karte weg">
        {cards.map((code, i) => {
          const place = gone === null ? 0 : i < gone ? -0.5 : 0.5;
          const target =
            gone === null
              ? pose((i - 1) * step, LOWER + (i === 1 ? -0.02 * width : 0), 1, (i - 1) * 4)
              : i === gone
                ? pose((i - 1) * step * 0.6, -width * 1.1, 0.6, 10, reduce ? 0 : 180)
                : pose(place * pairStep, 0, 1, place * 5);
          const delay = dealLead + dealDelayS(order, i);
          const deals = fresh[i] && !reduce && gone === null;
          return (
            <motion.button
              key={code}
              type="button"
              className="three-card"
              data-qa="lay-down"
              style={{ width: `${width}cqw`, left: `${-width / 2}cqw`, top: `${width * -0.7}cqw`, zIndex: i === gone ? 0 : 1 }}
              aria-label={`${germanCardName(code)} weglegen`}
              disabled={!open || !readable}
              onClick={() => layDown(i as 0 | 1 | 2)}
              initial={fresh[i] ? { opacity: 0, transform: reduce ? target : pose(dealFrom.x, dealFrom.y, deckScale, 0) } : false}
              animate={{ opacity: i === gone ? 0 : 1, transform: target }}
              transition={
                reduce
                  ? { duration: DUR.calm, transform: { duration: 0 } }
                  : deals
                    ? { duration: DEAL_GLIDE_S, delay, ease: CARD_GLIDE_EASE, opacity: { duration: CARD_FADE_S, delay } }
                    : { duration: LAY_DOWN_S, ease: CARD_THROW_EASE, opacity: { duration: LAY_DOWN_S * 0.5, delay: i === gone ? LAY_DOWN_S * 0.5 : 0 } }
              }
            >
              <PtCard code={code} faces3d flipDelay={delay + DEAL_TURN_AT_S} flipDuration={DEAL_TURN_S} instant={!fresh[i]} />
            </motion.button>
          );
        })}
      </div>
    </SeatDeck>
  );
}
