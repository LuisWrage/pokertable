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
 *   - Card backs hug the tile edge that faces the table. Every street bet stays on its own side of the table, right
 *     at the owner's cards (10 o'clock: below its cards, 8 o'clock: above them, 9 o'clock: below the pot edge, top
 *     rail: below / beside the cards, hero: half way between pot and hole cards), never clumped in the middle; any
 *     two bet anchors are >= 44px apart on a 360px phone.
 *   - The dealer puck always lies on the blue felt inside the white betting line, right beside the dealer's cards.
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
/** Sticker trigger: its own 38px button right of the hero tile (8px gap). */
export const STICKER_BTN = { w: 9.8, gap: 2.1 } as const;
/** 4x2 sticker tray: 4 x 48px + 3 x 6px + 2 x 8px padding + hairline = 228 x 120px (cqw on a 390px phone). */
export const STICKER_TRAY = { w: 58.5, h: 30.8 } as const;
/** Opponent card back width and fan (cqw). */
export const OPP_CARD_W = 7;
export const OPP_CARD_FAN = 3.4;
/** Hero hole cards: clamp(68px, 19vw, 82px) wide, centre distance of the two cards (cqw). */
export const HERO_CARD_W = 19;
export const HERO_CARD_FAN = 16.5;
/** Dealer puck diameter (cqw). */
export const PUCK_D = 5.4;
/** Street bet footprint (chips + amount below them). */
export const BET_BOX = { w: 10, h: 9 } as const;
/** Any two street bets keep at least this distance (px) on the narrowest supported phone (360px). */
export const BET_MIN_GAP_PX = 44;
/** Pot readout footprint ("Pot 12.500" + compact chips in one row). */
export const POT_BOX = { w: 34, h: 6 } as const;
/** Community cards: width 12.6cqw (= clamp(44px, 12.6vw, 54px) on 350..430px phones), gap 4px. */
export const BOARD_CARD_W = 12.6;
export const BOARD_GAP = 1.03;

/** Table: x from 4 to 96, rail 10.5px, betting line 11px inside the rail, elliptical corner radii. */
export const TABLE_X = { left: 4, right: 96 } as const;
export const TABLE_RAIL = 2.7;
export const BET_LINE_INSET = 4.9;
export const TABLE_CORNER = { rx: 46, ry: 42 } as const;
/** Oval height range (cqw). Below the minimum the shell narrows the stage instead. */
export const TABLE_H = { min: 108, max: 118 } as const;

/** Fixed parts of the stage around the oval: 16px top air (room for the top-rail callout above its tile) + half a
 * tile on top, hero zone below. */
const TOP_FIXED = 4.2 + TILE.h / 2;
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
  /** Top-rail tile: the "+N" win label goes below the tile (the action callout always floats above it). */
  topRail?: boolean;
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
  /** Where the hero's shown cards land after the forward toss: on the free lower felt, above the hole cards. */
  heroShowLand: MPt;
  /** Sticker trigger button (right of the hero tile) and the bottom centre of the 4x2 tray above the hero tile. */
  stickerBtn: MPt;
  stickerTray: MPt;
  /** Big "+N" when the hero wins: on the pot. */
  heroWinPlus: MPt;
  /** Every opponent position by clock hour. */
  opponents: Record<number, MobileSlot>;

  /** Spectators see seat 0 as a normal tile on the bottom rail (where the hero cards would be). */
  spectatorBottom: MobileSlot;
}

function mirror(s: MobileSlot, clock: number): MobileSlot {
  const m = (p: MPt): MPt => ({ x: 100 - p.x, y: p.y });
  return { clock, stool: m(s.stool), cards: m(s.cards), bet: m(s.bet), dealer: m(s.dealer), topRail: s.topRail };
}

/** Left column tile: card backs right of the tile (on the felt); bet, cards and puck offsets come per seat. */
function sideLeft(clock: number, y: number, cardsDy: number, bet: MPt, dealer: MPt): MobileSlot {
  const x = 1.6 + 10.2;
  return { clock, stool: { x, y }, cards: { x: x + 15.5, y: y + cardsDy }, bet, dealer };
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

  const board = { cx: 50, cy: ty + th * 0.43, cardW: BOARD_CARD_W, gap: BOARD_GAP };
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
    // Half way between the pot and the hole cards, with >= 18px of free felt above the cards.
    bet: { x: 50, y: heroCardTop - 14.7 },
    // On the felt right above the right hole card.
    dealer: { x: 73.6, y: heroCardTop - 3.4 },
  };

  // Top rail: 11 and 1 o'clock (9-max), 12 o'clock (short-handed). Card backs below the tile.
  const p11: MobileSlot = {
    clock: 11,
    topRail: true,
    stool: { x: 33, y: ty },
    cards: { x: 33, y: ty + 11.2 },
    bet: { x: 43.5, y: ty + 12.6 },
    dealer: { x: 35.5, y: ty + 19.3 },
  };
  const p12: MobileSlot = {
    clock: 12,
    topRail: true,
    stool: { x: 50, y: ty },
    cards: { x: 50, y: ty + 12 },
    bet: { x: 50, y: ty + 23 },
    dealer: { x: 59.5, y: ty + 13 },
  };
  // Left column: 10 above the board, 9 and 8 below it (the extra height of a taller oval spreads them out).
  const boardTop = board.cy - boardHalfH;
  const y10 = ty + 26 + e * 0.2;
  const c10 = y10 - 4.9;
  // 10 o'clock: bet directly below its own cards, centred in the gap down to the board.
  const p10 = sideLeft(10, y10, -4.9, { x: 29, y: (c10 + 4.9 + boardTop - 1) / 2 + 0.2 }, { x: 36, y: c10 + 1.4 });
  const y9 = board.cy + 17.2 + e * 0.15;
  // 9 o'clock: bet below the left pot edge, puck between its cards and its bet.
  const p9 = sideLeft(9, y9, -3, { x: 43, y: pot.y + POT_BOX.h / 2 + 1.6 + BET_BOX.h / 2 }, { x: 35.2, y: pot.y + POT_BOX.h / 2 + 3.2 });
  // 8 o'clock sits low enough that its bet (directly above its own cards, toward the pot) is clearly closer to
  // its own cards than to the 9 o'clock cards above it; it never drifts down to the hero's cards.
  const y8 = y9 + 23 + e * 0.2;
  const p8 = sideLeft(8, y8, -3, { x: 27.5, y: y8 - 13 }, { x: 36, y: y8 - 2 });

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
    heroFoldLand: { x: 50, y: pot.y + 10.2 },
    heroShowLand: { x: 50, y: heroCardsY - 16.4 },
    stickerBtn: { x: 50 + HERO_TILE.w / 2 + STICKER_BTN.gap + STICKER_BTN.w / 2, y: heroTileY },
    stickerTray: { x: 50, y: heroTileY - HERO_TILE.h / 2 - 1.6 },
    heroWinPlus: { x: 50, y: pot.y + 5 },
    opponents,
    spectatorBottom: {
      clock: 6,
      stool: { x: 50, y: tb },
      cards: { x: 50, y: tb - 12 },
      bet: { x: 50, y: tb - 23 },
      dealer: { x: 59.5, y: tb - 13 },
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

/** Is point p on the blue felt (inside the Hinoki rail) with at least `air` cqw to the rail? */
export function insideFelt(g: PortraitGeometry, p: MPt, air = 0): boolean {
  const inset = TABLE_RAIL + air;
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

/** The round puck (centre c, diameter PUCK_D) lies fully on the felt, `air` cqw clear of the rail. */
export function puckOnFelt(g: PortraitGeometry, s: MobileSlot, air = 0): boolean {
  const r = PUCK_D / 2;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    if (!insideFelt(g, { x: s.dealer.x + Math.cos(a) * r, y: s.dealer.y + Math.sin(a) * r }, air)) return false;
  }
  return true;
}

/** The round puck lies fully inside the white betting line (never on it). */
export function puckInsideBetLine(g: PortraitGeometry, s: MobileSlot, air = 0): boolean {
  const r = PUCK_D / 2;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    if (!insideBetLine(g, { x: s.dealer.x + Math.cos(a) * r, y: s.dealer.y + Math.sin(a) * r }, air)) return false;
  }
  return true;
}

/** Centre distance of two bet anchors in px on a phone `widthPx` wide. */
export function betDistancePx(a: MobileSlot, b: MobileSlot, widthPx = 360): number {
  return (Math.hypot(a.bet.x - b.bet.x, a.bet.y - b.bet.y) * widthPx) / 100;
}
