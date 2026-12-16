/**
 * Portrait phone table (MobilePortraitTable): one fixed-aspect stage, all anchors in cqw of the stage width
 * (x and y in the same unit, so distances are isotropic). The stage is 100cqw wide and PORTRAIT_STAGE.h cqw tall;
 * the shell fits it between the top HUD and the thumb dock.
 *
 *   - Table: vertical Hinoki stadium (round caps top and bottom), Aizome felt, white betting line.
 *   - Hero: always slot 0, bottom centre: hole cards, hand readout below them, stool on the bottom rail.
 *   - Opponents: up to 8 stools on the left edge, the top cap and the right edge, clockwise from the hero
 *     (8, 9, 10, 11, 1, 2, 3, 4 o'clock); fewer players take a spread subset.
 *   - Personal chip stacks are not drawn in portrait (the stack is written inside the stool), so the felt only
 *     holds opponent card backs, street bets (inside the betting line, toward the centre) and the dealer puck.
 *
 * Pure data + helpers without imports: used by the table, the chip flights and tests/mobileLayout.test.ts.
 */

export interface MPt {
  x: number;
  y: number;
}

export interface MBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Stage size in cqw (width 100). Height / width = 1.62. */
export const PORTRAIT_STAGE = { w: 100, h: 162 } as const;

/** Vertical stadium: centre x, radius of the outer rail edge, centres of the top / bottom caps, rail width. */
export const PORTRAIT_TABLE = { cx: 50, r: 44, y0: 51, y1: 109, rail: 3, betLineInset: 11 } as const;

/** Community cards: centre and card width / gap (cqw). Cards are 140:196. */
export const PORTRAIT_BOARD = { cx: 50, cy: 72, cardW: 14, gap: 1.2 } as const;
export const CARD_RATIO = 196 / 140;

/** Pot readout ("Pot 1.250" + compact chips), directly below the board. */
export const PORTRAIT_POT: MPt = { x: 50, y: 89.5 };

/** Stool diameter (cqw): 15cqw = 58px on a 390px phone. */
export const STOOL_D = 15;
/** Opponent card back width and fan (cqw). */
export const OPP_CARD_W = 6.4;
export const OPP_CARD_FAN = 3.3;
/** Hero hole cards: width of one card and the distance between the two card centres (cqw). */
export const HERO_CARD_W = 18.5;
export const HERO_CARD_FAN = 16;
/** Dealer puck diameter (cqw). */
export const PUCK_D = 5.4;
/** Street bet footprint (chips + amount below them). */
export const BET_BOX = { w: 12, h: 8 } as const;

export interface MobileSlot {
  /** Clock position on the portrait table (hero = 6). */
  clock: number;
  stool: MPt;
  /** Hole cards (opponents: small backs above-inward of the stool; hero: big pair). */
  cards: MPt;
  /** Street bet chips (amount below the chips). */
  bet: MPt;
  dealer: MPt;
  /** Callout + win label go below the stool when there is no room above it (top cap). */
  calloutBelow?: boolean;
}

const HERO: MobileSlot = {
  clock: 6,
  stool: { x: 50, y: 151 },
  cards: { x: 50, y: 120 },
  bet: { x: 50, y: 99.5 },
  dealer: { x: 62, y: 147 },
};

/** Hand readout below the hero cards, above the hero stool. */
export const HERO_HAND: MPt = { x: 50, y: 137.6 };
/** Where the hero's folded cards land: small and face down below the pot. */
export const HERO_FOLD_LAND: MPt = { x: 50, y: 107 };
/** Big "+N" when the hero wins: on the pot. */
export const HERO_WIN_PLUS: MPt = { x: 50, y: 95 };

function left(clock: number, stool: MPt): MobileSlot {
  return {
    clock,
    stool,
    cards: { x: stool.x + 12, y: stool.y - 8 },
    bet: { x: stool.x + 16.5, y: stool.y + 3 },
    dealer: { x: stool.x + 9.5, y: stool.y + 11 },
  };
}

function mirror(s: MobileSlot, clock: number): MobileSlot {
  const m = (p: MPt): MPt => ({ x: PORTRAIT_STAGE.w - p.x, y: p.y });
  return { clock, stool: m(s.stool), cards: m(s.cards), bet: m(s.bet), dealer: m(s.dealer), calloutBelow: s.calloutBelow };
}

const P8 = left(8, { x: 9, y: 126 });
const P9 = left(9, { x: 8, y: 100 });
const P10 = left(10, { x: 8, y: 44 });
const P11: MobileSlot = { clock: 11, stool: { x: 29, y: 14 }, cards: { x: 40, y: 25 }, bet: { x: 35, y: 37 }, dealer: { x: 20, y: 26 }, calloutBelow: true };
const P12: MobileSlot = { clock: 12, stool: { x: 50, y: 9.5 }, cards: { x: 50, y: 22.5 }, bet: { x: 50, y: 35 }, dealer: { x: 39, y: 19 }, calloutBelow: true };
const P1 = mirror(P11, 1);
const P2 = mirror(P10, 2);
const P3 = mirror(P9, 3);
const P4 = mirror(P8, 4);

/** Every opponent position by clock hour (useful for tests and the QA harness). */
export const OPPONENT_POSITIONS: Record<number, MobileSlot> = { 8: P8, 9: P9, 10: P10, 11: P11, 12: P12, 1: P1, 2: P2, 3: P3, 4: P4 };

/** Clockwise subsets (from the hero's left) per number of opponents. */
const SUBSETS: Record<number, number[]> = {
  1: [12],
  2: [10, 2],
  3: [10, 12, 2],
  4: [9, 11, 1, 3],
  5: [9, 10, 12, 2, 3],
  6: [9, 10, 11, 1, 2, 3],
  7: [8, 9, 10, 12, 2, 3, 4],
  8: [8, 9, 10, 11, 1, 2, 3, 4],
};

/** Slots for a table of `maxSeats` (2..9): slot 0 is the hero, then clockwise. */
export function mobileLayoutFor(maxSeats: number): MobileSlot[] {
  const n = Math.min(9, Math.max(2, Math.round(maxSeats)));
  return [HERO, ...SUBSETS[n - 1].map((c) => OPPONENT_POSITIONS[c])];
}

/** cqw point -> stage percent (x of the width, y of the height), for components that take stage-% anchors. */
export function toStagePct(p: MPt): MPt {
  return { x: (p.x / PORTRAIT_STAGE.w) * 100, y: (p.y / PORTRAIT_STAGE.h) * 100 };
}

/** CSS left/top for an anchor inside the stage. */
export function cssAt(p: MPt): { left: string; top: string } {
  return { left: `${p.x}cqw`, top: `${p.y}cqw` };
}

// ---------- footprints (cqw boxes) for layout checks ----------

export function boxAround(c: MPt, w: number, h: number): MBox {
  return { left: c.x - w / 2, right: c.x + w / 2, top: c.y - h / 2, bottom: c.y + h / 2 };
}

export function boardBox(): MBox {
  const w = 5 * PORTRAIT_BOARD.cardW + 4 * PORTRAIT_BOARD.gap;
  return boxAround({ x: PORTRAIT_BOARD.cx, y: PORTRAIT_BOARD.cy }, w, PORTRAIT_BOARD.cardW * CARD_RATIO);
}

/** Pot readout: compact chips + "Pot 12.500" in one row. */
export function potBox(): MBox {
  return boxAround(PORTRAIT_POT, 36, 6);
}

export function stoolBox(s: MobileSlot): MBox {
  return boxAround(s.stool, STOOL_D, STOOL_D);
}

export function oppCardsBox(s: MobileSlot): MBox {
  return boxAround(s.cards, OPP_CARD_W + OPP_CARD_FAN, OPP_CARD_W * CARD_RATIO);
}

export function heroCardsBox(): MBox {
  return boxAround(HERO.cards, HERO_CARD_W + HERO_CARD_FAN, HERO_CARD_W * CARD_RATIO);
}

export function betBox(s: MobileSlot): MBox {
  return boxAround(s.bet, BET_BOX.w, BET_BOX.h);
}

export function puckBox(s: MobileSlot): MBox {
  return boxAround(s.dealer, PUCK_D, PUCK_D);
}

export function boxesOverlap(a: MBox, b: MBox, air = 0): boolean {
  return a.left < b.right + air && b.left < a.right + air && a.top < b.bottom + air && b.top < a.bottom + air;
}

export function circlesOverlap(a: MPt, b: MPt, d: number, air = 0): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) < d + air;
}
