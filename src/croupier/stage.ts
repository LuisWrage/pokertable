import { clamp01, glide, mix, rollOut, smooth } from './ease';
import { FIGURE_SRC, MIDDLE_UP, RADIUS, SIXTH, createFigure } from './figure';
import type { Box, Stand } from './places';

/**
 * The croupier's little theatre above the page: his figure on one canvas, the lowered light on two that fade
 * into each other. It runs beside React, at the pace of the screen, and sleeps while he only stands there.
 */
interface Parts {
  figure: HTMLCanvasElement;
  shades: readonly [HTMLCanvasElement, HTMLCanvasElement];
  /** Cards that lie in front of him while he looks over them. */
  cover: () => Element[];
  calm: boolean;
}

type Way = 'appear' | 'rise' | 'hop' | 'roll' | 'stay';
interface Move {
  way: Way;
  from: { x: number; y: number; tall: number; behind: boolean };
  start: number;
  /** Seconds before he sets off, and seconds on the way. */
  lead: number;
  length: number;
  /** Rolling: whole sixths of a turn, so his rim stops as it started. */
  sixths: number;
}

/** The canvas around the point he stands on, in heights of the figure, and room above for a jump (px). */
const SIDE = 0.86;
const ABOVE = 1.12;
const BELOW = 0.12;
const JUMP_ROOM = 100;
/** So long his eyes stay closed (ms). */
const BLINK = 150;
/** So high he jumps to get over the own cards (px). */
const OVER_CARDS = 88;

let pictures: HTMLImageElement | undefined;
/** Loads his pictures once per visit; resolves when they can be drawn without a hitch. */
export async function loadFigure(): Promise<HTMLImageElement> {
  if (pictures) return pictures;
  const image = new Image();
  image.src = FIGURE_SRC;
  await image.decode();
  return (pictures = image);
}

/** Turned rectangle of a card as it lies on the screen. */
function outlineOf(card: Element) {
  const box = card.getBoundingClientRect();
  let turn = 0;
  let scale = 1;
  for (let node: Element | null = card; node && node !== document.body; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.transform !== 'none') {
      const m = new DOMMatrixReadOnly(style.transform);
      turn += Math.atan2(m.b, m.a);
      scale *= Math.hypot(m.a, m.b);
    }
  }
  const el = card as HTMLElement;
  return { x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2, w: el.offsetWidth * scale, h: el.offsetHeight * scale, turn, round: 4 * scale };
}

export function createStage({ figure: canvas, shades, cover, calm }: Parts) {
  const c = canvas.getContext('2d')!;
  const figure = createFigure();
  const ratio = Math.min(3, window.devicePixelRatio || 1);
  let stand: Stand | null = null;
  let move: Move | null = null;
  let at = { x: 0, y: 0, tall: 0, up: 0, tilt: 0, squash: 1, rolled: 0, ground: 1, behind: false };
  let size = 0;
  let frame = 0;
  let before = 0;
  let blinkAt = 0;
  let nap: ReturnType<typeof setTimeout> | undefined;
  let front = 0;
  let lit = '';
  let lifted: { element: Element; box: Box; show: Animation }[] = [];
  let gone = false;

  const wake = () => {
    if (gone || frame) return;
    clearTimeout(nap);
    before = performance.now();
    frame = requestAnimationFrame(tick);
  };

  function fit(tall: number) {
    if (tall <= size) return;
    size = tall;
    canvas.width = Math.ceil(2 * SIDE * size * ratio);
    canvas.height = Math.ceil(((ABOVE + BELOW) * size + JUMP_ROOM) * ratio);
    canvas.style.width = `${canvas.width / ratio}px`;
    canvas.style.height = `${canvas.height / ratio}px`;
  }

  function draw() {
    if (!pictures) return;
    const originX = canvas.width / ratio / 2;
    const originY = canvas.height / ratio - BELOW * size;
    const left = at.x - originX;
    const top = at.y - originY;
    canvas.style.transform = `translate3d(${left.toFixed(2)}px, ${top.toFixed(2)}px, 0)`;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, canvas.width, canvas.height);
    const lean = ((at.tilt + figure.lean) * Math.PI) / 180;
    const up = at.up + figure.up * at.tall;
    // Leaning, he rolls a little to that side: his edge never slides over the ground.
    const x = originX + lean * RADIUS * at.tall;

    if (!at.behind) {
      const near = clamp01(1 - up / 70) * at.ground;
      const pool = (wide: number, high: number, dark: number) => {
        c.setTransform(ratio * at.tall * wide, 0, 0, ratio * at.tall * high, ratio * x, ratio * (originY - at.tall * 0.006));
        const soft = c.createRadialGradient(0, 0, 0, 0, 0, 1);
        soft.addColorStop(0, `rgba(0, 0, 0, ${dark * near})`);
        soft.addColorStop(0.5, `rgba(0, 0, 0, ${dark * 0.5 * near})`);
        soft.addColorStop(1, 'rgba(0, 0, 0, 0)');
        c.fillStyle = soft;
        c.fillRect(-1, -1, 2, 2);
      };
      pool(0.5, 0.075, 0.5);
      pool(0.24, 0.035, 0.6);
    }

    c.setTransform(ratio, 0, 0, ratio, ratio * x, ratio * (originY - up));
    c.scale(1 / Math.sqrt(at.squash), at.squash);
    c.translate(0, -MIDDLE_UP * at.tall);
    c.rotate(lean);
    c.imageSmoothingQuality = 'high';
    figure.paint(c, pictures, at.tall, at.rolled);

    if (at.behind) {
      const cards = cover().map(outlineOf);
      if (!cards.length) return;
      const lay = () => {
        for (const card of cards) {
          c.setTransform(ratio, 0, 0, ratio, ratio * (card.x - left), ratio * (card.y - top));
          c.rotate(card.turn);
          c.beginPath();
          c.roundRect(-card.w / 2, -card.h / 2, card.w, card.h, card.round);
          c.fill();
        }
      };
      // The cards throw their shadow on him, then they lie in front of him.
      c.fillStyle = 'black';
      c.globalCompositeOperation = 'source-atop';
      c.shadowColor = 'rgba(4, 8, 14, 0.6)';
      c.shadowBlur = 12 * ratio;
      lay();
      c.shadowColor = 'transparent';
      c.globalCompositeOperation = 'destination-out';
      lay();
      const below = Math.min(...cards.map((card) => card.y)) - top;
      c.setTransform(ratio, 0, 0, ratio, 0, 0);
      c.fillRect(0, below, canvas.width, canvas.height);
      c.globalCompositeOperation = 'source-over';
    }
  }

  function tick(now: number) {
    frame = 0;
    if (gone || !stand) return;
    const seconds = Math.min(0.05, Math.max(0, now - before) / 1000);
    before = now;
    const since = move ? (now - move.start) / 1000 : Infinity;
    const on = move ? clamp01((since - move.lead) / (move.length || 0.001)) : 1;
    const landed = move ? since - move.lead - move.length : Infinity;
    let heading = 0;

    if (move) {
      const { from, way } = move;
      const k = way === 'rise' ? glide(on) : way === 'hop' ? smooth(on) : on < 1 ? rollOut(on, clamp01(80 / Math.abs(stand.x - from.x))) : 1;
      const side = Math.sign(stand.x - from.x) || 1;
      at.x = mix(from.x, stand.x, k);
      at.y = mix(from.y, stand.y, k);
      at.tall = mix(from.tall, stand.tall, smooth(on));
      at.rolled = way === 'roll' ? move.sixths * k : 0;
      at.up = way === 'hop' ? Math.sin(Math.PI * on) * (from.behind || stand.behind ? OVER_CARDS : 26 + stand.tall * 0.2) : 0;
      at.tilt = way === 'hop' ? side * 8 * Math.sin(Math.PI * on) : 0;
      const crouch = way === 'hop' && since < move.lead ? 0.06 * Math.sin((Math.PI * since) / move.lead) : 0;
      const spring = way === 'hop' && landed > 0 ? 0.05 * Math.exp(-landed * 11) * Math.cos(landed * 30) : 0;
      at.squash = 1 - crouch - spring;
      // Above the cards he throws no shadow: the ground there lies behind them.
      at.ground = way !== 'hop' ? 1 : from.behind ? smooth(on * 2 - 1) : stand.behind ? 1 - smooth(on * 2) : 1;
      // From behind the cards he is covered until he has jumped clear of them, and the other way round.
      at.behind = stand.behind ? way !== 'hop' || on > 0.66 : from.behind && at.y - at.up > from.y - from.tall * 0.3 && on < 0.5;

      // He runs out softly; the pose begins before the last few pixels.
      if ((way === 'roll' && on < 0.75) || (way === 'hop' && on < 0.7 && Math.abs(stand.x - from.x) > 8)) heading = side;
      figure.want(stand.gesture && landed + move.length * 0.25 < stand.gesture.seconds ? stand.gesture.pose : stand.pose);
      if (landed > Math.max(0.6, stand.gesture?.seconds ?? 0)) {
        move = null;
        at.squash = 1;
      }
    }

    if (now > blinkAt + BLINK) blinkAt = now + 2200 + Math.random() * 2600;
    const eyesClosed = now >= blinkAt && !heading;
    figure.step(now / 1000, seconds, heading, eyesClosed, calm);
    draw();
    if (move || eyesClosed || !figure.still()) frame = requestAnimationFrame(tick);
    else nap = setTimeout(wake, Math.max(0, Math.min(blinkAt - now, figure.next() * 1000)));
  }

  function wayTo(next: Stand): Move {
    const start = performance.now();
    const from = { x: at.x, y: at.y, tall: at.tall, behind: at.behind };
    const far = Math.abs(next.x - at.x);
    if (!stand) {
      if (!next.behind) return { way: 'appear', from: { x: next.x, y: next.y, tall: next.tall, behind: false }, start, lead: 0, length: 0, sixths: 0 };
      return { way: 'rise', from: { x: next.x, y: next.y + next.tall * 0.95, tall: next.tall, behind: true }, start, lead: 0.05, length: 0.85, sixths: 0 };
    }
    if (far < 4 && Math.abs(next.y - at.y) < 4 && Math.abs(next.tall - at.tall) < 2) return { way: 'stay', from, start, lead: 0, length: 0, sixths: 0 };
    const sixths = Math.round(far / (SIXTH * next.tall));
    if (sixths && !next.behind && !at.behind && Math.abs(next.y - at.y) < 10 && Math.abs(next.tall - at.tall) < 6) {
      return { way: 'roll', from, start, lead: 0.24, length: 0.7 + far / 560, sixths };
    }
    return { way: 'hop', from, start, lead: 0.12, length: 0.5, sixths: 0 };
  }

  return {
    /** Sends him there. Returns the seconds until he has nearly arrived, for the note that goes with him. */
    go(next: Stand): number {
      if (stand && next.x === stand.x && next.y === stand.y && next.pose === stand.pose && next.gesture?.pose === stand.gesture?.pose && next.tall === stand.tall && next.behind === stand.behind) return 0;
      fit(next.tall * 1.02);
      canvas.style.opacity = '1';
      if (calm) {
        stand = next;
        at = { x: next.x, y: next.y, tall: next.tall, up: 0, tilt: 0, squash: 1, rolled: 0, ground: 1, behind: next.behind };
        figure.set(next.gesture?.pose ?? next.pose);
        canvas.animate([{ opacity: 0 }, { opacity: 1 }], 200);
        wake();
        return 0;
      }
      move = wayTo(next);
      stand = next;
      if (move.way === 'appear') canvas.animate([{ opacity: 0, translate: '0 8px' }, { opacity: 1, translate: '0 0' }], { duration: 260, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      if (move.way !== 'roll' && move.way !== 'hop') at = { ...at, ...move.from };
      wake();
      return move.way === 'stay' || move.way === 'appear' ? 0.05 : move.lead + move.length * (move.way === 'roll' ? 0.45 : 0.7);
    },
    /** Steps out while something else needs his place. */
    leave() {
      if (!stand) return;
      stand = null;
      move = null;
      const seen = getComputedStyle(canvas).opacity;
      canvas.style.opacity = '0';
      canvas.animate([{ opacity: seen }, { opacity: 0 }], 160);
      figure.set('rest');
    },
    /**
     * Lowers the light of the room to `level` and leaves it on the things he talks about: buttons with their exact
     * edge, and they rise a little, everything else in a soft pool.
     */
    light(level: number, soft: Box[], buttons: Element[]) {
      for (const it of lifted.filter((l) => !buttons.includes(l.element))) {
        it.show.reverse();
        void it.show.finished.then(() => it.show.cancel(), () => {});
      }
      lifted = buttons.map((element) => {
        const old = lifted.find((l) => l.element === element);
        if (old) return old;
        const { left, top, right, bottom } = element.getBoundingClientRect();
        const show = element.animate([{ translate: '0 0', scale: '1' }, calm ? { translate: '0 0', scale: '1' } : { translate: '0 -3px', scale: '1.02' }], { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' });
        return { element, box: { left, top, right, bottom }, show };
      });
      const key = JSON.stringify([window.innerWidth, window.innerHeight, soft.map((b) => [Math.round(b.left), Math.round(b.top), Math.round(b.right)]), lifted.map((l) => l.box)]);
      if (level > 0 && key !== lit) {
        lit = key;
        front = 1 - front;
        paintShade(shades[front], soft, lifted.map(({ element, box }) => ({ box, round: parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0 })));
      }
      shades[front].style.opacity = String(level);
      shades[1 - front].style.opacity = '0';
    },
    destroy() {
      gone = true;
      cancelAnimationFrame(frame);
      clearTimeout(nap);
      for (const it of lifted) it.show.cancel();
    },
  };
}
export type Stage = ReturnType<typeof createStage>;

function paintShade(canvas: HTMLCanvasElement, soft: Box[], sharp: { box: Box; round: number }[]) {
  const { innerWidth: width, innerHeight: height } = window;
  const ratio = width < 1100 ? Math.min(2, window.devicePixelRatio || 1) : 1;
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const c = canvas.getContext('2d')!;
  c.scale(ratio, ratio);
  c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--ground-recess');
  c.fillRect(0, 0, width, height);
  c.globalCompositeOperation = 'destination-out';
  c.fillStyle = 'black';
  for (const { box, round } of sharp) {
    c.beginPath();
    c.roundRect(box.left - 1, box.top - 4, box.right - box.left + 2, box.bottom - box.top + 2, round + 1);
    c.fill();
  }
  // Soft pools: only the shadow of a shape far outside falls into the picture.
  const outside = width * 2;
  c.shadowColor = 'black';
  c.shadowBlur = 16 * ratio;
  c.shadowOffsetX = outside * ratio;
  for (const b of soft) {
    c.beginPath();
    c.roundRect(b.left - 6 - outside, b.top - 6, b.right - b.left + 12, b.bottom - b.top + 12, 10);
    c.fill();
  }
}

