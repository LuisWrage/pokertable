/** Floppy's movements: each clip starts in the resting pose and is played forwards, held, and played back again. */
import { REST } from './figure.js';
import { lerp, smooth } from './ink.js';

const pose = (changes) => ({ ...REST, ...changes });
const mix = (a, b, k) => Object.fromEntries(Object.keys(REST).map((n) => [n, lerp(a[n], b[n], k)]));
/** From the resting pose to `to` in `n` pictures. */
const reach = (to, n) => Array.from({ length: n }, (_, k) => mix(REST, to, smooth((k + 1) / n)));

const OPEN = (s) => ({ [`${s}f1`]: 1, [`${s}f2`]: 1, [`${s}f3`]: 1, [`${s}th`]: 1 });
const POINT = (s) => ({ [`${s}f1`]: 0.05, [`${s}f2`]: 1.15, [`${s}f3`]: 0.05, [`${s}th`]: 0.75 });

const RIGHT = pose({ lean: 3, bend: 30, turn: 0.35, lookX: 1, lookY: 1, RX: 176, RY: 118, RA: 128, RB: 0.5, ...POINT('R') });
const LEFT = pose({ lean: -13, bend: 56, turn: -0.45, lookX: -1, lookY: 1, LX: 176, LY: 118, LA: 128, LB: 0.5, Lfront: 1, ...POINT('L') });
const ASK = pose({ lean: -2, brows: 1, RX: 158, RY: 34, RA: 62, RB: 0.8, ...OPEN('R'), LX: 158, LY: 34, LA: 62, LB: 0.8, Lfront: 1, ...OPEN('L') });
const DOWN = pose({ lookY: 1.5, lookX: 0.2, lean: -3, bend: 58 });
const LOOK = (s) => pose({ lookX: 1.4 * s, lookY: -1.3, turn: 0.4 * s, brows: 0.6, lean: -5 - 3 * s });
const WAVE = pose({ glad: 1, lean: -8, RX: 142, RY: -150, RA: 0, RB: 1, ...OPEN('R') });
const JOY = pose({ glad: 1, stretch: 1.03, RX: 136, RY: -168, RA: 14, ...OPEN('R'), LX: 136, LY: -168, LA: 14, Lfront: 1, ...OPEN('L') });
const OOPS = pose({ oh: 1, brows: 1.6, stretch: 0.98, lookY: 0.2, RX: 92, RY: -150, RA: -26, ...OPEN('R'), LX: 92, LY: -150, LA: -26, Lfront: 1, ...OPEN('L') });
const NOD = pose({ lids: 1, lookY: 1.6, bend: 60, stretch: 0.985 });

/** Half of what a foot moves in one step; a whole round of `walk` carries him four times as far. */
export const STRIDE = 80;

/** Walking stands sideways: both shoes point where he goes. */
const SIDE = (s) => pose({ turn: 0.85 * s, lookX: s, lean: 6 * s - 2, bend: 30, footLD: s, footRD: s, footLX: 34, footRX: -34 });
function walk(s, n) {
  const side = SIDE(s);
  return Array.from({ length: n }, (_, k) => {
    const a = (k / n) * Math.PI * 2;
    // half the time a foot stands and moves back evenly, so it does not slide; the other half it swings forward
    const step = (q) => {
      const t = (q / (Math.PI * 2)) % 1;
      const x = t < 0.5 ? 1 - 4 * t : -1 + 2 * smooth((t - 0.5) * 2);
      return { x: x * STRIDE * s, y: t < 0.5 ? 0 : Math.sin((t - 0.5) * Math.PI * 2) * 44 };
    };
    const [l, r] = [step(a), step(a + Math.PI)];
    return { ...side, footLX: side.footLX + l.x, footLY: l.y, footRX: side.footRX + r.x, footRY: r.y, rise: 0, stretch: 1 + 0.012 * Math.cos(2 * a),
      lean: side.lean + 2.5 * Math.sin(a), RX: REST.RX + 34 * Math.cos(a) * s, RY: REST.RY - 10, LX: REST.LX + 20 };
  });
}
/** Through the air: legs drawn up, arms out. */
const JUMP = (s) => pose({ turn: 0.35 * s, lookX: s, lean: 7 * s - 3, stretch: 1.04, footLY: 46, footRY: 30, footLX: 16, footRX: -10, RX: 150, RY: 40, RA: 84, RB: 0.8, ...OPEN('R'), LX: 150, LY: 40, LA: 84, LB: 0.8, Lfront: 1, ...OPEN('L') });

const blinking = (frames) => [...frames, { ...frames[frames.length - 1], lids: 1 }];

/** `sheet`: rest is there for everybody, the others are loaded when he is about to move. `loop`: first picture of the
    part that repeats. `blink`: the last picture is the pose with closed eyes. `after`: starts where that clip ends. */
export const CLIPS = {
  rest: { sheet: 'rest', frames: [REST, pose({ lids: 1 })], blink: true },
  turnR: { sheet: 'move', frames: reach(SIDE(1), 6) },
  turnL: { sheet: 'move', frames: reach(SIDE(-1), 6) },
  walkR: { sheet: 'move', frames: walk(1, 12), loop: 0, after: 'turnR' },
  walkL: { sheet: 'move', frames: walk(-1, 12), loop: 0, after: 'turnL' },
  hopR: { sheet: 'move', frames: reach(JUMP(1), 7) },
  hopL: { sheet: 'move', frames: reach(JUMP(-1), 7) },
  ask: { sheet: 'move', frames: blinking(reach(ASK, 9)), blink: true },
  right: { sheet: 'talk', frames: blinking(reach(RIGHT, 10)), blink: true },
  left: { sheet: 'talk', frames: blinking(reach(LEFT, 10)), blink: true },
  down: { sheet: 'talk', frames: blinking(reach(DOWN, 6)), blink: true },
  lookR: { sheet: 'talk', frames: blinking(reach(LOOK(1), 6)), blink: true },
  lookL: { sheet: 'talk', frames: blinking(reach(LOOK(-1), 6)), blink: true },
  wave: {
    sheet: 'talk',
    loop: 11,
    frames: [...reach(WAVE, 11), ...Array.from({ length: 12 }, (_, k) => {
      const a = (k / 12) * Math.PI * 2;
      return { ...WAVE, RA: WAVE.RA + 17 * Math.sin(a), RX: WAVE.RX + 13 * Math.sin(a), lean: WAVE.lean - 1.5 * Math.sin(a) };
    })],
  },
  joy: { sheet: 'talk', frames: reach(JOY, 10) },
  oops: { sheet: 'talk', frames: blinking(reach(OOPS, 9)), blink: true },
  nod: { sheet: 'talk', frames: reach(NOD, 5) },
};
