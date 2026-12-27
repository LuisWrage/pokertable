import { SeatDeck } from '../../hooks/useCardBack';
import { useLoadout } from '../../cosmetics/loadoutStore';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useBetDraft } from '../../hooks/useBetDraft';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { motion } from 'framer-motion';
import type { CardCode } from '../../../shared/types/protocol';
import { CARD_LAND_EASE, PEEK_TURN_S } from '../../config/cardMotion';
import { DUR } from '../ui/motion';
import { CardBack } from './PtCard';
import CardFace from '../common/CardFace';
import { germanCardName } from '../hud/handReadoutText';
import { heroFoldTotal } from '../../utils/foldThrow';
import { MUCK_PEEK, MUCK_PILE, offsetCqw } from './layout';

/** Where the pile lies and where the peek lifts to. The desktop stage uses the default; the portrait table its own. */
export interface MuckGeom {
  /** CSS position of the pile anchor inside the stage. */
  at: CSSProperties;
  /** Offset from the pile to the centre of the peeked pair (cqw). */
  lift: { x: number; y: number };
  /** Width of a peeked card (cqw) and the scale of a card lying in the pile. */
  peekW: number;
  scale: number;
  /** Distance between the two peeked cards (cqw). */
  gap: number;
  /** Resting offset (cqw) and tilt (deg) of card 1 / card 2 in the pile. */
  rest: [{ x: number; rotate: number }, { x: number; rotate: number }];
}

interface Props {
  /** Hero's own two folded cards (client-only, never sent anywhere). */
  cards: CardCode[];
  /** The pile already lies there (layout change, remount): place it without waiting for a throw. */
  settled?: boolean;
  geom?: MuckGeom;
  /** Seconds until the pile fades in after a live fold (default: the desktop throw). */
  appearDelay?: number;
}

/** Peek card width at a 1440px stage (78px) and the muck size (34px). */
const PEEK_W_CQW = 5.42;
const MUCK_SCALE = 34 / 78;
/** Horizontal distance between the two peek cards (cqw). */
const PEEK_GAP_CQW = 5.9;
const FLIP = { duration: PEEK_TURN_S, ease: CARD_LAND_EASE } as const;

const pct = (n: number) => `${n}%`;

const DESKTOP_GEOM: MuckGeom = {
  at: { left: pct(MUCK_PILE.x), top: pct(MUCK_PILE.y) },
  lift: offsetCqw(MUCK_PILE, MUCK_PEEK),
  peekW: PEEK_W_CQW,
  scale: MUCK_SCALE,
  gap: PEEK_GAP_CQW,
  rest: [{ x: -0.55, rotate: -11 }, { x: 0.55, rotate: 11 }],
};

/**
 * Hero's folded hand as a small crossed face-down muck pile in the table centre. Hover (mouse) or a tap
 * turns both cards over and lifts them, enlarged, above the board zone with a tiny "DEIN FOLD" caption.
 * Purely local: other players never receive folded cards from the server, so they can never see this.
 */
export default function MuckPeek({ cards, settled = false, geom = DESKTOP_GEOM, appearDelay }: Props) {
  const reduce = useReducedMotion();
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  // Asked of the press, never of the click: Safari on the iPhone calls the click after a finger tap 'mouse'.
  const pressedWith = useRef('');
  const peek = hover || pinned;
  const lift = geom.lift;
  // A layout change (rotation, resize across a breakpoint) covers an open peek again.
  const gestureEpoch = useBetDraft()?.gestureEpoch ?? 0;
  useEffect(() => {
    setPinned(false);
    setHover(false);
  }, [gestureEpoch]);

  // A tapped (pinned) peek closes on the next press anywhere else.
  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && e.target instanceof Node && !ref.current.contains(e.target)) setPinned(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [pinned]);

  const t = reduce ? { duration: 0 } : FLIP;
  const ownDeck = useLoadout().deck;
  return (
    <SeatDeck deck={ownDeck}>
    <div className={`pt-at ${peek ? 'kyoto-z-peek' : 'kyoto-z-muck'}`} style={geom.at}>
      <motion.div
        className="kyoto-muck"
        initial={settled ? false : reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        // Appears once the physical fold throw (FoldThrow) has swept the pair into the muck.
        transition={{ duration: reduce ? DUR.calm : DUR.enter, delay: settled ? 0 : appearDelay ?? heroFoldTotal(!!reduce) - 0.08, ease: CARD_LAND_EASE }}
      >
        <button
          ref={ref}
          type="button"
          className="kyoto-muck-hit"
          data-qa="hero-muck"
          aria-label={peek ? 'Deine gefoldeten Karten wieder verdecken' : 'Deine gefoldeten Karten ansehen'}
          aria-pressed={pinned}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHover(true); }}
          onPointerLeave={(e) => { if (e.pointerType === 'mouse') setHover(false); }}
          onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setHover(true); }}
          onBlur={() => setHover(false)}
          onPointerDown={(e) => { pressedWith.current = e.pointerType; }}
          onClick={(e) => { if (e.detail === 0 || pressedWith.current !== 'mouse') setPinned((p) => !p); }}
        />
        {cards.slice(0, 2).map((code, i) => {
          const sign = i === 0 ? -1 : 1;
          return (
            <motion.div
              key={code}
              className="kyoto-muck-card"
              style={{ width: `${geom.peekW}cqw` }}
              initial={false}
              animate={
                peek
                  ? { x: `${lift.x + sign * (geom.gap / 2)}cqw`, y: `${lift.y}cqw`, scale: 1, rotate: sign * 2, rotateY: 0 }
                  : { x: `${geom.rest[i].x}cqw`, y: '0cqw', scale: geom.scale, rotate: geom.rest[i].rotate, rotateY: 180 }
              }
              transition={{ ...t, delay: peek && !reduce ? i * 0.04 : 0 }}
            >
              <div className="kyoto-pcard-face">
                <CardFace code={code} className="kyoto-card" alt={peek ? germanCardName(code) : ''} />
              </div>
              <div className="kyoto-pcard-face is-back" aria-hidden>
                <CardBack />
              </div>
            </motion.div>
          );
        })}
        <motion.span
          className="kyoto-muck-caption"
          style={{ left: `${lift.x}cqw`, top: `${lift.y}cqw` }}
          initial={false}
          animate={{ opacity: peek ? 1 : 0 }}
          transition={{ duration: reduce ? DUR.calm : DUR.enter, delay: peek && !reduce ? DUR.calm : 0 }}
          aria-hidden
        >
          Dein Fold
        </motion.span>
      </motion.div>
    </div>
    </SeatDeck>
  );
}
