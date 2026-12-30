import { useDealLedger } from '../../utils/dealLedger';
import { useBetDraft } from '../../hooks/useBetDraft';
import { useCallback, useEffect, useEffectEvent, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { AnimatePresence, motion, type MotionStyle } from 'framer-motion';
import type { CardCode, PublicSeatState } from '../../../shared/types/protocol';
import { CARD_FADE_S, DEAL_TURN_AT_S, DEAL_TURN_S, REVEAL_STAGGER_S, dealDelayS } from '../../config/cardMotion';
import { pointInBetZone } from '../../utils/betZone';
import { dragForHand, heroHandKey, idleFoldDrag, reduceFoldDrag, type FoldDragEvent, type FoldDragState } from '../../utils/dragFold';
import { foldRunForHand, nextFoldRun, type FoldThrowRun, type SeatCardsSnapshot } from '../../utils/foldThrow';
import { HeroFoldThrow, OppFoldMuck } from './FoldThrow';
import { SeatDeck } from '../../hooks/useCardBack';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useHeroCardsPointerApi } from './handHighlightContext';
import PtCard, { type CardLook } from './PtCard';
import { BET_LINE, type Pt } from './layout';

/** Hero drag-to-fold wiring (only while the hero is on the clock and holds cards). */
export interface FoldDrag {
  enabled: boolean;
  stageRef: RefObject<HTMLDivElement | null>;
  /** The dragged cards are over the inner betting line (centre shows the FOLD hint). */
  onOver: (over: boolean) => void;
  /** Released inside the centre: send the regular fold action. Returns false if it could not be sent. */
  onFold: () => boolean;
}

interface Props {
  seat: PublicSeatState;
  isHero: boolean;
  handId: string;
  /** Which of the two cards are face-up for this viewer. */
  mask: boolean[];
  /** Cards thrown onto the felt (TableShowCards): their place at the seat stays empty. */
  tabled?: boolean[];
  /** Whether the pair is on the table at all. */
  visible: boolean;
  folded: boolean;
  /** Offset (cqw) from the cards anchor to the board centre: deal origin. */
  dealFrom: Pt;
  /** Deal stagger index (slot order). */
  order: number;
  /** Seconds the deal waits for the cards of the last hand to leave. */
  dealLead?: number;
  lookOf: (code: CardCode) => CardLook;
  foldDrag?: FoldDrag;
}

/** Place of card `i` in the fan, in steps from its middle. Three cards lie closer, so they keep clear of the stools. */
export const holePlace = (i: number, three?: boolean): number => (three ? (i - 1) * 0.65 : i - 0.5);

/** Card width / fan (cqw) of a pair at the seat; mirrors .pt-cards--opp / --hero in table.css. */
export const HOLE_GEOMETRY = {
  opp: { width: 3.15, fan: 2.3 },
  hero: { width: 5.5, fan: 5.85 },
} as const;
/** Step (cqw) between the own cards while there are three of them: close together, but never less than a finger (44px). */
export const heroThreeStep = (stageWidth = 1000): number => Math.max(4.4, 4400 / stageWidth);
/** Way (cqw) of the three own cards to the left, so that the turned outer one keeps clear of the grab handles of the own chips. */
export const heroThreeShift = (step: number, cardsX: number, chipsFrom: number): number => Math.min(0, chipsFrom - (cardsX + step + HOLE_GEOMETRY.hero.width * 0.57));

const SPRING = { type: 'spring', stiffness: 300, damping: 28 } as const;
/** Soft return of cards dropped outside the centre. */
const SPRING_BACK = { type: 'spring', stiffness: 260, damping: 26 } as const;

/** Muck: ~36px (at a 1440px stage) toward the table centre, +12deg, fade out, 320ms glide. */
const MUCK_CQW = 2.5;
const MUCK = {
  duration: 0.32,
  ease: [0.22, 1, 0.36, 1],
  // Opacity on an even curve so the slide stays readable before the cards are gone.
  opacity: { duration: 0.32, ease: [0.33, 0, 0.67, 1] },
} as const;

/** Fanned hole-card pair centred on its anchor. Opponents muck toward the table centre when they fold. */
const NONE_TABLED = [false, false];

export default function HoleCards({ seat, isHero, handId, mask, tabled = NONE_TABLED, visible, folded, dealFrom, order, dealLead = 0, lookOf, foldDrag }: Props) {
  const reduce = useReducedMotion();
  const isFreshDeal = useDealLedger();
  // Hero: the organic fan (±2.5deg) lives on the inner card layer in cards.css, apart from the drag wrapper.
  const tilt = isHero ? 0 : 6;
  const len = Math.hypot(dealFrom.x, dealFrom.y) || 1;
  // Face-up at the seat (and not thrown onto the felt).
  const revealed = !isHero && mask.some((m, i) => m && !tabled[i]);

  // ---- hero drag-to-fold (pure rules in utils/dragFold.ts) ----
  // Identity of this hand on the felt: drag state of an earlier hand can never apply to it.
  const handKey = heroHandKey(handId, isHero ? seat.holeCards : null);
  const [dragRaw, setDragRaw] = useState<FoldDragState>(() => idleFoldDrag(handKey));
  const ds = dragForHand(dragRaw, handKey);
  const dsRef = useRef(ds);
  dsRef.current = ds;
  const canDrag = isHero && !!foldDrag?.enabled && !folded;
  const foldRef = useRef(foldDrag);
  foldRef.current = foldDrag;

  const inCentre = (clientX: number, clientY: number) => {
    const r = foldRef.current?.stageRef.current?.getBoundingClientRect();
    if (!r) return false;
    const zone = {
      left: r.left + (BET_LINE.left / 100) * r.width,
      top: r.top + (BET_LINE.top / 100) * r.height,
      width: (BET_LINE.width / 100) * r.width,
      height: (BET_LINE.height / 100) * r.height,
    };
    return pointInBetZone(zone, clientX, clientY);
  };
  const apply = (ev: FoldDragEvent) => {
    const before = dsRef.current;
    const step = reduceFoldDrag(before, ev);
    dsRef.current = step.state;
    setDragRaw(step.state);
    if (before.overZone !== step.state.overZone) foldRef.current?.onOver(step.state.overZone);
    document.body.classList.toggle('is-card-dragging', step.state.active);
    return step;
  };

  // Hard reset whenever the hand identity changes (new hand, new cards): no stale offset, hover or pointer.
  useEffect(() => {
    setDragRaw(idleFoldDrag(handKey));
    document.body.classList.remove('is-card-dragging');
    foldRef.current?.onOver(false);
  }, [handKey]);
  // Off the clock (or folded): an unfinished drag is dropped.
  const endDrag = useEffectEvent((type: 'cancel' | 'reset') => {
    if (type === 'reset' || dsRef.current.pointerId !== null) apply({ type, handKey });
  });
  useEffect(() => {
    if (!canDrag) endDrag('cancel');
  }, [canDrag]);
  useEffect(() => () => document.body.classList.remove('is-card-dragging'), []);
  // Layout change (rotation, resize across a breakpoint): an open drag ends without an action.
  const draft = useBetDraft();
  const gestureEpoch = draft?.gestureEpoch ?? 0;
  useEffect(() => endDrag('cancel'), [gestureEpoch]);
  // Dropped for a fold, the pair waits for the table's answer. None, or a different one: it goes back to the player.
  const waitsInVain = ds.dropped !== null && !folded && !draft?.foldPending;
  useEffect(() => {
    if (waitsInVain) endDrag('reset');
  }, [waitsInVain]);

  // ---- physical fold (utils/foldThrow.ts): a local throw instance bound to this handId takes over the pair ----
  // Last live look of the pair in this hand: face-up cards and a drag release offset, read when the fold arrives
  // (the server state may already have changed the cards or reset the drag by then).
  const liveRef = useRef<{ handId: string; cards: Array<CardCode | null>; release: { x: number; y: number } | null } | null>(null);
  if (visible && !folded) {
    liveRef.current = {
      handId,
      cards: [0, 1].map((i) => (isHero && mask[i] && seat.holeCards?.[i] ? (seat.holeCards[i]) : null)),
      release: isHero ? ds.dropped : null,
    };
  }
  const snap: SeatCardsSnapshot = { handId, visible, folded };
  const [foldTrack, setFoldTrack] = useState<{ prev: SeatCardsSnapshot; run: FoldThrowRun | null }>(() => ({ prev: snap, run: null }));
  const prevSnap = foldTrack.prev;
  if (prevSnap.handId !== handId || prevSnap.visible !== visible || prevSnap.folded !== folded) {
    // Adjusting state while rendering: the throw exists in the very commit where the pair leaves, no blank frame.
    const live = liveRef.current && liveRef.current.handId === handId ? liveRef.current : null;
    setFoldTrack({
      prev: snap,
      run: nextFoldRun(foldTrack.run, prevSnap, snap, {
        kind: isHero ? 'hero' : 'opp',
        cards: live?.cards ?? [null, null],
        release: live?.release ?? null,
      }),
    });
  }
  const foldRun = foldRunForHand(foldTrack.run, handId);
  const throwing = foldRun !== null;
  const endFold = useCallback(() => setFoldTrack((t) => (t.run ? { ...t, run: null } : t)), []);

  // ---- hero cards as a second source of the best-hand highlight (same look as hovering the label) ----
  const heroPointer = useHeroCardsPointerApi();
  const reportsHover = isHero && visible && !folded;
  // Drag-to-fold wins: a real drag (>= 24px) hides the highlight; its end restarts the card hover from false.
  // A running fold throw counts like a drag: the best-hand highlight is off at once, never after the hover grace.
  const dragActive = isHero && (ds.active || throwing);
  useEffect(() => {
    if (isHero) heroPointer.setDragging(dragActive);
  }, [isHero, dragActive, heroPointer]);
  // New hand, fold, leaving the seat or cards gone: never carry a card hover into the next hand.
  useEffect(() => {
    if (!reportsHover) return;
    heroPointer.hover({ type: 'reset' });
    return () => {
      heroPointer.hover({ type: 'reset' });
      heroPointer.setDragging(false);
    };
  }, [reportsHover, handKey, heroPointer]);
  const onHeroEnter = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (reportsHover && !dsRef.current.active) heroPointer.hover({ type: 'enter', pointerType: e.pointerType });
  };
  const onHeroLeave = (e: ReactPointerEvent<HTMLDivElement>) => {
    heroPointer.hover({ type: 'leave', pointerType: e.pointerType });
  };

  const release = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canDrag || e.button !== 0) return;
    apply({ type: 'down', handKey, pointerId: e.pointerId, x: e.clientX, y: e.clientY, enabled: canDrag });
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dsRef.current.pointerId !== e.pointerId) return;
    apply({ type: 'move', handKey, pointerId: e.pointerId, x: e.clientX, y: e.clientY, inZone: inCentre(e.clientX, e.clientY) });
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dsRef.current.pointerId !== e.pointerId) return;
    release(e);
    const fd = foldRef.current;
    // Hit test on this very pointerup event, never from state of an earlier move.
    const step = apply({
      type: 'up',
      handKey,
      pointerId: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      inZone: inCentre(e.clientX, e.clientY),
      heroStatus: folded ? 'folded' : seat.status,
      isHeroTurn: !!fd?.enabled,
    });
    if (step.fold && !fd?.onFold()) apply({ type: 'reset', handKey });
  };
  const onPointerCancel = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dsRef.current.pointerId !== e.pointerId) return;
    release(e);
    apply({ type: 'cancel', handKey });
  };

  const drag = ds.offset;
  const over = ds.overZone;
  const dropped = ds.dropped !== null;
  const muckExit = reduce
    ? { opacity: 0, transition: { duration: 0.12 } }
    : dropped
      ? { opacity: 0, scale: 0.7, transition: MUCK }
      : {
          opacity: 0,
          x: `${(dealFrom.x / len) * MUCK_CQW}cqw`,
          y: `${(dealFrom.y / len) * MUCK_CQW}cqw`,
          rotate: 12,
          transition: MUCK,
        };
  // The leaving pair reads `custom` at exit time: a fold throw took over -> gone at once, else the old muck glide.
  const exitVariants = { gone: (isThrowing: boolean) => (isThrowing ? { opacity: 0, transition: { duration: 0 } } : muckExit) };
  const dragging = drag !== null;
  return (
    <SeatDeck deck={seat.deck}>
    <AnimatePresence custom={throwing}>
      {visible && (
        <motion.div
          key={isHero ? handKey : `${handId}-${seat.playerId}`}
          className={[
            'pt-cards',
            isHero ? 'pt-cards--hero' : 'pt-cards--opp',
            folded ? 'is-folded' : '',
            revealed ? 'is-revealed' : '',
            canDrag ? 'can-drag' : '',
            dragging ? 'is-dragging' : '',
            over ? 'is-over-fold' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          data-qa="hole-cards"
          animate={isHero ? { x: drag ? drag.x : ds.dropped ? ds.dropped.x : 0, y: drag ? drag.y : ds.dropped ? ds.dropped.y : 0 } : undefined}
          transition={drag ? { duration: 0 } : SPRING_BACK}
          variants={exitVariants}
          exit="gone"
          onPointerDown={isHero ? onPointerDown : undefined}
          onPointerMove={isHero ? onPointerMove : undefined}
          onPointerUp={isHero ? onPointerUp : undefined}
          onPointerCancel={isHero ? onPointerCancel : undefined}
          onPointerEnter={isHero ? onHeroEnter : undefined}
          onPointerLeave={isHero ? onHeroLeave : undefined}
        >
          {(seat.threeCards ? [0, 1, 2] : [0, 1]).map((i) => {
            const raw = seat.holeCards?.[i] ?? null;
            const code: CardCode | null = raw ? raw : null;
            const faceUp = code !== null && mask[i] === true;
            const place = holePlace(i, seat.threeCards);
            const sign = Math.sign(place);
            const delay = dealLead + dealDelayS(order, i);
            // Deal and flip belong to the deal event: a remount (rotation, layout change) only places the card.
            const fresh = isFreshDeal(`hole:${handId}:${seat.seatIndex}:${i}`);
            const freshFace = isFreshDeal(`hole:${handId}:${seat.seatIndex}:${i}:${faceUp ? code : 'back'}`);
            const style = {
              '--i': place,
              originX: 0.5,
              originY: 1,
              // Thrown onto the felt: the card left the seat (the other one, if any, stays put).
              visibility: tabled[i] ? 'hidden' : undefined,
            } as unknown as MotionStyle;
            return (
              <motion.div
                key={`seat-${seat.seatIndex}-hole-${i}`}
                className="pt-hc"
                style={style}
                initial={fresh ? { opacity: 0, x: `${dealFrom.x}cqw`, y: `${dealFrom.y}cqw`, scale: 0.7, rotate: sign * tilt - 16 } : false}
                animate={{ opacity: 1, x: '0cqw', y: '0cqw', scale: 1, rotate: sign * (dragging ? tilt * 0.4 : tilt) }}
                transition={reduce ? { duration: 0.12 } : { ...SPRING, delay: ds.active || dropped ? 0 : delay, opacity: { duration: CARD_FADE_S, delay } }}
              >
                <PtCard
                  code={faceUp ? code : null}
                  look={faceUp && code ? lookOf(code) : 'normal'}
                  flipDelay={isHero ? delay + DEAL_TURN_AT_S : i * REVEAL_STAGGER_S}
                  flipDuration={isHero ? DEAL_TURN_S : undefined}
                  handHl={isHero}
                  faces3d={isHero}
                  mini={!isHero}
                  instant={!freshFace}
                />
              </motion.div>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
    {foldRun &&
      (foldRun.kind === 'hero' ? (
        <HeroFoldThrow key={`fold-${foldRun.handId}`} cards={foldRun.cards} release={foldRun.release} toCentre={dealFrom} onDone={endFold} />
      ) : (
        <OppFoldMuck key={`fold-${foldRun.handId}`} toCentre={dealFrom} tilt={tilt} onDone={endFold} />
      ))}
    </SeatDeck>
  );
}
