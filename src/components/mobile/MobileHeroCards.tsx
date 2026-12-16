import { useDealLedger } from '../../utils/dealLedger';
import { useBetDraft } from '../../hooks/useBetDraft';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { animate, motion, useMotionValue, useReducedMotion } from 'framer-motion';
import type { CardCode, PublicSeatState } from '../../types/protocol';
import { soundEngine } from '../../audio/soundEngine';
import { HERO_CARD_FAN, HERO_CARD_W, HERO_SHOW, cssAt, type PortraitGeometry } from '../../config/mobileSeatAnchors';
import { isDragToFoldStart, isHeroCardsTap } from '../../utils/tapHighlight';
import { useHeroCardsPointer, useHeroCardsPointerApi } from '../table/handHighlightContext';
import PtCard, { type CardLook } from '../table/PtCard';

/** Swipe up at least this far (px) and let go to fold; a tap never folds. */
export const SWIPE_FOLD_PX = 48;

const EASE = [0.22, 1, 0.36, 1] as const;

/** Forward toss of a shown card onto the lower felt: 380ms, card 2 follows 50ms later. */
export const SHOW_TOSS = {
  duration: 0.38,
  stagger: 0.05,
  /** The pair closes up as it lands (cqw) so it lies between the shown hands of the 8 and 4 o'clock seats;
      resting tilt of card 1 / card 2. */
  dx: [HERO_SHOW.dx, -HERO_SHOW.dx],
  rotate: [-HERO_SHOW.tilt, HERO_SHOW.tilt - 1],
  /** Lands at the size of a board card: the hand is on the table now. */
  scale: HERO_SHOW.scale,
  /** Height peak of the arc. */
  peakAt: 0.35,
  peakScale: 1.04,
} as const;

interface Props {
  g: PortraitGeometry;
  seat: PublicSeatState;
  handId: string;
  lookOf: (code: CardCode) => CardLook;
  /** Hero is on the clock: an upward swipe of the cards folds. */
  canDragFold: boolean;
  onFold: () => boolean;
  /** Which of the hero's cards are shown to the table (post-hand "Zeigen" menu, showdown, all-in runout). */
  tabled?: boolean[];
  /** The hand is live (not waiting / showdown): its end clears the tap highlight. */
  live?: boolean;
}

const NONE_TABLED = [false, false];

/**
 * The hero's big hole cards (portrait phone): organic fan (-2.5deg / +2.5deg) bottom centre.
 * - Touch drag-to-fold (touch-action none, upward swipe >= 48px). A fold turns both cards 180deg onto the kumiko
 *   back while they glide onto the felt below the pot and land small and face down; they rest there until the
 *   next hand.
 * - A short touch tap (< 12px, < 280ms) toggles the best-hand highlight; a press anywhere else ends it
 *   (utils/tapHighlight.ts). With a mouse or pen, hovering the cards lights it like on the desktop.
 * - A card the hero shows (Show One / Show Both / showdown) is tossed forward onto the free lower felt and stays
 *   there, face up, until the next hand.
 */
export default function MobileHeroCards({ g, seat, handId, lookOf, canDragFold, onFold, tabled = NONE_TABLED, live = true }: Props) {
  const reduce = useReducedMotion();
  const isFreshDeal = useDealLedger();
  const cards = (seat.holeCards?.filter(Boolean) ?? []) as CardCode[];
  const folded = seat.status === 'folded';
  const wrapRef = useRef<HTMLDivElement>(null);
  const pointerApi = useHeroCardsPointerApi();
  const { isTapHighlighted } = useHeroCardsPointer();

  // Remember the pair of this hand (a folded seat may no longer carry its cards).
  const known = useRef<{ handId: string; cards: CardCode[] } | null>(null);
  if (!folded && cards.length >= 2) known.current = { handId, cards };
  // Fold seen live in this hand (mounting into an already folded seat throws nothing).
  const prevFolded = useRef(folded);
  const [foldedIn, setFoldedIn] = useState<string | null>(null);
  useEffect(() => {
    if (folded && !prevFolded.current && known.current?.handId === handId) {
      setFoldedIn(handId);
      soundEngine.play('cardFold');
    }
    prevFolded.current = folded;
  }, [folded, handId, reduce]);

  const y = useMotionValue(0);
  const [drag, setDrag] = useState<{ id: number; startY: number } | null>(null);
  const [armed, setArmed] = useState(false);
  // Every press on the cards (also off the clock): decides between tap and drag.
  const press = useRef<{ id: number; x: number; y: number; t: number; dragging: boolean } | null>(null);

  useEffect(() => {
    if (!canDragFold) {
      setDrag(null);
      setArmed(false);
    }
  }, [canDragFold]);
  useEffect(() => {
    y.set(0);
  }, [handId, y]);
  // Layout change (rotation, resize across a breakpoint): an open swipe ends without an action.
  const gestureEpoch = useBetDraft()?.gestureEpoch ?? 0;
  useEffect(() => {
    press.current = null;
    setDrag(null);
    setArmed(false);
    y.set(0);
  }, [gestureEpoch, y]);
  useEffect(() => {
    if (folded) void animate(y, 0, { duration: 0.46, ease: EASE });
  }, [folded, y]);

  // ---- tap highlight lifecycle: new hand, fold and hand end reset it at once ----
  useEffect(() => {
    pointerApi.tap({ type: 'new-hand' });
    pointerApi.hover({ type: 'reset' });
    return () => {
      pointerApi.tap({ type: 'new-hand' });
      pointerApi.hover({ type: 'reset' });
    };
  }, [handId, pointerApi]);
  useEffect(() => {
    if (folded) pointerApi.tap({ type: 'fold' });
  }, [folded, pointerApi]);
  useEffect(() => {
    if (!live) pointerApi.tap({ type: 'hand-end' });
  }, [live, pointerApi]);
  // While the tap highlight is on: any press outside the hero-card wrapper ends it. Capture phase, passive, and
  // it never stops the event, so the pressed button / tile / felt still gets its tap.
  useEffect(() => {
    if (!isTapHighlighted) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target;
      if (t instanceof Node && wrapRef.current?.contains(t)) return;
      pointerApi.tap({ type: 'press-outside' });
    };
    document.addEventListener('pointerdown', onDown, { capture: true, passive: true });
    return () => document.removeEventListener('pointerdown', onDown, { capture: true });
  }, [isTapHighlighted, pointerApi]);

  const interactive = !folded;
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), dragging: false };
    if (!canDragFold) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ id: e.pointerId, startY: e.clientY });
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (p && p.id === e.pointerId && !p.dragging && canDragFold && isDragToFoldStart(e.clientY - p.y)) {
      p.dragging = true;
      pointerApi.tap({ type: 'drag-start' });
    }
    if (!drag || drag.id !== e.pointerId) return;
    const dy = Math.min(0, e.clientY - drag.startY);
    y.set(dy);
    setArmed(dy <= -SWIPE_FOLD_PX);
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (p && p.id === e.pointerId) {
      press.current = null;
      const sample = { dx: e.clientX - p.x, dy: e.clientY - p.y, ms: performance.now() - p.t, pointerType: e.pointerType };
      if (e.type === 'pointerup' && !p.dragging && isHeroCardsTap(sample)) pointerApi.tap({ type: 'tap-cards' });
    }
    if (!drag || drag.id !== e.pointerId) return;
    setDrag(null);
    setArmed(false);
    const dy = e.clientY - drag.startY;
    if (dy <= -SWIPE_FOLD_PX && onFold()) return;
    void animate(y, 0, { type: 'spring', stiffness: 300, damping: 28 });
  };

  // ---- shown cards: forward toss onto the felt; cards already lying there keep their place ----
  const seenToss = useRef<{ hand: string; idx: Set<number> }>({ hand: handId, idx: new Set() });
  if (seenToss.current.hand !== handId) seenToss.current = { hand: handId, idx: new Set() };
  const freshToss = [0, 1].filter((i) => tabled[i] && !seenToss.current.idx.has(i));
  useEffect(() => {
    for (const i of [0, 1]) if (tabled[i]) seenToss.current.idx.add(i);
  });

  const pair = folded ? (foldedIn === handId ? known.current?.cards ?? [] : []) : cards;
  if (pair.length < 2) return null;
  const throwing = folded;
  const HERO_AT = g.hero.cards;
  const land = { x: g.heroFoldLand.x - HERO_AT.x, y: g.heroFoldLand.y - HERO_AT.y };
  const tossY = g.heroShowLand.y - HERO_AT.y;

  return (
    <div className="pt-at kyoto-z-hero-cards" style={cssAt(HERO_AT)}>
      <motion.div
        key={`hero-${handId}`}
        className="m-hero-throw"
        initial={![0, 1].map((i) => isFreshDeal(`hole:${handId}:${seat.seatIndex}:${i}`)).some(Boolean) ? false : reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
        animate={
          throwing
            ? { opacity: reduce ? 0.6 : 0.82, x: `${land.x}cqw`, y: `${land.y}cqw`, scale: 0.4 }
            : { opacity: 1, x: '0cqw', y: '0cqw', scale: 1 }
        }
        transition={{ duration: throwing ? (reduce ? 0.2 : 0.46) : 0.32, ease: EASE }}
      >
      <motion.div
        ref={wrapRef}
        className={`m-hero-pair ${interactive ? 'can-tap' : ''} ${canDragFold ? 'can-drag' : ''} ${drag ? 'is-dragging' : ''} ${armed ? 'is-armed' : ''} ${throwing ? 'is-folded' : ''} ${isTapHighlighted ? 'is-tap-lit' : ''}`}
        data-qa="hero-cards"
        data-hero-cards
        style={{ y }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerEnter={(e) => { if (interactive) pointerApi.hover({ type: 'enter', pointerType: e.pointerType }); }}
        onPointerLeave={(e) => pointerApi.hover({ type: 'leave', pointerType: e.pointerType })}
      >
        {pair.slice(0, 2).map((code, i) => {
          const tossed = !throwing && tabled[i] === true;
          const order = Math.max(0, freshToss.indexOf(i));
          const delay = reduce ? 0 : order * SHOW_TOSS.stagger;
          const restRot = i === 0 ? -2.5 : 2.5;
          const target = throwing
            ? { x: '0cqw', y: '0cqw', scale: 1, rotate: i === 0 ? -8 : 6, rotateY: reduce ? 0 : 180 }
            : tossed
              ? reduce
                ? { x: `${SHOW_TOSS.dx[i]}cqw`, y: `${tossY}cqw`, scale: SHOW_TOSS.scale, rotate: SHOW_TOSS.rotate[i], rotateY: 0 }
                : {
                    x: ['0cqw', `${SHOW_TOSS.dx[i]! * 0.5}cqw`, `${SHOW_TOSS.dx[i]}cqw`],
                    y: ['0cqw', `${tossY * 0.52}cqw`, `${tossY}cqw`],
                    scale: [1, SHOW_TOSS.peakScale, SHOW_TOSS.scale],
                    rotate: [restRot, SHOW_TOSS.rotate[i]! * 1.6, SHOW_TOSS.rotate[i]],
                    rotateY: 0,
                  }
              : { x: '0cqw', y: '0cqw', scale: 1, rotate: restRot, rotateY: 0 };
          const transition = throwing
            ? { duration: 0.4, delay: i * 0.045, ease: EASE }
            : tossed
              ? reduce
                ? { duration: 0.14 }
                : { duration: SHOW_TOSS.duration, delay, ease: EASE, times: [0, SHOW_TOSS.peakAt, 1] }
              : { duration: 0.2, ease: EASE };
          return (
            <motion.div
              key={code}
              className={`m-hero-card ${tossed ? 'is-tossed' : ''}`}
              data-qa={tossed ? 'hero-shown-card' : undefined}
              style={
                {
                  left: `${(i - 0.5) * HERO_CARD_FAN - HERO_CARD_W / 2}cqw`,
                  width: `${HERO_CARD_W}cqw`,
                  '--toss-delay': `${delay}s`,
                } as CSSProperties
              }
              initial={false}
              animate={target}
              transition={transition}
            >
              <PtCard code={code} look={throwing ? 'normal' : lookOf(code)} handHl={!throwing} faces3d instant={!isFreshDeal(`hole:${handId}:${seat.seatIndex}:${i}:${code}`)} />
            </motion.div>
          );
        })}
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
