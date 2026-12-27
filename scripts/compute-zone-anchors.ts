#!/usr/bin/env node
/**
 * 3-zone table geometry: writes the height of the board and recomputes `cards`, `stackChips`, `dealerButton`, `betChips`
 * and `betPerColumn` (how many chips may lie on each other in front of that seat) of every seat slot (2..9 seats) in src/config/seat-layouts.json from the measured table contours (scripts/tableZones.ts).
 *
 *   Zone 2 (outer felt ring, between the inner rail edge and the white betting line):
 *     Hole cards sit on the ring midline right in front of the stool (nearest ring point to the stool). The personal
 *     stack sits beside the cards along the ring (tangential offset just wide enough that cards and stack never touch),
 *     on the side with more room to the neighbours; top seats always keep the stack right of the cards. The dealer puck
 *     sits on the other side of the cards. Every anchor keeps 1.4% inside the felt contour, stacks keep their whole
 *     footprint between rail and betting line.
 *   Zone 3 (inside the betting line):
 *     The bet sits on the radial line from the stool to the table centre, as close to its player as the footprint
 *     (chips, the amount right of them) allows: 1.6% inside the line, never touching board or pot. The amount stands on
 *     the same side of the chips at every seat. In the band between line and board the pile stays low. If the radial line itself is blocked (hero: the pot sits on it) or runs past somebody
 *     else, the bet slides sideways the minimum distance: the bets of the seats beside the hero stay nearest to their
 *     own stools. Amounts in millions on the smallest table (betParts) touch neither each other nor board, pot or cards.
 *
 * Usage: node --experimental-strip-types scripts/compute-zone-anchors.ts
 * Then:  node scripts/compute-show-landing.mjs (landing spots depend on the card anchors)
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  BET_LINE_INNER,
  BET_LINE_OUTER,
  BOARD_BOX,
  BOARD_Y,
  FELT,
  FOOTPRINT,
  MARGIN,
  POT_BOX,
  POT_PARTS,
  axisMarginReach,
  betFootprint,
  betParts,
  boxDepth,
  boxGap,
  partsGap,
  roundBoxReach,
  CHIP_CORNER,
  stadiumDistance,
  toCqw,
  toPct,
  type Box,
  type Pt,
} from './tableZones.ts';

interface Slot {
  seatIndex: number;
  stool: Pt;
  cards: Pt;
  betChips: Pt;
  stackChips: Pt;
  dealerButton: Pt;
  betPerColumn: number;
  [k: string]: unknown;
}

const file = path.resolve('src/config/seat-layouts.json');
const f = JSON.parse(fs.readFileSync(file, 'utf8')) as { communityCards: { centerY: number }; centerPot: Pt; layouts: Record<string, Slot[]> };

const CENTER: Pt = { x: 50, y: FELT.cy };
const CLEAR = 0.3; // cqw air between footprints
/** The own stool stands on the wood with its rim, just low enough for the own cards above it (stage %). */
const HERO_STOOL: Pt = { x: 50, y: 87 };
/** The own pair: a quarter larger than the board, between the pot number and the clock of the stool (stage %). */
const HERO_CARDS: Pt = { x: 42, y: 70.9 };
/** Three own cards and the puck beside them reach this far from their middle (cqw). */
const HERO_THREE_REACH = 9.4;
/** Free cloth around a bet, to the line, the board and the pot (cqw). */
const BET_AIR = 0.35;
/** A bet nearer to the pot than this reads as a part of it (cqw): every cqw less costs as much as one of way. */
const POT_CROWD = 4;
/** The own bet lies right beside the pot number: as far away from it as the others' bets allow. */
const HERO_ROOM = [4, 3.5, 3, 2.5, 2, 1.5, 1, BET_AIR];
/** Chips on each other in a bet, highest pile first, and what every chip less costs in cqw of way. */
const BET_PILES = [4, 3, 2, 1];
const LOWER_PILE = 0.35;
const NEIGHBOUR_AIR = 1.0; // cqw air between one seat's stack and another seat's cards / stack
const round = (v: number) => Math.round(v * 10) / 10;
const pct = (p: Pt): Pt => {
  const q = toPct(p);
  return { x: round(q.x), y: round(q.y) };
};

/* ---------- ring midline, parametrised by arc length (clockwise on screen, from the top-left of the straight) ---------- */
function ring(r: number) {
  const ls = FELT.x1 - FELT.x0;
  const len = 2 * ls + 2 * Math.PI * r;
  const at = (sRaw: number): { p: Pt; n: Pt } => {
    const s = ((sRaw % len) + len) % len;
    if (s < ls) return { p: { x: FELT.x0 + s, y: FELT.cy - r }, n: { x: 0, y: -1 } };
    if (s < ls + Math.PI * r) {
      const th = -Math.PI / 2 + (s - ls) / r;
      return { p: { x: FELT.x1 + r * Math.cos(th), y: FELT.cy + r * Math.sin(th) }, n: { x: Math.cos(th), y: Math.sin(th) } };
    }
    if (s < 2 * ls + Math.PI * r) return { p: { x: FELT.x1 - (s - ls - Math.PI * r), y: FELT.cy + r }, n: { x: 0, y: 1 } };
    const th = Math.PI / 2 + (s - 2 * ls - Math.PI * r) / r;
    return { p: { x: FELT.x0 + r * Math.cos(th), y: FELT.cy + r * Math.sin(th) }, n: { x: Math.cos(th), y: Math.sin(th) } };
  };
  const nearest = (q: Pt): number => {
    let best = 0;
    let bd = Infinity;
    for (let s = 0; s < len; s += 0.02) {
      const { p } = at(s);
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < bd) {
        bd = d;
        best = s;
      }
    }
    return best;
  };
  return { at, nearest, len };
}

const RING_MID = (FELT.r + BET_LINE_OUTER.r) / 2;
const mid = ring(RING_MID);

/** Footprint of a placed element, to check against the rest of the table. */
interface Piece {
  at: Pt;
  box: Box;
  kind: string;
  seat: number;
}

const feltOk = (at: Pt, box: Box, rc = 0) =>
  axisMarginReach(FELT, toPct(at), MARGIN.felt) < 0 && roundBoxReach(FELT, at, box, rc) < -0.05;
const outsideLine = (at: Pt, box: Box) => boxDepth(BET_LINE_OUTER, at, box, CHIP_CORNER) > 0.1;

function solveLayout(slots: Slot[]): void {
  const n = slots.length;
  slots[0].stool = HERO_STOOL;
  const stools = slots.map((s) => toCqw(s.stool));
  const s0 = stools.map((st) => mid.nearest(st));
  const pieces: Piece[] = [];

  // ---------- hero (slot 0): big cards held in front of the stool, stack + dealer on the bottom felt band ----------
  const heroCards: Pt = toCqw(HERO_CARDS);
  pieces.push({ at: heroCards, box: FOOTPRINT.heroCards, kind: 'cards', seat: 0 });

  // Pass A: opponent cards on the ring midline, straight in front of the stool.
  const cardsAt: Pt[] = stools.map((_, i) => (i === 0 ? heroCards : mid.at(s0[i]).p));
  for (let i = 1; i < n; i++) pieces.push({ at: cardsAt[i], box: FOOTPRINT.oppCards, kind: 'cards', seat: i });
  const cardBoxOf = (i: number) => (i === 0 ? FOOTPRINT.heroCards : FOOTPRINT.oppCards);
  const owns = (i: number, p: Pt, air: number) => {
    const own = Math.hypot(p.x - stools[i].x, p.y - stools[i].y);
    return stools.every((st, j) => j === i || Math.hypot(p.x - st.x, p.y - st.y) > own + air);
  };

  // Pass B: stacks beside the cards, preferred side first.
  const zone2: Array<{ cards: Pt; stack: Pt; side: number }> = [];
  for (let i = 0; i < n; i++) {
    if (i === 0) {
      // Hero stack: right of the cards on the bottom felt band, footprint between line and rail.
      let lo: number | null = null;
      let hi: number | null = null;
      for (let y = 36.0; y <= 40.5; y += 0.05) {
        const p = { x: 57.2, y };
        if (feltOk(p, FOOTPRINT.heroStack, CHIP_CORNER) && outsideLine(p, FOOTPRINT.heroStack)) {
          if (lo === null) lo = y;
          hi = y;
        }
      }
      if (lo === null || hi === null) throw new Error('hero stack does not fit');
      zone2.push({ cards: heroCards, stack: { x: 57.2, y: (lo + hi) / 2 }, side: 1 });
      continue;
    }
    const st = stools[i];
    const prev = s0[(i - 1 + n) % n];
    const next = s0[(i + 1) % n];
    const gapFwd = (((next - s0[i]) % mid.len) + mid.len) % mid.len;
    const gapBack = (((s0[i] - prev) % mid.len) + mid.len) % mid.len;
    const top = st.y < FELT.cy - FELT.r; // stool above the table: stack right of the cards
    const preferred = top ? 1 : gapFwd >= gapBack ? 1 : -1;
    let found: { stack: Pt; side: number; cards: Pt; score: number } | null = null;
    const why: Record<string, number> = {};
    const no = (k: string) => {
      why[k] = (why[k] ?? 0) + 1;
    };
    for (const air of [NEIGHBOUR_AIR, 0.6, CLEAR]) {
    if (found) break;
    for (let shift = 0; shift <= 3; shift += 0.25)
    for (const side of [preferred, -preferred]) {
      const sc = s0[i] - side * shift;
      const cards = mid.at(sc).p;
      if (shift > 0 && pieces.some((pc) => pc.seat !== i && boxGap(pc.at, pc.box, cards, FOOTPRINT.oppCards) < CLEAR)) continue;
      if (zone2.some((z, j) => boxGap(z.stack, j === 0 ? FOOTPRINT.heroStack : FOOTPRINT.oppStack, cards, FOOTPRINT.oppCards) < air)) continue;
      for (let b = 4.4; b <= 8; b += 0.1) {
        for (const dr of [-0.25, 0, -0.5, 0.25, -0.75, 0.5, -1]) {
          const stack = ring(RING_MID + dr).at(sc + side * b).p;
          if (!feltOk(stack, FOOTPRINT.oppStack, CHIP_CORNER)) { no('felt'); continue; }
          if (!outsideLine(stack, FOOTPRINT.oppStack)) { no('line'); continue; }
          if (!owns(i, stack, 1)) { no('owner'); continue; }
          if (boxGap(cards, FOOTPRINT.oppCards, stack, FOOTPRINT.oppStack) < CLEAR) { no('ownCards'); continue; }
          let neighbour = Infinity;
          cardsAt.forEach((c, j) => {
            if (j !== i) neighbour = Math.min(neighbour, boxGap(c, cardBoxOf(j), stack, FOOTPRINT.oppStack), boxGap(c, cardBoxOf(j), cards, FOOTPRINT.oppCards));
          });
          zone2.forEach((z, j) => {
            neighbour = Math.min(neighbour, boxGap(z.stack, j === 0 ? FOOTPRINT.heroStack : FOOTPRINT.oppStack, stack, FOOTPRINT.oppStack));
          });
          if (neighbour < air) { no('neighbour'); continue; }
          // close to the own stool's ring point, compact cluster, preferred side, generous air to the neighbours
          const score = shift * 0.6 + b * 0.3 + (side !== preferred ? 1.5 : 0) + Math.max(0, 4 - neighbour) * 2.5;
          if (!found || score < found.score) found = { stack, side, cards, score };
          break;
        }
      }
    }
    }
    if (!found) throw new Error(`zone 2 does not fit: ${n} seats, slot ${i} ${JSON.stringify(why)}`);
    cardsAt[i] = found.cards;
    const piece = pieces.find((pc) => pc.seat === i && pc.kind === 'cards');
    if (piece) piece.at = found.cards;
    if (found.side !== preferred) console.warn(`  ${n} seats: slot ${i} stack on the other side`);
    zone2.push({ cards: found.cards, stack: found.stack, side: found.side });
  }
  for (let i = 0; i < n; i++) pieces.push({ at: zone2[i].stack, box: i === 0 ? FOOTPRINT.heroStack : FOOTPRINT.oppStack, kind: 'stack', seat: i });

  // Stack ownership invariant.
  for (let i = 0; i < n; i++) {
    const own = Math.hypot(zone2[i].stack.x - stools[i].x, zone2[i].stack.y - stools[i].y);
    for (let j = 0; j < n; j++) {
      if (j === i) continue;
      const other = Math.hypot(zone2[i].stack.x - stools[j].x, zone2[i].stack.y - stools[j].y);
      if (other <= own) console.warn(`! ${n} seats: stack ${i} closer to stool ${j}`);
    }
  }

  // ---------- zone 3: bets on the radial line, inside the betting line, clear of board + pot ----------
  const origin = { x: 0, y: 0 };
  const placeBets = (heroRoom: number): Array<{ at: Pt; pile: number }> | null => {
  const bets: Array<{ at: Pt; pile: number }> = new Array(n);
  for (let i = 0; i < n; i++) {
    const st = stools[i];
    const dir = { x: CENTER.x - st.x, y: CENTER.y - st.y };
    const len = Math.hypot(dir.x, dir.y);
    const u = { x: dir.x / len, y: dir.y / len };
    const perp = { x: -u.y, y: u.x };
    const toStack = { x: zone2[i].stack.x - st.x, y: zone2[i].stack.y - st.y };
    const pSign = toStack.x * perp.x + toStack.y * perp.y >= 0 ? 1 : -1;
    /** The seats beside the hero: the way to the centre runs past the hero's cards and the pot. */
    const below = st.y > CENTER.y + FELT.r;
    // The same with the long amounts of a small screen: an end may reach over the round of the line, never onto something else.
    const apart = (p: Pt, pile: number) => {
      const parts = betParts(pile);
      return (
        partsGap(p, parts, origin, [BOARD_BOX]) > CLEAR &&
        partsGap(p, parts, origin, POT_PARTS) > (i === 0 ? heroRoom : BET_AIR) &&
        p.y + Math.max(...parts.map((b) => b.bottom)) < BET_LINE_INNER.cy + BET_LINE_INNER.r &&
        bets.every((bt) => partsGap(bt.at, betParts(bt.pile), p, parts) > CLEAR) &&
        pieces.every((pc) => partsGap(p, parts, pc.at, [pc.box]) > (pc.seat === i ? 0.05 : CLEAR))
      );
    };
    const fits = (p: Pt, pile: number) => {
      const box = betFootprint(pile);
      return (
        stadiumDistance(BET_LINE_INNER, p) < -1 &&
        boxGap(p, box, origin, BOARD_BOX) > BET_AIR &&
        boxGap(p, box, origin, POT_BOX) > BET_AIR &&
        (!below || owns(i, p, 0.1)) &&
        (i > 0 || p.x > POT_BOX.right) && // the own chips lie right of the pot, so does the own bet
        roundBoxReach(BET_LINE_INNER, p, box, CHIP_CORNER) < -BET_AIR &&
        axisMarginReach(BET_LINE_INNER, toPct(p), MARGIN.betLine) < 0 &&
        bets.every((bt) => boxGap(bt.at, betFootprint(bt.pile), p, box) > CLEAR) &&
        apart(p, pile)
      );
    };
    // Score: sideways offset from the radial line costs most, depth beyond the first reachable point a little,
    // sliding away from the own stack a little, a lower pile a little, room taken from the pot as much as way.
    let best: { at: Pt; pile: number; score: number } | null = null;
    for (const pile of BET_PILES) {
      for (let off = -12; off <= 12; off += 0.2) {
        for (let t = 0; t <= len; t += 0.03) {
          const p = { x: st.x + u.x * t + perp.x * off * pSign, y: st.y + u.y * t + perp.y * off * pSign };
          if (!fits(p, pile)) continue;
          const crowd = Math.max(0, POT_CROWD - partsGap(p, betParts(pile), origin, POT_PARTS));
          const score = Math.abs(off) + crowd + 0.3 * Math.hypot(p.x - st.x, p.y - st.y) + (BET_PILES[0] - pile) * LOWER_PILE + (off < -0.01 ? 0.5 : 0);
          if (!best || score < best.score) best = { at: p, pile, score };
          break; // first reachable point on this parallel line
        }
      }
    }
    if (!best) return null;
    bets[i] = { at: best.at, pile: best.pile };
  }
  return bets;
  };
  const bets = HERO_ROOM.map(placeBets).find((b) => b !== null);
  if (!bets) throw new Error(`bets do not fit: ${n} seats`);

  // ---------- dealer puck: on the felt next to its own cards, preferably on the far side from the stack ----------
  const dealers: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const { cards, stack } = zone2[i];
    const cardBox = cardBoxOf(i);
    let best: { p: Pt; score: number } | null = null;
    const dwhy: Record<string, number> = {};
    for (let x = 14; x <= 86; x += 0.2) {
      for (let y = 12; y <= 44; y += 0.2) {
        const p = { x, y };
        // The own hand is shown left of the pot (compute-show-landing.mjs): the own puck stands on the other side.
        if (i === 0 && x < cards.x + HERO_THREE_REACH) continue;
        if (!feltOk(p, FOOTPRINT.dealer, 1.05)) continue;
        const own = boxGap(p, FOOTPRINT.dealer, cards, cardBox);
        if (own < CLEAR || own > 4.5) { dwhy.own = (dwhy.own ?? 0) + 1; continue; }
        let clear = Infinity;
        for (const pc of pieces) if (!(pc.seat === i && pc.kind === 'cards')) clear = Math.min(clear, boxGap(p, FOOTPRINT.dealer, pc.at, pc.box));
        for (const bt of bets) clear = Math.min(clear, partsGap(p, [FOOTPRINT.dealer], bt.at, betParts(bt.pile)));
        clear = Math.min(clear, partsGap(p, [FOOTPRINT.dealer], origin, POT_PARTS));
        for (const stv of stools) clear = Math.min(clear, Math.hypot(p.x - stv.x, p.y - stv.y) - 3.7 - 1.05);
        if (clear < CLEAR) { dwhy.clear = (dwhy.clear ?? 0) + 1; continue; }
        const stackSide = Math.hypot(p.x - stack.x, p.y - stack.y) < Math.hypot(cards.x - stack.x, cards.y - stack.y) ? 2 : 0;
        const inLine = stadiumDistance(BET_LINE_OUTER, p) < 1.05 ? 0.8 : 0; // prefer the ring outside the line
        const score = own + stackSide + inLine + Math.max(0, 1 - clear) + (owns(i, p, 0.3) ? 0 : 1.5);
        if (!best || score < best.score) best = { p, score };
      }
    }
    if (!best) throw new Error(`dealer does not fit: ${n} seats, slot ${i} ${JSON.stringify(dwhy)} cards ${JSON.stringify(cards)} stack ${JSON.stringify(stack)}`);
    dealers.push(best.p);
  }

  // Bets must not touch each other.
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      const g = boxGap(bets[i].at, betFootprint(bets[i].pile), bets[j].at, betFootprint(bets[j].pile));
      if (g < CLEAR) console.warn(`! ${n} seats: bets ${i}/${j} gap ${g.toFixed(2)}`);
    }

  // Global zone-2 clearance report.
  const all: Piece[] = [...pieces, ...dealers.map((p, i) => ({ at: p, box: FOOTPRINT.dealer, kind: 'dealer', seat: i }))];
  for (let a = 0; a < all.length; a++)
    for (let b = a + 1; b < all.length; b++) {
      const A = all[a];
      const B = all[b];
      if (A.kind === 'dealer' && B.kind === 'dealer') continue;
      const g = boxGap(A.at, A.box, B.at, B.box);
      if (g < CLEAR) console.warn(`! ${n} seats: ${A.kind}${A.seat} x ${B.kind}${B.seat} gap ${g.toFixed(2)}`);
    }

  for (let i = 0; i < n; i++) {
    const s = slots[i];
    s.cards = pct(zone2[i].cards);
    s.stackChips = pct(zone2[i].stack);
    s.dealerButton = pct(dealers[i]);
    s.betChips = pct(bets[i].at);
    s.betPerColumn = bets[i].pile;
  }
}

f.communityCards.centerY = BOARD_Y;
for (const [key, slots] of Object.entries(f.layouts)) {
  solveLayout(slots);
  console.log(`${key} seats: ok`);
}
fs.writeFileSync(file, JSON.stringify(f, null, 2) + '\n');
