import data from './figure.json';
import { clamp01, follow, type Follower } from './ease';

/**
 * Floppy himself: a dealer button with a face. scripts/build-floppy.py made his pictures: the button with an empty
 * plate, its rim turned step by step and the whole button turned towards the viewer, and the faces alone. Here he
 * gets his poses, and is put together from those pictures on every frame.
 */
export type Face = 'awake' | 'joy' | 'oops' | 'curious';
export type Pose = 'rest' | 'ask' | 'right' | 'left' | 'down' | 'lookR' | 'lookL' | 'wave' | 'joy' | 'oops' | 'nod';

/** Leaning (degrees, to the right) and height above the ground (in his own height). */
interface Motion {
  lean?: number;
  up?: number;
}
interface Posture {
  face: Face;
  /** Where he looks; a gesture keeps the side he is on. */
  look?: 'left' | 'right';
  lean: number;
  /** What he does in it, by the seconds since it began. */
  motion?: (t: number) => Motion;
  /** For a pose he keeps: seconds until its motion begins the next time, 0 while it runs, Infinity after the last. */
  again?: (t: number) => number;
}

const jump = (t: number, start: number, length: number): number => {
  const x = (t - start) / length;
  return x > 0 && x < 1 ? 4 * x * (1 - x) : 0;
};
const bump = (t: number, start: number, length: number): number => {
  const x = (t - start) / length;
  return x > 0 && x < 1 ? Math.sin(Math.PI * x) ** 2 : 0;
};
/** Swings that begin and end softly. */
const swing = (t: number, perSecond: number, length: number): number => Math.sin(2 * Math.PI * perSecond * t) * bump(t, 0, length) ** 0.5;
/** He points with his whole body: every few seconds a nudge towards the button. */
const nudge = (t: number): number => bump(t % 2.8, 0.7, 0.5);
const untilNudge = (t: number): number => {
  const at = t % 2.8;
  return at < 0.7 ? 0.7 - at : at < 1.25 ? 0 : 3.5 - at;
};

export const POSTURES: Record<Pose, Posture> = {
  rest: { face: 'awake', look: 'left', lean: 0 },
  ask: { face: 'curious', look: 'left', lean: -7 },
  right: { face: 'awake', look: 'right', lean: 8, motion: (t) => ({ lean: 6 * nudge(t) }), again: untilNudge },
  left: { face: 'awake', look: 'left', lean: -8, motion: (t) => ({ lean: -6 * nudge(t) }), again: untilNudge },
  down: { face: 'awake', look: 'left', lean: -5 },
  lookR: { face: 'awake', look: 'right', lean: 5 },
  lookL: { face: 'awake', look: 'left', lean: -5 },
  wave: { face: 'joy', lean: 0, motion: (t) => ({ lean: 13 * swing(t, 1.25, 2) }) },
  joy: { face: 'joy', lean: 0, motion: (t) => ({ up: 0.36 * jump(t, 0.1, 0.42) + 0.2 * jump(t, 0.58, 0.34), lean: 7 * swing(t, 1.1, 1.1) }) },
  oops: { face: 'oops', lean: -7, motion: (t) => ({ lean: 4 * swing(t - 0.3, 1.5, 1.5) }), again: (t) => (t < 1.9 ? 0 : Infinity) },
  nod: { face: 'joy', lean: 0, motion: (t) => ({ up: 0.1 * jump(t, 0.05, 0.3), lean: -5 * bump(t, 0, 0.6) }) },
};

/** From one side to the other he needs about a third of a second. */
const TURN = 15;
const LEAN = 17;
const FACE = 0.11;

export const FIGURE_SRC = '/assets/croupier/floppy.webp';
export const RADIUS = data.radius / data.tall;
/** One sixth of a turn: after it the rim looks the same again. In his own height. */
export const SIXTH = (RADIUS * Math.PI) / 3;

const [FRAME_W, FRAME_H] = data.frame as [number, number];
const [FACE_W, FACE_H] = data.face as [number, number];
const FACES: Record<Face, number[]> = data.faces;
/** From the ground to his middle, in his own height. */
export const MIDDLE_UP = (data.foot - FRAME_H / 2) / data.tall;

export function createFigure() {
  let pose: Pose = 'rest';
  /** When he took this pose (seconds); undefined until the next step. */
  let begun: number | undefined;
  let since = 0;
  /** -1 looks to the left, 1 to the right, 0 straight ahead. */
  const look: Follower = { at: -1, speed: 0 };
  const lean: Follower = { at: 0, speed: 0 };
  let side = -1;
  let up = 0;
  let faces: { face: Face; before: Face; since: number } = { face: 'awake', before: 'awake', since: 1 };

  const sideOf = (next: Pose): number => ({ left: -1, right: 1, same: side })[POSTURES[next].look ?? 'same'];
  const show = (face: Face) => {
    if (face !== faces.face) faces = { face, before: faces.face, since: 0 };
  };

  return {
    want(next: Pose) {
      if (next === pose) return;
      pose = next;
      begun = undefined;
    },
    /** Straight into a pose, for people who asked for less motion. */
    set(next: Pose) {
      pose = next;
      begun = undefined;
      since = 0;
      side = sideOf(next);
      look.at = side;
      lean.at = POSTURES[next].lean;
      look.speed = lean.speed = up = 0;
      faces = { face: POSTURES[next].face, before: POSTURES[next].face, since: 1 };
    },
    /**
     * `now` and `seconds` since the last picture. `way`: he is on his way to that side (-1, 1) and looks there; 0 when
     * he stands. His face shows the new pose at once, the pose itself begins when he has arrived.
     */
    step(now: number, seconds: number, way: number, eyesClosed: boolean, calm: boolean) {
      const posture = POSTURES[pose];
      if (way || begun === undefined) begun = now;
      since = now - begun;
      side = way || sideOf(pose);
      const motion = way || calm ? {} : posture.motion?.(since) ?? {};
      // With his eyes closed the usual face is the laughing one; the others keep them open.
      show(eyesClosed && posture.face === 'awake' ? 'joy' : posture.face);
      faces.since += seconds;
      if (calm) {
        look.at = side;
        lean.at = posture.lean;
        return;
      }
      follow(look, side, TURN, seconds);
      follow(lean, way ? 0 : posture.lean + (motion.lean ?? 0), LEAN, seconds);
      up = Math.max(motion.up ?? 0, up - 3 * seconds);
    },
    get lean(): number {
      return lean.at;
    },
    get up(): number {
      return up;
    },
    /** Seconds until his pose moves him again, 0 while it does; Infinity when it never does. */
    next(): number {
      return POSTURES[pose].again?.(since) ?? Infinity;
    },
    /** Nothing about him moves any more. */
    still(): boolean {
      return this.next() > 0 && Math.abs(look.at - side) < 0.004 && Math.abs(lean.speed) < 0.02 && Math.abs(lean.at - POSTURES[pose].lean) < 0.05 && !up && faces.since > FACE;
    },
    /** Paints him around the origin, his middle there, `tall` high. `rolled`: sixths of a turn he has rolled forward. */
    paint(c: CanvasRenderingContext2D, image: HTMLImageElement, tall: number, rolled: number) {
      const between = (pictures: readonly number[][], at: number, round: boolean) => {
        const i = Math.floor(at);
        const rest = at - i;
        const one = (k: number, alpha: number) => {
          const [x, y] = pictures[round ? k % pictures.length : Math.min(k, pictures.length - 1)]!;
          c.globalAlpha = alpha;
          c.drawImage(image, x!, y!, FRAME_W, FRAME_H, -FRAME_W / 2, -FRAME_H / 2, FRAME_W, FRAME_H);
        };
        one(i, 1);
        if (rest > 0.02) one(i + 1, rest);
        c.globalAlpha = 1;
      };
      c.save();
      const scale = tall / data.tall;
      c.scale(look.at > 0 ? -scale : scale, scale);
      const turns = data.turn;
      const at = (1 - Math.min(1, Math.abs(look.at))) * (turns.length - 1);
      const part = rolled - Math.floor(rolled);
      if (at < 0.02 && part > 0.001) between(data.roll, (1 - part) * data.roll.length, true);
      else between(turns.map((t) => t.at), at, false);

      // The face lies on the plate and turns with it.
      const plate = turns[Math.floor(at)]!.plate;
      const next = turns[Math.min(turns.length - 1, Math.floor(at) + 1)]!.plate;
      const [a, b, d, e, x, y] = plate.map((v, i) => v + (next[i]! - v) * (at - Math.floor(at))) as [number, number, number, number, number, number];
      c.transform(a, b, d, e, x - FRAME_W / 2, y - FRAME_H / 2);
      const face = (name: Face, alpha: number) => {
        const [fx, fy] = FACES[name];
        c.globalAlpha = alpha;
        c.drawImage(image, fx!, fy!, FACE_W, FACE_H, 0, 0, FACE_W, FACE_H);
      };
      const k = clamp01(faces.since / FACE);
      if (k < 1) face(faces.before, 1 - k);
      face(faces.face, k);
      c.restore();
    },
  };
}
export type Figure = ReturnType<typeof createFigure>;
