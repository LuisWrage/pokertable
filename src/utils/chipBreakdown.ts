/**
 * Clay chips: one fixed colour per value, the values in play at a table, and piles as counted chips.
 *
 * A pile is never worked out again from its amount once it exists. What lies in a stack is what gets bet, and what
 * was bet is what lies in the pot (src/utils/chipLedger.ts), so no chip changes its colour on the way.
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
  /** Mixed column (more colours than the spot has columns): the value of every chip, bottom first. */
  mixed?: ChipDenomination[];
}

/** Looks of the i-th chip of a column, counted from the cloth. */
export function chipAt(col: ChipColumn, i: number): ClayChipVisual {
  const d = col.mixed?.[i];
  return d === undefined ? col.visual : KYOTO_CLAY_CHIPS[d];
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

function deterministicJitter(seed: number, index: number): number {
  const x = Math.sin(seed * 127.1 + index * 311.7) * 43758.5453;
  return Number((((x - Math.floor(x)) - 0.5) * 1.4).toFixed(2));
}

function column(d: ChipDenomination, count: number, seed: number): ChipColumn {
  return {
    denomination: d,
    visual: KYOTO_CLAY_CHIPS[d],
    count,
    offsetX: 0,
    offsetY: 0,
    jitters: Array.from({ length: count }, (_, idx) => deterministicJitter(seed + d, idx)),
  };
}

/** Columns close together, a little up and down like chips pushed there by hand. Low piles lie in one row (`flat`). */
function clustered(cols: ChipColumn[], flat = false): ChipColumn[] {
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
    col.offsetY = flat ? 0 : oy;
  });

  return cols;
}

/** Step of the − / + bar until a chip was clicked: the largest value that is not above the big blind. */
export function baseBettingDenom(bigBlind: number): ChipDenomination {
  const asc = [...CHIP_DENOMINATIONS].reverse();
  let base: ChipDenomination = asc[0] ?? 1;
  for (const d of asc) if (d <= Math.max(1, bigBlind)) base = d;
  return base;
}

/** Stack columns with a plausible share per value: bigger chips first, a few chips stay reserved for every smaller column. */
function stackColumns(available: number, denoms: readonly ChipDenomination[], seatIndex: number): ChipColumn[] {
  let rem = Math.max(0, Math.floor(available));
  return denoms.map((d, i) => {
    const reserve = denoms.slice(i + 1).reduce((sum, small) => sum + small * 4, 0);
    const count = Math.max(1, Math.min(7, Math.floor(Math.max(0, rem - reserve) / d)));
    rem = Math.max(0, rem - count * d);
    return column(d, count, seatIndex * 19 + 3);
  });
}

/* ---- One chip set per table: what lies in the stacks is what gets bet, and what was bet is what lies in the pot ---- */

/** Largest pile a spot has room for. */
export interface PileMax {
  columns: number;
  perColumn: number;
}
/** Collected pot on the 16:9 table; the portrait phone passes its own. */
export const POT_PILE_MAX: PileMax = { columns: 4, perColumn: 8 };
export const betSeed = (seatIndex: number): number => seatIndex * 31 + 7;
export const POT_SEED = 97;

/** How many chips of each value. */
export type ChipCount = Partial<Record<ChipDenomination, number>>;

/**
 * The chip values in play at a table, smallest first: from the largest chip that pays both blinds without change, up
 * to four in a row. 5/10 plays with 5, 25, 100 and 500, whatever a single bet or pot adds up to.
 */
export function tableChips(smallBlind: number, bigBlind: number): ChipDenomination[] {
  const asc = [...CHIP_DENOMINATIONS].reverse();
  const pays = (d: number) => smallBlind > 0 && bigBlind > 0 && smallBlind % d === 0 && bigBlind % d === 0;
  const start = asc.reduce((last, d, i) => (pays(d) ? i : last), 0);
  return asc.slice(start, start + 4);
}

/**
 * The values a stack is made of, largest first. With fewer columns than values the smallest ones are shown; a deep
 * stack swaps its middle values for the big ones but always keeps the chip it pays the blinds with.
 */
export function stackKinds(set: readonly ChipDenomination[], stack: number, maxColumns = 3): ChipDenomination[] {
  const third = set[2];
  const deep = set.length > maxColumns && third !== undefined && stack > third * 25;
  const kinds = deep ? [set[0], ...set.slice(set.length - (maxColumns - 1))] : set.slice(0, maxColumns);
  const paid = kinds.filter((d) => d <= stack);
  return (paid.length > 0 ? paid : kinds.slice(0, 1)).reverse();
}

/** A stack as one tight pile of the table's own chips. */
export function buildStackPile(stack: number, set: readonly ChipDenomination[], seatIndex = 0): ChipColumn[] {
  return stack > 0 ? clustered(stackColumns(stack, stackKinds(set, stack), seatIndex)) : [];
}

/**
 * The hero's own stack on the 16:9 table: one column per value, side by side as grab handles. `stack` decides which
 * values are there, `available` (without the chips already staged) how many of them. `pitch`: distance
 * of the columns in chip units, so a chip that leaves starts exactly on its column.
 */
export function buildHeroRow(
  available: number,
  stack: number,
  set: readonly ChipDenomination[],
  seatIndex: number,
  row: { columns: number; pitch: number },
): ChipColumn[] {
  if (available <= 0) return [];
  const kinds = stackKinds(set, stack, row.columns);
  const paid = kinds.filter((d) => d <= available);
  const cols = stackColumns(available, paid.length > 0 ? paid : kinds.slice(-1), seatIndex);
  cols.forEach((c, i) => {
    c.offsetX = (i - (cols.length - 1) / 2) * row.pitch;
  });
  return cols;
}

/** More chips than this are not counted out for one bet; then the two biggest values stand for it. */
const MAX_BET_CHIPS = 14;

/**
 * Chips a player pushes in for `amount`: at most two colours, exact where that takes a sensible number of chips.
 * `onTop`: chips already lying there; the colours they have are preferred, so a raised bet stays a clean pile.
 */
export function countChips(amount: number, kinds: readonly ChipDenomination[], onTop: ChipCount = {}): ChipCount {
  const desc = [...kinds].sort((a, b) => b - a);
  const smallest = desc[desc.length - 1] ?? 1;
  if (amount <= 0) return {};
  if (amount < smallest) return { [smallest]: 1 };
  let best: { chips: ChipCount; colours: number; n: number } | null = null;
  for (const [i, hi] of desc.entries()) {
    for (const lo of [undefined, ...desc.slice(i + 1)]) {
      const a = Math.floor(amount / hi);
      const b = lo === undefined ? 0 : (amount - a * hi) / lo;
      if (a === 0 || (lo === undefined ? a * hi !== amount : b === 0 || !Number.isInteger(b)) || a + b > MAX_BET_CHIPS) continue;
      const chips: ChipCount = lo === undefined ? { [hi]: a } : { [hi]: a, [lo]: b };
      const colours = Math.max(2, Object.keys(addChips(onTop, chips)).length);
      if (!best || colours < best.colours || (colours === best.colours && a + b < best.n)) best = { chips, colours, n: a + b };
    }
  }
  if (best) return best.chips;
  const out: ChipCount = {};
  let rem = amount;
  for (const d of desc) {
    const n = Math.floor(rem / d);
    if (n <= 0) continue;
    out[d] = n;
    rem -= n * d;
    if (Object.keys(out).length === 2) break;
  }
  return out;
}

export function addChips(a: ChipCount, b: ChipCount): ChipCount {
  const out: ChipCount = { ...a };
  for (const d of CHIP_DENOMINATIONS) if (b[d]) out[d] = (out[d] ?? 0) + b[d];
  return out;
}

const sizeOf = (c: ChipCount): number => CHIP_DENOMINATIONS.reduce((n, d) => n + (c[d] ?? 0), 0);
export const valueOf = (c: ChipCount): number => CHIP_DENOMINATIONS.reduce((n, d) => n + d * (c[d] ?? 0), 0);

/** The chips a drawn pile consists of. */
export function chipsIn(cols: readonly ChipColumn[]): ChipCount {
  const out: ChipCount = {};
  for (const c of cols) for (let i = 0; i < c.count; i++) out[c.mixed?.[i] ?? c.denomination] = (out[c.mixed?.[i] ?? c.denomination] ?? 0) + 1;
  return out;
}

/** `a` without `b` (never below zero). */
export function withoutChips(a: ChipCount, b: ChipCount): ChipCount {
  const out: ChipCount = {};
  for (const d of CHIP_DENOMINATIONS) {
    const n = (a[d] ?? 0) - (b[d] ?? 0);
    if (n > 0) out[d] = n;
  }
  return out;
}

/** Takes `amount` out of a pile, big chips first, without changing any. At least one chip stays. */
export function takeChips(from: ChipCount, amount: number): ChipCount {
  const taken: ChipCount = {};
  let left = sizeOf(from);
  let rem = amount;
  for (const d of CHIP_DENOMINATIONS) {
    const n = Math.min(from[d] ?? 0, Math.floor(rem / d), left - 1);
    if (n <= 0) continue;
    taken[d] = n;
    rem -= n * d;
    left -= n;
  }
  return taken;
}

/** Deals a pile out to several winners in proportion to their shares; everybody gets at least one chip. */
export function splitChips(chips: ChipCount, shares: readonly number[]): ChipCount[] {
  if (shares.length <= 1) return shares.map(() => chips);
  const total = shares.reduce((a, b) => a + b, 0) || 1;
  const out: ChipCount[] = shares.map(() => ({}));
  for (const d of CHIP_DENOMINATIONS) {
    let left = chips[d] ?? 0;
    if (left === 0) continue;
    const all = left;
    shares.forEach((share, i) => {
      const n = Math.min(left, Math.floor((all * share) / total));
      if (n > 0) out[i][d] = n;
      left -= n;
    });
    // The odd chips go to whoever has the fewest so far.
    for (; left > 0; left--) {
      const i = out.reduce((min, c, k) => (sizeOf(c) < sizeOf(out[min]) ? k : min), 0);
      out[i][d] = (out[i][d] ?? 0) + 1;
    }
  }
  const any = CHIP_DENOMINATIONS.filter((d) => chips[d]).at(-1);
  return out.map((c) => (sizeOf(c) > 0 || any === undefined ? c : { [any]: 1 }));
}

/**
 * Counted chips as columns: one colour per column, big values left. When a spot has fewer columns than colours, the
 * biggest values share the first column, the biggest on top where it is seen; no colour is ever exchanged.
 */
export function pileColumns(chips: ChipCount, max: PileMax, seed: number): ChipColumn[] {
  const kinds = CHIP_DENOMINATIONS.filter((d) => (chips[d] ?? 0) > 0);
  const shared = kinds.slice(0, Math.min(max.perColumn, Math.max(1, kinds.length - max.columns + 1)));
  const single = kinds.slice(shared.length, shared.length + max.columns - 1);
  const cols = single.map((d) => column(d, Math.min(chips[d]!, max.perColumn), seed));
  if (shared.length === 1) cols.unshift(column(shared[0], Math.min(chips[shared[0]]!, max.perColumn), seed));
  else if (shared.length > 1) {
    const mixed: ChipDenomination[] = [];
    shared.forEach((d, i) => {
      const room = max.perColumn - mixed.length - (shared.length - 1 - i);
      for (let n = Math.min(chips[d]!, room); n > 0; n--) mixed.unshift(d);
    });
    cols.unshift({ ...column(shared[0], mixed.length, seed), mixed });
  }
  return clustered(cols, max.perColumn <= 2);
}

/** Vertical step from chip to chip, in chip units (table.css, .kyoto-chip-disc). */
const CHIP_STEP = 2.6;

/**
 * Where the chips of a moving column belong inside a resting pile: on the column of their own colour, on top of the
 * chips that are not theirs. A pile that starts and lands there neither jumps nor rearranges.
 */
export function placeIn(col: ChipColumn, pile: readonly ChipColumn[] | undefined): { x: number; y: number } {
  const d = col.denomination;
  const host = pile?.find((c) => (c.mixed ? c.mixed.includes(d) : c.denomination === d));
  if (!host) return { x: col.offsetX, y: col.offsetY };
  const top = host.mixed ? host.mixed.lastIndexOf(d) + 1 : host.count;
  return { x: host.offsetX, y: host.offsetY - CHIP_STEP * Math.max(0, top - col.count) };
}
