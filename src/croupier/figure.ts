import data from './figure.json';

/** Floppy's drawn movements (scripts/build-floppy.mjs) and the player that takes him from one pose into the next. */
export type SheetName = 'rest' | 'move' | 'talk';
export type ClipName = keyof typeof data.clips;
/** Place in the sheet (x, y, width, height) and the point he stands on, inside the picture. */
export type Picture = readonly [x: number, y: number, w: number, h: number, footX: number, footY: number];

interface Clip {
  sheet: SheetName;
  frames: readonly Picture[];
  /** First picture of the part that repeats. */
  loop?: number;
  /** The last picture is the pose with closed eyes. */
  blink?: boolean;
  /** Starts where that clip ends: he turns before he walks. */
  after?: ClipName;
}

export const CLIPS = data.clips as unknown as Record<ClipName, Clip>;
/** Height of the figure in the sheets, and how far one round of walking carries him there. */
export const TALL_IN_SHEET = data.tall;
export const ROUND = data.round / data.tall;
export const SHEET_SRC: Record<SheetName, string> = {
  rest: '/assets/croupier/floppy-rest.webp',
  move: '/assets/croupier/floppy-move.webp',
  talk: '/assets/croupier/floppy-talk.webp',
};

/** Pictures per second: into a pose, back out of it, and in a part that repeats. */
const INTO = 30;
const BACK = 46;
const AGAIN = 18;

const lastOf = (clip: Clip): number => clip.frames.length - (clip.blink ? 2 : 1);

/**
 * Every clip starts in the resting pose. So he always gets from one pose to the next without a jump: back to rest the
 * way he came, then into the new clip. Walking goes by the way he has covered, not by time, so his feet never slide.
 */
export function createFigure() {
  let name: ClipName = 'rest';
  let goal: ClipName = 'rest';
  let at = 0;

  const start = (next: ClipName) => {
    name = next;
    at = 0;
  };

  return {
    want(next: ClipName) {
      goal = next;
    },
    /** Straight into a pose, for people who asked for less motion. */
    set(next: ClipName) {
      goal = name = next;
      at = lastOf(CLIPS[next]);
    },
    step(seconds: number, rounds = 0) {
      const clip = CLIPS[name];
      const last = lastOf(clip);
      const isStride = clip.after !== undefined;
      if (name === goal || CLIPS[goal].after === name) {
        if (isStride) at = (at + rounds * clip.frames.length) % clip.frames.length;
        else if (clip.loop !== undefined && at >= clip.loop) at = clip.loop + ((at - clip.loop + seconds * AGAIN) % (clip.frames.length - clip.loop));
        else at = Math.min(at + seconds * INTO, clip.loop ?? last);
        if (name !== goal && at >= last) start(goal);
        return;
      }
      if (clip.after) {
        name = clip.after;
        at = lastOf(CLIPS[name]);
        return;
      }
      at = Math.min(at, clip.loop ?? last) - seconds * BACK;
      if (at <= 0) start(CLIPS[goal].after ?? goal);
    },
    /** The pose he is asked for is reached and stands still. */
    get still(): boolean {
      return name === goal && CLIPS[name].loop === undefined && at >= lastOf(CLIPS[name]);
    },
    get clip(): ClipName {
      return name;
    },
    picture(eyesClosed: boolean): { sheet: SheetName; picture: Picture } {
      const clip = CLIPS[name];
      const index = eyesClosed && clip.blink && at >= lastOf(clip) ? clip.frames.length - 1 : Math.floor(at);
      return { sheet: clip.sheet, picture: clip.frames[index] ?? clip.frames[0]! };
    },
  };
}
export type Figure = ReturnType<typeof createFigure>;
