import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { motion, useReducedMotion, type Easing, type Transition } from 'framer-motion';
import type { CardCode } from '../../types/protocol';
import { soundEngine } from '../../audio/soundEngine';
import { useRasterAsset } from '../../hooks/useRasterAsset';
import { cardSrc } from '../common/game';
import { MiniBack } from './PtCard';
import {
  FOLD_EASE,
  FOLD_SHADOW,
  FOLD_SWEEP_EASE,
  HERO_FOLD,
  HERO_FOLD_LAND_SCALE,
  HERO_FOLD_SWEEP_SCALE,
  OPP_FOLD,
  REDUCED_FOLD,
  heroCardThrow,
  heroFoldTotal,
  oppFoldTotal,
  oppMuck,
  type Pt,
} from '../../utils/foldThrow';

const cqw = (n: number) => `${n}cqw`;

function Back() {
  const back = useRasterAsset('cardBack');
  return back ? (
    <img className="kyoto-card kyoto-card-back" src={back} alt="" draggable={false} />
  ) : (
    <div className="kyoto-card kyoto-card-back-css" aria-hidden />
  );
}

/** Calls `onDone` once the whole choreography has run; every handle is cleared on unmount (new hand, leave). */
function useFoldTimers(totalS: number, onDone: () => void, foldSound: boolean) {
  const done = useRef(onDone);
  done.current = onDone;
  const voiced = useRef(false);
  useEffect(() => {
    // Hero only: one cardFold take (paper whoosh, half turn, felt landing) starts with the throw itself.
    if (foldSound && !voiced.current) {
      voiced.current = true;
      soundEngine.play('cardFold');
    }
    const timers: number[] = [];
    timers.push(window.setTimeout(() => done.current(), totalS * 1000 + 40));
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [totalS, foldSound]);
}

interface HeroProps {
  /** The hero's two cards at the fold (null renders a back on the front face too). */
  cards: Array<CardCode | null>;
  /** Drag release offset (px) when the fold came from drag-to-fold. */
  release: Pt | null;
  /** Offset (cqw) of the hero cards anchor to the table centre. */
  toCentre: Pt;
  onDone: () => void;
}

/**
 * Hero fold: each card is a real double-faced 3D card (perspective 900px, preserve-3d, washi face + kumiko back,
 * both backface-hidden). It turns 180deg onto its back while it is thrown onto the felt in front of the hero,
 * lands flat with a tight floor shadow, rests 380ms and is swept on into the muck.
 *
 * Layers per card (outer -> inner) so every motion keeps its own timing and unit:
 * release (px, drag hand-over) -> path (cqw flight) -> sweep (cqw, ease-in) -> pose (turn + height scale)
 * -> fade (sweep scale + opacity) -> perspective -> shadow plate + flip body.
 */
export function HeroFoldThrow({ cards, release, toCentre, onDone }: HeroProps) {
  const reduce = !!useReducedMotion();
  const total = heroFoldTotal(reduce);
  useFoldTimers(total, onDone, true);
  // Frozen at the fold: later renders (state ticks) never re-target a running throw.
  const [plans] = useState(() => [heroCardThrow(0, release, toCentre), heroCardThrow(1, release, toCentre)]);

  return (
    <div className="pt-cards kyoto-fold-throw is-hero" data-qa="hero-fold-throw" aria-hidden>
      {plans.map((p, i) => {
        const code = cards[i] ?? null;
        const sign = i === 0 ? -1 : 1;
        const flight = { duration: HERO_FOLD.flight, delay: p.delay, ease: FOLD_EASE };
        const sweepAt = p.delay + HERO_FOLD.flight + HERO_FOLD.rest;
        const sweep = { duration: HERO_FOLD.sweep, delay: sweepAt, ease: FOLD_SWEEP_EASE };
        const r = release ?? { x: 0, y: 0 };
        return (
          <motion.div
            key={i}
            className="kyoto-fold-slot"
            style={{ '--i': sign * 0.5 } as CSSProperties}
            initial={{ x: r.x, y: r.y }}
            animate={reduce ? { x: r.x, y: r.y } : { x: p.releaseX[p.releaseX.length - 1], y: 0 }}
            transition={reduce ? { duration: 0 } : flight}
          >
            <motion.div
              className="kyoto-fold-layer"
              initial={{ x: '0cqw', y: '0cqw' }}
              animate={reduce ? { x: '0cqw', y: '0cqw' } : { x: cqw(p.x[4]), y: cqw(p.y[4]) }}
              transition={reduce ? { duration: 0 } : flight}
            >
              <motion.div
                className="kyoto-fold-layer"
                initial={{ x: '0cqw', y: '0cqw' }}
                animate={reduce ? { x: '0cqw', y: '0cqw' } : { x: cqw(p.x[5] - p.x[4]), y: cqw(p.y[5] - p.y[4]) }}
                transition={reduce ? { duration: 0 } : sweep}
              >
                <motion.div
                  className="kyoto-fold-layer"
                  initial={{ rotate: 0, scale: 1 }}
                  animate={reduce ? { rotate: 0, scale: 1 } : { rotate: p.rotate[3], scale: [1, 1.06, HERO_FOLD_LAND_SCALE] }}
                  transition={
                    reduce
                      ? { duration: 0 }
                      : {
                          rotate: flight,
                          scale: { duration: HERO_FOLD.flight, delay: p.delay, times: [0, HERO_FOLD.peakAt, 1], ease: ['easeOut', FOLD_EASE] },
                        }
                  }
                >
                  <motion.div
                    className="kyoto-fold-layer"
                    initial={{ opacity: 1, scale: 1 }}
                    animate={reduce ? { opacity: 0 } : { opacity: 0, scale: HERO_FOLD_SWEEP_SCALE / HERO_FOLD_LAND_SCALE, rotate: sign * 2 }}
                    transition={reduce ? { duration: REDUCED_FOLD.fade, delay: REDUCED_FOLD.flip, ease: 'easeOut' } : sweep}
                  >
                    <div className="kyoto-fold-persp">
                      <motion.div
                        className="kyoto-fold-shadow"
                        initial={{ boxShadow: FOLD_SHADOW.rest }}
                        animate={reduce ? { boxShadow: FOLD_SHADOW.rest } : { boxShadow: [FOLD_SHADOW.rest, FOLD_SHADOW.peak, FOLD_SHADOW.flat, FOLD_SHADOW.flat] }}
                        transition={
                          reduce
                            ? { duration: 0 }
                            : { duration: HERO_FOLD.flight, delay: p.delay, times: [0, HERO_FOLD.peakAt, HERO_FOLD.touchAt, 1], ease: 'easeInOut' }
                        }
                      />
                      <motion.div
                        className="kyoto-fold-body"
                        initial={{ rotateY: 0, rotateX: 0 }}
                        animate={reduce ? { rotateY: 180 } : { rotateY: p.flip.rotateY, rotateX: p.flip.rotateX }}
                        transition={
                          reduce
                            ? { duration: REDUCED_FOLD.flip, ease: 'easeInOut' }
                            : { duration: p.flip.duration, delay: p.delay, times: p.flip.times, ease: FOLD_EASE }
                        }
                      >
                        <div className="kyoto-pcard-face">
                          {code ? <img className="kyoto-card" src={cardSrc(code)} alt="" draggable={false} /> : <Back />}
                        </div>
                        <div className="kyoto-pcard-face is-back">
                          <Back />
                        </div>
                      </motion.div>
                    </div>
                  </motion.div>
                </motion.div>
              </motion.div>
            </motion.div>
          </motion.div>
        );
      })}
    </div>
  );
}

interface OppProps {
  /** Offset (cqw) of the seat's cards anchor to the table centre. */
  toCentre: Pt;
  /** Resting tilt of the pair at the seat (deg), mirrored per card. */
  tilt: number;
  onDone: () => void;
}

/** Opponent fold: the face-down pair glides onto the felt toward the centre (340ms), rests (180ms), fades (200ms). */
export function OppFoldMuck({ toCentre, tilt, onDone }: OppProps) {
  const reduce = !!useReducedMotion();
  useFoldTimers(oppFoldTotal(reduce), onDone, false);
  const [plans] = useState(() => [oppMuck(toCentre, -1), oppMuck(toCentre, 1)]);
  return (
    <div className="pt-cards pt-cards--opp kyoto-fold-throw is-opp" data-qa="opp-fold-muck" aria-hidden>
      {plans.map((p, i) => {
        const sign = i === 0 ? -1 : 1;
        const t: Transition = reduce
          ? { duration: REDUCED_FOLD.fade, ease: 'easeOut' }
          : { duration: p.duration, times: p.times, ease: [[...FOLD_EASE] as Easing, 'linear', 'easeOut'] };
        return (
          <motion.div
            key={i}
            className="kyoto-fold-slot"
            style={{ '--i': sign * 0.5 } as CSSProperties}
            initial={{ x: '0cqw', y: '0cqw', rotate: sign * tilt, opacity: 1 }}
            animate={
              reduce
                ? { opacity: 0 }
                : { x: p.x.map(cqw), y: p.y.map(cqw), rotate: p.rotate.map((d) => sign * tilt + d), opacity: p.opacity }
            }
            transition={t}
          >
            <motion.div
              className="kyoto-fold-shadow"
              initial={{ boxShadow: FOLD_SHADOW.rest }}
              animate={{ boxShadow: reduce ? FOLD_SHADOW.rest : FOLD_SHADOW.flat }}
              transition={{ duration: reduce ? 0 : OPP_FOLD.glide, ease: FOLD_EASE }}
            />
            <MiniBack />
          </motion.div>
        );
      })}
    </div>
  );
}
