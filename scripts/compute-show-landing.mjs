#!/usr/bin/env node
/**
 * Computes the collision-free "table show" landing spot of every seat slot (2..9 seats) and writes it into
 * src/config/seat-layouts.json as `showCards` ({ x, y, fan }) in stage %.
 *
 * A shown card is thrown from the hole-card anchor onto the indigo felt in front of the player. The landing pair
 * (two cards at 3.5cqw x 1.08, fanned by `fan` cqw) must not touch the community cards (incl. the showdown lift),
 * the pot line + pot chips, the wooden rail, any stool, any other seat's hole cards (the hero's own included), or another landing.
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
const CARD_W = 3.5 * 1.08; // landed card width (cqw)
const PAIR_H = CARD_W * (196 / 140) * H + 1.2; // + rotation / shadow margin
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
const FANS = [3.3, 2.5];
/**
 * A landed pair belongs to the player it lies in front of: measured from its place to stool and hole cards, its owner
 * is closer than every other player by at least this much (cqw). A smaller lead costs OWNER_WEIGHT per missing cqw.
 */
const OWNER_LEAD = 2.5;
const OWNER_WEIGHT = 4;
/** Cards on a player's chips are only a last resort (cqw of extra way they are worth). */
const ON_CHIPS = 3;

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

for (const [n, slots] of Object.entries(f.layouts)) {
  // Hero's betting columns + staged chip pile (layout.ts HERO_STAGE_PILE) stay clear as well.
  const obstacles = [BOARD, POT, rect(slots[0].stackChips, 9, 7 * H), rect({ x: 62.6, y: 67.8 }, 6, 6 * H)];
  slots.forEach((s, i) => {
    obstacles.push(rect(s.stool, 7.6, 7.6 * H));
    const hero = i === 0;
    // The core of the pair in the hand: a Show One card may tuck in next to the card that stays, but never covers it.
    const core = hero ? 0.72 : 0.55;
    obstacles.push(rect(s.cards, (hero ? 11.75 : 5.6) * core, ((hero ? 5.5 : 3.4) * (196 / 140) * H + 0.6) * core));
  });
  // Free spots per slot against the static obstacles, cheapest first (cost = distance from the ideal point).
  const stacks = slots.slice(1).map((s) => rect(s.stackChips, 4.2, 3 * H));
  const candidates = slots.map((s, i) => {
    const ideal = { x: s.cards.x + (50 - s.cards.x) * 0.5, y: s.cards.y + (T.centerY - s.cards.y) * 0.5 };
    const list = [];
    for (const fan of FANS) {
      const w = fan + CARD_W + 0.6;
      for (let x = 15; x <= 85; x += 0.2) {
        for (let y = 20; y <= 80; y += 0.2) {
          const p = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
          if (!nearLine(p)) continue;
          const r = rect(p, w, PAIR_H);
          if (!offTheWood(r) || obstacles.some((o) => hit(o, r))) continue;
          // A tighter fan only counts as a fallback: it costs a little extra.
          const lead = Math.min(...slots.flatMap((o, k) => (k === i ? [] : [toSeat(p, o)]))) - toSeat(p, s);
          const cost = dist(p, ideal) + (3.3 - fan) * 1.5 + Math.max(0, OWNER_LEAD - lead) * OWNER_WEIGHT + (stacks.some((o) => hit(o, r)) ? ON_CHIPS : 0);
          list.push({ ...p, fan, r, cost });
        }
      }
    }
    return list.sort((a, b) => a.cost - b.cost);
  });
  // Greedy placement in many slot orders (hero always first); keep the layout with the smallest total cost.
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const orders = [slots.map((_, i) => i)];
  for (let k = 0; k < 400; k++) {
    const rest = slots.map((_, i) => i).slice(1);
    for (let j = rest.length - 1; j > 0; j--) {
      const m = Math.floor(rand() * (j + 1));
      [rest[j], rest[m]] = [rest[m], rest[j]];
    }
    orders.push([0, ...rest]);
  }
  let chosen = null;
  let best = Infinity;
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
      }
    }
    if (chosen && chosen.every((c) => c.cost <= MAX_DRIFT)) break;
  }
  if (!chosen) throw new Error(`no free show landing for ${n} seats`);
  const chosenWorst = Math.max(...chosen.map((c) => c.cost));
  slots.forEach((s, i) => { s.showCards = { x: chosen[i].x, y: chosen[i].y, fan: chosen[i].fan }; });
  console.log(n, `drift ${chosenWorst.toFixed(1)}`, slots.map((s) => `${s.showCards.x},${s.showCards.y}${s.showCards.fan !== 3.3 ? ` fan ${s.showCards.fan}` : ''}`).join(' | '));
}

fs.writeFileSync(file, JSON.stringify(f, null, 2) + '\n');
