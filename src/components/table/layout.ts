import seatLayouts from '../../config/seat-layouts.json';

export interface Pt {
  x: number;
  y: number;
}

export type BetTagSide = 'right' | 'left' | 'below';

export interface SlotLayout {
  seatIndex: number;
  angleDeg: number;
  stool: Pt;
  cards: Pt;
  betChips: Pt;
  betTagSide: BetTagSide;
  stackChips: Pt;
  dealerButton: Pt;
  blindPuck: Pt;
  emojiBubble: Pt;
  /** Slot 0 (hero) only. */
  handLabel?: Pt;
  /** Optional narrower hand-caption width (cqw) for crowded layouts (7–9 seats). */
  handLabelMaxwCqw?: number;
}

export interface CenterLayout {
  potPlaque: Pt;
  potChips: Pt;
}

export interface StageLayout {
  table: { x: number; y: number; wCqw: number; hPct: number };
  board: { x: number; y: number; slotPitchCqw: number; slots: Pt[] };
  watermark: { x: number; y: number; dCqw: number };
  tableOverlay: Pt;
}

interface LayoutFile {
  stage: StageLayout;
  center: Record<string, CenterLayout>;
}

const file = seatLayouts as unknown as LayoutFile;
const layouts = seatLayouts as unknown as Record<string, SlotLayout[]>;

/** Stage-wide geometry (table, board slots, watermark, overlay anchor). */
export const STAGE: StageLayout = file.stage;

/** Stage height in cqw (16:9). */
export const STAGE_H_CQW = 56.25;

function seatCount(maxSeats: number): number {
  return Math.min(9, Math.max(2, maxSeats));
}

export function layoutFor(maxSeats: number): SlotLayout[] {
  const key = String(seatCount(maxSeats));
  return layouts[key] ?? layouts['6'] ?? [];
}

/** Pot plaque + pot chips anchors for an n-seat table. */
export function centerFor(maxSeats: number): CenterLayout {
  const key = String(seatCount(maxSeats));
  return file.center[key] ?? file.center['6'] ?? { potPlaque: { x: 46.3, y: 34.79 }, potChips: { x: 53.7, y: 34.26 } };
}

/** Hero is always rotated to slot 0 (bottom centre). */
export function slotFor(seatIndex: number, heroSeat: number, n: number): number {
  return (((seatIndex - heroSeat) % n) + n) % n;
}

/** Offset between two stage-% anchors expressed in cqw (x: 1% = 1cqw, y: 1% = 0.5625cqw). */
export function offsetCqw(from: Pt, to: Pt): Pt {
  return { x: to.x - from.x, y: (to.y - from.y) * (STAGE_H_CQW / 100) };
}
