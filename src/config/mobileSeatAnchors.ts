/**
 * Portrait phone table (MobilePortraitTable): one stage, all anchors in cqw of the stage width (x and y in the same
 * unit, so distances are isotropic). The stage is 100cqw wide; its height H (cqw) follows the screen: the shell
 * measures the space between the top HUD and the thumb dock and passes H to `portraitGeometry(H)`.
 *
 *   - Table: wide, compact Hinoki oval (92 wide, 108..118 tall, elliptical corners), Aizome felt, white betting
 *     line ~11px inside the rail. Extra height beyond 118 is split evenly into calm air above the table and above the dock.
 *   - Board at ~41 % of the oval, pot directly below it.
 *   - Hero (slot 0): big hole cards overlapping the bottom rail, the hero status tile below them, the hand strength
 *     below that (the "hero zone" at the bottom of the stage; the action dock lives outside the stage).
 *   - Opponents: Kyoto seat tiles (19.5 x 11.8, i.e. ~76 x 46px on a 390px phone). Top rail 11 / 12 / 1 o'clock,
 *     left column 10 (above the board), 9 and 8 (below the board), right column mirrored (2, 3, 4). Side tiles never
 *     sit beside the board: on a phone a tile next to the 5 board cards would always touch them.
 *   - Card backs hug the tile edge that faces the table, street bets sit further in on the line to the centre, the
 *     dealer puck hugs the tile (below side tiles, beside top tiles).
 *
 * Pure data + helpers without imports: used by the table, the hero cards, the chip flights and
 * tests/mobileLayout.test.ts.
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

/** Card faces are 140:196. */
export const CARD_RATIO = 196 / 140;

/** Kyoto seat tile footprint (cqw): clamp(72px, 19.5cqw, 84px) x 46px; 46px = 11.8cqw on a 390px phone. */
export const TILE = { w: 19.5, h: 11.8 } as const;
/** Hero status tile (name + stack + sticker trigger) below the hero cards. */
export const HERO_TILE = { w: 40, h: 9 } as const;
/** Opponent card back width and fan (cqw). */
export const OPP_CARD_W = 7;
export const OPP_CARD_FAN = 3.4;
/** Hero hole cards: clamp(68px, 19vw, 82px) wide, centre distance of the two cards (cqw). */
export const HERO_CARD_W = 19;
export const HERO_CARD_FAN = 16.5;
/** Dealer puck diameter (cqw). */
export const PUCK_D = 5.4;
/** Street bet footprint (chips + amount below them). */
export const BET_BOX = { w: 10, h: 8 } as const;
/** Pot readout footprint ("Pot 12.500" + compact chips in one row). */
export const POT_BOX = { w: 34, h: 6 } as const;
/** Community cards: width 12.6cqw (= clamp(44px, 12.6vw, 54px) on 350..430px phones), gap 4px. */
export const BOARD_CARD_W = 12.6;
export const BOARD_GAP = 1.03;

/** Table: x from 4 to 96, rail 10.5px, betting line 11px inside the rail, elliptical corner radii. */
export const TABLE_X = { left: 4, right: 96 } as const;
export const TABLE_RAIL = 2.7;
export const BET_LINE_INSET = 5.5;
export const TABLE_CORNER = { rx: 46, ry: 42 } as const;
/** Oval height range (cqw). Below the minimum the shell narrows the stage instead. */
export const TABLE_H = { min: 108, max: 118 } as const;

/** Fixed parts of the stage around the oval: 10px top air + half a tile on top, hero zone below. */
const TOP_FIXED = 2.6 + TILE.h / 2;
/** From the hero card centre (= bottom table edge) down to the bottom of the hand strength line. */
const HERO_ZONE = HERO_CARD_W * CARD_RATIO / 2 + 1.2 + HERO_TILE.h + 1 + 7;
/** Smallest stage height (cqw) the layout supports; shorter screens get a narrower stage. */
export const MIN_STAGE_H = TOP_FIXED + TABLE_H.min + HERO_ZONE;

export interface MobileSlot {
  /** Clock position on the portrait table (hero = 6). */
  clock: number;
  /** Seat tile centre (hero: the status tile). */
  stool: MPt;
  /** Hole cards (opponents: small backs at the tile edge facing the table; hero: big pair). */
  cards: MPt;
  /** Street bet chips (amount below the chips). */
  bet: MPt;
  dealer: MPt;
  /** Callout + win label go below the tile when there is no room above it (top rail). */
  calloutBelow?: boolean;
  /** The hero's own wide status tile (below the big hole cards). */
  heroTile?: boolean;
}

export interface PortraitGeometry {
  /** Stage height (cqw). */
  h: number;
  /** Outer table box (rail included). */
  table: MBox;
  board: { cx: number; cy: number; cardW: number; gap: number };
  pot: MPt;
  hero: MobileSlot;
  /** Hand strength line below the hero status tile. */
  heroHand: MPt;
  /** Where the hero's folded cards land: small and face down below the pot. */
  heroFoldLand: MPt;
  /** Big "+N" when the hero wins: on the pot. */
  heroWinPlus: MPt;
  /** Every opponent position by clock hour. */
  opponents: Record<number, MobileSlot>;
  /** Spectators see seat 0 as a normal tile on the bottom rail (where the hero cards would be). */
  spectatorBottom: MobileSlot;
}

function mirror(s: MobileSlot, clock: number): MobileSlot {
  const m = (p: MPt): MPt => ({ x: 100 - p.x, y: p.y });
  return { clock, stool: m(s.stool), cards: m(s.cards), bet: m(s.bet), dealer: m(s.dealer), calloutBelow: s.calloutBelow };
}

/** Left column tile: card backs right of the tile (toward the felt), bet further in and a little lower, puck below. */
function sideLeft(clock: number, y: number, betDx: number, betDy: number): MobileSlot {
  const x = 1.6 + 10.2;
  return {
    clock,
    stool: { x, y },
    cards: { x: x + 15.5, y: y - 3 },
    bet: { x: x + betDx, y: y + betDy },
    dealer: { x, y: y + TILE.h / 2 + PUCK_D / 2 + 0.4 },
  };
}

/**
 * The whole portrait layout for a stage `stageH` cqw tall. Pure: the same input always gives the same anchors.
 */
export function portraitGeometry(stageH: number): PortraitGeometry {
  const h = Math.max(MIN_STAGE_H, stageH);
  const th = Math.min(TABLE_H.max, h - TOP_FIXED - HERO_ZONE);
  const slack = h - TOP_FIXED - HERO_ZONE - th;
  const ty = TOP_FIXED + slack * 0.5;
  const tb = ty + th;
  const e = th - TABLE_H.min;

  const board = { cx: 50, cy: ty + th * 0.41, cardW: BOARD_CARD_W, gap: BOARD_GAP };
  const boardHalfH = (BOARD_CARD_W * CARD_RATIO) / 2;
  const pot: MPt = { x: 50, y: board.cy + boardHalfH + 2 + POT_BOX.h / 2 };

  const heroCardsY = tb;
  const heroCardTop = heroCardsY - (HERO_CARD_W * CARD_RATIO) / 2;
  const heroTileY = heroCardsY + (HERO_CARD_W * CARD_RATIO) / 2 + 1.2 + HERO_TILE.h / 2;
  const hero: MobileSlot = {
    clock: 6,
    heroTile: true,
    stool: { x: 50, y: heroTileY },
    cards: { x: 50, y: heroCardsY },
    bet: { x: 50, y: heroCardTop - BET_BOX.h / 2 - 1.5 },
    dealer: { x: 50 + HERO_TILE.w / 2 + PUCK_D / 2 + 1, y: heroTileY },
  };

  // Top rail: 11 and 1 o'clock (9-max), 12 o'clock (short-handed). Card backs below the tile, bet beside them.
  const p11: MobileSlot = {
    clock: 11,
    stool: { x: 33, y: ty },
    cards: { x: 33, y: ty + 12 },
    bet: { x: 44.5, y: ty + 12.5 },
    dealer: { x: 33 - TILE.w / 2 - PUCK_D / 2 - 0.6, y: ty },
    calloutBelow: true,
  };
  const p12: MobileSlot = {
    clock: 12,
    stool: { x: 50, y: ty },
    cards: { x: 50, y: ty + 12 },
    bet: { x: 50, y: ty + 22.5 },
    dealer: { x: 50 + TILE.w / 2 + PUCK_D / 2 + 0.6, y: ty },
    calloutBelow: true,
  };
  // Left column: 10 above the board, 9 and 8 below it (the extra height of a taller oval spreads them out).
  const p10 = sideLeft(10, ty + 27 + e * 0.15, 27, -1);
  const y9 = board.cy + 18.5 + e * 0.2;
  const p9 = sideLeft(9, y9, 25.5, 6);
  const p8 = sideLeft(8, y9 + 18.6 + e * 0.25, 25.5, 6);

  const opponents: Record<number, MobileSlot> = {
    8: p8, 9: p9, 10: p10, 11: p11, 12: p12,
    1: mirror(p11, 1), 2: mirror(p10, 2), 3: mirror(p9, 3), 4: mirror(p8, 4),
  };

  return {
    h,
    table: { left: TABLE_X.left, right: TABLE_X.right, top: ty, bottom: tb },
    board,
    pot,
    hero,
    heroHand: { x: 50, y: heroTileY + HERO_TILE.h / 2 + 1 + 3.5 },
    heroFoldLand: { x: 50, y: pot.y + 13 },
    heroWinPlus: { x: 50, y: pot.y + 5 },
    opponents,
    spectatorBottom: {
      clock: 6,
      stool: { x: 50, y: tb },
      cards: { x: 50, y: tb - 12 },
      bet: { x: 50, y: tb - 22.5 },
      dealer: { x: 50 + TILE.w / 2 + PUCK_D / 2 + 0.6, y: tb },
    },
  };
}

/** Clockwise subsets (from the hero's left) per number of opponents. 6-max: 8, 10, 12, 2, 4. */
const SUBSETS: Record<number, number[]> = {
  1: [12],
  2: [10, 2],
  3: [10, 12, 2],
  4: [8, 10, 2, 4],
  5: [8, 10, 12, 2, 4],
  6: [8, 10, 11, 1, 2, 4],
  7: [8, 9, 10, 12, 2, 3, 4],
  8: [8, 9, 10, 11, 1, 2, 3, 4],
};

/** Slots for a table of `maxSeats` (2..9): slot 0 is the hero, then clockwise. */
export function mobileLayoutFor(maxSeats: number, geo: PortraitGeometry = portraitGeometry(MIN_STAGE_H), spectator = false): MobileSlot[] {
  const n = Math.min(9, Math.max(2, Math.round(maxSeats)));
  return [spectator ? geo.spectatorBottom : geo.hero, ...SUBSETS[n - 1].map((c) => geo.opponents[c])];
}

/** cqw point -> stage percent (x of the width, y of the height), for components that take stage-% anchors. */
export function toStagePct(p: MPt, stageH: number): MPt {
  return { x: p.x, y: (p.y / stageH) * 100 };
}

/** CSS left/top for an anchor inside the stage. */
export function cssAt(p: MPt): { left: string; top: string } {
  return { left: `${p.x}cqw`, top: `${p.y}cqw` };
}

// ---------- footprints (cqw boxes) for layout checks ----------

export function boxAround(c: MPt, w: number, h: number): MBox {
  return { left: c.x - w / 2, right: c.x + w / 2, top: c.y - h / 2, bottom: c.y + h / 2 };
}

export function boardBox(g: PortraitGeometry): MBox {
  const w = 5 * g.board.cardW + 4 * g.board.gap;
  return boxAround({ x: g.board.cx, y: g.board.cy }, w, g.board.cardW * CARD_RATIO);
}

export function potBox(g: PortraitGeometry): MBox {
  return boxAround(g.pot, POT_BOX.w, POT_BOX.h);
}

export function tileBox(s: MobileSlot): MBox {
  return s.heroTile ? boxAround(s.stool, HERO_TILE.w, HERO_TILE.h) : boxAround(s.stool, TILE.w, TILE.h);
}

export function oppCardsBox(s: MobileSlot): MBox {
  return boxAround(s.cards, OPP_CARD_W + OPP_CARD_FAN, OPP_CARD_W * CARD_RATIO);
}

export function heroCardsBox(g: PortraitGeometry): MBox {
  return boxAround(g.hero.cards, HERO_CARD_W + HERO_CARD_FAN, HERO_CARD_W * CARD_RATIO);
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

/**
 * Is point p inside the white betting line (a rounded rectangle with elliptical corners, `BET_LINE_INSET` inside
 * the outer table edge), with at least `air` cqw to spare?
 */
export function insideBetLine(g: PortraitGeometry, p: MPt, air = 0): boolean {
  const inset = BET_LINE_INSET + air;
  const l = g.table.left + inset;
  const r = g.table.right - inset;
  const t = g.table.top + inset;
  const b = g.table.bottom - inset;
  if (p.x < l || p.x > r || p.y < t || p.y > b) return false;
  const rx = TABLE_CORNER.rx - inset;
  const ry = TABLE_CORNER.ry - inset;
  const cx = p.x < l + rx ? l + rx : p.x > r - rx ? r - rx : p.x;
  const cy = p.y < t + ry ? t + ry : p.y > b - ry ? b - ry : p.y;
  const dx = (p.x - cx) / rx;
  const dy = (p.y - cy) / ry;
  return dx * dx + dy * dy <= 1;
}

export function boxInsideBetLine(g: PortraitGeometry, b: MBox, air = 0): boolean {
  return [
    { x: b.left, y: b.top },
    { x: b.right, y: b.top },
    { x: b.left, y: b.bottom },
    { x: b.right, y: b.bottom },
  ].every((p) => insideBetLine(g, p, air));
}
