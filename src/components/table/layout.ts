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
  /**
   * The bet sits in the thin band between the betting line and the board (top seats, hero): the amount label
   * stands right of a low pile (max 2 chips per column) instead of under it (scripts/compute-zone-anchors.ts).
   */
  betCompact?: boolean;
  /** Chips per column of the street bet (default 6, `betCompact` 2). */
  betPerColumn?: number;
  emojiBubble: Pt;
  /** Table-show landing spot of thrown cards (scripts/compute-show-landing.mjs), with fan and card width of the landed pair (cqw). */
  showCards?: Pt & { fan: number; w: number };
}

export interface CenterLayout {
  /** Centre of the architectural pot plate (stage %): always on the 50% axis of the board. */
  potPlaque: Pt;
  /** Centre of the collected-pot chip pile (stage %). */
  potChips: Pt;
  /** Largest pot pile (columns, chips per column); default: the 16:9 table's. */
  potPileMax?: { columns: number; perColumn: number };
  /** Stage width (px) at which one chip unit (--s) is 1px; default 1440. */
  refW?: number;
  /** Stage height in cqw (default: the 16:9 table). */
  stageHCqw?: number;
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

/** Where the HUD shell's centred overlay (e.g. "Hand starten") sits: below the board slots (bottom edge 53.6 %), while no pot lies there. */
export const OVERLAY_ANCHOR: Pt = { x: file.centerPot.x, y: 59.5 };

/** Stage height in cqw (16:9). */
export const STAGE_H_CQW = 56.25;

/**
 * Pot zone on one vertical axis, in the 69px (at 1440) between the board and the betting line: the number, 22px high,
 * keeps 8px from the line, the collected chips stand right above it and grow up to the board. The width of the pile
 * never moves the number off the 50% axis.
 */
const POT_CHIPS_DY = -3.2;
const POT_NUMBER_DY = 0.45;
const POT_PILE = { columns: 5, perColumn: 4 };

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
    potChips: { x: c.x, y: c.y + POT_CHIPS_DY },
    potPlaque: { x: c.x, y: c.y + POT_NUMBER_DY },
    potPileMax: POT_PILE,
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

/**
 * The inner betting line painted into table-topdown.webp (1920x924): a stadium whose centre line runs
 * x 263.5..1656.5, y 265..658 in image pixels. Converted to a stage-% rect via the table frame.
 */
const LINE_IMG = { left: 263.5 / 1920, top: 265 / 924, width: 1393 / 1920, height: 393 / 924 };
const TABLE_H_PCT = (TABLE_FRAME.widthPct / TABLE_FRAME.aspect) * (100 / STAGE_H_CQW);
export const BET_LINE = {
  left: TABLE_FRAME.centerX - TABLE_FRAME.widthPct / 2 + LINE_IMG.left * TABLE_FRAME.widthPct,
  top: TABLE_FRAME.centerY - TABLE_H_PCT / 2 + LINE_IMG.top * TABLE_H_PCT,
  width: LINE_IMG.width * TABLE_FRAME.widthPct,
  height: LINE_IMG.height * TABLE_H_PCT,
};

/** The blue cloth inside the cushion, in pixels of the same picture: a straight middle with round ends. */
const CLOTH_IMG = { from: 463, to: 1457, cy: 463.5, r: 336 };
const CQW_PER_PX = TABLE_FRAME.widthPct / 1920;
const inTable = (px: number) => TABLE_FRAME.centerX - TABLE_FRAME.widthPct / 2 + px * CQW_PER_PX;

/** Does something round with radius `r` lie fully on the cloth at `p`? All in cqw. */
export function onCloth(p: Pt, r: number): boolean {
  const cy = (TABLE_FRAME.centerY * STAGE_H_CQW) / 100 + (CLOTH_IMG.cy - 462) * CQW_PER_PX;
  const x = Math.min(inTable(CLOTH_IMG.to), Math.max(inTable(CLOTH_IMG.from), p.x));
  return Math.hypot(p.x - x, p.y - cy) + r <= CLOTH_IMG.r * CQW_PER_PX;
}

/**
 * Hero's staged ("thrown") chip pile: on the bottom felt band right next to the hero's stack (zone 2, between the
 * hero stack and the 5 o'clock seat's stack in every 2..9 layout), below the "− Betrag +" bar. Two columns wide it
 * touches neither: the smallest chips of the own stack stay visible and can still be clicked.
 */
export const HERO_STAGE_PILE: Pt = { x: 63, y: 67.8 };

/** Centre plaque while chips hover the drop zone: between the board and the pot plate. */
export const DROP_PLAQUE: Pt = { x: file.centerPot.x, y: 55.9 };

/**
 * Hero's own folded cards: small crossed muck pile where the hero's hole cards were held (bottom felt band), clear
 * of the pot, the hero's stack and every seat's bet chips in all 2..9 layouts.
 */
export const MUCK_PILE: Pt = { x: 42, y: 67.4 };

/** Private peek of the hero's muck: enlarged pair above the top edge of the board zone. */
export const MUCK_PEEK: Pt = { x: 50, y: 30.6 };

/** "FOLD" hint while the hero drags the hole cards into the centre. */
export const FOLD_HINT: Pt = { x: file.centerPot.x, y: 55.9 };

/**
 * "Tomate werfen" button anchor: the hero's stool centre line (stool 50 / 87), slightly lower. The button's right
 * edge sits outside the hero's sticker orbit (stickers.css), clear of the hero cards + hand plate above and the
 * action console on the right.
 */
export const TOMATO_BUTTON: Pt = { x: 50, y: 90 };

/** Shared tabletop glide easing (fast start, soft landing), as used by the card reveals. */
export const TABLETOP_EASE = [0.22, 1, 0.36, 1] as const;

/**
 * Where late community cards (rabbit hunt) leave the kumiko card stack: centred just above the board, where the
 * dealer would hold the remaining deck.
 */
const DEAL_DECK: Pt = { x: COMMUNITY.centerX, y: COMMUNITY.centerY - 10.4 };

/** Offset (cqw) from board slot `index` (0..4) back to the deck, i.e. the card's starting point for the deal glide. */
export function getDealOffsetFromDeck(index: number): { x: number; y: number } {
  const pitch = COMMUNITY.cardWidthPct + COMMUNITY.gapPct;
  const slotX = COMMUNITY.centerX + (index - 2) * pitch;
  return {
    x: DEAL_DECK.x - slotX,
    y: ((DEAL_DECK.y - COMMUNITY.centerY) * STAGE_H_CQW) / 100,
  };
}
