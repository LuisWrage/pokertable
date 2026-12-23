/* global document */
/**
 * A small ink studio for the browser canvas: brush lines with pressure, flat print colours a hair out of register,
 * paper and grain, in the manner of the stickers in public/assets/emojis. Every line has its own fixed chance, so the
 * same drawing in another pose does not flicker.
 */
export const INK = '#16263a';
export const PAPER = '#efe6d3';
export const RED = '#b83b2a';
export const BLUE = '#2c4a72';
export const SOFT = '#7f99bf';
export const WHITE = '#fbf6ea';

export const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
export const lerp = (a, b, k) => a + (b - a) * k;
export const smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };

let line = 0;
/** Call before every drawing: line number n is then drawn with the same chance each time. */
export const startDrawing = () => { line = 0; };
function chance(seed) {
  let s = (seed * 7919 + 13) % 2147483647;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function layer(w, h, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw?.(canvas.getContext('2d', { willReadFrequently: false }));
  return canvas;
}

/** A soft curve through all points (Catmull-Rom). */
export function curve(points, { steps = 26, closed = false } = {}) {
  const n = points.length;
  const at = (i) => (closed ? points[(i + n) % n] : points[clamp(i, 0, n - 1)]);
  const out = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const on = (j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t);
      out.push([on(0), on(1)]);
    }
  }
  if (!closed) out.push(points[n - 1]);
  return out;
}

export function trace(c, points, close = true) {
  c.beginPath();
  points.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p)));
  if (close) c.closePath();
}
export function fill(c, points, colour) {
  c.fillStyle = colour;
  trace(c, points);
  c.fill();
}

/** The same path as points two pixels apart. */
function evenly(points, step = 2) {
  const out = [points[0]];
  let rest = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1];
    const [bx, by] = points[i];
    const length = Math.hypot(bx - ax, by - ay);
    let t = step - rest;
    for (; t <= length; t += step) out.push([lerp(ax, bx, t / length), lerp(ay, by, t / length)]);
    rest = length - (t - step);
  }
  return out;
}

const normalAt = (p, i, reach) => {
  const a = p[Math.max(0, i - reach)];
  const b = p[Math.min(p.length - 1, i + reach)];
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d];
};

/**
 * One brush line. `width` at its thickest, `from` and `to` how much of it is left at the ends, `belly` where the hand
 * presses hardest, `dry` how many bristle streaks break up its end. `exact`: the points already are the curve.
 */
export function brush(c, points, width, { from = 0.25, to = 0.12, belly = 0.45, colour = INK, rough = 0.05, dry = 0, exact = false } = {}) {
  const random = chance(++line);
  const p = evenly(exact ? points : curve(points));
  const n = p.length;
  if (n < 3) return;
  const [wave1, wave2] = [random() * 9, random() * 9];
  const left = [];
  const right = [];
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const press = t < belly ? lerp(from, 1, smooth(t / belly)) : lerp(1, to, smooth((t - belly) / (1 - belly)));
    const wobble = 1 + rough * (Math.sin(t * 14 + wave1) + 0.6 * Math.sin(t * 37 + wave2));
    const half = (width * press * wobble) / 2;
    const [nx, ny] = normalAt(p, i, 2);
    left.push([p[i][0] + nx * half, p[i][1] + ny * half]);
    right.push([p[i][0] - nx * half, p[i][1] - ny * half]);
  }
  fill(c, [...left, ...right.reverse()], colour);
  for (const [end, k] of [[p[0], from], [p[n - 1], to]]) {
    c.beginPath();
    c.arc(end[0], end[1], ((width * k) / 2) * 0.98, 0, 7);
    c.fill();
  }
  if (!dry) return;
  c.save();
  c.globalCompositeOperation = 'destination-out';
  c.globalAlpha = 0.75;
  for (let s = 0; s < dry; s++) {
    const offset = (random() - 0.5) * width * 0.7;
    const start = Math.floor(n * (0.45 + random() * 0.35));
    const end = Math.min(n - 1, start + Math.floor(n * (0.1 + random() * 0.35)));
    const streak = [];
    for (let i = start; i <= end; i++) {
      const [nx, ny] = normalAt(p, i, 1);
      streak.push([p[i][0] + nx * offset, p[i][1] + ny * offset]);
    }
    trace(c, streak, false);
    c.lineWidth = 0.8 + random() * 1.3;
    c.stroke();
  }
  c.restore();
}

const sheets = new Map();
/** Always the same speckled sheet for one kind of grain. */
function speckles(w, h, kind, paint) {
  const key = `${kind}:${w}x${h}`;
  if (!sheets.has(key)) {
    sheets.set(key, layer(w, h, (c) => {
      const random = chance(kind.length + 3);
      const data = c.createImageData(w, h);
      for (let i = 0; i < data.data.length; i += 4) paint(data.data, i, random);
      c.putImageData(data, 0, 0);
    }));
  }
  return sheets.get(key);
}

/** Specks the printing plate left out. */
export function printGrain(c, w, h, share, size) {
  const sheet = speckles(Math.ceil(w / size), Math.ceil(h / size), `print${share}`, (d, i, random) => {
    d[i + 3] = random() < share ? 90 + random() * 120 : 0;
  });
  c.save();
  c.globalCompositeOperation = 'destination-out';
  c.drawImage(sheet, 0, 0, w, h);
  c.restore();
}

/** The tooth of the paper over everything that is drawn. */
export function paperTooth(c, w, h) {
  const sheet = speckles(w, h, 'tooth', (d, i, random) => {
    const light = random() > 0.5;
    d[i] = d[i + 1] = d[i + 2] = light ? 255 : 30;
    d[i + 3] = light ? 14 : 22;
  });
  c.save();
  c.globalCompositeOperation = 'source-atop';
  c.filter = 'blur(0.7px)';
  c.drawImage(sheet, 0, 0);
  c.restore();
}

/** Cut out with a narrow rim of paper, like every sticker of the game. */
export function cutOut(drawing, rim, colour = '#e9dfca') {
  const { width: w, height: h } = drawing;
  return layer(w, h, (c) => {
    const paper = layer(w, h, (x) => {
      for (let i = 0; i < 48; i++) x.drawImage(drawing, Math.cos((i / 24) * Math.PI) * rim, Math.sin((i / 24) * Math.PI) * rim);
      x.globalCompositeOperation = 'source-in';
      x.fillStyle = colour;
      x.fillRect(0, 0, w, h);
    });
    c.drawImage(paper, 0, 0);
    c.drawImage(drawing, 0, 0);
  });
}
