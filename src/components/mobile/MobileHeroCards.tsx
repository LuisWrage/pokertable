import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { animate, motion, useMotionValue, useReducedMotion } from 'framer-motion';
import type { CardCode, PublicSeatState } from '../../types/protocol';
import { soundEngine } from '../../audio/soundEngine';
import { HERO_CARD_FAN, HERO_CARD_W, cssAt, type PortraitGeometry } from '../../config/mobileSeatAnchors';
import PtCard, { type CardLook } from '../table/PtCard';

/** Swipe up at least this far (px) and let go to fold; a tap never folds. */
export const SWIPE_FOLD_PX = 48;

const EASE = [0.22, 1, 0.36, 1] as const;

interface Props {
  g: PortraitGeometry;
  seat: PublicSeatState;
  handId: string;
  lookOf: (code: CardCode) => CardLook;
  /** Hero is on the clock: an upward swipe of the cards folds. */
  canDragFold: boolean;
  onFold: () => boolean;
}

/**
 * The hero's big hole cards (portrait phone): organic fan (-2.5deg / +2.5deg) bottom centre. Touch drag-to-fold
 * (touch-action none, upward swipe >= 48px). A fold turns both cards 180deg onto the kumiko back while they glide
 * onto the felt below the pot and land small and face down; they rest there until the next hand.
 */
export default function MobileHeroCards({ g, seat, handId, lookOf, canDragFold, onFold }: Props) {
  const reduce = useReducedMotion();
  const cards = (seat.holeCards?.filter(Boolean) ?? []) as CardCode[];
  const folded = seat.status === 'folded';

  // Remember the pair of this hand (a folded seat may no longer carry its cards).
  const known = useRef<{ handId: string; cards: CardCode[] } | null>(null);
  if (!folded && cards.length >= 2) known.current = { handId, cards };
  // Fold seen live in this hand (mounting into an already folded seat throws nothing).
  const prevFolded = useRef(folded);
  const [foldedIn, setFoldedIn] = useState<string | null>(null);
  useEffect(() => {
    if (folded && !prevFolded.current && known.current?.handId === handId) {
      setFoldedIn(handId);
      if (!reduce) window.setTimeout(() => soundEngine.play('feltTap'), 300);
    }
    prevFolded.current = folded;
  }, [folded, handId, reduce]);

  const y = useMotionValue(0);
  const [drag, setDrag] = useState<{ id: number; startY: number } | null>(null);
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!canDragFold) {
      setDrag(null);
      setArmed(false);
    }
  }, [canDragFold]);
  useEffect(() => {
    y.set(0);
  }, [handId, y]);
  useEffect(() => {
    if (folded) void animate(y, 0, { duration: 0.46, ease: EASE });
  }, [folded, y]);

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canDragFold) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id: e.pointerId, startY: e.clientY });
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag || drag.id !== e.pointerId) return;
    const dy = Math.min(0, e.clientY - drag.startY);
    y.set(dy);
    setArmed(dy <= -SWIPE_FOLD_PX);
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!drag || drag.id !== e.pointerId) return;
    setDrag(null);
    setArmed(false);
    const dy = e.clientY - drag.startY;
    if (dy <= -SWIPE_FOLD_PX && onFold()) return;
    void animate(y, 0, { type: 'spring', stiffness: 300, damping: 28 });
  };

  const pair = folded ? (foldedIn === handId ? known.current?.cards ?? [] : []) : cards;
  if (pair.length < 2) return null;
  const throwing = folded;
  const HERO_AT = g.hero.cards;
  const land = { x: g.heroFoldLand.x - HERO_AT.x, y: g.heroFoldLand.y - HERO_AT.y };

  return (
    <div className="pt-at kyoto-z-hero-cards" style={cssAt(HERO_AT)}>
      <motion.div
        key={`hero-${handId}`}
        className="m-hero-throw"
        initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
        animate={
          throwing
            ? { opacity: reduce ? 0.6 : 0.82, x: `${land.x}cqw`, y: `${land.y}cqw`, scale: 0.4 }
            : { opacity: 1, x: '0cqw', y: '0cqw', scale: 1 }
        }
        transition={{ duration: throwing ? (reduce ? 0.2 : 0.46) : 0.32, ease: EASE }}
      >
      <motion.div
        className={`m-hero-pair ${canDragFold ? 'can-drag' : ''} ${drag ? 'is-dragging' : ''} ${armed ? 'is-armed' : ''} ${throwing ? 'is-folded' : ''}`}
        data-qa="hero-cards"
        style={{ y }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        {pair.slice(0, 2).map((code, i) => (
          <motion.div
            key={code}
            className="m-hero-card"
            style={{ left: `${(i - 0.5) * HERO_CARD_FAN - HERO_CARD_W / 2}cqw`, width: `${HERO_CARD_W}cqw` }}
            initial={false}
            animate={{ rotate: throwing ? (i === 0 ? -8 : 6) : i === 0 ? -2.5 : 2.5, rotateY: throwing && !reduce ? 180 : 0 }}
            transition={{ duration: throwing ? 0.4 : 0.2, delay: throwing ? i * 0.045 : 0, ease: EASE }}
          >
            <PtCard code={code} look={throwing ? 'normal' : lookOf(code)} handHl={!throwing} faces3d />
          </motion.div>
        ))}
        {canDragFold && (
          <span className={`m-fold-hint ${armed ? 'is-on' : ''}`} aria-hidden>
            Loslassen zum Folden
          </span>
        )}
      </motion.div>
      </motion.div>
    </div>
  );
}
