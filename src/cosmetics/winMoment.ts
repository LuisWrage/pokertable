/**
 * Win moments: a short effect at the winner's stool. Rare on purpose, so it stays worth something: only a pot decided
 * at a showdown, or one of at least WIN_MOMENT_MIN_BB big blinds. Never longer than WIN_MOMENT_MS, only after the pot
 * was paid out, never over the board or any number (the effect lives on the stool).
 */
export const WIN_MOMENT_MIN_BB = 20;
/** One cherry petal (viewBox 0 0 24 24) and its three washi tones. */
export const PETAL_PATH = 'M12 1.5C16.8 4.2 19.6 9.4 18.6 14.6C17.6 19.2 14.6 22.2 12 22.6C9.4 22.2 6.4 19.2 5.4 14.6C4.4 9.4 7.2 4.2 12 1.5Z';
export const PETAL_TONES = ['#EBC6C8', '#DCA6AE', '#F4DEDA'] as const;
export const WIN_MOMENT_MS = 1500;

export function shouldPlayWinMoment(ev: { showdown?: boolean; amount: number }, bigBlind: number): boolean {
  if (ev.showdown) return true;
  return bigBlind > 0 && ev.amount >= WIN_MOMENT_MIN_BB * bigBlind;
}

/** Deterministic 0..1 sequence (mulberry32), so every client draws the same petals for the same win. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Petal {
  /** Start, middle and end offset from the stool centre, in stool widths. */
  sx: number; sy: number; mx: number; my: number; ex: number; ey: number;
  /** Total spin (deg), peak opacity, start delay (s), size (stool widths). */
  spin: number; opacity: number; delay: number; size: number;
  tone: 0 | 1 | 2;
}

/**
 * Cherry petals blown from the pot (direction dx/dy, a unit vector from the stool to the table centre) onto the
 * stool rim. Subtle: fewer and fainter petals.
 */
export function sakuraPetals(dx: number, dy: number, seed: number, subtle: boolean): Petal[] {
  const r = rng(seed);
  const n = subtle ? 5 : 12;
  const reach = 1.35;
  const px = -dy; // perpendicular for the spread
  const py = dx;
  const out: Petal[] = [];
  for (let i = 0; i < n; i++) {
    const spread = (r() - 0.5) * 0.9;
    const sx = dx * reach + px * spread;
    const sy = dy * reach + py * spread;
    // Land all around the rim. Petals for the far side wrap around the stool on the outside (a waypoint beside it),
    // so no petal ever crosses the cushion with name and stack.
    const face = Math.atan2(dy, dx);
    const u = r() - 0.5;
    const ang = face + u * Math.PI * 1.8;
    const rim = 0.47 + r() * 0.08;
    const ex = Math.cos(ang) * rim;
    const ey = Math.sin(ang) * rim;
    let mx: number;
    let my: number;
    if (Math.abs(u) * 1.8 > 0.3) {
      const side = face + Math.sign(u) * (Math.PI * 0.62);
      const out = 0.85 + r() * 0.12;
      mx = Math.cos(side) * out;
      my = Math.sin(side) * out;
    } else {
      // A curl in the middle of the path (wind), kept outside the stool.
      const curl = (r() - 0.5) * 0.4;
      mx = (sx + ex) / 2 + px * curl;
      my = (sy + ey) / 2 + py * curl;
    }
    out.push({
      sx, sy, mx, my, ex, ey,
      spin: (r() < 0.5 ? -1 : 1) * (160 + r() * 260),
      opacity: subtle ? 0.8 : 0.82 + r() * 0.16,
      delay: i * 0.035 + r() * 0.05,
      size: 0.15 + r() * 0.07,
      tone: (i % 3) as 0 | 1 | 2,
    });
  }
  return out;
}

/**
 * Ensō for the ink stroke: one brushed sumi circle on the light hinoki rim (viewBox 0 0 100 100, the stool image).
 * Pressed thick at the start, tapering dry towards the end; slightly irregular like a hand-drawn circle.
 */
export const ENSO = { cx: 50, cy: 50, r: 47.6, start: 205, sweep: 318 } as const;

export function ensoPath(): string {
  const { cx, cy, r, start, sweep } = ENSO;
  const n = 96;
  const outer: string[] = [];
  const inner: string[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = ((start + sweep * t) * Math.PI) / 180;
    const press = t < 0.07 ? 5 + 3.6 * (t / 0.07) : 8.6 - 6.6 * Math.pow(Math.max(0, (t - 0.5) / 0.5), 1.25);
    const rr = r + 0.55 * Math.sin(t * 9) - 1.1 * t;
    const half = press / 2;
    outer.push(`${(cx + (rr + half) * Math.cos(a)).toFixed(2)} ${(cy + (rr + half) * Math.sin(a)).toFixed(2)}`);
    inner.push(`${(cx + (rr - half) * Math.cos(a)).toFixed(2)} ${(cy + (rr - half) * Math.sin(a)).toFixed(2)}`);
  }
  return `M${outer.join('L')}L${inner.reverse().join('L')}Z`;
}

/** Centre line of the ensō, used to reveal it in brush direction (pathLength 100). */
export function ensoSpine(): string {
  const { cx, cy, r, start, sweep } = ENSO;
  const a0 = (start * Math.PI) / 180;
  const a1 = ((start + sweep) * Math.PI) / 180;
  const p = (a: number) => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
  return `M${p(a0)}A${r} ${r} 0 1 1 ${p(a1)}`;
}

/** Dry-brush streaks cut out of the tail (thin arcs along the last third). */
export function ensoStreaks(): string[] {
  const { cx, cy, r, start, sweep } = ENSO;
  return [
    { off: -1.8, from: 0.66, to: 1 },
    { off: 1.2, from: 0.76, to: 1 },
    { off: -0.3, from: 0.88, to: 1 },
  ].map(({ off, from, to }) => {
    const rr = r + off - 1.1 * ((from + to) / 2);
    const a0 = ((start + sweep * from) * Math.PI) / 180;
    const a1 = ((start + sweep * to + 4) * Math.PI) / 180;
    return `M${(cx + rr * Math.cos(a0)).toFixed(2)} ${(cy + rr * Math.sin(a0)).toFixed(2)}A${rr} ${rr} 0 0 1 ${(cx + rr * Math.cos(a1)).toFixed(2)} ${(cy + rr * Math.sin(a1)).toFixed(2)}`;
  });
}

/**
 * Goldnaht (kintsugi): a mended crack in gold runs along the top of the hinoki rim (the side facing the table), three
 * short branches cross the rim and one lone crack sits low on the right (viewBox 0 0 100 100, the stool image).
 * Fixed layout, so the rest picture in the Atelier and the moment at the table are the same seam.
 */
export interface GoldSeam {
  /** Long seam along the rim, drawn first (pathLength 100). */
  main: string;
  /** Short cracks across the rim, drawn after the main seam reaches them. */
  branches: string[];
}

export function goldSeam(): GoldSeam {
  const next = rng(0x9a1d);
  const at = (deg: number, r: number) => {
    const a = (deg * Math.PI) / 180;
    return [50 + r * Math.cos(a), 50 + r * Math.sin(a)] as const;
  };
  const fmt = ([x, y]: readonly [number, number]) => `${x.toFixed(2)} ${y.toFixed(2)}`;
  const main: (readonly [number, number])[] = [];
  const vertexDeg: number[] = [];
  // Hinoki band of the stool image: dark ring inside r 42, outer edge at r 49.6. The seam wanders gently inside it.
  for (let deg = 200; deg <= 322; ) {
    const t = (deg - 200) / 122;
    const r = 46.2 + 1.3 * Math.sin(t * 5.1 + 0.4) + (next() - 0.5) * 0.9;
    main.push(at(deg, r));
    vertexDeg.push(deg);
    deg += 3.5 + next() * 3;
  }
  const crack = (deg: number, from: number, to: number) => {
    const steps = 3;
    const pts = [at(deg, from)];
    for (let k = 1; k <= steps; k++) pts.push(at(deg + (next() - 0.5) * 5, from + ((to - from) * k) / steps));
    return `M${pts.map(fmt).join('L')}`;
  };
  const branchAt = (idx: number, outward: boolean) => {
    const deg = vertexDeg[idx];
    const [x, y] = main[idx];
    const r = Math.hypot(x - 50, y - 50);
    return crack(deg, r, outward ? 49.3 : 42.4);
  };
  const third = Math.floor(main.length / 3);
  return {
    main: `M${main.map(fmt).join('L')}`,
    branches: [branchAt(third, true), branchAt(third + 3, false), branchAt(main.length - 4, true), crack(62, 42.4, 49.3)],
  };
}
