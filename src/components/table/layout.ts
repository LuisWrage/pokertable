import seatLayouts from '../../config/seat-layouts.json';

export interface Pt {
  x: number;
  y: number;
}

export interface SlotLayout {
  seatIndex: number;
  angleDeg: number;
  stool: Pt;
  cards: Pt;
  betChips: Pt;
  stackChips: Pt;
  dealerButton: Pt;
  emojiBubble: Pt;
}

export interface CenterLayout {
  /** Left edge of the architectural pot plate (stage %). */
  potPlaque: Pt;
  /** Centre of the collected-pot chip pile (stage %). */
  potChips: Pt;
}

interface LayoutFile {
  tableFrame: { centerX: number; centerY: number; widthPct: number; aspect: number };
  communityCards: { centerX: number; centerY: number; cardWidthPct: number; gapPct: number };
  centerPot: Pt;
  layouts: Record<string, SlotLayout[]>;
}

const file = seatLayouts as unknown as LayoutFile;

export const TABLE_FRAME = file.tableFrame;
export const COMMUNITY = file.communityCards;

/** Where the HUD shell's centred overlay (e.g. "Hand starten") sits: between board and pot. */
export const OVERLAY_ANCHOR: Pt = { x: file.centerPot.x, y: file.centerPot.y - 3.4 };

/** Stage height in cqw (16:9). */
export const STAGE_H_CQW = 56.25;

/** Pot chip pile sits left of the plate, like the blueprint's flex zone (68px chip box + 18px gap). */
const POT_CHIPS_DX = -3.4;
const POT_PLATE_DX = 0.2;

function seatCount(maxSeats: number): number {
  return Math.min(9, Math.max(2, maxSeats));
}

export function layoutFor(maxSeats: number): SlotLayout[] {
  const key = String(seatCount(maxSeats));
  return file.layouts[key] ?? file.layouts['6'] ?? [];
}

/** Pot plate + pot chips anchors (identical for every seat count). */
export function centerFor(_maxSeats?: number): CenterLayout {
  const c = file.centerPot;
  return {
    potChips: { x: c.x + POT_CHIPS_DX, y: c.y },
    potPlaque: { x: c.x + POT_PLATE_DX, y: c.y },
  };
}

/** Hero is always rotated to slot 0 (bottom centre). */
export function slotFor(seatIndex: number, heroSeat: number, n: number): number {
  return (((seatIndex - heroSeat) % n) + n) % n;
}

/** Offset between two stage-% anchors expressed in cqw (x: 1% = 1cqw, y: 1% = 0.5625cqw). */
export function offsetCqw(from: Pt, to: Pt): Pt {
  return { x: to.x - from.x, y: (to.y - from.y) * (STAGE_H_CQW / 100) };
}
