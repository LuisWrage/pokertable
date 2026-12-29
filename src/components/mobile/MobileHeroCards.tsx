import { SeatDeck } from '../../hooks/useCardBack';
import { dealPlayed, markDealPlayed, shownCardKey, useDealLedger } from '../../utils/dealLedger';
import { useBetDraft } from '../../hooks/useBetDraft';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useCallback, useEffect, useEffectEvent, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { AnimatePresence, animate, motion, useMotionValue } from 'framer-motion';
import type { CardCode, PublicSeatState } from '../../../shared/types/protocol';
import { CARD_FADE_S, CARD_GLIDE_EASE, CARD_THROW_EASE, CLEAR_S, DEAL_GLIDE_S, DEAL_TURN_AT_S, DEAL_TURN_S, dealDelayS } from '../../config/cardMotion';
import { soundEngine } from '../../audio/soundEngine';
import { feel } from '../../utils/feel';
import { CARD_RATIO, HERO_CARD_FAN, HERO_CARD_W, HERO_SHOW, OPP_CARD_W, cssAt, type PortraitGeometry } from '../../config/mobileSeatAnchors';
import { isDragToFoldStart, isHeroCardsTap } from '../../utils/tapHighlight';
import { acceptsPointer, feelsArmed, isArmed, swipeFolds, type SwipeEndKind, type SwipeGesture } from '../../utils/swipeFold';
import { heroHandOf, rememberHeroHand, type HeroMuckKey } from '../../utils/heroMuck';
import { useHeroCardsPointer, useHeroCardsPointerApi } from '../table/handHighlightContext';
import PtCard, { type CardLook } from '../table/PtCard';


/** The fold throw of the big pair: glide 460ms, card 2 starts 45ms later and turns for 400ms. */
export const HERO_THROW_S = 0.46;
/** The thrown pair stays this long (s) before the muck pile (MuckPeek) has taken its place. */
const HERO_THROW_HOLD_S = HERO_THROW_S + 0.3;
/** Size and lie of the pair once it has landed; the portrait muck pile uses the same numbers. */
export const HERO_LAND = { scale: 0.34, rotate: [-8, 6] } as const;

/** Size of the own card on the deck: the same small card everybody is dealt; it grows on its way to the player. */
const DECK_SCALE = OPP_CARD_W / HERO_CARD_W;

/** Forward toss of a shown card onto the lower felt: card 2 follows 50ms later. */
const SHOW_TOSS = {
  duration: 0.42,
  stagger: 0.05,
  /** The pair closes up as it lands (cqw) so it lies between the shown hands of the 8 and 4 o'clock seats;
      resting tilt of card 1 / card 2. */
  dx: [HERO_SHOW.dx, -HERO_SHOW.dx],
  rotate: [-HERO_SHOW.tilt, HERO_SHOW.tilt - 1],
  /** Lands at the size of a board card: the hand is on the table now. */
  scale: HERO_SHOW.scale,
} as const;

/** Lie of one card as one transform (cqw, factor, degrees); always the same functions, see config/cardMotion.ts. */
const pose = (x: number, y: number, scale: number, rotate: number, turn = 0): string =>
  `translate(${x}cqw, ${y}cqw) scale(${scale}) rotate(${rotate}deg) rotateY(${turn}deg)`;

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
  /** Position of the own seat in the deal (0 = first card). */
  dealOrder: number;
  /** Seconds the deal waits for the cards of the last hand to leave. */
  dealLead: number;
  /** The hand is live (not waiting / showdown): its end clears the tap highlight. */
  live?: boolean;
  /** Current decision point (`handId:actionSeq`): a swipe only folds in the turn it started in. */
  turnKey: string;
  /** Identity of the hero's hand (table, player, seat, hand) for the shared fold memory. */
  muckKey: HeroMuckKey | null;
}

const NONE_TABLED = [false, false];
/** The pair returns to its place after a swipe that did not fold. */
const SNAP_BACK = { type: 'spring', stiffness: 300, damping: 28 } as const;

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
export default function MobileHeroCards({ g, seat, handId, lookOf, canDragFold, onFold, tabled = NONE_TABLED, dealOrder, dealLead, live = true, turnKey, muckKey }: Props) {
  const reduce = useReducedMotion();
  const isFreshDeal = useDealLedger();
  const cards = (seat.holeCards?.filter(Boolean) ?? []);
  const folded = seat.status === 'folded';
  const wrapRef = useRef<HTMLDivElement | null>(null);
  // The pair of the last hand unmounts after the new one is there: its ref cleanup must not clear the new element.
  const setWrap = useCallback((el: HTMLDivElement | null) => { if (el) wrapRef.current = el; }, []);
  const pointerApi = useHeroCardsPointerApi();
  const { isTapHighlighted } = useHeroCardsPointer();

  // The pair of this hand lives above the layout switch (utils/heroMuck.ts); a folded seat no longer carries it.
  if (muckKey && !folded && cards.length >= 2) rememberHeroHand(muckKey, cards);
  const knownCards = muckKey ? heroHandOf(muckKey) : null;
  // "Throw now" is decided while rendering, so the frame in which the seat turns to folded already shows the pair
  // on its way (no empty frame). Only a fold seen live by this tree throws; mounting into a folded hand, a
  // rotation or reduced motion place the pile at once (MuckPeek).
  const prevFolded = useRef(folded);
  const throwHand = useRef<string | null>(null);
  if (folded && !prevFolded.current && knownCards && !reduce) throwHand.current = handId;
  const foldSeenLive = folded && !prevFolded.current;
  const [throwDone, setThrowDone] = useState<string | null>(null);
  const noteFold = useEffectEvent(() => {
    if (foldSeenLive) soundEngine.play('cardFold');
    prevFolded.current = folded;
  });
  useEffect(() => noteFold(), [folded, handId]);
  const throwingNow = folded && throwHand.current === handId && throwDone !== handId;
  useEffect(() => {
    if (!throwingNow) return;
    const t = window.setTimeout(() => setThrowDone(handId), HERO_THROW_HOLD_S * 1000);
    return () => window.clearTimeout(t);
  }, [throwingNow, handId]);

  const y = useMotionValue(0);
  // One gesture at a time: the pointer that started it, where, and in which turn.
  const gesture = useRef<SwipeGesture | null>(null);
  const captureEl = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [armed, setArmed] = useState(false);
  const armedFelt = useRef(false);
  // Every press on the cards (also off the clock): decides between tap and drag.
  const press = useRef<{ id: number; x: number; y: number; t: number; dragging: boolean } | null>(null);
  const live_ = useRef({ turnKey, canDragFold });
  live_.current = { turnKey, canDragFold };

  /** Ends the gesture. Only a real pointerup of the same pointer, past the threshold, in the same valid turn folds. */
  const endGesture = (kind: SwipeEndKind, pointerId: number, clientY: number): void => {
    const g0 = gesture.current;
    if (!g0) return;
    if (kind === 'up' || kind === 'cancel' || kind === 'lost-capture') {
      if (pointerId !== g0.pointerId) return;
    }
    gesture.current = null;
    press.current = null;
    const el = captureEl.current;
    captureEl.current = null;
    if (el && kind !== 'lost-capture') {
      try {
        if (el.hasPointerCapture(g0.pointerId)) el.releasePointerCapture(g0.pointerId);
      } catch {
        /* the pointer is already gone */
      }
    }
    setDragging(false);
    setArmed(false);
    const now = { turnKey: live_.current.turnKey, canFold: live_.current.canDragFold, visible: typeof document === 'undefined' || document.visibilityState === 'visible' };
    if (swipeFolds(g0, { kind, pointerId, clientY }, now) && onFold()) return;
    void animate(y, 0, SNAP_BACK);
  };
  const abort = (kind: SwipeEndKind): void => {
    press.current = null;
    if (gesture.current) endGesture(kind, gesture.current.pointerId, 0);
  };
  const abortRef = useRef(abort);
  abortRef.current = abort;

  // Turn passed on, pause, hand over: an open swipe ends without an action.
  useEffect(() => {
    abortRef.current('turn-lost');
  }, [canDragFold, turnKey]);
  useEffect(() => {
    abortRef.current('turn-lost');
    y.set(0);
  }, [handId, y]);
  const draft = useBetDraft();
  // The cards wait where they were let go until the table has answered. No answer, or a different one: they come back.
  const foldPending = draft?.foldPending ?? false;
  useEffect(() => {
    if (!foldPending && !folded && !gesture.current) void animate(y, 0, SNAP_BACK);
  }, [foldPending, folded, y]);
  // Layout change (rotation, resize across a breakpoint): an open swipe ends without an action.
  const gestureEpoch = draft?.gestureEpoch ?? 0;
  useEffect(() => {
    abortRef.current('layout');
    y.set(0);
  }, [gestureEpoch, y]);
  // Tab hidden / window blurred: the release will never arrive here in a trustworthy way.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState !== 'visible') abortRef.current('hidden'); };
    const onBlur = () => abortRef.current('hidden');
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('blur', onBlur);
      abortRef.current('unmount');
    };
  }, []);
  useEffect(() => {
    if (folded) void animate(y, 0, { duration: HERO_THROW_S, ease: CARD_THROW_EASE });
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
    // A second finger never takes over (or restarts) a running press.
    if (press.current && press.current.id !== e.pointerId) return;
    if (!acceptsPointer(gesture.current, e.pointerId)) return;
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), dragging: false };
    if (!canDragFold) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
      captureEl.current = e.currentTarget;
    } catch {
      captureEl.current = null;
    }
    gesture.current = { pointerId: e.pointerId, startY: e.clientY, turnKey };
    armedFelt.current = false;
    setDragging(true);
  };
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (p && p.id === e.pointerId && !p.dragging && canDragFold && isDragToFoldStart(e.clientY - p.y)) {
      p.dragging = true;
      pointerApi.tap({ type: 'drag-start' });
    }
    const g0 = gesture.current;
    if (!g0 || g0.pointerId !== e.pointerId) return;
    y.set(Math.min(0, e.clientY - g0.startY));
    const holds = feelsArmed(armedFelt.current, g0, e.clientY);
    if (holds !== armedFelt.current) feel(holds ? 'armed' : 'step');
    armedFelt.current = holds;
    setArmed(isArmed(g0, e.clientY));
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (p && p.id === e.pointerId) {
      press.current = null;
      const sample = { dx: e.clientX - p.x, dy: e.clientY - p.y, ms: performance.now() - p.t, pointerType: e.pointerType };
      if (!p.dragging && isHeroCardsTap(sample)) pointerApi.tap({ type: 'tap-cards' });
    }
    endGesture('up', e.pointerId, e.clientY);
  };
  // The system took the pointer away (scroll, palm, incoming call sheet): never an action, never a tap.
  const onCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (press.current?.id === e.pointerId) press.current = null;
    endGesture('cancel', e.pointerId, e.clientY);
  };
  // Capture lost before a release. After a regular pointerup the gesture is already closed, so this cannot fire twice.
  const onLostCapture = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (gesture.current?.pointerId !== e.pointerId) return;
    if (press.current?.id === e.pointerId) press.current = null;
    endGesture('lost-capture', e.pointerId, e.clientY);
  };

  // ---- shown cards: forward toss onto the felt; cards already lying there keep their place ----
  const freshToss = [0, 1].filter((i) => tabled[i] && !dealPlayed(shownCardKey(handId, seat.seatIndex, i)));
  useEffect(() => {
    for (const i of [0, 1]) if (tabled[i]) markDealPlayed(shownCardKey(handId, seat.seatIndex, i));
  });

  const pair = folded ? (throwingNow ? knownCards ?? [] : []) : cards;
  const throwing = folded;
  const HERO_AT = g.hero.cards;
  const land = { x: g.heroFoldLand.x - HERO_AT.x, y: g.heroFoldLand.y - HERO_AT.y };
  const tossY = g.heroShowLand.y - HERO_AT.y;
  // The deck lies in the middle of the board. The card shrinks around a point 40 % of its height below its centre.
  const deckY = g.board.cy - HERO_AT.y - 0.4 * HERO_CARD_W * CARD_RATIO * (1 - DECK_SCALE);
  const dealt = [0, 1].map((i) => isFreshDeal(`hole:${handId}:${seat.seatIndex}:${i}`));

  return (
    <SeatDeck deck={seat.deck}>
    <div className="pt-at kyoto-z-hero-cards" style={cssAt(HERO_AT)}>
      <AnimatePresence>
      {pair.length >= 2 && (
      <motion.div
        key={`hero-${handId}`}
        className="m-hero-throw"
        initial={reduce && dealt.some(Boolean) ? { opacity: 0 } : false}
        animate={
          throwing
            ? { opacity: 1, transform: `translate(${land.x}cqw, ${land.y}cqw) scale(${HERO_LAND.scale})` }
            : { opacity: 1, transform: 'translate(0cqw, 0cqw) scale(1)' }
        }
        // Hand over: the pair leaves with the board. After a fold the muck pile lies in its place already.
        exit={{ opacity: 0, transition: { duration: throwing ? 0 : reduce ? 0.12 : CLEAR_S } }}
        transition={{ duration: throwing ? HERO_THROW_S : 0.32, ease: CARD_THROW_EASE }}
      >
      <motion.div
        ref={setWrap}
        className={`m-hero-pair ${interactive ? 'can-tap' : ''} ${canDragFold ? 'can-drag' : ''} ${dragging ? 'is-dragging' : ''} ${armed ? 'is-armed' : ''} ${throwing ? 'is-folded' : ''} ${isTapHighlighted ? 'is-tap-lit' : ''}`}
        data-qa="hero-cards"
        data-hero-cards
        style={{ y }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
        onLostPointerCapture={onLostCapture}
        onPointerEnter={(e) => { if (interactive) pointerApi.hover({ type: 'enter', pointerType: e.pointerType }); }}
        onPointerLeave={(e) => pointerApi.hover({ type: 'leave', pointerType: e.pointerType })}
      >
        {pair.slice(0, 2).map((code, i) => {
          const tossed = !throwing && tabled[i] === true;
          const order = Math.max(0, freshToss.indexOf(i));
          const delay = reduce ? 0 : order * SHOW_TOSS.stagger;
          const restRot = i === 0 ? -2.5 : 2.5;
          const fanX = (i - 0.5) * HERO_CARD_FAN;
          const dealAt = dealLead + dealDelayS(dealOrder, i);
          const deal = dealt[i] && !reduce;
          const target = throwing
            ? pose(0, 0, 1, HERO_LAND.rotate[i], 180)
            : tossed
              ? pose(SHOW_TOSS.dx[i], tossY, SHOW_TOSS.scale, SHOW_TOSS.rotate[i])
              : pose(0, 0, 1, restRot);
          const transition = throwing
            ? { duration: 0.4, delay: i * 0.045, ease: CARD_THROW_EASE }
            : tossed
              ? reduce
                ? { duration: 0.14 }
                : { duration: SHOW_TOSS.duration, delay, ease: CARD_THROW_EASE }
              : deal
                ? { duration: DEAL_GLIDE_S, delay: dealAt, ease: CARD_GLIDE_EASE, opacity: { duration: CARD_FADE_S, delay: dealAt } }
                : { duration: 0.2, ease: CARD_THROW_EASE };
          return (
            <motion.div
              key={code}
              className={`m-hero-card ${tossed ? 'is-tossed' : ''}`}
              data-qa={tossed ? 'hero-shown-card' : undefined}
              style={
                {
                  left: `${fanX - HERO_CARD_W / 2}cqw`,
                  width: `${HERO_CARD_W}cqw`,
                  '--toss-delay': `${delay}s`,
                } as CSSProperties
              }
              initial={deal ? { opacity: 0, transform: pose(g.board.cx - HERO_AT.x - fanX, deckY, DECK_SCALE, 0) } : false}
              animate={{ opacity: 1, transform: target }}
              transition={transition}
            >
              <PtCard code={code} look={throwing ? 'normal' : lookOf(code)} handHl={!throwing} faces3d flipDelay={dealAt + DEAL_TURN_AT_S} flipDuration={DEAL_TURN_S} instant={!isFreshDeal(`hole:${handId}:${seat.seatIndex}:${i}:${code}`)} />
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
      )}
      </AnimatePresence>
    </div>
    </SeatDeck>
  );
}
