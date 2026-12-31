import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { DUR, EASE_GLIDE } from '../../config/motion';
import { endArrival, useArrival, type Flight, type LeftLobby } from '../../room/tableArrival';

/** The way of the table (--dur-room). */
const WAY_MS = 460;
/** From here on the table is all but in place: the room comes out and takes over. */
const LANDING_MS = 260;
/** A room without a table after this many frames has something else to show. */
const SEEK_FRAMES = 20;
/** Whatever happens, nothing of the picture stays longer than this. */
const LONGEST_MS = 1500;
const GLIDE = `cubic-bezier(${EASE_GLIDE.join(', ')})`;
/** The painted table of the room: standing upright on a phone, lying everywhere else. */
const ROOM_TABLE = '.m-room [data-room-table] .m-table, .hud-room .kyoto-table-img';

const nothing = () => undefined;

function fade(elements: Iterable<Element>, duration: number, delay = 0): Animation[] {
  return [...elements].map((el) => el.animate([{}, { opacity: 0 }], { duration, delay, easing: GLIDE, fill: 'forwards' }));
}

/** One way to a table. After `stop` nothing of it goes on. */
class Way {
  private frame = 0;
  private readonly timer: number;

  constructor(
    private readonly layer: HTMLElement,
    { picture, scrolls, flight }: LeftLobby,
    private readonly onLanding: () => void,
    private readonly end: () => void,
  ) {
    layer.replaceChildren(picture);
    // A copy would play its CSS animations from the start: the lobby stands as it was left.
    for (const animation of picture.getAnimations({ subtree: true })) {
      if (Number.isFinite(Number(animation.effect?.getComputedTiming().endTime))) animation.finish();
      else animation.cancel();
    }
    for (const { el, top } of scrolls) el.scrollTop = top;
    window.addEventListener('resize', end);
    this.timer = window.setTimeout(end, LONGEST_MS);
    if (!flight) {
      this.leave(picture);
      return;
    }
    // The menus and what lay on the cloth go first; the floor gives way to the floor of the room below, on the same stone.
    fade(picture.querySelectorAll(':scope > :not(.lc-stage), .lc-stage .lc-table'), DUR.leave * 1000);
    fade(picture.querySelectorAll('.lc-floor, .lc-shade, .lc-melt, .lc-hush'), WAY_MS * 0.7);
    this.seek(flight, '', 0);
  }

  stop(): void {
    cancelAnimationFrame(this.frame);
    window.clearTimeout(this.timer);
    window.removeEventListener('resize', this.end);
    for (const animation of this.layer.getAnimations({ subtree: true })) animation.cancel();
    this.layer.replaceChildren();
  }

  private leave(element: Element, delay = 0): void {
    const [last] = fade([element], DUR.base * 1000, delay);
    void last?.finished.then(this.end, nothing);
  }

  /** Waits until the room's table stands still for a frame. */
  private seek(flight: Flight, before: string, frames: number): void {
    this.frame = requestAnimationFrame(() => {
      const table = document.querySelector(ROOM_TABLE);
      const box = table?.getBoundingClientRect();
      const now = box && box.width > 0 && box.height > 0 ? `${box.x} ${box.y} ${box.width} ${box.height}` : '';
      if (table && box && now && now === before) this.fly(flight, box, table.matches('.m-table'));
      else if (frames < SEEK_FRAMES) this.seek(flight, now, frames + 1);
      else {
        this.onLanding();
        this.leave(this.layer.firstElementChild!);
      }
    });
  }

  private fly({ box, turn, left, mid, right, shadow, stools }: Flight, to: DOMRect, upright: boolean): void {
    // In the table's own measures: it grows as a whole, and its straight run takes what the ends leave of the length.
    const scale = to.width / (upright ? box.height : box.width);
    const length = upright ? to.height / scale : box.width;
    const run = box.width - box.height;
    const stretch = (length - box.height) / run;
    const shift = (length - box.width) / 2;
    const x = to.left + to.width / 2 - box.left - box.width / 2;
    const y = to.top + to.height / 2 - box.top - box.height / 2;
    const move = (el: Element, from: string, goal: string) => el.animate([{ transform: from }, { transform: goal }], { duration: WAY_MS, easing: GLIDE, fill: 'forwards' });

    move(turn, 'translate(0px, 0px) rotate(0deg) scale(1)', `translate(${x}px, ${y}px) rotate(${upright ? 90 : 0}deg) scale(${scale})`);
    move(left, 'translateX(0px)', `translateX(${-shift}px)`);
    move(right, 'translateX(0px)', `translateX(${shift}px)`);
    move(mid, 'scaleX(1)', `scaleX(${stretch})`);
    move(shadow, 'scaleX(1)', `scaleX(${length / box.width})`);
    // A stool stays on the rail: at an end it goes with that end, along the run with the run.
    for (const stool of stools) move(stool.el, 'translateX(0px)', `translateX(${Math.abs(stool.x) >= run / 2 ? Math.sign(stool.x) * shift : stool.x * (stretch - 1)}px)`);
    // The room has its own stools, at its own places.
    fade(stools.map((s) => s.el), WAY_MS * 0.4, WAY_MS * 0.1);

    const nearly = this.layer.animate([{}, {}], { duration: LANDING_MS });
    void nearly.finished.then(() => {
      this.onLanding();
      // The room's table is there before this one has gone.
      this.leave(turn, 60);
    }, nothing);
  }
}

/** The lobby is back: its table and its menus fade in over the floor. */
function fadeInLobby(done: () => void): () => void {
  const parts = [...document.querySelectorAll('.lc-lobby > :not(.lc-stage), .lc-stage :is(.lc-shade, .lc-plane, .lc-melt, .lc-hush)')];
  const fades = parts.map((el) => el.animate([{ opacity: 0 }, {}], { duration: DUR.slow * 1000, easing: GLIDE, fill: 'backwards' }));
  void Promise.all(fades.map((a) => a.finished)).then(done, nothing);
  return () => fades.forEach((a) => a.cancel());
}

/** Lies above the room while the page changes between lobby and table (App renders it first). */
export default function TableArrival({ roomCode }: { roomCode: string | null }) {
  const arrival = useArrival();
  const id = arrival?.id;
  const onTheWay = !!arrival && arrival.to === roomCode;
  const back = onTheWay && !arrival.left;
  // Back button or another table in the middle of it: it ends with the place it was going to.
  useEffect(() => {
    if (id === undefined || !onTheWay) return;
    return () => endArrival(id);
  }, [id, onTheWay]);
  useLayoutEffect(() => {
    if (id === undefined || !back) return;
    return fadeInLobby(() => endArrival(id));
  }, [id, back]);
  return arrival?.left ? <ArrivalLayer key={arrival.id} id={arrival.id} left={arrival.left} /> : null;
}

function ArrivalLayer({ id, left }: { id: number; left: LeftLobby }) {
  const layer = useRef<HTMLDivElement>(null);
  const [landing, setLanding] = useState(false);

  useLayoutEffect(() => {
    const way = new Way(layer.current!, left, () => setLanding(true), () => endArrival(id));
    return () => way.stop();
  }, [id, left]);

  const phase = left.flight ? (landing ? ' is-landing' : ' is-flying') : '';
  return <div ref={layer} className={`table-arrival${phase}`} inert aria-hidden />;
}
