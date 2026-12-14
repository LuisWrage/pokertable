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
  dealerButton: Pt;
  emojiBubble: Pt;
}

const layouts = seatLayouts as unknown as Record<string, SlotLayout[]>;

export function layoutFor(maxSeats: number): SlotLayout[] {
  const key = String(Math.min(9, Math.max(2, maxSeats)));
  return layouts[key] ?? layouts['6'] ?? [];
}

/** Hero is always rotated to slot 0 (bottom centre). */
export function slotFor(seatIndex: number, heroSeat: number, n: number): number {
  return (((seatIndex - heroSeat) % n) + n) % n;
}

/** Point a bit sideways from the cards, used for SB/BB markers. */
export function blindMarkerPos(slot: SlotLayout): Pt {
  const dx = slot.cards.x - slot.stool.x;
  const dy = slot.cards.y - slot.stool.y;
  const len = Math.hypot(dx, dy) || 1;
  const px = -dy / len;
  const py = dx / len;
  return { x: slot.cards.x + px * 5.2, y: slot.cards.y + py * 7.5 };
}
