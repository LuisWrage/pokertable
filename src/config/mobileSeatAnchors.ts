/**
 * Portrait phone table (MobilePortraitTable): one stage, all anchors in cqw of the stage width (x and y in the same
 * unit, so distances are isotropic). The stage is 100cqw wide; its height H (cqw) follows the screen: the shell
 * measures the space between the top HUD and the thumb dock and passes H to `portraitGeometry(H)`.
 *
 * The table is the desktop table turned on its long axis (scripts/build-portrait-table.py cuts it from the same
 * raster): a stadium 94 wide and 106..140 tall with half-round caps, 4.2 of Hinoki rail, the dark padded edge,
 * Aizome cloth and the cream betting line 8 inside the outer edge.
 *
 *   - Seats are the same round stools as on the desktop (name, stack, timer ring and seconds inside), 16.4 across.
 *     The hero sits bottom centre below the table, the own hole cards lie fanned in front of the stool.
 *   - Opponents follow the contour: 12 o'clock (short-handed) or 11 / 1 on the upper cap, 10 / 2 where the cap
 *     meets the sides, 9 / 3 and 8 / 4 down the sides, below the board. A side stool never sits beside the board.
 *   - Every seat has its own lane toward the centre: card backs right in front of the stool, the street bet one
 *     step further in, the dealer puck beside the cards. Any two bet anchors are >= 44px apart on a 360px phone.
 *   - Board: five fixed slots in one row; the pot centred right below it.
 *   - The dealer puck always lies on the blue cloth inside the betting line.
 *
 * Two densities (`portraitGeometry(h, seats)`): up to 6 seats the table is `roomy` (larger card backs lying side by
 * side like on the desktop, the pot pile in the middle of the cloth, the own stack beside the hole cards); 7 to 9
 * seats keep the compact lanes.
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
/** Sticker trigger: a 44px button right of the hero stool. */
export const STICKER_BTN = { w: 11.2, gap: 2.4 } as const;
/** One sticker wing: 2 x 2 targets of 44px plus padding and hairline (92px), ending 24px above the stool centre line (2px above the button row). */
export const STICKER_WING = { wPx: 92, hPx: 92, liftPx: 24 } as const;
/** Opponent card back width and fan (cqw). */
export const OPP_CARD_W = 7;
export const OPP_CARD_FAN = 3.4;
/** Up to 6 seats: larger backs lying side by side, both motifs in full view (as on the desktop). */
export const ROOMY_CARD_W = 8.6;
export const ROOMY_CARD_FAN = 6.6;
export const ROOMY_MAX_SEATS = 6;
export const isRoomy = (seats: number): boolean => seats <= ROOMY_MAX_SEATS;
/** Hero hole cards: 19cqw wide, centre distance of the two cards (cqw). */
/** A shown opponent hand lies larger on the cloth, a short pitch away from its stool. */
export const OPP_SHOW = { scale: 1.3, pitch: 4.2 } as const;
export const ROOMY_SHOW = { scale: 1.12 } as const;
/** The hero's shown hand: tossed `rise` cqw up the table, closed up by `dx` per card, at the size of a board card. */
export const HERO_SHOW = { scale: 0.66, dx: 3.8, rise: 16.4, tilt: 7 } as const;
export const HERO_CARD_W = 19;
export const HERO_CARD_FAN = 16.5;
/** Centre line of the free flank between the screen edge and the own hole cards. */
const HERO_FLANK_X = (50 - (HERO_CARD_W + HERO_CARD_FAN) / 2) / 2;
/** Dealer puck diameter (cqw). */
export const PUCK_D = 5.4;
/** Street bet footprint (chips + amount below them). */
export const BET_BOX = { w: 10, h: 9 } as const;
/** The chips of a street bet stand this far above the middle of that footprint, the amount hangs below them. */
export const BET_CHIPS_UP = 2.6;
/** Any two street bets keep at least this distance (px) on the narrowest supported phone (360px). */
export const BET_MIN_GAP_PX = 44;
/** Pot readout footprint ("Pot 12.500" + compact chips in one row). */
export const POT_BOX = { w: 34, h: 6 } as const;
/** Community cards: width 12.6cqw, gap 4px. */
export const BOARD_CARD_W = 12.6;
export const BOARD_GAP = 1.03;

/** Table: x from 3 to 97 with half-round caps (radius 47). */
export const TABLE_X = { left: 3, right: 97 } as const;
/** Visible Hinoki wood of the rail (16.5px on a 393px phone). */
export const TABLE_WOOD = 4.2;
/** Wood + dark padded edge: the blue cloth starts here. */
export const TABLE_RAIL = 5.5;
/** Cream betting line: distance from the outer table edge. */
export const BET_LINE_INSET = 8;
export const TABLE_CORNER = { rx: 47, ry: 47 } as const;
/** Oval height range (cqw). Below the minimum the shell narrows the stage instead. */
export const TABLE_H = { min: 112, max: 140 } as const;
/** Up to 6 seats nobody sits at 9 / 3 o'clock beside the pot: the oval may be shorter, so the stage gets wider. */
export const ROOMY_TABLE_MIN = 106;

/** Fixed parts of the stage around the oval: air for the callout above the top stool + half a stool on top. */
const TOP_FIXED = 4.6 + SEAT_R;
/** Hero cards: their centre lies this far above the bottom table edge. */
const HERO_CARDS_UP = 1;
const ROOMY_CARDS_UP = 4;
const HERO_CARD_H = HERO_CARD_W * CARD_RATIO;
/** Air between the fanned hole cards and the own stool (the active ring stays whole). */
const HERO_STOOL_GAP = 1.6;
/** From the bottom table edge down to the end of the stage: lower half of the cards, the hero stool, 1.2 of air. */
const heroZone = (cardsUp: number): number => HERO_CARD_H / 2 - cardsUp + HERO_STOOL_GAP + SEAT_D + 1.2;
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
  /** Top-rail stool: the "+N" win label goes below the stool (the action callout always floats above it). */
  topRail?: boolean;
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
  /** Base of the collected chips: in the middle of the cloth below the amount, or left of it (7 to 9 seats). */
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
  /** Where the hero's folded cards land: small and face down below the pot. */
  heroFoldLand: MPt;
  /** Where the hero's shown cards land after the forward toss: on the free lower felt, above the hole cards. */
  heroShowLand: MPt;
  /** Sticker trigger button (right of the hero stool) and the bottom centre of the 4x2 tray (above the hole cards). */
  stickerBtn: MPt;
  /** Sticker menu: two 2 x 2 wings in the free flanks left and right of the own hole cards (anchor = bottom centre). */
  stickerWings: { left: MPt; right: MPt };
  /** Where the own sent sticker shows: the free right flank beside the own cards, never on the own name. */
  heroSticker: MPt;
  /** Big "+N" when the hero wins: on the pot. */
  heroWinPlus: MPt;
  /** Short table notes ("Warte auf den Host"): on the free cloth below the pot. */
  note: MPt;
  /** Every opponent position by clock hour. */
  opponents: Record<number, MobileSlot>;

  /** Spectators see seat 0 as a normal stool on the bottom rail (where the hero cards would be). */
  spectatorBottom: MobileSlot;
}

function mirror(s: MobileSlot, clock: number): MobileSlot {
  const m = (p: MPt): MPt => ({ x: 100 - p.x, y: p.y });
  return { clock, stool: m(s.stool), cards: m(s.cards), bet: m(s.bet), dealer: m(s.dealer), shown: s.shown ? m(s.shown) : undefined, topRail: s.topRail, size: s.size };
}

/** Side stools keep this centre x at least (4px to the screen edge on a 360px phone, active scale included). */
const SIDE_X = 9.6;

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

  const board = { cx: 50, cy: ty + 46 + e * 0.42, cardW: BOARD_CARD_W, gap: BOARD_GAP };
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
    dealer: { x: 35, y: heroCardTop - 3.5 },
  };

  // 12 o'clock: cards, then the bet straight down the middle, the puck beside the cards.
  const p12: MobileSlot = {
    clock: 12,
    topRail: true,
    size,
    stool: { x: 50, y: ty },
    cards: { x: 50, y: ty + 15.2 },
    bet: { x: 50, y: ty + 26 + e * 0.06 },
    dealer: { x: 61, y: ty + 15.8 },
    shown: { x: 50, y: ty + 16.6 },
  };
  // 10 / 2 o'clock, above the board: the bet one step further in, the puck on the rail side above the cards.
  const y10 = ty + 25 + e * 0.24;
  const p10: MobileSlot = {
    clock: 10,
    size,
    stool: sideStool(y10),
    cards: { x: 26.4, y: y10 + 1.5 },
    bet: { x: 39, y: y10 + 6.5 },
    dealer: { x: 30, y: y10 - 8 },
    shown: { x: 27.8, y: y10 + 1.9 },
  };
  // Below the board: 8 / 4 o'clock (5 and 6 seats) and 9 / 3 o'clock (4 seats) share one lane, the 9 a little higher.
  const lower = (clock: number, y: number): MobileSlot => ({
    clock,
    size,
    stool: sideStool(y),
    cards: { x: 26.4, y: y - 0.5 },
    bet: { x: 39, y: y - 1.5 },
    dealer: { x: 25, y: y - 10.2 },
    shown: { x: 27.8, y: y - 0.6 },
  });
  const p8 = lower(8, ty + 74 + e * 0.72);
  const p9 = lower(9, ty + 71 + e * 0.6);

  return {
    h,
    roomy: true,
    table: { left: TABLE_X.left, right: TABLE_X.right, top: ty, bottom: tb },
    board,
    pot,
    potPile: { x: 50, y: pot.y + POT_BOX.h / 2 + 6 + e * 0.05 },
    potPileMax: { columns: 3, perColumn: 4 },
    betPerColumn: e < 6 ? 3 : 5,
    heroStack: { x: 72.8, y: heroCardTop - 2 },
    hero,
    heroHand: { x: 50 - SEAT_R - 2.6, y: heroStoolY },
    // The folded pair stays in front of its owner, on the cloth the hole cards have just left.
    heroFoldLand: { x: 50, y: heroCardTop + 1 },
    heroShowLand: { x: 50, y: heroCardsY - HERO_SHOW.rise },
    stickerBtn: { x: 50 + SEAT_R + STICKER_BTN.gap + STICKER_BTN.w / 2, y: heroStoolY },
    stickerWings: {
      left: { x: HERO_FLANK_X, y: heroStoolY },
      right: { x: 100 - HERO_FLANK_X, y: heroStoolY },
    },
    heroSticker: { x: 100 - HERO_FLANK_X, y: heroCardsY },
    heroWinPlus: { x: 50, y: pot.y + 6 },
    note: { x: 50, y: pot.y + POT_BOX.h / 2 + 6 },
    opponents: { 8: p8, 9: p9, 10: p10, 12: p12, 2: mirror(p10, 2), 3: mirror(p9, 3), 4: mirror(p8, 4) },
    spectatorBottom: {
      clock: 6,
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
    bet: { x: 50, y: heroCardTop - 14.7 },
    // On the cloth right above the right hole card.
    dealer: { x: 65.2, y: heroCardTop - 3.2 },
  };

  // Upper cap. 12 o'clock (short-handed): cards, then the bet straight down the middle.
  const p12: MobileSlot = {
    clock: 12,
    topRail: true,
    stool: { x: 50, y: ty },
    cards: { x: 50, y: ty + 14 },
    bet: { x: 50, y: ty + 24.2 },
    dealer: { x: 59.6, y: ty + 15.2 },
  };
  // 11 / 1 o'clock (7 and 9 seats): the stool on the cap, cards below it, the bet beside the cards toward 12.
  const x11 = 32;
  const p11: MobileSlot = {
    clock: 11,
    topRail: true,
    stool: { x: x11, y: ty + R - Math.sqrt(R * R - (50 - x11) * (50 - x11)) },
    cards: { x: 32.6, y: ty + 17.6 },
    bet: { x: 43.8, y: ty + 16.6 },
    dealer: { x: 43.7, y: ty + 25.5 },
  };
  // 10 / 2 o'clock: where the cap runs into the side. Cards in front of the stool, the bet one step further in,
  // the puck below the cards (all above the board).
  const y10 = ty + 27 + e * 0.1;
  const p10: MobileSlot = {
    clock: 10,
    stool: sideStool(y10),
    cards: { x: 24.5, y: y10 + 1.6 },
    bet: { x: 36, y: y10 + 3.5 },
    dealer: { x: 22, y: y10 + 9.25 },
  };
  // 9 / 3 o'clock: below the board. Cards in front, the puck between cards and bet, the bet below the pot edge.
  const y9 = cy + 18.5 + e * 0.1;
  const p9: MobileSlot = {
    clock: 9,
    stool: sideStool(y9),
    cards: { x: 24.4, y: y9 - 0.5 },
    bet: { x: 41, y: y9 + 4.4 },
    dealer: { x: 32.8, y: y9 + 2 },
  };
  // 8 / 4 o'clock: on the lower cap. Cards in front, the bet right above its own cards (clearly nearer to them
  // than to the 9 o'clock cards), the puck beside the cards; never down at the hero's cards.
  const y8 = y9 + 24.5 + e * 0.25;
  const p8: MobileSlot = {
    clock: 8,
    stool: sideStool(y8),
    cards: { x: 26.8, y: y8 - 1.5 },
    bet: { x: 28, y: y8 - 12.1 },
    dealer: { x: 35.2, y: y8 - 2 },
  };

  // Shown hands: a short pitch toward the board. Two seats pitch sideways instead: 11 / 1 o'clock would land on
  // the 10 / 2 o'clock hand, 9 / 3 o'clock would land on the board.
  const pitched = (at: MPt): MPt => {
    const len = Math.hypot(board.cx - at.x, cy - at.y) || 1;
    return { x: at.x + ((board.cx - at.x) / len) * OPP_SHOW.pitch, y: at.y + ((cy - at.y) / len) * OPP_SHOW.pitch };
  };
  for (const s of [p8, p10, p12]) s.shown = pitched(s.cards);
  p11.shown = { x: p11.cards.x + 3.6, y: p11.cards.y };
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
    potPile: { x: 34.6, y: pot.y + 1 },
    potPileMax: { columns: 2, perColumn: 3 },
    betPerColumn: 2,
    hero,
    heroHand: { x: 50 - SEAT_R - 2.6, y: heroStoolY },
    // Fixed free zone of the own folded pair: on the centre line, in the gap between the 9 / 3 o'clock bets (with
    // their amount below the chips) and the hero's own bet. Board, pot, every bet, the dealer puck and all hands
    // stay clear at 2 to 9 seats (tests/mobileLayout.test.ts).
    heroFoldLand: { x: 50, y: (p9.bet.y + hero.bet.y) / 2 + 0.2 },
    heroShowLand: { x: 50, y: heroCardsY - HERO_SHOW.rise },
    stickerBtn: { x: 50 + SEAT_R + STICKER_BTN.gap + STICKER_BTN.w / 2, y: heroStoolY },
    stickerWings: {
      left: { x: HERO_FLANK_X, y: heroStoolY },
      right: { x: 100 - HERO_FLANK_X, y: heroStoolY },
    },
    heroSticker: { x: 100 - HERO_FLANK_X, y: heroCardsY },
    heroWinPlus: { x: 50, y: pot.y + 5 },
    note: { x: 50, y: pot.y + POT_BOX.h / 2 + 5 },
    opponents,
    spectatorBottom: {
      clock: 6,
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

export function betBox(s: MobileSlot): MBox {
  return boxAround(s.bet, BET_BOX.w, BET_BOX.h);
}

/** Chips of a street bet: the resting pile and every flight share this one point. */
export function betChipsAt(s: MobileSlot): MPt {
  return { x: s.bet.x, y: s.bet.y - BET_CHIPS_UP };
}

/** Footprint of the own stack (3 columns, up to 7 chips tall). */
export function heroStackBox(at: MPt): MBox {
  return { left: at.x - 6.8, right: at.x + 6.8, top: at.y - 7, bottom: at.y + 3 };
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

/** Box of one sticker wing in cqw at a given phone width (the wing is sized in px: 2 x 2 targets of 44px). */
/** Air a wing keeps to a stool above it, and to the centre line of the own stool row below it (px). */
export const STICKER_WING_AIR = { stoolPx: 10, rowPx: 12, edgePx: 4 } as const;

/**
 * Where a sticker wing lies at a given stage width (cqw box). It starts 24px above the own stool row; where a
 * lower side stool comes closer than 8px from above (small phones with 8 or 9 seats), the wing moves down as far
 * as the row below allows, and the right wing steps out past the sticker button so it can move down with the left.
 * Where it cannot step out far enough, it stays above the button row instead.
 */
export function stickerWingBox(g: PortraitGeometry, side: 'left' | 'right', widthPx = 360, sideRoomPx = 0): MBox {
  const px = widthPx / 100;
  const at = g.stickerWings[side];
  const w = STICKER_WING.wPx / px;
  const h = STICKER_WING.hPx / px;
  let cx = at.x;
  let bottom = at.y - STICKER_WING.liftPx / px;
  let need = 0;
  for (const s of Object.values(g.opponents)) {
    if (s.stool.y >= at.y) continue;
    const dx = Math.max(0, Math.abs(s.stool.x - cx) - w / 2);
    if (dx >= SEAT_R) continue;
    // Lowest point of the round stool above the wing's span.
    const reach = s.stool.y + Math.sqrt(SEAT_R * SEAT_R - dx * dx);
    need = Math.max(need, reach + STICKER_WING_AIR.stoolPx / px - (bottom - h));
  }
  const shift = Math.min(Math.max(0, need), (STICKER_WING.liftPx - STICKER_WING_AIR.rowPx) / px);
  if (shift > 0) {
    bottom += shift;
    if (side === 'right') {
      // Below the button's top edge now: stand clear of the button sideways, inside the screen.
      // The button is centred on its anchor and at least a 44px target.
      const btnRight = g.stickerBtn.x + Math.max(STICKER_BTN.w / 2, 22 / px) + 3 / px;
      const out = Math.max(0, btnRight - (cx - w / 2));
      // `sideRoomPx`: floor between the stage and the screen edge (the stage is narrower than a short phone).
      cx = Math.max(cx, Math.min(cx + out, 100 + (Math.max(0, sideRoomPx) - STICKER_WING_AIR.edgePx) / px - w / 2));
    }
  }
  if (shift > 0 && side === 'right') {
    const btnRight = g.stickerBtn.x + Math.max(STICKER_BTN.w / 2, 22 / px) + 2 / px;
    const btnTop = g.stickerBtn.y - 22 / px - 2 / px;
    if (cx - w / 2 < btnRight) bottom = Math.min(bottom, btnTop);
  }
  return { left: cx - w / 2, right: cx + w / 2, top: bottom - h, bottom };
}

/** Bottom-centre point of a wing (for `cssAt`). */
export function stickerWingAnchor(g: PortraitGeometry, side: 'left' | 'right', widthPx: number, sideRoomPx = 0): MPt {
  const b = stickerWingBox(g, side, widthPx, sideRoomPx);
  return { x: (b.left + b.right) / 2, y: b.bottom };
}
