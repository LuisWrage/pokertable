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
  /** Clay and rim marks as the sprite shows them: painted under the picture (see `chipDiscVars`). */
  face: string;
  mark: string;
  /** The sprite fills its box; the others leave room at the right and the bottom. */
  fullSprite?: boolean;
}

/**
 * Colours of one chip for CSS. A chip is never only its shadow: until the browser has painted the sprite (iPhone:
 * every pile that starts to move is a new picture), the disc below shows the same clay and rim marks.
 */
export function chipDiscVars(visual: ClayChipVisual): Record<'--edge' | '--edge-shadow' | '--face' | '--mark' | '--fit', string> {
  return {
    '--edge': visual.edgeColor,
    '--edge-shadow': visual.edgeShadow,
    '--face': visual.face,
    '--mark': visual.mark,
    '--fit': visual.fullSprite ? '3% 3.6% 3.6% 3%' : '3.2% 11.3% 11.3% 3.2%',
  };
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
    face: '#C4AF90',
    mark: '#34373D',
    fullSprite: true,
  },
  500: {
    denomination: 500,
    label: '500',
    webpSrc: '/assets/chips/clay-500.webp',
    svgFallbackSrc: '/assets/chips/chip-500.svg',
    edgeColor: '#2B3E54',
    edgeShadow: '#162130',
    face: '#435566',
    mark: '#DCD2BE',
  },
  100: {
    denomination: 100,
    label: '100',
    webpSrc: '/assets/chips/clay-100.webp',
    svgFallbackSrc: '/assets/chips/chip-100.svg',
    edgeColor: '#22252B',
    edgeShadow: '#0F1115',
    face: '#444546',
    mark: '#DCC9B0',
  },
  25: {
    denomination: 25,
    label: '25',
    webpSrc: '/assets/chips/clay-25.webp',
    svgFallbackSrc: '/assets/chips/chip-25.svg',
    edgeColor: '#3A5348',
    edgeShadow: '#20312A',
    face: '#6D7C69',
    mark: '#DDD4C2',
  },
  5: {
    denomination: 5,
    label: '5',
    webpSrc: '/assets/chips/clay-5.webp',
    svgFallbackSrc: '/assets/chips/chip-5.svg',
    edgeColor: '#8F3628',
    edgeShadow: '#581D14',
    face: '#A85B43',
    mark: '#D1C6B5',
  },
  1: {
    denomination: 1,
    label: '1',
    webpSrc: '/assets/chips/clay-1.webp',
    svgFallbackSrc: '/assets/chips/chip-1.svg',
    edgeColor: '#C7BEAE',
    edgeShadow: '#8B8376',
    face: '#DAD1BF',
    mark: '#393F42',
  },
};

/** Fixed chip values, largest first (the single place to change the chip set). */
export const CHIP_DENOMINATIONS: readonly ChipDenomination[] = [1000, 500, 100, 25, 5, 1];
const DENOMS = CHIP_DENOMINATIONS;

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

  return clustered(cols);
}

/** Organic tight triangular/horizontal cluster offsets. */
function clustered(cols: ChipColumn[]): ChipColumn[] {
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

/** `maxPerColumn` 2 = compact pile for the thin band between betting line and board (`betCompact` slots). */
export function buildStreetBetChips(bet: number, seatIndex = 0, maxPerColumn = 6): ChipColumn[] {
  return breakdown(bet, 2, maxPerColumn, seatIndex * 31 + 7);
}

/** `max`: smaller pile where the cloth around the pot is narrow (portrait phone). */
export function buildCenterPotChips(pot: number, max: { columns: number; perColumn: number } = { columns: 4, perColumn: 8 }): ChipColumn[] {
  return breakdown(pot, max.columns, max.perColumn, 97);
}

/** Smallest chip the hero bets with at this blind level: the largest denomination <= big blind. */
export function baseBettingDenom(bigBlind: number): ChipDenomination {
  const asc = [...CHIP_DENOMINATIONS].reverse();
  let base: ChipDenomination = asc[0] ?? 1;
  for (const d of asc) if (d <= Math.max(1, bigBlind)) base = d;
  return base;
}

/**
 * Denominations the hero can grab while betting: up to `maxColumns` consecutive chips starting at the
 * blind-level base chip, each only while the hero can still afford one. Largest first.
 */
export function heroBettingDenoms(bigBlind: number, available: number, maxColumns = 4): ChipDenomination[] {
  const asc = [...CHIP_DENOMINATIONS].reverse();
  const start = asc.indexOf(baseBettingDenom(bigBlind));
  return asc
    .slice(Math.max(0, start), Math.max(0, start) + maxColumns)
    .filter((d) => d <= available)
    .reverse();
}

/**
 * Hero's own stack as interactive betting columns (one column per denomination of heroBettingDenoms).
 * Each column holds a plausible share of the stack: bigger chips first, while a few chips stay reserved for
 * every smaller column so all columns read as real piles. Column offsets are set by the CSS row layout.
 */
export function buildHeroStackChips(available: number, bigBlind: number, seatIndex = 0, maxColumns = 4): ChipColumn[] {
  const denoms = heroBettingDenoms(bigBlind, Math.floor(available), maxColumns);
  let rem = Math.max(0, Math.floor(available));
  return denoms.map((d, i) => {
    const reserve = denoms.slice(i + 1).reduce((sum, small) => sum + small * 4, 0);
    const count = Math.max(1, Math.min(7, Math.floor(Math.max(0, rem - reserve) / d)));
    rem = Math.max(0, rem - count * d);
    return {
      denomination: d,
      visual: KYOTO_CLAY_CHIPS[d],
      count,
      offsetX: 0,
      offsetY: 0,
      jitters: Array.from({ length: count }, (_, idx) => deterministicJitter(seatIndex * 19 + 3 + d, idx)),
    };
  });
}

/** The hero's stack as one tight pile (phone): the same playable chips as on the desktop, clustered like a bet. */
export function buildHeroPile(stack: number, bigBlind: number, seatIndex = 0): ChipColumn[] {
  const cols = buildHeroStackChips(stack, bigBlind, seatIndex, 3);
  return cols.length > 0 ? clustered(cols) : buildPlayerStackChips(stack, seatIndex);
}
