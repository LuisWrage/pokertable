#!/usr/bin/env node
/**
 * Computes the collision-free "table show" landing spot of every seat slot (2..9 seats) and writes it into
 * src/config/seat-layouts.json as `showCards` ({ x, y, fan, w }): the place in stage %, fan and card width in cqw.
 *
 * A shown card is thrown from the hole-card anchor onto the indigo felt in front of the player. The landing pair
 * must not touch the community cards (incl. the showdown lift) and the name of the winning hand above them, the pot
 * line + pot chips, the wooden rail, any stool, any other seat's hole cards or another landing. The puck is not in the
 * way: it moves aside for a shown hand (utils/puckSpot.ts).
 * The own pair is the largest one: it lands left of the pot, in the largest size for which every hand finds its place,
 * and never smaller than the board cards.
 * Among the free spots the one closest to halfway between the hole cards and the table centre wins, as long as the pair
 * lies nearer to its owner than to anybody else and leaves the players' chips in sight; the centre
 * must stay near the betting line (the band above the board is thinner than a card, so top seats straddle it).
 *
 * Usage: node scripts/compute-show-landing.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const file = path.resolve('src/config/seat-layouts.json');
const f = JSON.parse(fs.readFileSync(file, 'utf8'));

const H = 100 / 56.25; // 1cqw in stage-% of height
const CARD_W = 3.78; // landed card width (cqw)
const pairH = (w) => w * (196 / 140) * H + 1.2; // + rotation / shadow margin
const PAIR_H = pairH(CARD_W);
const T = f.tableFrame;
const TH = (T.widthPct / T.aspect) * H;
const BL = {
  l: T.centerX - T.widthPct / 2 + (263.5 / 1920) * T.widthPct,
  t: T.centerY - TH / 2 + (265 / 924) * TH,
  w: (1393 / 1920) * T.widthPct,
  h: (393 / 924) * TH,
};
const C = f.communityCards;
const bw = 5 * C.cardWidthPct + 4 * C.gapPct;
const bh = C.cardWidthPct * (196 / 140) * H;
const BOARD = { x0: C.centerX - bw / 2 - 0.6, x1: C.centerX + bw / 2 + 0.6, y0: C.centerY - bh / 2 - 1.6, y1: C.centerY + bh / 2 + 0.6 };
/** The name of the winning hand stands above the cards that won (utils/handNamePlace.ts): its row above the board stays free. */
const NAME_ROW = { x0: BOARD.x0 + 0.6, x1: BOARD.x1 - 0.6, y0: 35.6, y1: BOARD.y0 };
/** Widths of the own landed cards, largest first; the last one is the width of a board card. The second card lies over the edge of the first. */
const HERO_WIDTHS = [6.4, 6.1, 5.8, C.cardWidthPct];
const HERO_FAN = 0.84;
/** A won card rises by this share of its height, the own pair needs that air. */
const RISE = 0.08;
/** The longest pot line ("9 Pots 12,35 Mio") on the smallest table, where its type cannot shrink any more. */
const POT = { x0: f.centerPot.x - 7.3, x1: f.centerPot.x + 8.5, y0: f.centerPot.y - 3, y1: f.centerPot.y + 3 };
/** Blue felt plus the dark cushion up to the wood, which cards may touch but never cross (image px as in tableZones.ts). */
const PX = T.widthPct / 1920;
const INSIDE_RAIL = { x0: T.centerX - T.widthPct / 2 + 463 * PX, x1: T.centerX - T.widthPct / 2 + 1457 * PX, y: T.centerY / H + (463.5 - 462) * PX, r: 336 * PX + 0.9 };
const STADIUM_MARGIN = 4; // cqw beyond the painted betting line
/** Clear felt (cqw) between two landed pairs, so every pair reads as one player's hand; shrinks on crowded tables. */
const PAIR_GAPS = [2.2, 1.4, 0.6, 0];
/** A landing may drift at most this far (cqw) from halfway between the hole cards and the table centre. */
const MAX_DRIFT = 9;
/** The same where a large own hand lies between them. */
const CROWDED_DRIFT = 13;
const FANS = [3.3, 2.5];
/**
 * A landed pair belongs to the player it lies in front of: measured from its place to stool and hole cards, its owner
 * is closer than every other player by at least this much (cqw). A smaller lead costs OWNER_WEIGHT per missing cqw.
 */
const OWNER_LEAD = 2.5;
const OWNER_WEIGHT = 4;
/** Cards on a player's chips are only a last resort (cqw of extra way they are worth). */
const ON_CHIPS = 3;

const round2 = (v) => Math.round(v * 100) / 100;
const rect = (p, w, h) => ({ x0: p.x - w / 2, x1: p.x + w / 2, y0: p.y - h / 2, y1: p.y + h / 2 });
const hit = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
function nearLine(p) {
  const r = BL.h / 2 / H;
  const cy = BL.t + BL.h / 2;
  const xl = BL.l + r;
  const xr = BL.l + BL.w - r;
  const dx = p.x < xl ? p.x - xl : p.x > xr ? p.x - xr : 0;
  return Math.hypot(dx, (p.y - cy) / H) <= r + STADIUM_MARGIN;
}

const offTheWood = (r) => [[r.x0, r.y0], [r.x1, r.y0], [r.x0, r.y1], [r.x1, r.y1]]
  .every(([x, y]) => Math.hypot(x - Math.min(INSIDE_RAIL.x1, Math.max(INSIDE_RAIL.x0, x)), y / H - INSIDE_RAIL.y) < INSIDE_RAIL.r);

const dist = (a, b) => Math.hypot(a.x - b.x, (a.y - b.y) / H);
const toSeat = (p, s) => (dist(p, s.stool) + dist(p, s.cards)) / 2;

/** Places for one table; `heroW` is the width of the own landed cards. Null when a hand finds none. */
function place(slots, heroW) {
  // Hero's betting columns + staged chip pile (layout.ts HERO_STAGE_PILE) stay clear as well.
  const obstacles = [BOARD, NAME_ROW, POT, rect(slots[0].stackChips, 9, 7 * H), rect({ x: 62.6, y: 67.8 }, 6, 6 * H)];
  slots.forEach((s, i) => {
    obstacles.push(rect(s.stool, 7.6, 7.6 * H));
  });
  /** The core of a pair at its seat: somebody else's hand never lies on it, the own Show One card only if it must. */
  const core = slots.map((s, i) => (i > 0 ? rect(s.cards, 5.6 * 0.55, (3.4 * (196 / 140) * H + 0.6) * 0.55) : null));
  // Of the own pair the right one stays in the hand (HoleCards.tsx).
  const held = rect({ x: slots[0].cards.x + 3.55, y: slots[0].cards.y }, 6.85, 6.85 * (196 / 140) * H);
  // Free spots per slot against the static obstacles, cheapest first (cost = distance from the ideal point).
  const stacks = slots.slice(1).map((s) => rect(s.stackChips, 4.2, 3 * H));
  const candidates = slots.map((s, i) => {
    const hero = i === 0;
    const w0 = hero ? heroW : CARD_W;
    const h0 = hero ? pairH(heroW) * (1 + RISE) : PAIR_H;
    const solid = [...obstacles, ...core.filter((c, k) => c && k !== i), ...(hero ? [held] : [])];
    const ideal = { x: s.cards.x + (50 - s.cards.x) * 0.5, y: s.cards.y + (T.centerY - s.cards.y) * 0.5 };
    const list = [];
    for (const fan of hero ? [round2(heroW * HERO_FAN)] : FANS) {
      const w = fan + w0 + 0.6;
      for (let x = 15; x <= 85; x += 0.2) {
        for (let y = 20; y <= 80; y += 0.2) {
          const p = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
          if (!nearLine(p)) continue;
          const r = rect({ x: p.x, y: p.y - (hero ? (pairH(heroW) * RISE) / 2 : 0) }, w, h0);
          if (!offTheWood(r) || solid.some((o) => hit(o, r))) continue;
          // A tighter fan only counts as a fallback: it costs a little extra.
          const lead = Math.min(...slots.flatMap((o, k) => (k === i ? [] : [toSeat(p, o)]))) - toSeat(p, s);
          if (lead < 0.2) continue;
          const cost = dist(p, ideal) + (hero ? 0 : (3.3 - fan) * 1.5) + Math.max(0, OWNER_LEAD - lead) * OWNER_WEIGHT + (stacks.some((o) => hit(o, r)) ? ON_CHIPS : 0) + (core[i] && hit(core[i], r) ? ON_CHIPS : 0);
          list.push({ ...p, fan, w: w0, r, cost });
        }
      }
    }
    return list.sort((a, b) => a.cost - b.cost);
  });
  // Greedy placement in many slot orders (hero always first); keep the layout with the smallest total cost.
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const orders = [slots.map((_, i) => i)];
  for (let k = 0; k < 100; k++) {
    const rest = slots.map((_, i) => i).slice(1);
    for (let j = rest.length - 1; j > 0; j--) {
      const m = Math.floor(rand() * (j + 1));
      [rest[j], rest[m]] = [rest[m], rest[j]];
    }
    orders.push([0, ...rest]);
  }
  if (candidates.some((list) => list.length === 0)) return null;
  let chosen = null;
  let best = Infinity;
  let air = 0;
  /** The others stay near their owners; the own hand has its place left of the pot anyway. */
  const drift = (hands) => Math.max(...hands.slice(1).map((c) => c.cost));
  const clearOf = (placed, i, gap) => (c) =>
    placed.every((o, k) => k === i || !o || !hit({ x0: o.r.x0 - gap, x1: o.r.x1 + gap, y0: o.r.y0 - gap * H, y1: o.r.y1 + gap * H }, c.r));
  const total = (placed) => placed.reduce((sum, c) => sum + c.cost ** 2, 0);
  for (const gap of PAIR_GAPS) {
    for (const order of orders) {
      const placed = new Array(slots.length).fill(null);
      for (const i of order) placed[i] = candidates[i].find(clearOf(placed, i, gap)) ?? null;
      if (placed.some((c) => !c)) continue;
      // Every pair may move once more now that all the others lie; repeated until nobody gains.
      for (let before = Infinity; total(placed) < before - 1e-6; ) {
        before = total(placed);
        for (const i of order) placed[i] = candidates[i].find(clearOf(placed, i, gap));
      }
      if (total(placed) < best - 1e-9) {
        chosen = placed;
        best = total(placed);
        air = gap;
      }
    }
    if (chosen && drift(chosen) <= MAX_DRIFT) break;
  }
  return chosen && { chosen, worst: drift(chosen), air };
}

for (const [n, slots] of Object.entries(f.layouts)) {
  const found = HERO_WIDTHS.map((w) => place(slots, w)).filter(Boolean);
  if (!found.length) throw new Error(`no free show landing for ${n} seats`);
  // The largest own hand that pushes nobody else's away.
  const fair = Math.max(CROWDED_DRIFT, 1.1 * Math.min(...found.map((o) => o.worst)));
  const { chosen, worst, air } = found.find((o) => o.worst <= fair);
  slots.forEach((s, i) => { const { x, y, fan, w } = chosen[i]; s.showCards = { x, y, fan, w }; });
  console.log(n, `own ${chosen[0].w} drift ${worst.toFixed(1)} air ${air}`, slots.map((s) => `${s.showCards.x},${s.showCards.y}${s.showCards.fan === 2.5 ? ' fan 2.5' : ''}`).join(' | '));
}

fs.writeFileSync(file, JSON.stringify(f, null, 2) + '\n');
