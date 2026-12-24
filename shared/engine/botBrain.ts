/**
 * Server-only poker bot brain (No-Limit Hold'em).
 *
 * Pure and deterministic: every random choice goes through the injectable `rng`, so unit tests can pin
 * decisions with `createSeededRng(seed)`. The module never sees other players' hole cards and never mutates
 * its input. Hand strength comes from the shared `evaluateHand()` of the engine; draws, positions and
 * styles are layered on top here. The final action is always clamped to what the table accepts
 * (`legalizeBotAction`), so nothing invalid ever reaches the betting state machine.
 */
import type { CardCode, Rank } from '../types/protocol';
import { evaluateHand } from './pokerEngine';

export type BotStyle = 'tag' | 'lag' | 'calling-station' | 'nit';
export const BOT_STYLES: readonly BotStyle[] = ['tag', 'lag', 'calling-station', 'nit'];

export type BotStreet = 'preflop' | 'flop' | 'turn' | 'river';
export type BotPosition = 'early' | 'middle' | 'late' | 'blinds';
export type BotActionType = 'fold' | 'check' | 'call' | 'bet' | 'raise';

/** How hard the decision "felt" — drives the human-like think time. */
export type BotDecisionWeight = 'easy-fold' | 'standard' | 'aggressive' | 'hard';

export interface BotDecisionContext {
  style: BotStyle;
  holeCards: CardCode[];
  board: CardCode[];
  street: BotStreet;
  /** Everything committed this hand, including the current street's bets. */
  pot: number;
  /** The bot's own bet on this street. */
  currentBet: number;
  /** Highest bet on this street (0 = nobody has bet yet). */
  currentHighBet: number;
  /** Minimum legal "raise to" total (table state). */
  minRaiseTo: number;
  /** Chips behind (not yet committed). */
  stack: number;
  bigBlind: number;
  /** False when a short all-in only allows call / fold for this seat. */
  canRaise: boolean;
  position: BotPosition;
  /** Players still holding cards, the bot included. */
  playersInHand: number;
  /** Bets / raises on this street so far (preflop: the big blind does not count). */
  raisesThisStreet: number;
  /** The bot made the last preflop raise. */
  wasPreflopAggressor: boolean;
}

export interface BotDecision {
  action: BotActionType;
  /** "Raise to" / "bet to" total for bet and raise (table semantics). */
  amount?: number;
  weight: BotDecisionWeight;
}

export type Rng = () => number;

/** mulberry32 — tiny seeded PRNG for reproducible tests. */
export function createSeededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Style profiles                                                                              */
/* ------------------------------------------------------------------------------------------ */

interface StyleProfile {
  /** Minimum preflop tier (0 trash .. 4 premium) to open-raise from each position. */
  openMin: Record<BotPosition, number>;
  /** Chance to still open one tier below `openMin` from late position. */
  lateLooseOpen: number;
  /** Limp / complete with this tier or better instead of folding (calling stations). */
  limpMin: number;
  /** Tier needed to call a single raise. */
  callRaiseMin: number;
  /** Tier needed to 3-bet. */
  threeBetMin: number;
  /** Chance to 3-bet light with a playable hand. */
  lightThreeBet: number;
  /** Tier needed to continue against a 3-bet or more. */
  vs3BetMin: number;
  /** Short stack (<= 14 BB): tier needed to shove. */
  pushMin: number;
  /** Open size in big blinds. */
  openSizeBB: number;
  /** Bet / raise frequency with a value hand. */
  valueBet: number;
  /** Raise frequency with a monster when facing a bet. */
  valueRaise: number;
  /** Continuation-bet frequency (heads-up; scaled down multiway). */
  cbet: number;
  /** Semi-bluff frequency with a strong draw. */
  semiBluff: number;
  /** Pure bluff frequency (no hand, no draw). */
  bluff: number;
  /** Largest pot-odds price paid with a medium made hand. */
  mediumCallOdds: number;
  /** Largest pot-odds price paid with a weak pair. */
  weakCallOdds: number;
  /** Equity bonus for draws (implied odds / stubbornness). */
  drawBonus: number;
}

const STYLE: Record<BotStyle, StyleProfile> = {
  tag: {
    openMin: { early: 3, middle: 2, late: 2, blinds: 2 },
    lateLooseOpen: 0.35,
    limpMin: 5,
    callRaiseMin: 3,
    threeBetMin: 4,
    lightThreeBet: 0.05,
    vs3BetMin: 4,
    pushMin: 2,
    openSizeBB: 2.5,
    valueBet: 0.82,
    valueRaise: 0.55,
    cbet: 0.65,
    semiBluff: 0.5,
    bluff: 0.08,
    mediumCallOdds: 0.3,
    weakCallOdds: 0.16,
    drawBonus: 0.03,
  },
  lag: {
    openMin: { early: 2, middle: 2, late: 1, blinds: 1 },
    lateLooseOpen: 0.55,
    limpMin: 5,
    callRaiseMin: 2,
    threeBetMin: 3,
    lightThreeBet: 0.14,
    vs3BetMin: 3,
    pushMin: 1,
    openSizeBB: 3,
    valueBet: 0.9,
    valueRaise: 0.7,
    cbet: 0.82,
    semiBluff: 0.72,
    bluff: 0.2,
    mediumCallOdds: 0.34,
    weakCallOdds: 0.2,
    drawBonus: 0.06,
  },
  'calling-station': {
    openMin: { early: 4, middle: 3, late: 3, blinds: 3 },
    lateLooseOpen: 0.1,
    limpMin: 1,
    callRaiseMin: 1,
    threeBetMin: 4,
    lightThreeBet: 0,
    vs3BetMin: 2,
    pushMin: 2,
    openSizeBB: 2.5,
    valueBet: 0.45,
    valueRaise: 0.2,
    cbet: 0.3,
    semiBluff: 0.12,
    bluff: 0.03,
    mediumCallOdds: 0.46,
    weakCallOdds: 0.36,
    drawBonus: 0.1,
  },
  nit: {
    openMin: { early: 4, middle: 3, late: 3, blinds: 3 },
    lateLooseOpen: 0.1,
    limpMin: 5,
    callRaiseMin: 3,
    threeBetMin: 4,
    lightThreeBet: 0,
    vs3BetMin: 4,
    pushMin: 3,
    openSizeBB: 2.5,
    valueBet: 0.7,
    valueRaise: 0.45,
    cbet: 0.5,
    semiBluff: 0.18,
    bluff: 0.02,
    mediumCallOdds: 0.2,
    weakCallOdds: 0,
    drawBonus: 0,
  },
};

/* ------------------------------------------------------------------------------------------ */
/* Cards                                                                                       */
/* ------------------------------------------------------------------------------------------ */

const RANK_VALUE: Record<Rank, number> = {
  A: 14, K: 13, Q: 12, J: 11, T: 10, '9': 9, '8': 8, '7': 7, '6': 6, '5': 5, '4': 4, '3': 3, '2': 2,
};

const rankOf = (c: CardCode) => RANK_VALUE[c[0] as Rank];
const suitOf = (c: CardCode) => c[1];

export type PreflopTier = 'premium' | 'strong' | 'playable' | 'marginal' | 'trash';
const TIER_SCORE: Record<PreflopTier, number> = { premium: 4, strong: 3, playable: 2, marginal: 1, trash: 0 };

/**
 * Starting-hand category over the 169 distinct hands:
 * Premium AA–JJ, AK · Strong TT–88, AQ, AJs, KQs · Playable 77–22, suited connectors, suited aces, broadways ·
 * Marginal suited gappers / suited kings / offsuit connectors · Trash the rest.
 */
export function classifyStartingHand(holeCards: CardCode[]): PreflopTier {
  const [a, b] = holeCards;
  if (!a || !b) return 'trash';
  const hi = Math.max(rankOf(a), rankOf(b));
  const lo = Math.min(rankOf(a), rankOf(b));
  const suited = suitOf(a) === suitOf(b);
  const gap = hi - lo;

  if (hi === lo) {
    if (hi >= 11) return 'premium';
    if (hi >= 8) return 'strong';
    return 'playable';
  }
  if (hi === 14 && lo === 13) return 'premium';
  if (hi === 14 && lo === 12) return 'strong';
  if (suited && hi === 14 && lo === 11) return 'strong';
  if (suited && hi === 13 && lo === 12) return 'strong';
  if (suited && hi === 14) return 'playable'; // suited aces
  if (lo >= 10) return 'playable'; // broadways (AJo, ATo, KQo, KJ, KT, QJ, QT, JT)
  if (suited && gap === 1 && lo >= 4) return 'playable'; // suited connectors 54s+
  if (suited && gap === 2 && lo >= 5) return 'marginal'; // suited one-gappers
  if (suited && hi >= 12 && lo >= 8) return 'marginal'; // K9s, K8s, Q9s, Q8s
  if (suited && hi === 13) return 'marginal'; // other suited kings
  if (!suited && gap === 1 && lo >= 8) return 'marginal'; // 98o, T9o
  if (!suited && hi === 14 && lo >= 8) return 'marginal'; // A9o, A8o
  return 'trash';
}

export type MadeHand = 'monster' | 'strong' | 'medium' | 'weak' | 'air';

/** Postflop made-hand class relative to the board (only counts what the hole cards add). */
export function classifyMadeHand(holeCards: CardCode[], board: CardCode[]): MadeHand {
  if (board.length < 3 || holeCards.length !== 2) return 'air';
  const all = [...holeCards, ...board];
  const ev = evaluateHand(all);
  const hole = holeCards.map(rankOf);
  const boardRanks = board.map(rankOf).sort((x, y) => y - x);
  const topBoard = boardRanks[0]!;
  const boardCount = new Map<number, number>();
  for (const r of boardRanks) boardCount.set(r, (boardCount.get(r) ?? 0) + 1);
  const isPocketPair = hole[0] === hole[1];

  if (ev.category >= 4) {
    // Straight or better: if the board alone is already as good, the hand only plays the board.
    if (board.length === 5) {
      const boardOnly = evaluateHand(board);
      if (boardOnly.category >= ev.category && boardOnly.score >= ev.score) return 'medium';
    }
    return 'monster';
  }
  if (ev.category === 3) {
    const trip = ev.tiebreakers[0]!;
    if (hole.includes(trip)) return 'monster'; // set or trips with a hole card
    return 'weak'; // trips on the board
  }
  if (ev.category === 2) {
    const [highPair, lowPair] = ev.tiebreakers as [number, number];
    const usesHigh = hole.includes(highPair) || (isPocketPair && hole[0] === highPair);
    const usesLow = hole.includes(lowPair) || (isPocketPair && hole[0] === lowPair);
    if (usesHigh && usesLow && !isPocketPair) return 'strong'; // two pair with both hole cards
    if (isPocketPair) return hole[0]! > topBoard ? 'strong' : 'medium'; // pocket pair over a paired board
    if (usesHigh || usesLow) {
      const pairRank = usesHigh ? highPair : lowPair;
      if ((boardCount.get(pairRank) ?? 0) >= 1 && pairRank === topBoard) return 'medium';
      return 'weak';
    }
    return 'air'; // two pair on the board
  }
  if (ev.category === 1) {
    const pair = ev.tiebreakers[0]!;
    if (isPocketPair) {
      if (hole[0]! > topBoard) return 'strong'; // overpair
      return hole[0]! >= (boardRanks[1] ?? 0) ? 'medium' : 'weak';
    }
    if (!hole.includes(pair)) return 'air'; // pair on the board only
    const kicker = hole[0] === pair ? hole[1]! : hole[0]!;
    if (pair === topBoard) return kicker >= 11 || pair === 14 ? 'strong' : 'medium';
    if (pair === boardRanks[1]) return 'medium';
    return 'weak';
  }
  return 'air';
}

export interface DrawInfo {
  flushDraw: boolean;
  openEnded: boolean;
  gutshot: boolean;
  overcards: boolean;
  /** Rough clean outs (rule of 2 / 4). */
  outs: number;
}

/** Draw detection (needs at least one hole card in the draw). No draws on the river. */
export function detectDraws(holeCards: CardCode[], board: CardCode[]): DrawInfo {
  const none: DrawInfo = { flushDraw: false, openEnded: false, gutshot: false, overcards: false, outs: 0 };
  if (board.length < 3 || board.length >= 5 || holeCards.length !== 2) return none;
  const all = [...holeCards, ...board];

  let flushDraw = false;
  for (const s of ['S', 'H', 'D', 'C']) {
    const n = all.filter((c) => suitOf(c) === s).length;
    const inHole = holeCards.some((c) => suitOf(c) === s);
    if (n === 4 && inHole) flushDraw = true;
  }

  const ranks = new Set(all.map(rankOf));
  if (ranks.has(14)) ranks.add(1);
  const holeRanks = new Set(holeCards.map(rankOf).flatMap((r) => (r === 14 ? [14, 1] : [r])));
  let openEnded = false;
  let gutshot = false;
  // Already a straight? Then it is a made hand, not a draw.
  const madeStraight = [...Array(10)].some((_, i) => [1, 2, 3, 4, 5].every((k) => ranks.has(i + k)));
  if (!madeStraight) {
    for (let low = 1; low <= 11; low++) {
      const run = [low, low + 1, low + 2, low + 3];
      if (run.every((r) => ranks.has(r)) && run.some((r) => holeRanks.has(r))) {
        const openBelow = low - 1 >= 1;
        const openAbove = low + 4 <= 14;
        if (openBelow && openAbove) openEnded = true;
        else gutshot = true;
      }
    }
    if (!openEnded) {
      for (let low = 1; low <= 10; low++) {
        const window = [low, low + 1, low + 2, low + 3, low + 4];
        const have = window.filter((r) => ranks.has(r));
        if (have.length === 4 && have.some((r) => holeRanks.has(r))) gutshot = true;
      }
    }
  }
  const topBoard = Math.max(...board.map(rankOf));
  const overcards = holeCards.every((c) => rankOf(c) > topBoard);

  let outs = 0;
  if (flushDraw) outs += 9;
  if (openEnded) outs += flushDraw ? 6 : 8;
  else if (gutshot) outs += flushDraw ? 3 : 4;
  if (overcards) outs += flushDraw || openEnded ? 3 : 6;
  return { flushDraw, openEnded, gutshot, overcards, outs: Math.min(outs, 15) };
}

/** Rule of 4 (flop, two cards to come) and 2 (turn). */
function drawEquity(outs: number, street: BotStreet): number {
  if (street === 'river' || street === 'preflop') return 0;
  return Math.min(0.6, (outs * (street === 'flop' ? 4 : 2)) / 100);
}

/* ------------------------------------------------------------------------------------------ */
/* Legality                                                                                    */
/* ------------------------------------------------------------------------------------------ */

type LegalityView = Pick<
  BotDecisionContext,
  'currentBet' | 'currentHighBet' | 'minRaiseTo' | 'stack' | 'bigBlind' | 'canRaise'
>;

/** Smallest chip step amounts are rounded to: whole big blinds when they are large, else whole chips. */
function roundStep(bigBlind: number): number {
  if (bigBlind >= 20 && bigBlind % 2 === 0) return bigBlind / 2;
  return 1;
}

/**
 * Clamps any wish to an action the table accepts:
 *  - no check when there is something to call (fold instead), never fold when a check is free,
 *  - bet only into an unopened street, raise only into a bet, and only if raising is still allowed,
 *  - "raise to" totals rounded to whole chip steps and clamped to [minRaiseTo, currentBet + stack]
 *    (anything at or above the stack is exactly all-in; a stack below the minimum is all-in too),
 *  - a raise the stack cannot make (all-in <= current bet) becomes a call.
 */
export function legalizeBotAction(wish: BotDecision, ctx: LegalityView): BotDecision {
  const toCall = Math.max(0, ctx.currentHighBet - ctx.currentBet);
  const maxTotal = ctx.currentBet + ctx.stack;
  const facing = toCall > 0;
  const passive: BotActionType = facing ? (ctx.stack > 0 ? 'call' : 'fold') : 'check';

  let action = wish.action;
  if (action === 'check' && facing) action = 'fold';
  if (action === 'fold' && !facing) action = 'check';
  if (action === 'call' && !facing) action = 'check';
  if (action === 'call' && ctx.stack <= 0) action = 'fold';

  if (action === 'bet' || action === 'raise') {
    const canAggress = ctx.stack > 0 && ctx.canRaise && maxTotal > ctx.currentHighBet;
    if (!canAggress) return { action: passive, weight: wish.weight };
    action = ctx.currentHighBet > 0 ? 'raise' : 'bet';
    const floor = Math.max(ctx.minRaiseTo, ctx.currentHighBet + 1, ctx.bigBlind);
    const step = roundStep(ctx.bigBlind);
    let target = Math.round(wish.amount ?? floor);
    if (step > 1) target = Math.round(target / step) * step;
    target = Math.max(floor, target);
    if (target >= maxTotal || floor >= maxTotal) target = maxTotal; // all-in
    return { action, amount: target, weight: wish.weight };
  }
  return { action, weight: wish.weight };
}

/* ------------------------------------------------------------------------------------------ */
/* Decision                                                                                    */
/* ------------------------------------------------------------------------------------------ */

const SHORT_STACK_BB = 14;

function chance(rng: Rng, p: number): boolean {
  return rng() < p;
}

function preflopDecision(ctx: BotDecisionContext, p: StyleProfile, rng: Rng): BotDecision {
  const tier = classifyStartingHand(ctx.holeCards);
  const score = TIER_SCORE[tier];
  const bb = ctx.bigBlind;
  const toCall = Math.max(0, ctx.currentHighBet - ctx.currentBet);
  const allIn = ctx.currentBet + ctx.stack;
  const effBB = allIn / bb;
  const fold = (): BotDecision =>
    toCall === 0 ? { action: 'check', weight: 'standard' } : { action: 'fold', weight: 'easy-fold' };

  // Short stack: push / fold.
  if (effBB <= SHORT_STACK_BB) {
    const need = ctx.raisesThisStreet === 0 ? p.pushMin - (ctx.position === 'late' ? 1 : 0) : Math.max(p.pushMin, 3);
    if (score >= need) return { action: 'raise', amount: allIn, weight: 'aggressive' };
    if (toCall > 0 && toCall <= bb / 2 && score >= 1 && p.limpMin <= 1) return { action: 'call', weight: 'standard' };
    return fold();
  }

  if (ctx.raisesThisStreet === 0) {
    // Unopened (limpers possible).
    let min = p.openMin[ctx.position];
    if (ctx.position === 'late' && score === min - 1 && chance(rng, p.lateLooseOpen)) min -= 1;
    if (score >= min) {
      const limpers = Math.max(0, Math.round((ctx.pot - 1.5 * bb) / bb));
      const size = Math.round((p.openSizeBB + limpers) * bb);
      return { action: 'raise', amount: size, weight: 'aggressive' };
    }
    if (score >= p.limpMin) return toCall === 0 ? { action: 'check', weight: 'standard' } : { action: 'call', weight: 'standard' };
    return fold();
  }

  const priceBB = toCall / bb;
  if (ctx.raisesThisStreet === 1) {
    if (score >= p.threeBetMin || (score >= 2 && ctx.position === 'late' && chance(rng, p.lightThreeBet))) {
      return { action: 'raise', amount: Math.round(ctx.currentHighBet * 3), weight: 'aggressive' };
    }
    if (score >= p.callRaiseMin && priceBB <= Math.max(6, effBB * 0.2)) return { action: 'call', weight: 'standard' };
    return fold();
  }

  // 3-bet or more.
  const [a, b] = ctx.holeCards;
  const pocketKings = a && b && rankOf(a) === rankOf(b) && rankOf(a) >= 13;
  if (pocketKings) return { action: 'raise', amount: Math.round(ctx.currentHighBet * 2.3), weight: 'aggressive' };
  if (score >= p.vs3BetMin && priceBB <= effBB * 0.4) return { action: 'call', weight: 'hard' };
  return fold();
}

function postflopDecision(ctx: BotDecisionContext, p: StyleProfile, rng: Rng): BotDecision {
  const made = classifyMadeHand(ctx.holeCards, ctx.board);
  const draws = detectDraws(ctx.holeCards, ctx.board);
  const equity = drawEquity(draws.outs, ctx.street);
  const strongDraw = equity >= 0.3 || (draws.flushDraw && draws.openEnded);
  const toCall = Math.max(0, ctx.currentHighBet - ctx.currentBet);
  const pot = Math.max(ctx.pot, ctx.bigBlind);
  const potOdds = toCall / (pot + toCall);
  const multiway = Math.max(0, ctx.playersInHand - 2);
  const river = ctx.street === 'river';
  const betTo = (frac: number) => ctx.currentHighBet + Math.round(frac * (pot + toCall));
  const size = (lo: number, hi: number) => lo + (hi - lo) * rng();

  if (toCall === 0) {
    if (made === 'monster' || made === 'strong') {
      if (chance(rng, p.valueBet)) return { action: 'bet', amount: betTo(made === 'monster' ? size(0.6, 0.75) : size(0.5, 0.7)), weight: 'aggressive' };
      return { action: 'check', weight: 'standard' };
    }
    if (made === 'medium' && chance(rng, p.valueBet * 0.5)) {
      return { action: 'bet', amount: betTo(size(0.5, 0.6)), weight: 'aggressive' };
    }
    if (strongDraw && chance(rng, p.semiBluff)) return { action: 'bet', amount: betTo(size(0.5, 0.7)), weight: 'aggressive' };
    if (ctx.wasPreflopAggressor && ctx.street === 'flop' && chance(rng, p.cbet / (1 + multiway))) {
      return { action: 'bet', amount: betTo(size(0.5, 0.6)), weight: 'aggressive' };
    }
    if ((made === 'air' || made === 'weak') && multiway === 0 && chance(rng, p.bluff)) {
      return { action: 'bet', amount: betTo(size(0.5, 0.75)), weight: river ? 'hard' : 'aggressive' };
    }
    return { action: 'check', weight: 'standard' };
  }

  const hardSpot = river && toCall >= pot * 0.3;
  const callWeight: BotDecisionWeight = hardSpot ? 'hard' : 'standard';
  const raiseTo = (frac: number) => ctx.currentHighBet + toCall + Math.round(frac * (pot + toCall));

  switch (made) {
    case 'monster':
      if (chance(rng, p.valueRaise)) return { action: 'raise', amount: raiseTo(size(0.6, 0.75)), weight: 'aggressive' };
      return { action: 'call', weight: callWeight };
    case 'strong':
      if (potOdds < 0.3 && chance(rng, p.valueRaise * 0.4)) return { action: 'raise', amount: raiseTo(size(0.5, 0.7)), weight: 'aggressive' };
      if (potOdds <= Math.max(0.42, p.mediumCallOdds + 0.12)) return { action: 'call', weight: callWeight };
      return { action: 'fold', weight: callWeight };
    case 'medium':
      if (potOdds <= p.mediumCallOdds) return { action: 'call', weight: callWeight };
      if (strongDraw && equity + p.drawBonus >= potOdds) return { action: 'call', weight: callWeight };
      return { action: 'fold', weight: callWeight };
    default: {
      if (strongDraw && !river) {
        if (chance(rng, p.semiBluff * 0.3)) return { action: 'raise', amount: raiseTo(size(0.6, 0.75)), weight: 'aggressive' };
        if (equity + p.drawBonus >= potOdds) return { action: 'call', weight: 'standard' };
      } else if (!river && equity > 0 && equity + p.drawBonus >= potOdds && p.drawBonus > 0) {
        return { action: 'call', weight: 'standard' };
      }
      if (made === 'weak' && potOdds <= p.weakCallOdds) return { action: 'call', weight: callWeight };
      return { action: 'fold', weight: callWeight };
    }
  }
}

/**
 * The bot's move for the current spot. Always legal for the given table view.
 * `rng` defaults to Math.random; pass `createSeededRng(seed)` for deterministic tests.
 */
export function decideBotAction(ctx: BotDecisionContext, rng: Rng = Math.random): BotDecision {
  const profile = STYLE[ctx.style] ?? STYLE.tag;
  const wish = ctx.street === 'preflop' ? preflopDecision(ctx, profile, rng) : postflopDecision(ctx, profile, rng);
  return legalizeBotAction(wish, ctx);
}

/* ------------------------------------------------------------------------------------------ */
/* Think time                                                                                  */
/* ------------------------------------------------------------------------------------------ */

const THINK_RANGES: Record<'easy-fold' | 'standard' | 'aggressive', [number, number]> = {
  'easy-fold': [600, 900],
  standard: [800, 1250],
  aggressive: [1100, 1650],
};

/**
 * Human-like delay before the bot acts:
 * easy preflop fold 600–900 ms · check / call 800–1250 ms · raise, all-in or a hard river spot 1100–1650 ms.
 */
export function computeBotThinkDelayMs(decision: BotDecision, street: BotStreet, rng: Rng = Math.random): number {
  let range: [number, number];
  if (decision.action === 'bet' || decision.action === 'raise' || decision.weight === 'hard') range = THINK_RANGES.aggressive;
  else if (decision.action === 'fold' && street === 'preflop') range = THINK_RANGES['easy-fold'];
  else range = THINK_RANGES.standard;
  const [lo, hi] = range;
  return Math.round(lo + (hi - lo) * rng());
}
