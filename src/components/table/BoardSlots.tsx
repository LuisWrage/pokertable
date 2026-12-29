import { useDealLedger } from '../../utils/dealLedger';
import { useEffect, useEffectEvent, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import type { CardCode } from '../../../shared/types/protocol';
import { BOARD_GLIDE_S, BOARD_SIDEWAYS, BOARD_STAGGER_S, BOARD_TURN_AT_S, BOARD_TURN_S, CARD_FADE_S, CARD_GLIDE_EASE, CLEAR_S } from '../../config/cardMotion';
import { soundEngine } from '../../audio/soundEngine';
import { feel } from '../../utils/feel';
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
  /**
   * Dealer only, post-hand window of a hand that ended before the river: the missing slots hold face-down
   * kumiko cards that turn over on click (one shared click/hover group, plus the small label under them).
   */
  canReveal?: boolean;
  onReveal?: () => void;
  /**
   * Board geometry: stage-% centre, card width and gap in cqw, deal origin per slot (cqw offset). Defaults to the
   * 16:9 table (seat-layouts.json); the portrait phone table passes its own.
   */
  geom?: BoardGeom;
  /** Seconds the newest community cards wait for the sweep of the street bets (`useBoardLead`). */
  dealLead?: number;
}

export interface BoardGeom {
  centerX: number;
  centerY: number;
  cardWidthPct: number;
  gapPct: number;
  /** The card stack the late cards (rabbit hunt) leave from, as an offset (cqw) per slot. */
  dealFrom: (index: number) => { x: number; y: number };
  /** How far (cqw) above its slot a community card appears: clear of the cards of the seat above the board. */
  drop: number;
}

const DESKTOP_GEOM: BoardGeom = { ...COMMUNITY, dealFrom: getDealOffsetFromDeck, drop: 3 };

/** Stagger between the late cards leaving the deck. */
const RABBIT_STAGGER_S = 0.09;
const RABBIT_GLIDE_S = 0.46;
/** In-place turn of the dealer's own face-down cards (rotateY 180 -> 0, i.e. back -> face). */
const HUNT_FLIP_S = 0.38;
const HUNT_EASE = [0.22, 1, 0.36, 1] as const;

/** Five hairline slots (always visible) holding the dealt Washi community cards. */
export default function BoardSlots({ board, handId, lookOf, rabbitCards = [], canReveal = false, onReveal, geom = DESKTOP_GEOM, dealLead = 0 }: Props) {
  const reduce = useReducedMotion();
  const isFreshDeal = useDealLedger();
  const rabbitStart = board.length;
  const rabbitKey = rabbitCards.length ? `${handId}-${rabbitCards.join('')}` : '';

  // The hand in which this client clicked the face-down cards: its late cards turn over in place instead of
  // gliding in from the deck (everyone else still sees the glide).
  const [revealedIn, setRevealedIn] = useState<string | null>(null);
  const flipInPlace = revealedIn === handId;
  const showHunt = canReveal && !!onReveal && rabbitCards.length === 0 && board.length < 5;
  const huntSent = showHunt && flipInPlace;
  const huntCount = 5 - rabbitStart;
  const reveal = () => {
    if (!onReveal || revealedIn === handId) return;
    feel('place');
    setRevealedIn(handId);
    onReveal();
  };

  // One flip sound per late card, in step with its glide (every client at the table hears the reveal).
  const freshRabbit = !!rabbitKey && isFreshDeal(`rabbit:${rabbitKey}`);
  const playReveal = useEffectEvent(() => {
    const lead = flipInPlace ? 0.02 : RABBIT_GLIDE_S * 0.6;
    const cues = reduce ? [0] : rabbitCards.map((_, i) => i * RABBIT_STAGGER_S + lead);
    const timers = cues.map((s) => window.setTimeout(() => soundEngine.play('cardFlip'), s * 1000));
    return () => timers.forEach((id) => window.clearTimeout(id));
  });
  useEffect(() => (freshRabbit ? playReveal() : undefined), [rabbitKey, freshRabbit]);

  const lastRabbit = rabbitStart + rabbitCards.length - 1;
  const pitch = geom.cardWidthPct + geom.gapPct;
  /** Horizontal centre (cqw from the board centre, which is slot 2) of the slots from `rabbitStart` on. */
  const lateCentre = (last: number) => ((rabbitStart + last) / 2 - 2) * pitch;

  return (
    <div
      className="kyoto-board"
      style={{ left: `${geom.centerX}%`, top: `${geom.centerY}%`, gap: `${geom.gapPct}cqw`, ['--card-w' as string]: `${geom.cardWidthPct}cqw` }}
    >
      {Array.from({ length: 5 }, (_, i) => {
        const code = board[i];
        // Sweep first, then the deal: `dealLead` is the time the street bets need into the pot.
        const delay = (reduce ? 0 : dealLead) + (i < 3 ? i * BOARD_STAGGER_S : 0);
        const rabbit = !code && i >= rabbitStart ? rabbitCards[i - rabbitStart] : undefined;
        const order = i - rabbitStart;
        const from = geom.dealFrom(i);
        return (
          <div className={`kyoto-card-slot${rabbit ? ' has-rabbit' : ''}${showHunt && !code ? ' has-hunt' : ''}`} key={i}>
            <AnimatePresence>
              {code && (
                <motion.div
                  key={`${handId}-${code}`}
                  className="kyoto-slot-card"
                  data-qa="board-card"
                  initial={!isFreshDeal(`board:${handId}:${i}:${code}`) ? false : reduce ? { opacity: 0 } : { opacity: 0, transform: `translate(${from.x * BOARD_SIDEWAYS}cqw, ${-geom.drop}cqw) scale(0.9)` }}
                  animate={{ opacity: 1, transform: 'translate(0cqw, 0cqw) scale(1)' }}
                  exit={{ opacity: 0, transition: { duration: reduce ? 0.12 : CLEAR_S } }}
                  transition={reduce ? { duration: 0.12 } : { duration: BOARD_GLIDE_S, delay, ease: CARD_GLIDE_EASE, opacity: { duration: CARD_FADE_S, delay } }}
                >
                  {/* it leaves the deck on its back and turns face up as it lands */}
                  <PtCard code={code} look={lookOf(code)} flipDelay={delay + BOARD_TURN_AT_S} flipDuration={BOARD_TURN_S} handHl instant={!isFreshDeal(`board:${handId}:${i}:${code}`)} />
                </motion.div>
              )}
            </AnimatePresence>
            <AnimatePresence>
              {showHunt && !code && (
                <motion.div
                  key={`${handId}-hunt-${i}`}
                  className={`kyoto-slot-card kyoto-hunt-card${huntSent ? ' is-sent' : ''}`}
                  data-qa="rabbit-hunt-back"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 0.88 }}
                  // the face-up card takes its place at once; a fade would show two cards for a moment
                  exit={{ opacity: 0, transition: { duration: flipInPlace ? 0 : 0.2 } }}
                  transition={{ duration: reduce ? 0 : 0.22, ease: HUNT_EASE }}
                >
                  <div className="kyoto-hunt-lift">
                    <PtCard code={null} />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            <AnimatePresence>
              {rabbit && (
                <motion.div
                  key={`${handId}-rabbit-${rabbit}`}
                  className="kyoto-slot-card kyoto-rabbit-card"
                  data-qa="rabbit-card"
                  initial={
                    !freshRabbit
                      ? false
                      : flipInPlace
                        ? { opacity: 0.88 }
                        : reduce
                          ? { opacity: 0 }
                          : { opacity: 0, x: `${from.x}cqw`, y: `${from.y}cqw`, scale: 0.92 }
                  }
                  animate={{ opacity: 0.88, x: '0cqw', y: '0cqw', scale: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.24 } }}
                  transition={
                    reduce || flipInPlace
                      ? { duration: reduce ? 0.16 : 0 }
                      : { duration: RABBIT_GLIDE_S, delay: order * RABBIT_STAGGER_S, ease: TABLETOP_EASE }
                  }
                >
                  {/* dealer: the face-down card turns over where it lies; everyone else: it leaves the deck face
                      down (kumiko back) and turns face up as it lands */}
                  <PtCard
                    code={rabbit}
                    instant={!freshRabbit}
                    flipDuration={HUNT_FLIP_S}
                    flipDelay={flipInPlace ? order * RABBIT_STAGGER_S : order * RABBIT_STAGGER_S + RABBIT_GLIDE_S * 0.55}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        );
      })}
      {/* One click/hover target over all face-down slots and their label (cards and label stay purely visual). */}
      {showHunt && (
        <button
          key={`${handId}-hunt-hit`}
          type="button"
          className="kyoto-hunt-hit"
          data-qa="rabbit-hunt-reveal"
          aria-label={huntCount === 1 ? 'Letzte Karte aufdecken' : 'Letzte Karten aufdecken'}
          disabled={huntSent}
          style={{
            left: `calc(50% + ${lateCentre(4)}cqw)`,
            width: `${huntCount * pitch - geom.gapPct}cqw`,
          }}
          onClick={(e) => {
            e.stopPropagation();
            reveal();
          }}
        />
      )}
      <AnimatePresence>
        {showHunt && !huntSent && (
          <motion.span
            key={`${handId}-hunt-label`}
            className="kyoto-hunt-label"
            aria-hidden
            style={{ left: `calc(50% + ${lateCentre(4)}cqw)` }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: reduce ? 0 : 0.14 } }}
            transition={{ duration: reduce ? 0 : 0.22, ease: HUNT_EASE }}
          >
            {huntCount === 1 ? 'Aufdecken' : 'Karten aufdecken'}
          </motion.span>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {rabbitCards.length > 0 && (
          <motion.span
            key={`${rabbitKey}-label`}
            className="kyoto-rabbit-label"
            style={{
              // centred under the revealed slots (board is centred on slot 2)
              left: `calc(50% + ${lateCentre(lastRabbit)}cqw)`,
            }}
            initial={freshRabbit && { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.2 } }}
            transition={{
              duration: reduce ? 0.12 : 0.3,
              delay: reduce
                ? 0
                : flipInPlace
                  ? (rabbitCards.length - 1) * RABBIT_STAGGER_S + HUNT_FLIP_S * 0.6
                  : rabbitCards.length * RABBIT_STAGGER_S + RABBIT_GLIDE_S,
            }}
          >
            Wäre gekommen
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}
