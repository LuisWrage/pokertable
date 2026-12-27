/**
 * Portrait phone table (MobilePortraitTable): one stage, all anchors in cqw of the stage width (x and y in the same
 * unit, so distances are isotropic). The stage is 100cqw wide; its height H (cqw) follows the screen: the shell
 * measures the space between the top HUD and the thumb dock and passes H to `portraitGeometry(H)`.
 *
 * The table is the desktop table turned on its long axis (scripts/build-portrait-table.py cuts it from the same
 * raster): a stadium 94 wide and 106..140 tall with half-round caps, 4.2 of maple rail, the dark padded edge,
 * blue cloth and the cream betting line 8 inside the outer edge.
 *
 *   - Seats are the same round stools as on the desktop (name, stack, timer ring and seconds inside), 16.4 across.
 *     The hero sits bottom centre below the table, the own hole cards lie fanned in front of the stool.
 *   - Opponents follow the contour: 12 o'clock (short-handed) or 11 / 1 on the upper cap, 10 / 2 where the cap
 *     meets the sides, 9 / 3 and 8 / 4 down the sides, below the board. A side stool never sits beside the board.
 *   - Every seat has its own lane toward the centre: card backs right in front of the stool, the street bet one
 *     step further in, the dealer puck beside the cards. Any two bet anchors are >= 44px apart on a 360px phone.
 *   - Board: five fixed slots in one row. Below it, on the middle axis: the amount of the pot, then its chips.
 *   - Cards, bets with their amounts, the pot and the puck keep cloth between them for every number of players, also
 *     with amounts in millions (scripts/qa/clear-cloth.mjs).
 *   - The dealer puck always lies on the blue cloth inside the betting line.
 *
 * Two densities (`portraitGeometry(h, seats)`): up to 6 seats the table is `roomy` (larger card backs lying side by
 * side like on the desktop, the own stack beside the hole cards); 7 to 9 seats keep the compact lanes.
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

/** Round stool diameter (cqw): 59px on a 360px phone, 64px at 393px, 70px on the widest stage. */
export const SEAT_D = 16.4;
const SEAT_R = SEAT_D / 2;
/** From the own stool to the hand strength: past the clock and the rim of a winner, which are wider than the stool. */
const HAND_AIR = 3.4;
/** Sticker trigger: a 44px button right of the hero stool. */
const STICKER_BTN = { w: 11.2, gap: 2.4 } as const;
/** Opponent card back width and fan (cqw). */
export const OPP_CARD_W = 7;
export const OPP_CARD_FAN = 3.4;
/** Up to 6 seats: larger backs lying side by side, both motifs in full view (as on the desktop). */
export const ROOMY_CARD_W = 8.6;
export const ROOMY_CARD_FAN = 6;
const ROOMY_MAX_SEATS = 6;
const isRoomy = (seats: number): boolean => seats <= ROOMY_MAX_SEATS;
/** Hero hole cards: 19cqw wide, centre distance of the two cards (cqw). */
/** A shown opponent hand lies larger on the cloth, a short pitch away from its stool. */
export const OPP_SHOW = { scale: 1.25, pitch: 4.2 } as const;
export const ROOMY_SHOW = { scale: 1.12 } as const;
/** The hero's shown hand: tossed `rise` cqw up the table, closed up by `dx` per card; larger than the board cards, as
    wide as the hands shown at 8 and 4 o'clock leave it. */
export const HERO_SHOW = { scale: 0.78, dx: 4.3, rise: 17.2, tilt: 5 } as const;
export const HERO_CARD_W = 19;
export const HERO_CARD_FAN = 16.5;
/** Step between the own cards while there are three of them. */
export const HERO_THREE_STEP = 14;
/** Centre line of the free flank between the screen edge and the own hole cards. */
const HERO_FLANK_X = (50 - (HERO_CARD_W + HERO_CARD_FAN) / 2) / 2;
/** Dealer puck diameter (cqw). */
export const PUCK_D = 5.4;
/** The chips of a street bet stand this far above its anchor, the amount hangs below them. */
const BET_CHIPS_UP = 2.6;
/** Footprint of its chips (two columns of two, higher piles grow upward) and of its amount (seven narrow letters), from the middle of the lowest chips. */
const BET_PARTS = [
  // Chips are round: full width only in the middle of their height.
  { w: 8.6, top: -3.3, bottom: 3.3 },
  { w: 10.2, top: -1.9, bottom: 2 },
  { w: 11.8, top: 4.1, bottom: 6.8 },
] as const;
/** Any two street bets keep at least this distance (px) on the narrowest supported phone (360px). */
export const BET_MIN_GAP_PX = 44;
/** Amount of the pot with its word: the type steps down before it gets wider (`--pot-room`, portraitTable.css). */
const POT_BOX = { w: 33, h: 6 } as const;
/** Community cards: width 12.6cqw, gap 4px. */
export const BOARD_CARD_W = 12.6;
const BOARD_GAP = 1.03;

/** Table: x from 3 to 97 with half-round caps (radius 47). */
const TABLE_X = { left: 3, right: 97 } as const;
/** Wood + dark padded edge: the blue cloth starts here. */
const TABLE_RAIL = 5.5;
/** Cream betting line: distance from the outer table edge. */
const BET_LINE_INSET = 8;
export const TABLE_CORNER = { rx: 47, ry: 47 } as const;
/** Oval height range (cqw). Below the minimum the shell narrows the stage instead. */
export const TABLE_H = { min: 112, max: 140 } as const;
/** Up to 6 seats nobody sits at 9 / 3 o'clock beside the pot: the oval may be shorter, so the stage gets wider. */
export const ROOMY_TABLE_MIN = 109;

/** Fixed parts of the stage around the oval: air for the callout above the top stool + half a stool on top. */
const TOP_FIXED = 4.6 + SEAT_R;
/** Hero cards: their centre lies this far above the bottom table edge. */
const HERO_CARDS_UP = 1;
const ROOMY_CARDS_UP = 4;
const HERO_CARD_H = HERO_CARD_W * CARD_RATIO;
/** Air between the fanned hole cards and the own stool: the clock around it stays whole, also at 12 o'clock where it runs out. */
const HERO_STOOL_GAP = 3.4;
/** Below the own stool: the clock and a little air. */
const HERO_STOOL_AIR = 2.4;
/** From the bottom table edge down to the end of the stage: lower half of the cards, the hero stool, its clock. */
const heroZone = (cardsUp: number): number => HERO_CARD_H / 2 - cardsUp + HERO_STOOL_GAP + SEAT_D + HERO_STOOL_AIR;
/** Smallest stage height (cqw) the layout supports; shorter screens get a narrower stage. */
export const MIN_STAGE_H = TOP_FIXED + TABLE_H.min + heroZone(HERO_CARDS_UP);
const ROOMY_MIN_STAGE_H = TOP_FIXED + ROOMY_TABLE_MIN + heroZone(ROOMY_CARDS_UP);
export const minStageH = (seats: number): number => (isRoomy(seats) ? ROOMY_MIN_STAGE_H : MIN_STAGE_H);
/** Air above the top stool while the amount row is open (cqw): enough for its ring, the callout may touch the HUD. */
export const STAGE_AIR_TOP = 1;

export interface MobileSlot {
  /** Clock position on the portrait table (hero = 6). */
  clock: number;
  /** Stool centre. */
  stool: MPt;
  /** Hole cards (opponents: small backs in front of the stool; hero: big pair). */
  cards: MPt;
  /** Street bet chips (amount below the chips). */
  bet: MPt;
  dealer: MPt;
  /** Centre of the hand once it is shown (opponents). Set so that shown hands never lie on each other, on the
      board or on the hero's shown hand. */
  shown?: MPt;
  /** Where the "+N" of a won pot stands (winLabelAt). Default: on the cloth beside the shown hand. */
  winAt?: WinLabelSide;
  /** How much lower than the middle of that hand it stands there. */
  winDy?: number;
  /** Card back width, fan and size once shown (roomy tables; default: the compact sizes). */
  size?: { w: number; fan: number; show: number };
  /** The hero's own stool (below the big hole cards). */
  hero?: boolean;
}

export interface PortraitGeometry {
  /** Stage height (cqw). */
  h: number;
  /** Outer table box (rail included). */
  table: MBox;
  board: { cx: number; cy: number; cardW: number; gap: number };
  pot: MPt;
  /** Base of the collected chips: in the middle of the cloth, below the amount. */
  potPile: MPt;
  /** Most columns / chips per column of that pile, so it never grows into a neighbour. */
  potPileMax: { columns: number; perColumn: number };
  /** Chips per column of a street bet: low piles where the cards above it are close. */
  betPerColumn: number;
  /** The own stack on the cloth right of the hole cards (roomy tables only). */
  heroStack?: MPt;
  /** Up to 6 seats (see ROOMY_MAX_SEATS). */
  roomy: boolean;
  hero: MobileSlot;
  /** Hand strength: on the dark floor left of the hero stool (the anchor is the right end of the text). */
  heroHand: MPt;
  /** Where the hero's folded cards land: small and face down in front of their owner. */
  heroFoldLand: MPt;
  /** Where the hero's shown cards land after the forward toss: on the free lower felt, above the hole cards. */
  heroShowLand: MPt;
  /** Sticker trigger button (right of the hero stool) . */
  stickerBtn: MPt;
  /** Where the own sent sticker shows: the free right flank beside the own cards, never on the own name. */
  heroSticker: MPt;
  /** Every opponent position by clock hour. */
  opponents: Record<number, MobileSlot>;

  /** Spectators see seat 0 as a normal stool on the bottom rail (where the hero cards would be). */
  spectatorBottom: MobileSlot;
}

function mirror(s: MobileSlot, clock: number): MobileSlot {
  const m = (p: MPt): MPt => ({ x: 100 - p.x, y: p.y });
  return { ...s, clock, stool: m(s.stool), cards: m(s.cards), bet: m(s.bet), dealer: m(s.dealer), shown: s.shown && m(s.shown) };
}

/** Side stools keep this centre x at least: the clock around them (19.2% wider than the stool) ends inside the screen. */
const SIDE_X = 10.2;

/**
 * The whole portrait layout for a stage `stageH` cqw tall and a table of `seats`. Pure: the same input always gives
 * the same anchors.
 */
export function portraitGeometry(stageH: number, seats = 9): PortraitGeometry {
  return isRoomy(seats) ? roomyGeometry(stageH) : compactGeometry(stageH);
}

/** Table box for a stage height: outer oval, extra length `e` beyond the minimum, contour of the left side. */
function ovalFor(stageH: number, minH: number, zone: number, thMin: number) {
  const h = Math.max(minH, stageH);
  const th = Math.min(TABLE_H.max, h - TOP_FIXED - zone);
  const slack = h - TOP_FIXED - zone - th;
  const ty = TOP_FIXED + slack * 0.5;
  const tb = ty + th;
  const R = TABLE_CORNER.rx;
  const sideStool = (y: number): MPt => {
    const dy = y < ty + R ? ty + R - y : y > tb - R ? y - (tb - R) : 0;
    return { x: Math.max(SIDE_X, 50 - Math.sqrt(Math.max(0, R * R - dy * dy))), y };
  };
  return { h, ty, tb, e: th - thMin, sideStool };
}

/** 2 to 6 seats. */
function roomyGeometry(stageH: number): PortraitGeometry {
  const { h, ty, tb, e, sideStool } = ovalFor(stageH, ROOMY_MIN_STAGE_H, heroZone(ROOMY_CARDS_UP), ROOMY_TABLE_MIN);
  const size = { w: ROOMY_CARD_W, fan: ROOMY_CARD_FAN, show: ROOMY_SHOW.scale };

  const board = { cx: 50, cy: ty + 47.5 + e * 0.42, cardW: BOARD_CARD_W, gap: BOARD_GAP };
  const cy = board.cy;
  const pot: MPt = { x: 50, y: cy + (BOARD_CARD_W * CARD_RATIO) / 2 + 2 + POT_BOX.h / 2 };

  const heroCardsY = tb - ROOMY_CARDS_UP;
  const heroCardTop = heroCardsY - HERO_CARD_H / 2;
  const heroStoolY = heroCardsY + HERO_CARD_H / 2 + HERO_STOOL_GAP + SEAT_R;
  const hero: MobileSlot = {
    clock: 6,
    hero: true,
    stool: { x: 50, y: heroStoolY },
    cards: { x: 50, y: heroCardsY },
    bet: { x: 50, y: heroCardTop - 9.7 - e * 0.06 },
    // Left of the hole cards, as on the desktop; the own stack stands on the right.
    dealer: { x: 35, y: heroCardTop - 4.8 },
  };

  // 12 o'clock: cards, then the bet straight down the middle, the puck beside the cards.
  const p12: MobileSlot = {
    clock: 12,
    winAt: 'beside-stool',
    size,
    stool: { x: 50, y: ty },
    cards: { x: 50, y: ty + 15.2 },
    bet: { x: 50, y: ty + 27.8 + e * 0.06 },
    dealer: { x: 61, y: ty + 15.8 },
    shown: { x: 50, y: ty + 17.6 },
  };
  // 10 / 2 o'clock, above the board: the bet one step further in and lower, so its amount hangs free below the cards and
  // beside the bet of 12 o'clock. The puck lies on the rail side above the cards.
  const y10 = ty + 25 + e * 0.24;
  const p10: MobileSlot = {
    clock: 10,
    size,
    // Below the hand of 12 o'clock
    winDy: 0.6,
    stool: sideStool(y10),
    cards: { x: 25.9, y: y10 + 1.5 },
    bet: { x: 39, y: y10 + 9 },
    dealer: { x: 30, y: y10 - 8 },
    shown: { x: 27.8, y: y10 + 1.9 },
  };
  // Below the board: 8 / 4 o'clock (5 and 6 seats) and 9 / 3 o'clock (4 seats) share one lane, the 9 a little higher.
  // The bet lies above its own cards, right below the board: the middle belongs to the pot and to the own bet.
  const lower = (clock: number, y: number): MobileSlot => ({
    clock,
    size,
    stool: sideStool(y),
    cards: { x: 26.2, y: y - 0.5 },
    bet: { x: 25.8, y: y - 12 },
    dealer: { x: 37.6, y: y - 0.5 },
    shown: { x: 27.8, y: y - 0.6 },
  });
  const p8 = lower(8, ty + 74.7 + e * 0.72);
  const p9 = lower(9, ty + 74.7 + e * 0.6);

  return {
    h,
    roomy: true,
    table: { left: TABLE_X.left, right: TABLE_X.right, top: ty, bottom: tb },
    board,
    pot,
    potPile: { x: 50, y: pot.y + POT_BOX.h / 2 + 5.4 + e * 0.05 },
    potPileMax: { columns: 3, perColumn: e < 6 ? 4 : 6 },
    betPerColumn: e < 6 ? 2 : 4,
    // Inside the betting line and above the right hole card: neither covers it.
    heroStack: { x: 71, y: heroCardTop - 2 - Math.min(2, e * 0.3) },
    hero,
    heroHand: { x: 50 - SEAT_R - HAND_AIR, y: heroStoolY },
    // The folded pair stays in front of its owner, on the cloth the hole cards have just left.
    heroFoldLand: { x: 50, y: heroCardTop + 1 },
    heroShowLand: { x: 50, y: heroCardsY - HERO_SHOW.rise },
    stickerBtn: { x: 50 + SEAT_R + STICKER_BTN.gap + STICKER_BTN.w / 2, y: heroStoolY },
    heroSticker: { x: 100 - HERO_FLANK_X, y: heroCardsY },
    opponents: { 8: p8, 9: p9, 10: p10, 12: p12, 2: mirror(p10, 2), 3: mirror(p9, 3), 4: mirror(p8, 4) },
    spectatorBottom: {
      clock: 6,
      winAt: 'beside-stool',
      size,
      stool: { x: 50, y: tb },
      cards: { x: 50, y: tb - 15.2 },
      bet: { x: 50, y: tb - 26 },
      dealer: { x: 61, y: tb - 15.8 },
    },
  };
}

/** 7 to 9 seats. */
function compactGeometry(stageH: number): PortraitGeometry {
  const zone = heroZone(HERO_CARDS_UP);
  const h = Math.max(MIN_STAGE_H, stageH);
  const th = Math.min(TABLE_H.max, h - TOP_FIXED - zone);
  const slack = h - TOP_FIXED - zone - th;
  const ty = TOP_FIXED + slack * 0.5;
  const tb = ty + th;
  /** Extra oval length beyond the minimum: 40 % opens the upper cap, 60 % the lower half. */
  const e = th - TABLE_H.min;
  const R = TABLE_CORNER.rx;
  /** Outer contour (left side) at height y. */
  const contourX = (y: number): number => {
    const dy = y < ty + R ? ty + R - y : y > tb - R ? y - (tb - R) : 0;
    return 50 - Math.sqrt(Math.max(0, R * R - dy * dy));
  };
  const sideStool = (y: number): MPt => ({ x: Math.max(SIDE_X, contourX(y)), y });

  const board = { cx: 50, cy: ty + 48.6 + e * 0.4, cardW: BOARD_CARD_W, gap: BOARD_GAP };
  const cy = board.cy;
  const boardHalfH = (BOARD_CARD_W * CARD_RATIO) / 2;
  const pot: MPt = { x: 50, y: cy + boardHalfH + 2 + POT_BOX.h / 2 };

  const heroCardsY = tb - HERO_CARDS_UP;
  const heroCardTop = heroCardsY - HERO_CARD_H / 2;
  const heroStoolY = heroCardsY + HERO_CARD_H / 2 + HERO_STOOL_GAP + SEAT_R;
  const hero: MobileSlot = {
    clock: 6,
    hero: true,
    stool: { x: 50, y: heroStoolY },
    cards: { x: 50, y: heroCardsY },
    // Between the pot and the hole cards, with >= 18px of free cloth above the cards.
    bet: { x: 50, y: heroCardTop - 12.7 - e * 0.06 },
    // On the cloth right above the right hole card.
    dealer: { x: 64.8, y: heroCardTop - 4.9 },
  };

  // Upper cap. 12 o'clock (short-handed): cards, then the bet straight down the middle.
  const p12: MobileSlot = {
    clock: 12,
    winAt: 'beside-stool',
    stool: { x: 50, y: ty },
    cards: { x: 50, y: ty + 14 },
    bet: { x: 50, y: ty + 25.9 },
    dealer: { x: 59.6, y: ty + 15.2 },
  };
  // 11 / 1 o'clock (7 and 9 seats): the stool on the cap, cards below it, the bet beside the cards toward 12 with its
  // amount below their edge, the puck under the cards.
  const x11 = 32;
  const p11: MobileSlot = {
    clock: 11,
    winAt: 'above',
    stool: { x: x11, y: ty + R - Math.sqrt(R * R - (50 - x11) * (50 - x11)) },
    cards: { x: 32.6, y: ty + 17.6 },
    bet: { x: 43.8, y: ty + 22.1 },
    dealer: { x: 33.4, y: ty + 25.9 },
  };
  // 10 / 2 o'clock: where the cap runs into the side. Cards in front of the stool, the bet one step further in and lower,
  // the puck below the cards (all above the board).
  const y10 = ty + 27 + e * 0.1;
  const p10: MobileSlot = {
    clock: 10,
    // Above the name of the winning hand
    winDy: -1.2,
    stool: sideStool(y10),
    cards: { x: 24.5, y: y10 + 1.1 },
    bet: { x: 36.2, y: y10 + 8.1 },
    dealer: { x: 22, y: y10 + 9.6 },
  };
  // 9 / 3 o'clock: below the board. Cards in front, the bet between them and the chips of the pot, the puck on the rail
  // side below the cards.
  const y9 = cy + 18.5 + e * 0.25;
  const p9: MobileSlot = {
    clock: 9,
    winAt: 'under-hand',
    stool: sideStool(y9),
    cards: { x: 24.4, y: y9 - 0.5 },
    bet: { x: 36.6, y: y9 + 4.3 },
    dealer: { x: 18.3, y: y9 + 9 },
  };
  // 8 / 4 o'clock: on the lower cap. Cards in front, the bet right above its own cards (clearly nearer to them
  // than to the 9 o'clock cards), the puck beside the cards; never down at the hero's cards.
  const y8 = y9 + 24.5 + e * 0.15;
  const p8: MobileSlot = {
    clock: 8,
    // Above the own shown hand
    winDy: -5,
    stool: sideStool(y8),
    cards: { x: 26.8, y: y8 - 1.5 },
    bet: { x: 26.35, y: y8 - 11.1 },
    dealer: { x: 35.7, y: y8 - 2 },
  };

  // Shown hands: a short pitch toward the board. Two seats pitch sideways instead: 11 / 1 o'clock would land on
  // the 10 / 2 o'clock hand, 9 / 3 o'clock would land on the board.
  const pitched = (at: MPt): MPt => {
    const len = Math.hypot(board.cx - at.x, cy - at.y) || 1;
    return { x: at.x + ((board.cx - at.x) / len) * OPP_SHOW.pitch, y: at.y + ((cy - at.y) / len) * OPP_SHOW.pitch };
  };
  for (const s of [p8, p10, p12]) s.shown = pitched(s.cards);
  p11.shown = { x: p11.cards.x + 4.4, y: p11.cards.y + 0.4 };
  p9.shown = { x: p9.cards.x + 1.6, y: p9.cards.y + 0.6 };

  const opponents: Record<number, MobileSlot> = {
    8: p8, 9: p9, 10: p10, 11: p11, 12: p12,
    1: mirror(p11, 1), 2: mirror(p10, 2), 3: mirror(p9, 3), 4: mirror(p8, 4),
  };

  return {
    h,
    roomy: false,
    table: { left: TABLE_X.left, right: TABLE_X.right, top: ty, bottom: tb },
    board,
    pot,
    potPile: { x: 50, y: pot.y + POT_BOX.h / 2 + 5.4 + e * 0.02 },
    potPileMax: { columns: 2, perColumn: 3 },
    betPerColumn: 2,
    hero,
    heroHand: { x: 50 - SEAT_R - HAND_AIR, y: heroStoolY },
    // The folded pair stays in front of its owner, on the cloth the hole cards have just left.
    heroFoldLand: { x: 50, y: heroCardTop + 1 },
    heroShowLand: { x: 50, y: heroCardsY - HERO_SHOW.rise },
    stickerBtn: { x: 50 + SEAT_R + STICKER_BTN.gap + STICKER_BTN.w / 2, y: heroStoolY },
    heroSticker: { x: 100 - HERO_FLANK_X, y: heroCardsY },
    opponents,
    spectatorBottom: {
      clock: 6,
      winAt: 'beside-stool',
      stool: { x: 50, y: tb },
      cards: { x: 50, y: tb - 14 },
      bet: { x: 50, y: tb - 24.2 },
      dealer: { x: 59.6, y: tb - 15.2 },
    },
  };
}

/** Clockwise subsets (from the hero's left) per number of opponents. 6-max: 8, 10, 12, 2, 4. */
const SUBSETS: Record<number, number[]> = {
  1: [12],
  2: [10, 2],
  // Four-handed: hero below, one opposite, two flanks at pot height (not all three in the upper third).
  3: [9, 12, 3],
  4: [8, 10, 2, 4],
  5: [8, 10, 12, 2, 4],
  6: [8, 10, 11, 1, 2, 4],
  7: [8, 9, 10, 12, 2, 3, 4],
  8: [8, 9, 10, 11, 1, 2, 3, 4],
};

/** Slots for a table of `maxSeats` (2..9): slot 0 is the hero, then clockwise. */
export function mobileLayoutFor(maxSeats: number, geo: PortraitGeometry = portraitGeometry(minStageH(maxSeats), maxSeats), spectator = false): MobileSlot[] {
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

function boxAround(c: MPt, w: number, h: number): MBox {
  return { left: c.x - w / 2, right: c.x + w / 2, top: c.y - h / 2, bottom: c.y + h / 2 };
}

export function boardBox(g: PortraitGeometry): MBox {
  const w = 5 * g.board.cardW + 4 * g.board.gap;
  return boxAround({ x: g.board.cx, y: g.board.cy }, w, g.board.cardW * CARD_RATIO);
}

export function potBox(g: PortraitGeometry): MBox {
  return boxAround(g.pot, POT_BOX.w, POT_BOX.h);
}

/** Bounding box of the round stool. */
export function seatBox(s: MobileSlot): MBox {
  return boxAround(s.stool, SEAT_D, SEAT_D);
}

/** Does the round stool of `s` reach into box `b` (with `air` cqw to spare)? */
export function seatHitsBox(s: MobileSlot, b: MBox, air = 0): boolean {
  const nx = Math.min(Math.max(s.stool.x, b.left), b.right);
  const ny = Math.min(Math.max(s.stool.y, b.top), b.bottom);
  return Math.hypot(s.stool.x - nx, s.stool.y - ny) < SEAT_D / 2 + air;
}

/** Do two round stools touch (with `air` cqw to spare)? */
export function seatsTouch(a: MobileSlot, b: MobileSlot, air = 0): boolean {
  return Math.hypot(a.stool.x - b.stool.x, a.stool.y - b.stool.y) < SEAT_D + air;
}

export function oppCardsBox(s: MobileSlot): MBox {
  const w = s.size?.w ?? OPP_CARD_W;
  return boxAround(s.cards, w + (s.size?.fan ?? OPP_CARD_FAN), w * CARD_RATIO);
}

/** All four corners of the opponent's card backs lie on the blue cloth. */
export function cardsOnFelt(g: PortraitGeometry, s: MobileSlot, air = 0): boolean {
  const b = oppCardsBox(s);
  return [
    { x: b.left, y: b.top },
    { x: b.right, y: b.top },
    { x: b.left, y: b.bottom },
    { x: b.right, y: b.bottom },
  ].every((p) => insideFelt(g, p, air));
}

/** Footprint of a shown opponent hand. */
export function shownCardsBox(s: MobileSlot): MBox {
  const w = s.size?.w ?? OPP_CARD_W;
  const k = s.size?.show ?? OPP_SHOW.scale;
  return boxAround(s.shown ?? s.cards, (w + (s.size?.fan ?? OPP_CARD_FAN)) * k, w * CARD_RATIO * k);
}

/** Footprint of the hero's shown hand on the cloth (the cards pivot at 90 % of their height, tilt included). */
export function heroShownBox(g: PortraitGeometry): MBox {
  const w = HERO_CARD_W * HERO_SHOW.scale;
  const hgt = w * CARD_RATIO;
  const slack = Math.sin((HERO_SHOW.tilt * Math.PI) / 180) * hgt;
  const half = HERO_CARD_FAN / 2 - HERO_SHOW.dx + w / 2 + slack;
  const pivotY = g.hero.cards.y - (HERO_CARD_W * CARD_RATIO) / 2 + 0.9 * HERO_CARD_W * CARD_RATIO - HERO_SHOW.rise;
  return { left: 50 - half, right: 50 + half, top: pivotY - 0.9 * hgt - 1, bottom: pivotY + 0.1 * hgt + 1 };
}

export function heroCardsBox(g: PortraitGeometry): MBox {
  return boxAround(g.hero.cards, HERO_CARD_W + HERO_CARD_FAN, HERO_CARD_W * CARD_RATIO);
}

/** The chips (two boxes) and the amount of a street bet. */
export function betParts(s: MobileSlot): MBox[] {
  const { x, y } = betChipsAt(s);
  return BET_PARTS.map((p) => ({ left: x - p.w / 2, right: x + p.w / 2, top: y + p.top, bottom: y + p.bottom }));
}

/** Chips of a street bet: the resting pile and every flight share this one point. */
export function betChipsAt(s: MobileSlot): MPt {
  return { x: s.bet.x, y: s.bet.y - BET_CHIPS_UP };
}

/** Footprint of the chips in the middle, as large as the pile may get. */
export function potPileBox(g: PortraitGeometry): MBox {
  const { x, y } = g.potPile;
  const w = g.potPileMax.columns > 2 ? 13.8 : 10.2;
  return { left: x - w / 2, right: x + w / 2, top: y - 3.4 - 0.58 * (g.potPileMax.perColumn - 1), bottom: y + 4 };
}

/** Footprint of the own stack (3 columns, up to 7 chips tall). */
export function heroStackBox(at: MPt): MBox {
  return { left: at.x - 6.8, right: at.x + 6.8, top: at.y - 7, bottom: at.y + 3 };
}

/** Height of an opponent's "+N" (`--win-size` in portraitTable.css), its length up to "+1.250", and how far the rim of the
 *  winner reaches over the stool, as a share of its diameter (seats.css). */
const WIN_LABEL = { w: 19, h: 0.31 * SEAT_D } as const;
const WIN_RIM = 0.08;
/** Air between that number and what it stands beside. */
const WIN_AIR = 0.9;
export type WinLabelSide = 'above' | 'beside-stool' | 'beside-hand' | 'under-hand';

/**
 * Where an opponent's "+N" stands: fully on the cloth or fully on the floor, never on the maple. The rail runs right beside
 * the stools at the sides, so theirs stands on the cloth next to the hand that has won, or under it where the board is
 * close. At the ends of the table it stands on the floor, above the stool or beside it. `at` is the middle of the end it
 * grows from (`above`: the middle of its lower edge).
 */
export function winLabelAt(s: MobileSlot): { at: MPt; side: WinLabelSide; grows: 'left' | 'right' | 'both' } {
  const side = s.winAt ?? 'beside-hand';
  const grows = s.stool.x > 50 ? 'left' : 'right';
  const out = grows === 'right' ? 1 : -1;
  if (side === 'above') return { at: { x: s.stool.x, y: s.stool.y - SEAT_R - WIN_RIM * SEAT_D - WIN_AIR }, side, grows: 'both' };
  // The stool stands on the edge of the table: beside it the number clears the curve of the rail.
  if (side === 'beside-stool') return { at: { x: s.stool.x + SEAT_R + WIN_RIM * SEAT_D + WIN_AIR, y: s.stool.y + (s.clock === 6 ? 1 : -1) * 3.6 }, side, grows };
  const hand = shownCardsBox(s);
  // It begins beside the puck.
  if (side === 'under-hand') return { at: { x: s.dealer.x + out * (PUCK_D / 2 + 0.8), y: hand.bottom + WIN_AIR + WIN_LABEL.h / 2 }, side, grows };
  return { at: { x: (out > 0 ? hand.right : hand.left) + out * WIN_AIR, y: (hand.top + hand.bottom) / 2 + (s.winDy ?? 0) }, side, grows };
}

/** The room of that number, `w` cqw long. */
export function winLabelBox(s: MobileSlot, w: number = WIN_LABEL.w): MBox {
  const { at, side, grows } = winLabelAt(s);
  const left = grows === 'both' ? at.x - w / 2 : grows === 'right' ? at.x : at.x - w;
  const top = side === 'above' ? at.y - WIN_LABEL.h : at.y - WIN_LABEL.h / 2;
  return { left, right: left + w, top, bottom: top + WIN_LABEL.h };
}

export function puckBox(s: MobileSlot): MBox {
  return boxAround(s.dealer, PUCK_D, PUCK_D);
}

/** Do two things made of several boxes lie on each other? */
export const partsOverlap = (a: MBox[], b: MBox[], air = 0): boolean => a.some((p) => b.some((q) => boxesOverlap(p, q, air)));

export function boxesOverlap(a: MBox, b: MBox, air = 0): boolean {
  return a.left < b.right + air && b.left < a.right + air && a.top < b.bottom + air && b.top < a.bottom + air;
}

/**
 * Is point p inside the white betting line (a rounded rectangle with elliptical corners, `BET_LINE_INSET` inside
 * the outer table edge), with at least `air` cqw to spare?
 */
function insideBetLine(g: PortraitGeometry, p: MPt, air = 0): boolean {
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

/** Is point p on the blue felt (inside the rail) with at least `air` cqw to the rail? */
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
export function puckOnFelt(g: PortraitGeometry, s: { dealer: MPt }, air = 0): boolean {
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
