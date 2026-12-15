import { useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { AnimatePresence, motion, useReducedMotion, type MotionStyle } from 'framer-motion';
import type { CardCode, PublicSeatState } from '../../types/protocol';
import { pointInBetZone } from '../../utils/betZone';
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
  lookOf: (code: CardCode) => CardLook;
  foldDrag?: FoldDrag;
}

/** Card width / fan (cqw) of a pair at the seat; mirrors .pt-cards--opp / --hero in table.css. */
export const HOLE_GEOMETRY = {
  opp: { width: 3.15, fan: 2.3 },
  hero: { width: 5.5, fan: 5.85 },
} as const;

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

/** Pointer travel (px) before a press on the hero cards becomes a drag. */
const DRAG_THRESHOLD = 8;
/** Showdown reveal: card 2 turns 70ms after card 1. */
const REVEAL_STAGGER = 0.07;

/** Fanned hole-card pair centred on its anchor. Opponents muck toward the table centre when they fold. */
const NONE_TABLED = [false, false];

export default function HoleCards({ seat, isHero, handId, mask, tabled = NONE_TABLED, visible, folded, dealFrom, order, lookOf, foldDrag }: Props) {
  const reduce = useReducedMotion();
  const tilt = isHero ? 5 : 6;
  const len = Math.hypot(dealFrom.x, dealFrom.y) || 1;
  // Face-up at the seat (and not thrown onto the felt).
  const revealed = !isHero && mask.some((m, i) => m && !tabled[i]);

  // ---- hero drag-to-fold ----
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [over, setOver] = useState(false);
  const dropped = useRef(false);
  const everDragged = useRef(false);
  const press = useRef<{ id: number; x: number; y: number; active: boolean } | null>(null);
  const canDrag = isHero && !!foldDrag?.enabled && !folded;

  const inCentre = (clientX: number, clientY: number) => {
    const r = foldDrag?.stageRef.current?.getBoundingClientRect();
    if (!r) return false;
    const zone = {
      left: r.left + (BET_LINE.left / 100) * r.width,
      top: r.top + (BET_LINE.top / 100) * r.height,
      width: (BET_LINE.width / 100) * r.width,
      height: (BET_LINE.height / 100) * r.height,
    };
    return pointInBetZone(zone, clientX, clientY);
  };
  const overRef = useRef(false);
  const setOverState = (v: boolean) => {
    if (overRef.current === v) return;
    overRef.current = v;
    setOver(v);
    foldDrag?.onOver(v);
  };
  const endDrag = () => {
    press.current = null;
    setDrag(null);
    setOverState(false);
    document.body.classList.remove('is-card-dragging');
  };
  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!canDrag || e.button !== 0) return;
    press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, active: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (!p.active) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      p.active = true;
      everDragged.current = true;
      document.body.classList.add('is-card-dragging');
    }
    setDrag({ x: dx, y: dy });
    setOverState(inCentre(e.clientX, e.clientY));
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    if (p.active && inCentre(e.clientX, e.clientY) && foldDrag?.onFold()) {
      dropped.current = true;
      press.current = null;
      setOverState(false);
      document.body.classList.remove('is-card-dragging');
      return; // the cards stay where they were dropped and leave with the fold
    }
    endDrag();
  };

  const exit = reduce
    ? { opacity: 0, transition: { duration: 0.12 } }
    : dropped.current
      ? { opacity: 0, scale: 0.7, transition: MUCK }
      : {
          opacity: 0,
          x: `${(dealFrom.x / len) * MUCK_CQW}cqw`,
          y: `${(dealFrom.y / len) * MUCK_CQW}cqw`,
          rotate: 12,
          transition: MUCK,
        };
  const dragging = drag !== null;
  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key={`${handId}-${seat.playerId}`}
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
          animate={isHero ? { x: drag ? drag.x : dropped.current ? undefined : 0, y: drag ? drag.y : dropped.current ? undefined : 0 } : undefined}
          transition={drag ? { duration: 0 } : SPRING_BACK}
          exit={exit}
          onPointerDown={isHero ? onPointerDown : undefined}
          onPointerMove={isHero ? onPointerMove : undefined}
          onPointerUp={isHero ? onPointerUp : undefined}
          onPointerCancel={isHero ? endDrag : undefined}
        >
          {[0, 1].map((i) => {
            const raw = seat.holeCards?.[i] ?? null;
            const code: CardCode | null = raw ? raw : null;
            const faceUp = code !== null && mask[i] === true;
            const sign = i === 0 ? -1 : 1;
            const delay = order * 0.06 + i * 0.1;
            const style = {
              '--i': sign * 0.5,
              originX: 0.5,
              originY: 1,
              // Thrown onto the felt: the card left the seat (the other one, if any, stays put).
              visibility: tabled[i] ? 'hidden' : undefined,
            } as unknown as MotionStyle;
            return (
              <motion.div
                key={i}
                className="pt-hc"
                style={style}
                initial={{ opacity: 0, x: `${dealFrom.x}cqw`, y: `${dealFrom.y}cqw`, scale: 0.7, rotate: sign * tilt - 16 }}
                animate={{ opacity: 1, x: '0cqw', y: '0cqw', scale: 1, rotate: sign * (dragging ? tilt * 0.4 : tilt) }}
                transition={reduce ? { duration: 0.12 } : { ...SPRING, delay: everDragged.current ? 0 : delay }}
              >
                <PtCard
                  code={faceUp ? code : null}
                  look={faceUp && code ? lookOf(code) : 'normal'}
                  flipDelay={isHero ? delay + 0.05 : i * REVEAL_STAGGER}
                  handHl={isHero}
                />
              </motion.div>
            );
          })}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
