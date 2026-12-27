/**
 * What lies on the lobby table right now. The docks report their live selection (tier, buy-in, blinds); this module
 * turns it into the props of `LobbyStageCanvas`: felt signet, open / face-down cards, the clay chip columns in front
 * of the player and the light tint. Pure data, so "the table reacts" is a testable statement.
 */
import { KYOTO_CLAY_CHIPS, type ChipColumn, type ChipDenomination } from '../../utils/chipBreakdown';
import { COMPETITIVE_MAX_SEATS, getTier, type TierId } from '../../../shared/competitive/tiers';
import { DEFAULT_TABLE_SKIN, type TableSkinId } from '../../../shared/cosmetics/loadout';
import type { LobbyView } from './lobbyState';

export interface CompetitivePreview {
  tierId: TierId;
  buyIn: number;
  /** Tier not playable yet (RP or bankroll): it can still be previewed on the table. */
  locked: boolean;
}

export interface CasualPreview {
  smallBlind: number;
  bigBlind: number;
  stackBB: number;
  seats: number;
  /** Table skin of the own table that is being set up. */
  tableSkin: TableSkinId;
}

export interface StageScene {
  mode: 'casual' | 'competitive';
  /** `dimmed`: Rangliste / Atelier are in front, the room steps back. */
  focus: 'table' | 'dimmed';
  /** Name woven into the felt; `signetBlinds` is the number part, set in the mono face. */
  signetName: string;
  signetBlinds: string;
  /** Soft tint of the overhead light (tier accent), null for the neutral casual lamp. */
  tint: string | null;
  cards: 'open' | 'hidden';
  seats: number;
  chips: ChipColumn[];
  tableSkin: TableSkinId;
}

export const DEFAULT_CASUAL_PREVIEW: CasualPreview = { smallBlind: 5, bigBlind: 10, stackBB: 100, seats: 6, tableSkin: DEFAULT_TABLE_SKIN };
export const DEFAULT_COMPETITIVE_PREVIEW: CompetitivePreview = { tierId: 'basalt', buyIn: 1_500, locked: false };

/** Chip values and resting column heights per tier: plainer at Basalt, fuller and more valuable up to Shogun. */
const TIER_CHIPS: Record<TierId, { denoms: readonly ChipDenomination[]; base: readonly number[]; growth: number }> = {
  basalt: { denoms: [100, 25, 5], base: [2, 3, 3], growth: 10 },
  aizome: { denoms: [500, 100, 25], base: [3, 4, 3], growth: 12 },
  hinoki: { denoms: [1000, 500, 100], base: [4, 5, 4], growth: 14 },
  shogun: { denoms: [1000, 500, 100, 25], base: [5, 5, 4, 3], growth: 18 },
};

const MAX_CHIPS_PER_COLUMN = 12;

const COLUMN_OFFSETS: Record<number, ReadonlyArray<readonly [number, number]>> = {
  1: [[0, 0]],
  2: [[-14, 1], [14, -1]],
  3: [[-27, 3], [0, -4], [27, 2]],
  4: [[-40, 3], [-13, -4], [14, 3], [40, -2]],
};

function jitter(seed: number, index: number): number {
  const x = Math.sin(seed * 127.1 + index * 311.7) * 43758.5453;
  return Number(((x - Math.floor(x) - 0.5) * 1.4).toFixed(2));
}

/** Real ChipStack columns (clay sprites, edge colours) for a list of denominations and heights. */
function buildStageColumns(denoms: readonly ChipDenomination[], counts: readonly number[]): ChipColumn[] {
  const pattern = COLUMN_OFFSETS[Math.min(denoms.length, 4)] ?? COLUMN_OFFSETS[4];
  return denoms.map((d, i) => {
    const count = Math.max(1, Math.min(MAX_CHIPS_PER_COLUMN, Math.round(counts[i] ?? 1)));
    const [ox, oy] = pattern[i] ?? [i * 26, 0];
    return {
      denomination: d,
      visual: KYOTO_CLAY_CHIPS[d],
      count,
      offsetX: ox,
      offsetY: oy,
      jitters: Array.from({ length: count }, (_, idx) => jitter(d + i * 13, idx)),
    };
  });
}

/** 0..1 position of a buy-in inside the tier's nominal range. */
function buyInFraction(tierId: TierId, buyIn: number): number {
  const tier = getTier(tierId);
  const span = tier.maxBuyIn - tier.minBuyIn;
  if (span <= 0) return 1;
  return Math.min(1, Math.max(0, (buyIn - tier.minBuyIn) / span));
}

/**
 * Chip pile for a competitive buy-in: the tier decides the chip values, the buy-in the height. Extra chips are dealt
 * onto the columns in turn, so every step of the buy-in scale adds or removes whole chips, never reshuffles the pile.
 */
export function competitiveChipColumns(tierId: TierId, buyIn: number): ChipColumn[] {
  const spec = TIER_CHIPS[tierId];
  const extra = Math.round(buyInFraction(tierId, buyIn) * spec.growth);
  const counts = [...spec.base];
  for (let i = 0; i < extra; i++) counts[i % counts.length] = (counts[i % counts.length] ?? 0) + 1;
  return buildStageColumns(spec.denoms, counts);
}

/** Casual table: mixed clay chips, scaled gently with blinds and start stack. */
function casualChipColumns(preview: CasualPreview): ChipColumn[] {
  const bb = preview.bigBlind;
  const denoms: readonly ChipDenomination[] = bb >= 50 ? [500, 100, 25] : [100, 25, 5];
  const safeBB = Number.isFinite(preview.stackBB) ? preview.stackBB : 100;
  const depth = Math.min(1, Math.max(0, (Math.min(safeBB, 300) - 10) / 290));
  const lift = bb >= 100 || bb === 20 ? 1 : 0;
  const extra = Math.round(depth * 9);
  const counts = [2 + lift, 4, 3];
  for (let i = 0; i < extra; i++) counts[i % counts.length] = (counts[i % counts.length] ?? 0) + 1;
  return buildStageColumns(denoms, counts);
}

/** Total chips on the felt: the stage plays its quiet chip tick whenever this changes. */
export function chipSignature(columns: readonly ChipColumn[]): string {
  return columns.map((c) => `${c.denomination}x${c.count}`).join('|');
}

const blinds = (sb: number, bb: number) => `${sb}/${bb}`;

export function stageSceneFor(view: LobbyView, competitive: CompetitivePreview, casual: CasualPreview): StageScene {
  const focus = view === 'casual' || view === 'competitive' ? 'table' : 'dimmed';
  // Rangliste / Atelier keep the last table that was lit: Competitive unless the player came from Casual.
  if (view === 'casual') {
    return {
      mode: 'casual',
      focus,
      signetName: 'Casual',
      signetBlinds: blinds(casual.smallBlind, casual.bigBlind),
      tint: null,
      cards: 'open',
      seats: casual.seats,
      chips: casualChipColumns(casual),
      tableSkin: casual.tableSkin,
    };
  }
  const tier = getTier(competitive.tierId);
  return {
    mode: 'competitive',
    focus,
    signetName: tier.name,
    signetBlinds: blinds(tier.smallBlind, tier.bigBlind),
    tint: tier.accentColor,
    cards: competitive.locked ? 'hidden' : 'open',
    seats: COMPETITIVE_MAX_SEATS,
    chips: competitiveChipColumns(competitive.tierId, competitive.buyIn),
    tableSkin: DEFAULT_TABLE_SKIN,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Stools around the oval                                                                      */
/* ------------------------------------------------------------------------------------------ */

/** Table sprite is 1920 x 924: a stadium whose end caps are half circles. */
const TABLE_ASPECT = 1920 / 924;

export interface StoolSlot {
  /** Centre in % of the table box (x of its width, y of its height). */
  x: number;
  y: number;
}

/**
 * `n` stools spread evenly along the rail, the first one bottom centre (the player's own place), then clockwise.
 * `outset` pushes the centres outwards (in % of the table width) so a stool only laps the rim.
 */
export function stoolSlots(n: number, outset = 2.4): StoolSlot[] {
  const count = Math.max(2, Math.min(9, Math.round(n)));
  const w = 100;
  const h = 100 / TABLE_ASPECT;
  const r = h / 2 + outset;
  const straight = w - h;
  const arc = Math.PI * r;
  const perimeter = 2 * straight + 2 * arc;
  const slots: StoolSlot[] = [];
  for (let i = 0; i < count; i++) {
    // Start bottom centre, walk towards the left end, over the top, down the right end.
    let d = ((i / count) * perimeter) % perimeter;
    let x: number;
    let y: number;
    if (d < straight / 2) {
      x = 50 - d;
      y = h / 2 + r;
    } else if ((d -= straight / 2) < arc) {
      const a = Math.PI / 2 + d / r;
      x = h / 2 + Math.cos(a) * r;
      y = h / 2 + Math.sin(a) * r;
    } else if ((d -= arc) < straight) {
      x = h / 2 + d;
      y = h / 2 - r;
    } else if ((d -= straight) < arc) {
      const a = -Math.PI / 2 + d / r;
      x = w - h / 2 + Math.cos(a) * r;
      y = h / 2 + Math.sin(a) * r;
    } else {
      d -= arc;
      x = w - h / 2 - d;
      y = h / 2 + r;
    }
    slots.push({ x: Number(x.toFixed(2)), y: Number(((y / h) * 100).toFixed(2)) });
  }
  return slots;
}

/** A stool of the lobby table: it keeps its number while it moves from place to place. */
interface Stool extends StoolSlot {
  id: number;
}

export interface Seating {
  stools: Stool[];
  /** Those nobody needs any more, where they stood. */
  gone: Stool[];
  /** The number of the next new stool. */
  next: number;
}

/**
 * The table gets another number of seats: every stool goes to the new place nearest to it along the rail, so none
 * crosses the cloth. What is missing comes new, what is left over goes.
 */
export function reseat(before: Seating | null, slots: readonly StoolSlot[]): Seating {
  const old = before?.stools ?? [];
  const share = slots.length / Math.max(1, old.length);
  const from = new Map(share >= 1 ? old.map((s, i) => [Math.round(i * share), s]) : slots.map((_, j) => [j, old[Math.round(j / share)]]));
  let next = before?.next ?? 0;
  const stools = slots.map((slot, j) => ({ ...slot, id: from.get(j)?.id ?? next++ }));
  const kept = new Set(stools.map((s) => s.id));
  return { stools, gone: old.filter((s) => !kept.has(s.id)), next };
}
