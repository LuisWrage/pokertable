import type { CardCode } from '../../shared/types/protocol';

/**
 * Physical fold choreography: pure timing, geometry and lifecycle rules (no React, no DOM), so the throw can be
 * unit tested (tests/foldThrow.test.ts).
 *
 * Hero: real 180deg turn onto the kumiko back while the pair slides onto the free felt in front of the hero,
 * lands flat, rests, then is swept toward the table centre and removed.
 * Opponents: their cards are face down anyway, so a calm muck glide toward the centre, a short rest and a fade.
 *
 * Lifecycle invariants:
 * 1. A throw only starts on a real transition inside ONE hand: the pair was on the felt and the seat is folded now.
 *    Mounting into an already folded seat (reload, reconnect, late join) never throws anything.
 * 2. A throw belongs to its handId. A new hand, a room reset or the seat leaving drops it at once.
 * 3. Drag-to-fold hands over the exact release offset: the throw starts there, never back at the seat.
 */

/* ------------------------------------------ timing (s) ----------------------------------------- */

/** One organic ease for flight, flip and glide. */
export const FOLD_EASE = [0.22, 1, 0.36, 1] as const;
/** Sweep into the muck accelerates away (ease-in). */
export const FOLD_SWEEP_EASE = [0.42, 0, 1, 1] as const;

export const HERO_FOLD = {
  /** Throw + landing of one card. */
  flight: 0.44,
  /** Card 2 leaves this much after card 1. */
  stagger: 0.045,
  /** The 180deg turn is done by then (inside the flight). */
  flip: 0.27,
  /** Height peak of the arc (share of the flight). */
  peakAt: 0.35,
  /** Touch-down: from here the shadow snaps flat (share of the flight). */
  touchAt: 0.85,
  /** Lying still, face down, on the felt. */
  rest: 0.38,
  /** Swept on into the muck. */
  sweep: 0.26,
  /** Soft felt tap after the turn starts. */
  feltTapDelay: 0.26,
} as const;

export const OPP_FOLD = { glide: 0.34, rest: 0.18, fade: 0.2 } as const;

/** prefers-reduced-motion: no throw, a quiet turn onto the back, then a fade. */
export const REDUCED_FOLD = { flip: 0.18, fade: 0.22 } as const;

/** Whole hero throw (s), last card included. */
export function heroFoldTotal(reduce: boolean): number {
  if (reduce) return REDUCED_FOLD.flip + REDUCED_FOLD.fade;
  return HERO_FOLD.stagger + HERO_FOLD.flight + HERO_FOLD.rest + HERO_FOLD.sweep;
}

/** Whole opponent muck (s). */
export function oppFoldTotal(reduce: boolean): number {
  return reduce ? REDUCED_FOLD.fade : OPP_FOLD.glide + OPP_FOLD.rest + OPP_FOLD.fade;
}

/* ----------------------------------------- geometry -------------------------------------------- */

export interface Pt {
  x: number;
  y: number;
}

/** Reference stage width the px values of the spec were measured at (1cqw = 14.4px). */
export const REF_STAGE_PX = 1440;
export const pxToCqw = (px: number) => (px / REF_STAGE_PX) * 100;

/**
 * Upward travel onto the felt in front of the hero (cqw, so it scales with the stage): ~91px at 1440 (desktop),
 * ~53px on a phone in landscape (844px). The landed pair's top edge stays below the board row in every 2..9 layout.
 */
export const HERO_FOLD_RISE_CQW = 6.3;
/**
 * Drift to the left (cqw): the hero cards sit at x 43.3% and the pot plate starts at ~45% on the same row as the
 * landing, so the pair lands clearly left of the pot label (and below the board), never on either.
 */
export const HERO_FOLD_DRIFT_CQW = -2.2;
/** Size on the felt (table perspective) and after the sweep. */
export const HERO_FOLD_LAND_SCALE = 0.68;
export const HERO_FOLD_SWEEP_SCALE = 0.58;
/** Sweep toward the table centre (px at 1440). */
export const HERO_FOLD_SWEEP_PX = 24;

/** Fan of the live hero pair (cqw, mirrors HOLE_GEOMETRY.hero.fan): the throw closes it, the pair lands together. */
export const HERO_FAN_CQW = 5.85;

/** Natural, slightly scattered landing of the two cards (px at 1440 and degrees). */
export const HERO_FOLD_LANDING = [
  { x: -12, y: 0, rotate: -11 },
  { x: 10, y: 6, rotate: 6 },
] as const;

/** Part of the horizontal throw impulse of a drag release that carries into the landing (px). */
export function releaseImpulseX(releaseX: number): number {
  return Math.max(-28, Math.min(28, releaseX * 0.25));
}

/** Opponent muck: glide toward the centre (cqw, ~35px at 1440) with a light natural turn. */
export const OPP_FOLD_GLIDE_CQW = 2.4;
export const OPP_FOLD_TURN_DEG = 9;

/** Unit direction from a seat's cards toward the table centre (`toCentre` = offset seat -> centre). */
export function towardCentre(toCentre: Pt): Pt {
  const len = Math.hypot(toCentre.x, toCentre.y);
  return len > 0 ? { x: toCentre.x / len, y: toCentre.y / len } : { x: 0, y: -1 };
}

/* ------------------------------------- shadows (2.5D height) ----------------------------------- */

export const FOLD_SHADOW = {
  rest: '0 5px 12px rgba(0, 0, 0, 0.46)',
  peak: '0 16px 24px rgba(0, 0, 0, 0.36)',
  flat: '0 2px 5px rgba(0, 0, 0, 0.52)',
  gone: '0 2px 5px rgba(0, 0, 0, 0)',
} as const;

/* ---------------------------------------- keyframes -------------------------------------------- */

export interface HeroCardThrow {
  /** Seconds before this card leaves. */
  delay: number;
  /** Whole timeline of this card (s) and the keyframe times (0..1) shared by every track. */
  duration: number;
  times: number[];
  /** Release layer (px): from the drag release offset to the carried impulse. */
  releaseX: number[];
  releaseY: number[];
  /** Path layer (cqw) and its transforms. */
  x: number[];
  y: number[];
  rotate: number[];
  scale: number[];
  opacity: number[];
  boxShadow: string[];
  /** Flip body: own (shorter) timeline inside the flight. */
  flip: { duration: number; rotateY: number[]; rotateX: number[]; times: number[] };
}

/**
 * Keyframes of hero card `index` (0 | 1). `release` = drag offset (px) at the fold release, null for a fold by
 * button, shortcut or timeout. `toCentre` = offset (cqw) of the hero cards anchor to the table centre.
 */
export function heroCardThrow(index: 0 | 1, release: Pt | null, toCentre: Pt): HeroCardThrow {
  const F = HERO_FOLD;
  const land = HERO_FOLD_LANDING[index];
  const impulse = release ? releaseImpulseX(release.x) : 0;
  // Each card starts in its fan slot (±fan/2); both land around one spot, scattered by the landing offsets.
  const closeFan = (index === 0 ? 1 : -1) * (HERO_FAN_CQW / 2);
  const lx = closeFan + HERO_FOLD_DRIFT_CQW + pxToCqw(land.x);
  const ly = -HERO_FOLD_RISE_CQW + pxToCqw(land.y);
  const dir = towardCentre({ x: toCentre.x - lx, y: toCentre.y - ly });
  const sweep = pxToCqw(HERO_FOLD_SWEEP_PX);
  const sx = lx + dir.x * sweep;
  const sy = ly + dir.y * sweep;

  const delay = index * F.stagger;
  const duration = F.flight + F.rest + F.sweep;
  const at = (s: number) => Math.min(1, s / duration);
  const tPeak = at(F.flight * F.peakAt);
  const tTouch = at(F.flight * F.touchAt);
  const tLand = at(F.flight);
  const tRestEnd = at(F.flight + F.rest);
  const times = [0, tPeak, tTouch, tLand, tRestEnd, 1];

  // Path along the arc: mostly forward by the peak (fast start of the ease), settled at the touch-down.
  const arc = [0, 0.62, 0.97, 1, 1];
  return {
    delay,
    duration,
    times,
    releaseX: [release?.x ?? 0, release ? impulse * 0.75 : 0, impulse, impulse, impulse, impulse],
    releaseY: [release?.y ?? 0, release ? release.y * 0.25 : 0, 0, 0, 0, 0],
    x: [...arc.map((k) => lx * k), sx],
    y: [...arc.map((k) => ly * k), sy],
    rotate: [0, land.rotate * 0.6, land.rotate, land.rotate, land.rotate, land.rotate + Math.sign(land.rotate) * 2],
    scale: [1, 1.06, HERO_FOLD_LAND_SCALE + 0.01, HERO_FOLD_LAND_SCALE, HERO_FOLD_LAND_SCALE, HERO_FOLD_SWEEP_SCALE],
    opacity: [1, 1, 1, 1, 1, 0],
    boxShadow: [FOLD_SHADOW.rest, FOLD_SHADOW.peak, FOLD_SHADOW.flat, FOLD_SHADOW.flat, FOLD_SHADOW.flat, FOLD_SHADOW.gone],
    flip: { duration: F.flip, rotateY: [0, 180], rotateX: [0, 16, 0], times: [0, 0.5, 1] },
  };
}

export interface OppCardMuck {
  duration: number;
  times: number[];
  x: number[];
  y: number[];
  rotate: number[];
  opacity: number[];
}

/** Opponent muck of the face-down pair: glide (340ms), rest (180ms), fade (200ms). */
export function oppMuck(toCentre: Pt, side: -1 | 1): OppCardMuck {
  const dir = towardCentre(toCentre);
  const duration = oppFoldTotal(false);
  const tGlide = OPP_FOLD.glide / duration;
  const tRest = (OPP_FOLD.glide + OPP_FOLD.rest) / duration;
  const gx = dir.x * OPP_FOLD_GLIDE_CQW;
  const gy = dir.y * OPP_FOLD_GLIDE_CQW;
  return {
    duration,
    times: [0, tGlide, tRest, 1],
    x: [0, gx, gx, gx],
    y: [0, gy, gy, gy],
    rotate: [0, side * OPP_FOLD_TURN_DEG, side * OPP_FOLD_TURN_DEG, side * OPP_FOLD_TURN_DEG],
    opacity: [1, 1, 1, 0],
  };
}

/* ----------------------------------------- lifecycle ------------------------------------------- */

export interface SeatCardsSnapshot {
  handId: string;
  /** The pair is on the felt (dealt, not folded). */
  visible: boolean;
  folded: boolean;
}

export interface FoldThrowRun {
  handId: string;
  kind: 'hero' | 'opp';
  /** Hero: the face-up cards at the moment of the fold (null = back). Opponents: always backs. */
  cards: Array<CardCode | null>;
  /** Drag release offset (px) when the fold came from drag-to-fold. */
  release: Pt | null;
}

/** True exactly on the render where a pair that was on the felt of THIS hand gets folded. */
export function foldStarted(prev: SeatCardsSnapshot | null, next: SeatCardsSnapshot): boolean {
  if (!prev) return false;
  return prev.handId === next.handId && prev.visible && !prev.folded && next.folded;
}

/** Next throw state for this seat. A run of another hand is dropped at once. */
export function nextFoldRun(
  run: FoldThrowRun | null,
  prev: SeatCardsSnapshot | null,
  next: SeatCardsSnapshot,
  start: Omit<FoldThrowRun, 'handId'>,
): FoldThrowRun | null {
  const live = run && run.handId === next.handId ? run : null;
  if (foldStarted(prev, next)) return { ...start, handId: next.handId };
  return live;
}

/** Render gate: a run is only shown for the hand it belongs to. */
export function foldRunForHand(run: FoldThrowRun | null, handId: string): FoldThrowRun | null {
  return run && run.handId === handId ? run : null;
}
