/**
 * Floppy, the little croupier: a playing card with a floppy corner, a face, a waistcoat, thin arms and red shoes
 * (luis, 2026-12-23: a drawn figure in the manner of the stickers, face "B Ruhig"; never a rendered 3D doll).
 * `drawFloppy(pose)` draws one picture. A pose is a flat list of numbers, so every pose can be mixed with every other.
 */
import { BLUE, INK, PAPER, RED, SOFT, WHITE, brush, clamp, curve, cutOut, fill, layer, lerp, paperTooth, printGrain, startDrawing, trace } from './ink.js';

export const W = 1500;
export const H = 1700;
/** Where he stands (between the shoes) and how tall he is there, in pixels of this drawing. */
export const FOOT = [750, 1390];
export const TALL = 1130;

/** Standing still. Hands: place of the wrist seen from the shoulder; `R` is the arm on the right of the picture. */
export const REST = {
  lean: -5, bend: 46, stretch: 1, rise: 0, turn: 0,
  lookX: 0, lookY: 0, lids: 0, glad: 0, oh: 0, brows: 0,
  RX: 62, RY: 186, RA: 172, Rf1: 0.12, Rf2: 0.12, Rf3: 0.12, Rth: 0.5, RB: 1, Rfront: 1,
  LX: 30, LY: 172, LA: 0, Lf1: 0.12, Lf2: 0.12, Lf3: 0.12, Lth: 0.5, LB: 1, Lfront: 0,
  footLX: 0, footLY: 0, footLD: -1, footRX: 0, footRY: 0, footRD: 1,
};

const CARD_W = 560;
const CARD_H = 800;
/** Width : height, so circles on the card stay round. */
const ROUND = CARD_W / CARD_H;
const CORNER = 0.075;
/** The crease of the floppy corner, on the upper and on the right edge. */
const CREASE_TOP = [0.745, 0];
const CREASE_SIDE = [1, 0.172];

export function drawFloppy(pose) {
  startDrawing();
  const p = { ...REST, ...pose };
  const flat = layer(W, H); // printed colours of the card
  const ink = layer(W, H); // lines of the card
  const under = layer(W, H); // colours behind the card
  const underInk = layer(W, H);
  const front = layer(W, H); // hands before the card
  const [f, i, u, ui, h] = [flat, ink, under, underInk, front].map((l) => l.getContext('2d'));

  // ---- the card as a bent sheet: (x, y) from 0 to 1 is a place on it, at() says where that lies in the picture
  const wide = CARD_W * (1 - 0.14 * Math.abs(p.turn));
  const high = CARD_H * p.stretch;
  const top = FOOT[1] - 214 - high - p.rise;
  const middle = FOOT[0] - 34;
  const at = (x, y) => {
    const tilt = ((p.lean + 18 * Math.sin((y - 0.12) * 2.6)) * Math.PI) / 360;
    const spineX = middle + p.bend * Math.sin(y * Math.PI * 1.15 - 0.5) + p.lean * 8 * (y - 0.5) * -1;
    const across = (x - 0.5) * wide * (1 + 0.035 * Math.cos(y * 3));
    return [spineX + across * Math.cos(tilt), top + y * high + across * Math.sin(tilt) + 28 * (1 - 4 * (x - 0.5) ** 2) * (y - 0.25)];
  };
  const on = (points) => points.map(([x, y]) => at(x, y));
  const round = (x, y, rx, ry = rx, a0 = 0, a1 = Math.PI * 2) =>
    Array.from({ length: 41 }, (_, k) => at(x + Math.cos(lerp(a0, a1, k / 40)) * rx, y + Math.sin(lerp(a0, a1, k / 40)) * ry * ROUND));
  /** Face and clothes slide to the side he turns to. */
  const face = (points) => points.map(([x, y]) => [0.5 + (x - 0.5) * (1 - 0.16 * Math.abs(p.turn)) + 0.12 * p.turn, y]);
  const onFace = (points) => on(face(points));
  const faceRound = (x, y, rx, ry) => round(...face([[x, y]])[0], rx, ry);

  // ---- legs and shoes
  const ground = FOOT[1] - p.rise;
  const legs = [
    { hip: at(0.33, 0.985), x: FOOT[0] - 118 + p.footLX, y: ground - 44 - p.footLY, d: p.footLD, knee: -14 },
    { hip: at(0.66, 0.985), x: FOOT[0] + 78 + p.footRX, y: ground - 44 - p.footRY, d: p.footRD, knee: 16 },
  ];
  for (const leg of legs) {
    const knee = [lerp(leg.hip[0], leg.x, 0.5) + leg.knee + 10 * leg.d * Math.abs(p.turn), lerp(leg.hip[1], leg.y, 0.5)];
    brush(ui, [[leg.hip[0], leg.hip[1] - 24], knee, [leg.x, leg.y - 18]], 40, { from: 1, to: 0.86, rough: 0.02 });
  }
  for (const leg of legs) shoe(u, ui, leg.x, leg.y, leg.d);

  // ---- arms: from the edge of the card over the elbow to the wrist
  const arm = (side) => {
    const k = side === 'R' ? 1 : -1;
    const shoulder = at(side === 'R' ? 0.985 : 0.015, 0.615);
    const wrist = [shoulder[0] + k * p[`${side}X`], shoulder[1] + p[`${side}Y`]];
    const reach = Math.hypot(wrist[0] - shoulder[0], wrist[1] - shoulder[1]);
    const [upper, lower] = [118, 128];
    const d = clamp(reach, 24, upper + lower - 2);
    const along = (upper ** 2 - lower ** 2 + d ** 2) / (2 * d);
    const out = Math.sqrt(Math.max(0, upper ** 2 - along ** 2)) * k * p[`${side}B`];
    const [dx, dy] = [(wrist[0] - shoulder[0]) / (reach || 1), (wrist[1] - shoulder[1]) / (reach || 1)];
    const elbow = [shoulder[0] + dx * along - dy * out * -1, shoulder[1] + dy * along - dx * out];
    const inside = [shoulder[0] - k * 62, shoulder[1] - 12];
    brush(ui, [inside, [shoulder[0] + k * 12, shoulder[1] + 6], elbow, wrist], 38, { from: 0.95, to: 0.9, rough: 0.02 });
    brush(ui, [[elbow[0] - 9, elbow[1] - 6], [lerp(elbow[0], wrist[0], 0.5) - 9, lerp(elbow[1], wrist[1], 0.5) - 4], [wrist[0] - 8, wrist[1]]], 5, { colour: '#4b627f', from: 0.1, to: 0.1 });
    const angle = (p[`${side}A`] * Math.PI) / 180;
    glove(p[`${side}front`] > 0.5 ? h : ui, wrist, angle, k, [p[`${side}f1`], p[`${side}f2`], p[`${side}f3`], p[`${side}th`]]);
  };
  arm('L');
  arm('R');

  // ---- the card itself, with a soft shade towards the right
  const outline = cardOutline();
  const body = on(outline);
  fill(f, body, PAPER);
  f.save();
  trace(f, body);
  f.clip();
  const shade = f.createLinearGradient(at(0.62, 0.4)[0], 0, at(1, 0.4)[0], 60);
  shade.addColorStop(0, 'rgba(201, 180, 142, 0)');
  shade.addColorStop(1, 'rgba(190, 165, 122, 0.5)');
  f.fillStyle = shade;
  f.fillRect(0, 0, W, H);

  // ---- waistcoat
  const lapelL = [[-0.12, 0.665], [0.1, 0.668], [0.24, 0.69], [0.36, 0.745], [0.45, 0.81], [0.5, 0.862]];
  const lapelR = [[1.12, 0.665], [0.9, 0.668], [0.76, 0.69], [0.64, 0.745], [0.55, 0.81], [0.5, 0.862]];
  const cloth = onFace([...lapelL, ...lapelR.slice(0, -1).reverse(), [1.2, 1.04], [-0.2, 1.04]]).map(([x, y]) => [x + 3, y + 2]);
  fill(f, cloth, BLUE);
  f.save();
  trace(f, cloth);
  f.clip();
  f.strokeStyle = 'rgba(20, 34, 56, 0.55)';
  f.lineWidth = 5;
  for (let k = -2; k < 19; k++) {
    trace(f, onFace(Array.from({ length: 12 }, (_, n) => [k / 16, 0.62 + n * 0.036])), false);
    f.stroke();
  }
  const fold = f.createLinearGradient(at(0.55, 0.8)[0], 0, at(1, 0.8)[0], 0);
  fold.addColorStop(0, 'rgba(12, 22, 40, 0)');
  fold.addColorStop(1, 'rgba(12, 22, 40, 0.5)');
  f.fillStyle = fold;
  f.fillRect(0, 0, W, H);
  f.restore();
  f.restore();
  i.save();
  trace(i, body);
  i.clip();
  brush(i, onFace(lapelL), 14, { from: 0.6, to: 0.6 });
  brush(i, onFace(lapelR), 14, { from: 0.6, to: 0.6 });
  brush(i, onFace([[0.5, 0.86], [0.507, 0.93], [0.5, 1.02]]), 10, { from: 0.8, to: 0.7 });
  brush(i, onFace([[-0.02, 0.705], [0.1, 0.708], [0.225, 0.73], [0.34, 0.785], [0.42, 0.838]]), 5, { colour: '#6f8db8', from: 0.5, to: 0.2 });
  brush(i, onFace([[1.02, 0.705], [0.9, 0.708], [0.775, 0.73], [0.66, 0.785], [0.58, 0.838]]), 5, { colour: '#4d6b98', from: 0.5, to: 0.2 });
  for (const y of [0.905, 0.965]) {
    const button = faceRound(0.545, y, 0.021);
    fill(i, button, '#e7dcc4');
    brush(i, [...button, button[1]], 6, { exact: true, from: 0.8, to: 0.8 });
  }
  const pocket = [[0.735, 0.842], [0.75, 0.796], [0.785, 0.818], [0.812, 0.79], [0.83, 0.84]];
  brush(i, onFace([[0.7, 0.845], [0.78, 0.838], [0.86, 0.842]]), 9, { from: 0.5, to: 0.4 });
  brush(i, onFace([[0.7, 0.856], [0.78, 0.85], [0.86, 0.854]]), 4, { colour: '#6f8db8', from: 0.4, to: 0.3 });
  fill(i, onFace(pocket), PAPER);
  for (let k = 1; k < pocket.length; k++) brush(i, onFace([pocket[k - 1], pocket[k]]), 7, { from: 0.7, to: 0.7 });
  i.restore();

  // ---- bow tie
  const [tieX, tieY] = [0.5, 0.695];
  for (const s of [-1, 1]) {
    const wing = curve(onFace([[0.012, -0.012], [0.07, -0.045], [0.135, -0.052], [0.15, -0.002], [0.135, 0.05], [0.07, 0.038], [0.012, 0.014]].map(([x, y]) => [tieX + s * x, tieY + y])), { steps: 14, closed: true });
    fill(f, wing.map(([x, y]) => [x + 3, y + 2]), RED);
    brush(i, [...wing, wing[0]], 12, { exact: true, from: 0.7, to: 0.7 });
    brush(i, onFace([[tieX + s * 0.03, tieY - 0.004], [tieX + s * 0.075, tieY - 0.016], [tieX + s * 0.1, tieY - 0.012]]), 7, { from: 0.9, to: 0.1 });
    brush(i, onFace([[tieX + s * 0.03, tieY + 0.008], [tieX + s * 0.07, tieY + 0.02]]), 6, { from: 0.9, to: 0.1 });
  }
  const knot = curve(onFace([[-0.025, -0.017], [0.025, -0.017], [0.032, 0], [0.025, 0.02], [-0.025, 0.02], [-0.032, 0]].map(([x, y]) => [tieX + x, tieY + y])), { steps: 10, closed: true });
  fill(i, knot, RED);
  brush(i, [...knot, knot[0]], 10, { exact: true, from: 0.7, to: 0.7 });

  // ---- ace of hearts in the corner
  const ace = (x, y) => [0.105 + x, 0.085 + y];
  brush(f, on([ace(-0.034, 0.036), ace(-0.004, -0.036)]), 12, { colour: RED, from: 0.75, to: 0.9 });
  brush(f, on([ace(0, -0.038), ace(0.036, 0.036)]), 17, { colour: RED, from: 0.85, to: 0.95 });
  brush(f, on([ace(-0.02, 0.012), ace(0.022, 0.012)]), 8, { colour: RED, from: 0.9, to: 0.9 });
  fill(f, Array.from({ length: 61 }, (_, k) => {
    const a = (k / 30) * Math.PI;
    const heart = 0.8125 * Math.cos(a) - 0.3125 * Math.cos(2 * a) - 0.125 * Math.cos(3 * a) - 0.0625 * Math.cos(4 * a);
    return at(0.107 + 0.038 * Math.sin(a) ** 3, 0.162 - 0.038 * ROUND * heart);
  }), RED);

  drawFace(p, { f, i, onFace, faceRound });

  // ---- outline, and a second line as if the card had a thickness
  const creaseTop = outline.indexOf(CREASE_TOP);
  const creaseSide = outline.indexOf(CREASE_SIDE);
  brush(i, on([...outline.slice(creaseSide), ...outline.slice(0, creaseTop + 1)]), 17, { exact: true, from: 0.7, to: 0.75, belly: 0.3, rough: 0.075, dry: 7 });
  brush(i, on(outline.slice(creaseSide + 2, creaseSide + 44)).map(([x, y]) => [x + 10, y + 5]), 6, { exact: true, from: 0.3, to: 0.3 });
  floppyCorner(f, i, body, at, on);

  return cutOut(layer(W, H, (c) => {
    printGrain(u, W, H, 0.09, 1.6);
    for (const l of [under, underInk, flat, ink, front]) c.drawImage(l, 0, 0);
    paperTooth(c, W, H);
  }), 11);
}

/** Calm by default; `glad` closes the eyes to smiling arcs and opens the mouth, `oh` makes both round. */
function drawFace(p, { f, i, onFace, faceRound }) {
  const [gx, gy] = [p.lookX * 0.022, p.lookY * 0.022];
  const lift = -0.022 * p.brows - 0.012 * p.glad;
  for (const [x, s] of [[0.315, -1], [0.645, 1]]) {
    const y = 0.375 + gy;
    const open = clamp(1 - Math.max(p.lids, p.glad * 1.5));
    if (open > 0.22) {
      const big = 1 + 0.22 * p.oh;
      fill(i, faceRound(x + gx, y, 0.037 * big, 0.054 * big * open), INK);
      fill(i, faceRound(x + gx + 0.013, y - 0.013 * open, 0.0125, 0.016 * open), WHITE);
      brush(i, onFace([[x - s * 0.052 + gx, y - 0.034], [x + gx, y - 0.055 - 0.01 * p.oh], [x + s * 0.045 + gx, y - 0.036], [x + s * 0.066 + gx, y - 0.012]]), 9, { from: 0.15, to: 0.2 });
    } else {
      const arc = p.glad > p.lids ? -0.034 : 0.02;
      brush(i, onFace([[x - 0.056 + gx, y + 0.004], [x + gx, y + arc], [x + 0.056 + gx, y + 0.004]]), 13, { from: 0.35, to: 0.35, belly: 0.5 });
    }
  }
  brush(i, onFace([[0.232, 0.285], [0.3, 0.25], [0.375, 0.262]].map(([x, y]) => [x + gx, y + gy * 0.6 + lift])), 20, { from: 0.2, to: 0.35, belly: 0.55, dry: 4 });
  brush(i, onFace([[0.585, 0.252], [0.66, 0.23], [0.735, 0.268]].map(([x, y]) => [x + gx, y + gy * 0.6 + lift])), 20, { from: 0.4, to: 0.12, belly: 0.4, dry: 4 });
  brush(i, onFace([[0.462, 0.43], [0.483, 0.444], [0.503, 0.433]].map(([x, y]) => [x + gx * 1.5, y + gy])), 9, { from: 0.25, to: 0.2 });

  const m = ([x, y]) => [x + gx * 1.2, y + gy];
  if (p.oh > 0.3) {
    const k = p.oh;
    const mouth = faceRound(...m([0.49, 0.52]), 0.046 * k, 0.074 * k);
    fill(i, mouth, '#1d2433');
    fill(i, faceRound(...m([0.49, 0.545]), 0.027 * k, 0.03 * k), '#c9503c');
  } else {
    const g = p.glad;
    const upper = [[0.375 - 0.02 * g, 0.49 - 0.006 * g], [0.44, 0.525 - 0.012 * g], [0.52, 0.527 - 0.012 * g], [0.6 + 0.03 * g, 0.476 - 0.004 * g]].map(m);
    if (g > 0.15) {
      const lower = [upper[3], [0.592 + 0.01 * g, 0.5 + 0.05 * g], [0.505, 0.53 + 0.07 * g], [0.405, 0.515 + 0.052 * g], upper[0]];
      const [a, b] = [curve(onFace(upper)), curve(onFace(lower))];
      fill(f, [...a, ...b], '#1d2433');
      f.save();
      trace(f, [...a, ...b]);
      f.clip();
      fill(f, faceRound(...m([0.503, 0.6]), 0.1, 0.075 * g), '#c9503c');
      f.restore();
      brush(i, b, 12, { exact: true, from: 0.4, to: 0.4 });
    }
    brush(i, onFace(upper), 14, { from: 0.35, to: 0.4, belly: 0.5 });
    const [l, r] = [upper[0], upper[3]];
    brush(i, onFace([[l[0] - 0.018, l[1] - 0.008], l, [l[0] + 0.015, l[1] - 0.002]]), 10, { from: 0.2, to: 0.5 });
    brush(i, onFace([[r[0] - 0.015, r[1] - 0.002], r, [r[0] + 0.014, r[1] - 0.016]]), 10, { from: 0.5, to: 0.2 });
    if (g <= 0.15) brush(i, onFace([[0.462, 0.557], [0.49, 0.562], [0.515, 0.556]].map(m)), 6, { from: 0.1, to: 0.1 });
  }

  // cheeks: a breath of red and three quick strokes
  for (const [x, y] of [[0.195, 0.44], [0.785, 0.432]]) {
    const [cx, cy] = onFace([[x + gx, y + gy]])[0];
    const blush = f.createRadialGradient(cx, cy, 4, cx, cy, 62);
    blush.addColorStop(0, 'rgba(200, 72, 50, 0.42)');
    blush.addColorStop(1, 'rgba(200, 72, 50, 0)');
    f.fillStyle = blush;
    f.fillRect(cx - 70, cy - 70, 140, 140);
    for (const k of [-1, 0, 1]) brush(f, onFace([[x + gx + k * 0.034 - 0.012, y + gy + 0.021], [x + gx + k * 0.034 + 0.014, y + gy - 0.019]]), 9, { colour: RED, from: 0.5, to: 0.2 });
  }
}

/** The card without its floppy corner: once around, clockwise from the upper left. */
function cardOutline() {
  const out = [];
  const [r, ry] = [CORNER, CORNER * ROUND];
  const arc = (cx, cy, from) => {
    for (let k = 0; k <= 10; k++) {
      const a = from + (k / 10) * (Math.PI / 2);
      out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * ry]);
    }
  };
  const straight = (a, b) => {
    for (let k = 1; k < 24; k++) out.push([lerp(a[0], b[0], k / 24), lerp(a[1], b[1], k / 24)]);
  };
  arc(r, ry, Math.PI);
  straight([r, 0], CREASE_TOP);
  out.push(CREASE_TOP);
  straight(CREASE_TOP, CREASE_SIDE);
  out.push(CREASE_SIDE);
  straight(CREASE_SIDE, [1, 1 - ry]);
  arc(1 - r, 1 - ry, 0);
  straight([1 - r, 1], [r, 1]);
  arc(r, 1 - ry, Math.PI / 2);
  straight([0, 1 - ry], [0, ry]);
  return out;
}

/** The corner folded over: the card's back shows, with a soft shadow on the paper below. */
function floppyCorner(f, i, body, at, on) {
  const [dx, dy] = [(CREASE_SIDE[0] - CREASE_TOP[0]) * CARD_W, (CREASE_SIDE[1] - CREASE_TOP[1]) * CARD_H];
  const mirrored = ([px, py]) => {
    const [x, y] = [(px - CREASE_TOP[0]) * CARD_W, (py - CREASE_TOP[1]) * CARD_H];
    const k = (x * dx + y * dy) / (dx * dx + dy * dy);
    return [CREASE_TOP[0] + (2 * k * dx - x) / CARD_W, CREASE_TOP[1] + (2 * k * dy - y) / CARD_H];
  };
  const rim = [];
  for (let k = 0; k <= 16; k++) rim.push([lerp(CREASE_TOP[0], 1 - CORNER, k / 16), 0]);
  for (let k = 1; k <= 10; k++) rim.push([1 - CORNER + Math.sin((k / 20) * Math.PI) * CORNER, (1 - Math.cos((k / 20) * Math.PI)) * CORNER * ROUND]);
  for (let k = 1; k <= 16; k++) rim.push([1, lerp(CORNER * ROUND, CREASE_SIDE[1], k / 16)]);
  const flap = on(rim.map(mirrored));
  const [a, b] = [at(...CREASE_TOP), at(...CREASE_SIDE)];
  const crease = curve([b, [lerp(a[0], b[0], 0.5) + 13, lerp(a[1], b[1], 0.5) - 13], a]);
  const shape = [...flap, ...crease];
  const mid = crease[26];

  f.save();
  trace(f, body);
  f.clip();
  f.filter = 'blur(9px)';
  fill(f, shape.map(([x, y]) => [x - 7, y + 17]), 'rgba(70, 48, 24, 0.45)');
  f.restore();

  i.save();
  fill(i, shape, BLUE);
  i.clip();
  i.save();
  i.strokeStyle = SOFT;
  i.lineWidth = 5;
  i.translate(...a);
  i.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
  for (let k = -16; k < 30; k++) {
    for (const s of [-1, 1]) {
      i.beginPath();
      i.moveTo(k * 30 - s * 200, -200);
      i.lineTo(k * 30 + s * 200, 200);
      i.stroke();
    }
  }
  i.restore();
  const light = i.createLinearGradient(mid[0] + 8, mid[1] - 8, mid[0] - 70, mid[1] + 70);
  light.addColorStop(0, 'rgba(10, 18, 32, 0.55)');
  light.addColorStop(0.35, 'rgba(10, 18, 32, 0)');
  light.addColorStop(0.55, 'rgba(240, 232, 215, 0.12)');
  light.addColorStop(1, 'rgba(10, 18, 32, 0.25)');
  i.fillStyle = light;
  i.fillRect(0, 0, W, H);
  i.strokeStyle = PAPER;
  i.lineWidth = 22;
  trace(i, flap, false);
  i.stroke();
  i.restore();
  brush(i, flap, 14, { exact: true, from: 0.7, to: 0.7 });
  brush(i, crease, 16, { exact: true, from: 0.8, to: 0.8 });
}

/** `d` from -1 (toe left) to 1 (toe right); in between he turns on his heel. */
function shoe(c, ink, x, y, d) {
  const k = Math.sign(d || 1) * Math.max(0.55, Math.abs(d));
  const shape = curve([[-44, -26], [-16, -46], [20, -38], [52, -16], [98, -2], [112, 26], [92, 42], [20, 45], [-42, 42], [-56, 12]].map(([px, py]) => [x + px * k, y + py]), { steps: 16, closed: true });
  fill(c, shape.map(([px, py]) => [px + 3, py + 2]), RED);
  ink.save();
  trace(ink, shape);
  ink.clip();
  ink.fillStyle = 'rgba(110, 24, 16, 0.42)';
  ink.beginPath();
  ink.ellipse(x + 10 * k, y + 52, 120, 24, 0, 0, 7);
  ink.fill();
  ink.restore();
  brush(ink, [...shape, shape[0]], 13, { exact: true, from: 0.7, to: 0.7, rough: 0.07 });
  brush(ink, [[x - 52 * k, y + 24], [x + 20 * k, y + 29], [x + 108 * k, y + 23]], 8, { from: 0.4, to: 0.3 });
  brush(ink, [[x + 36 * k, y - 10], [x + 60 * k, y + 2], [x + 78 * k, y + 3]], 7, { colour: '#f2d9c4', from: 0.2, to: 0.1 });
}

/** White glove at the end of an arm. `fingers`: how far the three fingers and the thumb are stretched, 0 to 1. */
function glove(c, wrist, angle, side, fingers) {
  c.save();
  c.translate(...wrist);
  c.rotate(angle * side);
  c.scale(1.02 * side, 1.02);
  c.translate(0, -76);
  const bones = [
    { from: [-30, 16], to: [-66, -58], r: 23 },
    { from: [-6, 4], to: [-14, -96], r: 24 },
    { from: [20, 10], to: [40, -84], r: 23 },
    { from: [24, 48], to: [92, 6], r: 22 },
  ];
  const tip = ({ from, to }, k) => [lerp(from[0], to[0], fingers[k]), lerp(from[1] - 14 * (1 - fingers[k]), to[1], fingers[k])];
  const shape = (extra) => {
    c.lineCap = 'round';
    bones.forEach((bone, k) => {
      trace(c, [bone.from, tip(bone, k)], false);
      c.lineWidth = bone.r * 2 + extra;
      c.stroke();
    });
    c.beginPath();
    c.ellipse(0, 38, 52 + extra / 2, 50 + extra / 2, 0, 0, 7);
    c.fill();
  };
  c.strokeStyle = c.fillStyle = INK;
  shape(24);
  c.strokeStyle = c.fillStyle = PAPER;
  shape(0);
  const between = (k) => Math.max(fingers[k], fingers[k + 1]);
  brush(c, [[-30, 6 - 28 * between(0)], [-27, 6], [-24, 22]], 10, { from: 0.9, to: 0.1 });
  brush(c, [[11, 4 - 26 * between(1)], [11, 4], [8, 22]], 10, { from: 0.9, to: 0.1 });
  brush(c, [[46, 14], [34, 30], [32, 50]], 10, { from: 0.8, to: 0.1 });
  for (const k of [-1, 0, 1]) brush(c, [[k * 17, 52], [k * 15, 74]], 7, { from: 0.6, to: 0.2 });
  const cuff = curve([[-50, 84], [0, 94], [50, 84], [56, 110], [0, 122], [-56, 110]], { steps: 10, closed: true });
  fill(c, cuff, PAPER);
  brush(c, [...cuff, cuff[0]], 12, { exact: true, from: 0.7, to: 0.7 });
  c.restore();
}
