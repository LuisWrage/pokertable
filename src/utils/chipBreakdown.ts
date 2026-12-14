/**
 * Converts any chip amount into realistic, visually balanced casino chip stacks
 * for Player Stacks, Street Bets, and the Center Pot.
 *
 * Uses the 6 existing SVG chip assets in `public/assets/chips/chip-{value}.svg`
 * and pairs each denomination with its authentic clay-edge rim color so stacked
 * chips render with tangible 3D thickness and subtle organic micro-offset.
 */

export type ChipDenom = 1000 | 500 | 100 | 25 | 5 | 1;

export interface ChipVisualSpec {
  value: ChipDenom;
  assetPath: string;
  /** Darker clay lip color rendered 2px below each chip for physical stack depth */
  edgeColor: string;
  accentColor: string;
}

export const CHIP_SPECS: Record<ChipDenom, ChipVisualSpec> = {
  1000: { value: 1000, assetPath: '/assets/chips/chip-1000.svg', edgeColor: '#6E490D', accentColor: '#F0D79A' },
  500:  { value: 500,  assetPath: '/assets/chips/chip-500.svg',  edgeColor: '#2E143A', accentColor: '#E9D19E' },
  100:  { value: 100,  assetPath: '/assets/chips/chip-100.svg',  edgeColor: '#0E0B09', accentColor: '#D6B570' },
  25:   { value: 25,   assetPath: '/assets/chips/chip-25.svg',   edgeColor: '#0C3520', accentColor: '#F2EADF' },
  5:    { value: 5,    assetPath: '/assets/chips/chip-5.svg',    edgeColor: '#661216', accentColor: '#F2EADF' },
  1:    { value: 1,    assetPath: '/assets/chips/chip-1.svg',    edgeColor: '#A69A86', accentColor: '#7E6E5D' },
};

const DENOMS_DESC: ChipDenom[] = [1000, 500, 100, 25, 5, 1];

export interface ChipColumn {
  denom: ChipDenom;
  spec: ChipVisualSpec;
  /** Visual chips stacked in this column (clamped for clean silhouette) */
  visualCount: number;
  /** Deterministic micro-offsets in px so stacks feel hand-stacked, not robotic */
  jitterX: number[];
}

export interface ChipStackLayout {
  totalAmount: number;
  columns: ChipColumn[];
}

/** Deterministic tiny horizontal jitter (-0.9px .. +0.9px) per chip */
function chipJitter(denom: number, index: number): number {
  const seed = Math.sin(denom * 12.9898 + (index + 1) * 78.233) * 43758.5453;
  const frac = seed - Math.floor(seed);
  return Number(((frac - 0.5) * 1.8).toFixed(2));
}

export interface BreakdownOptions {
  /** Max visual columns side-by-side (e.g., 3 for player stack, 4 for center pot, 2 for street bet) */
  maxColumns?: number;
  /** Max chips stacked vertically per column (e.g., 6 for player stack, 7 for center pot, 5 for street bet) */
  maxChipsPerColumn?: number;
}

/**
 * Breaks a chip amount into neat, realistic columns of stacked denominations.
 * Examples:
 * - Pot 30     -> 1x [25], 1x [5]
 * - Bet 15     -> 3x [5]
 * - Stack 990  -> 1x [500], 4x [100], 3x [25] (capped cleanly to 3 columns)
 */
export function buildChipStackLayout(
  amount: number,
  options: BreakdownOptions = {}
): ChipStackLayout {
  const safeAmount = Math.max(0, Math.floor(amount));
  const maxColumns = options.maxColumns ?? 3;
  const maxChipsPerColumn = options.maxChipsPerColumn ?? 6;

  if (safeAmount === 0) {
    return { totalAmount: 0, columns: [] };
  }

  let remaining = safeAmount;
  const rawCounts: Array<{ denom: ChipDenom; count: number }> = [];

  for (const denom of DENOMS_DESC) {
    const count = Math.floor(remaining / denom);
    if (count > 0) {
      rawCounts.push({ denom, count });
      remaining -= count * denom;
    }
  }

  // Keep highest-value denominations first so visual weight accurately reflects stack size
  const selected = rawCounts.slice(0, maxColumns);

  // If a player has a huge stack (e.g., 5000 = 5x 1000) and only 1 denom, split tall piles cleanly if room
  const expanded: Array<{ denom: ChipDenom; visualCount: number }> = [];
  for (const item of selected) {
    if (item.count > maxChipsPerColumn && selected.length < maxColumns) {
      const firstCol = maxChipsPerColumn;
      const secondCol = Math.min(maxChipsPerColumn, item.count - firstCol);
      expanded.push({ denom: item.denom, visualCount: firstCol });
      if (expanded.length < maxColumns && secondCol > 0) {
        expanded.push({ denom: item.denom, visualCount: secondCol });
      }
    } else {
      expanded.push({
        denom: item.denom,
        visualCount: Math.max(1, Math.min(maxChipsPerColumn, item.count)),
      });
    }
  }

  const columns: ChipColumn[] = expanded.slice(0, maxColumns).map(({ denom, visualCount }) => ({
    denom,
    spec: CHIP_SPECS[denom],
    visualCount,
    jitterX: Array.from({ length: visualCount }, (_, i) => chipJitter(denom, i)),
  }));

  return { totalAmount: safeAmount, columns };
}

/** Preset helpers for the 3 table zones */
export const buildPlayerStackChips = (stack: number) =>
  buildChipStackLayout(stack, { maxColumns: 3, maxChipsPerColumn: 6 });

export const buildStreetBetChips = (bet: number) =>
  buildChipStackLayout(bet, { maxColumns: 2, maxChipsPerColumn: 5 });

export const buildCenterPotChips = (pot: number) =>
  buildChipStackLayout(pot, { maxColumns: 4, maxChipsPerColumn: 7 });
