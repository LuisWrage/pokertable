/**
 * Colour of the turn timer ring from the share of turn time left (1 = just started, 0 = time is up):
 * white, then a seamless linear RGB blend white -> warm yellow -> kyoto orange -> crimson red towards the end.
 *
 *   1.00 .. 0.55  #FFFFFF
 *   0.55 .. 0.34  #FFFFFF -> #F3D25B
 *   0.34 .. 0.16  #F3D25B -> #E67E2B
 *   0.16 .. 0.00  #E67E2B -> #D93830
 */
export interface TurnTimerColor {
  r: number;
  g: number;
  b: number;
  /** `rgb(r, g, b)` for SVG stroke / CSS. */
  css: string;
  /** Soft two-step glow in the same colour. */
  glow: string;
  /** Finer, more controlled glow for the thin phone tile ring. */
  glowFine: string;
}

type Rgb = readonly [number, number, number];

const WHITE: Rgb = [0xff, 0xff, 0xff];
const YELLOW: Rgb = [0xf3, 0xd2, 0x5b];
const ORANGE: Rgb = [0xe6, 0x7e, 0x2b];
const RED: Rgb = [0xd9, 0x38, 0x30];

/** Colour stops from the end of the turn (0) to the start (1). */
const STOPS: ReadonlyArray<readonly [number, Rgb]> = [
  [0, RED],
  [0.16, ORANGE],
  [0.34, YELLOW],
  [0.55, WHITE],
  [1, WHITE],
];

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function getTurnTimerColor(progress: number): TurnTimerColor {
  const p = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 1;
  let rgb: Rgb = WHITE;
  for (let i = 1; i < STOPS.length; i++) {
    const [p1, c1] = STOPS[i]!;
    const [p0, c0] = STOPS[i - 1]!;
    if (p <= p1) {
      rgb = mix(c0, c1, p1 === p0 ? 0 : (p - p0) / (p1 - p0));
      break;
    }
  }
  const [r, g, b] = rgb.map((v) => Math.round(v)) as [number, number, number];
  return {
    r,
    g,
    b,
    css: `rgb(${r}, ${g}, ${b})`,
    glow: `drop-shadow(0 0 5px rgba(${r}, ${g}, ${b}, 0.58)) drop-shadow(0 0 11px rgba(${r}, ${g}, ${b}, 0.26))`,
    glowFine: `drop-shadow(0 0 3px rgba(${r}, ${g}, ${b}, 0.42))`,
  };
}

/** Below this share of time left the ring pulses at the fast tempo. */
export const TURN_TIMER_FAST_PULSE = 0.2;
