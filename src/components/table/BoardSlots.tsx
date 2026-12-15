import { useEffect, useRef } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { CardCode } from '../../types/protocol';
import { soundEngine } from '../../audio/soundEngine';
import PtCard, { type CardLook } from './PtCard';
import { COMMUNITY, getDealOffsetFromDeck, TABLETOP_EASE } from './layout';

interface Props {
  board: CardCode[];
  handId: string;
  lookOf: (code: CardCode) => CardLook;
  /**
   * Rabbit hunt: the cards that would have come after an early end. They fill the empty slots
   * (index board.length..4), visibly apart from the real board, and never feed the hand highlight.
   */
  rabbitCards?: CardCode[];
}

/** Stagger between the late cards leaving the deck. */
const RABBIT_STAGGER_S = 0.09;
const RABBIT_GLIDE_S = 0.46;

/** Five hairline slots (always visible) holding the dealt Washi community cards. */
export default function BoardSlots({ board, handId, lookOf, rabbitCards = [] }: Props) {
  const reduce = useReducedMotion();
  const rabbitStart = board.length;
  const rabbitKey = rabbitCards.length ? `${handId}-${rabbitCards.join('')}` : '';

  // One flip sound per late card, in step with its glide (every client at the table hears the reveal).
  const playedFor = useRef('');
  useEffect(() => {
    if (!rabbitKey || playedFor.current === rabbitKey) return;
    playedFor.current = rabbitKey;
    if (reduce) {
      soundEngine.play('cardFlip');
      return;
    }
    const ids = rabbitCards.map((_, i) =>
      window.setTimeout(() => soundEngine.play('cardFlip'), (i * RABBIT_STAGGER_S + RABBIT_GLIDE_S * 0.6) * 1000),
    );
    return () => ids.forEach((id) => window.clearTimeout(id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rabbitKey]);

  const lastRabbit = rabbitStart + rabbitCards.length - 1;
  const pitch = COMMUNITY.cardWidthPct + COMMUNITY.gapPct;

  return (
    <div
      className="kyoto-board"
      style={{ left: `${COMMUNITY.centerX}%`, top: `${COMMUNITY.centerY}%`, gap: `${COMMUNITY.gapPct}cqw`, ['--card-w' as string]: `${COMMUNITY.cardWidthPct}cqw` }}
    >
      {Array.from({ length: 5 }, (_, i) => {
        const code = board[i];
        const delay = i < 3 ? i * 0.13 : 0;
        const rabbit = !code && i >= rabbitStart ? rabbitCards[i - rabbitStart] : undefined;
        const order = i - rabbitStart;
        const from = getDealOffsetFromDeck(i);
        return (
          <div className={`kyoto-card-slot${rabbit ? ' has-rabbit' : ''}`} key={i}>
            {code && (
              <motion.div
                key={`${handId}-${code}`}
                className="kyoto-slot-card"
                data-qa="board-card"
                initial={{ opacity: 0, y: '-1.6cqw', scale: 0.9 }}
                animate={{ opacity: 1, y: '0cqw', scale: 1 }}
                transition={reduce ? { duration: 0.12 } : { type: 'spring', stiffness: 300, damping: 28, delay }}
              >
                <PtCard code={code} look={lookOf(code)} flipDelay={delay + 0.04} handHl />
              </motion.div>
            )}
            <AnimatePresence>
              {rabbit && (
                <motion.div
                  key={`${handId}-rabbit-${rabbit}`}
                  className="kyoto-slot-card kyoto-rabbit-card"
                  data-qa="rabbit-card"
                  initial={reduce ? { opacity: 0 } : { opacity: 0, x: `${from.x}cqw`, y: `${from.y}cqw`, scale: 0.92 }}
                  animate={{ opacity: 0.88, x: '0cqw', y: '0cqw', scale: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.24 } }}
                  transition={
                    reduce
                      ? { duration: 0.16 }
                      : { duration: RABBIT_GLIDE_S, delay: order * RABBIT_STAGGER_S, ease: TABLETOP_EASE }
                  }
                >
                  {/* leaves the deck face down (kumiko back) and turns face up as it lands */}
                  <PtCard code={rabbit} thrown={{ duration: 0.38, delay: reduce ? 0 : order * RABBIT_STAGGER_S + RABBIT_GLIDE_S * 0.55 }} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
      <AnimatePresence>
        {rabbitCards.length > 0 && (
          <motion.span
            key={`${rabbitKey}-label`}
            className="kyoto-rabbit-label"
            style={{
              // centred under the revealed slots (board is centred on slot 2)
              left: `calc(50% + ${((rabbitStart + lastRabbit) / 2 - 2) * pitch}cqw)`,
            }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.2 } }}
            transition={{ duration: 0.3, delay: reduce ? 0 : rabbitCards.length * RABBIT_STAGGER_S + RABBIT_GLIDE_S }}
          >
            Wäre gekommen
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}
