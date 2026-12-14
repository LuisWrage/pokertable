/**
 * Kyoto Indigo — 2.5D Stoneware Clay Chip Breakdown Engine
 * Converts chip amounts into realistic physical chip columns rendered with
 * matte ceramic clay sprites (WebP primary, SVG fallback) + vertical 2.5D depth.
 */

export type ChipDenomination = 1000 | 500 | 100 | 25 | 5 | 1;

export interface ClayChipVisual {
  denomination: ChipDenomination;
  label: string;
  webpSrc: string;
  svgFallbackSrc: string;
  edgeColor: string;
  edgeShadow: string;
}

export interface ChipColumn {
  denomination: ChipDenomination;
  visual: ClayChipVisual;
  count: number;
  offsetX: number;
  offsetY: number;
  jitters: number[];
}

export const KYOTO_CLAY_CHIPS: Record<ChipDenomination, ClayChipVisual> = {
  1000: {
    denomination: 1000,
    label: '1K',
    webpSrc: '/assets/chips/clay-1000.webp',
    svgFallbackSrc: '/assets/chips/chip-1000.svg',
    edgeColor: '#A99270',
    edgeShadow: '#6E5B40',
  },
  500: {
    denomination: 500,
    label: '500',
    webpSrc: '/assets/chips/clay-500.webp',
    svgFallbackSrc: '/assets/chips/chip-500.svg',
    edgeColor: '#2B3E54',
    edgeShadow: '#162130',
  },
  100: {
    denomination: 100,
    label: '100',
    webpSrc: '/assets/chips/clay-100.webp',
    svgFallbackSrc: '/assets/chips/chip-100.svg',
    edgeColor: '#22252B',
    edgeShadow: '#0F1115',
  },
  25: {
    denomination: 25,
    label: '25',
    webpSrc: '/assets/chips/clay-25.webp',
    svgFallbackSrc: '/assets/chips/chip-25.svg',
    edgeColor: '#3A5348',
    edgeShadow: '#20312A',
  },
  5: {
    denomination: 5,
    label: '5',
    webpSrc: '/assets/chips/clay-5.webp',
    svgFallbackSrc: '/assets/chips/chip-5.svg',
    edgeColor: '#8F3628',
    edgeShadow: '#581D14',
  },
  1: {
    denomination: 1,
    label: '1',
    webpSrc: '/assets/chips/clay-1.webp',
    svgFallbackSrc: '/assets/chips/chip-1.svg',
    edgeColor: '#C7BEAE',
    edgeShadow: '#8B8376',
  },
};

const DENOMS: ChipDenomination[] = [1000, 500, 100, 25, 5, 1];

function deterministicJitter(seed: number, index: number): number {
  const x = Math.sin(seed * 127.1 + index * 311.7) * 43758.5453;
  return Number((((x - Math.floor(x)) - 0.5) * 1.4).toFixed(2));
}

function breakdown(amount: number, maxColumns: number, maxChipsPerColumn: number, seed: number): ChipColumn[] {
  if (amount <= 0) return [];
  let rem = Math.round(amount);
  const cols: ChipColumn[] = [];

  for (const d of DENOMS) {
    if (cols.length >= maxColumns) break;
    const rawCount = Math.floor(rem / d);
    if (rawCount <= 0) continue;
    rem -= rawCount * d;
    const count = Math.min(rawCount, maxChipsPerColumn);
    cols.push({
      denomination: d,
      visual: KYOTO_CLAY_CHIPS[d],
      count,
      offsetX: 0,
      offsetY: 0,
      jitters: Array.from({ length: count }, (_, idx) => deterministicJitter(seed + d, idx)),
    });
  }

  if (cols.length === 0) {
    cols.push({
      denomination: 1,
      visual: KYOTO_CLAY_CHIPS[1],
      count: 1,
      offsetX: 0,
      offsetY: 0,
      jitters: [0],
    });
  }

  // Organic tight triangular/horizontal cluster offsets
  const layouts: Record<number, Array<[number, number]>> = {
    1: [[0, 0]],
    2: [[-11, 1], [11, -1]],
    3: [[-19, 3], [0, -3], [19, 2]],
    4: [[-24, 3], [-8, -4], [9, 3], [24, -2]],
  };
  const pattern = layouts[Math.min(cols.length, 4)] ?? layouts[4];
  cols.forEach((col, i) => {
    const [ox, oy] = pattern[i] ?? [i * 18, 0];
    col.offsetX = ox;
    col.offsetY = oy;
  });

  return cols;
}

export function buildPlayerStackChips(stack: number, seatIndex = 0): ChipColumn[] {
  return breakdown(stack, 3, 7, seatIndex * 19 + 3);
}

export function buildStreetBetChips(bet: number, seatIndex = 0): ChipColumn[] {
  return breakdown(bet, 2, 6, seatIndex * 31 + 7);
}

export function buildCenterPotChips(pot: number): ChipColumn[] {
  return breakdown(pot, 4, 8, 97);
}
