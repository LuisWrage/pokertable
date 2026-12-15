#!/usr/bin/env node
/**
 * Computes the collision-free "table show" landing spot of every seat slot (2..9 seats) and writes it into
 * src/config/seat-layouts.json as `showCards` ({ x, y, fan }) in stage %.
 *
 * A shown card is thrown from the hole-card anchor onto the indigo felt in front of the player. The landing pair
 * (two cards at 3.5cqw x 1.08, fanned by `fan` cqw) must not touch the community cards (incl. the showdown lift),
 * the pot plate + pot chips, any stool, any other seat's hole cards (the hero's own included), or another landing.
 * Among the free spots the one closest to halfway between the hole cards and the table centre wins; the centre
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
const POT = { x0: f.centerPot.x - 6.8, x1: f.centerPot.x + 8.5, y0: f.centerPot.y - 3, y1: f.centerPot.y + 3 };
const STADIUM_MARGIN = 4; // cqw beyond the painted betting line
/** Clear felt (cqw) between two landed pairs, so every pair reads as one player's hand; shrinks on crowded tables. */
const PAIR_GAPS = [2.2, 1.4, 0.6, 0];
/** A landing may drift at most this far (cqw) from halfway between the hole cards and the table centre. */
const MAX_DRIFT = 9;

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

for (const [n, slots] of Object.entries(f.layouts)) {
  const obstacles = [BOARD, POT];
  slots.forEach((s, i) => {
    obstacles.push(rect(s.stool, 7.6, 7.6 * H));
    const hero = i === 0;
    obstacles.push({ own: hero ? -1 : i, ...rect(s.cards, hero ? 11.75 : 5.6, (hero ? 5.5 : 3.4) * (196 / 140) * H + 0.6) });
  });
  let chosen = null;
  let chosenWorst = Infinity;
  for (const gap of PAIR_GAPS) {
    const placed = [];
    let worst = 0;
    for (const [i, s] of slots.entries()) {
      const ideal = { x: s.cards.x + (50 - s.cards.x) * 0.5, y: s.cards.y + (T.centerY - s.cards.y) * 0.5 };
      let best = null;
      let bestCost = Infinity;
      for (const fan of [3.3, 2.5, 1.8]) {
        if (best) break;
        const w = fan + CARD_W + 0.6;
        for (let x = 15; x <= 85; x += 0.2) {
          for (let y = 20; y <= 80; y += 0.2) {
            const p = { x, y };
            if (!nearLine(p)) continue;
            const r = rect(p, w, PAIR_H);
            if (obstacles.some((o) => o.own !== i && hit(o, r))) continue;
            if (placed.some((o) => hit({ x0: o.r.x0 - gap, x1: o.r.x1 + gap, y0: o.r.y0 - gap * H, y1: o.r.y1 + gap * H }, r))) continue;
            const cost = Math.hypot(x - ideal.x, (y - ideal.y) / H);
            if (cost < bestCost) {
              bestCost = cost;
              best = { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, fan, r };
            }
          }
        }
      }
      if (!best) { worst = Infinity; break; }
      worst = Math.max(worst, bestCost);
      placed.push(best);
    }
    if (worst < chosenWorst) {
      chosen = placed;
      chosenWorst = worst;
    }
    if (worst <= MAX_DRIFT) break;
  }
  if (!chosen) throw new Error(`no free show landing for ${n} seats`);
  slots.forEach((s, i) => { s.showCards = { x: chosen[i].x, y: chosen[i].y, fan: chosen[i].fan }; });
  console.log(n, `drift ${chosenWorst.toFixed(1)}`, slots.map((s) => `${s.showCards.x},${s.showCards.y}${s.showCards.fan !== 3.3 ? ` fan ${s.showCards.fan}` : ''}`).join(' | '));
}

fs.writeFileSync(file, JSON.stringify(f, null, 2) + '\n');
