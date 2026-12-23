import { useEffect, useLayoutEffect, useRef } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import { PASSING_TABLE_PORTRAIT_SRC, PASSING_TABLE_SRC } from '../../config/assets';
import {
  BRAKE_EASE, BRAKE_MS, LANDED_MS, RIDE_PANEL, SET_OFF_EASE, SET_OFF_MS, STEP_MS,
  endRide, holdStill, stepsBeforeBrake, useRide, type Ride, type TableFacts,
} from '../../room/tableRide';
import { fmtChips } from '../../utils/format';

const FADE_MS = 300;
/** Stools roll a little behind their table, the right ones more, and slide into their places while it brakes. */
const STOOL_LAG_VW = [2, 7] as const;

const at = (windows: number) => ({ transform: `translateX(${windows * 100}vw)` });
const now = () => Number(document.timeline.currentTime ?? performance.now());

/** Everything of one ride runs on the same clock, so floor, tables and room move as one picture. */
function play(el: Element, frames: Keyframe[], start: number, options: KeyframeAnimationOptions): Animation {
  const t = now();
  const animation = el.animate(frames, { ...options, delay: start - t });
  animation.startTime = t;
  return animation;
}

const panelsOf = (room: Element) => [...room.querySelectorAll(`:scope > ${RIDE_PANEL}`)];
const controlsOf = (room: Element) => [...room.querySelectorAll(`:scope > :not(${RIDE_PANEL})`)];

/** A strange table on the same floor, in the measures of the room that was left (which already stands in the page). */
function passingTable(leaving: HTMLElement, mirrored: boolean): HTMLElement {
  const room = leaving.cloneNode(false) as HTMLElement;
  const picture = new Image();
  picture.className = 'table-ride-passing';
  if (mirrored) picture.style.scale = '-1 1';
  for (const original of panelsOf(leaving)) {
    const panel = original.cloneNode(false) as HTMLElement;
    room.append(panel);
    const stage = original.querySelector(':scope > .kyoto-stage');
    if (stage) {
      const bare = stage.cloneNode(false) as HTMLElement;
      bare.append(picture);
      panel.append(bare);
      picture.src = PASSING_TABLE_SRC;
    } else if (panel.matches('.m-table-zone')) {
      const { top, height } = original.getBoundingClientRect();
      Object.assign(panel.style, { position: 'absolute', left: '0', right: '0', top: `${top}px`, height: `${height}px` });
      panel.append(picture);
      picture.src = PASSING_TABLE_PORTRAIT_SRC;
    }
  }
  return room;
}

class Camera {
  private readonly start = now();
  private readonly timers: number[] = [];
  private readonly moving: Animation[] = [];
  private braking = false;
  private readonly passing: [HTMLElement, HTMLElement] | null;

  constructor(private readonly ride: Ride, private readonly lane: HTMLElement, private readonly shade: HTMLElement) {
    const { leaving, still } = ride;
    lane.replaceChildren(leaving);
    holdStill(leaving);
    for (const el of controlsOf(leaving)) this.move(el, [{}, { opacity: 0 }], this.start, { duration: 160, fill: 'both' });
    if (still) {
      this.passing = null;
      return;
    }
    // While one passes the window the other one waits on the right: two pictures are enough for any distance.
    const first = passingTable(leaving, false);
    const second = passingTable(leaving, true);
    this.passing = [first, second];
    lane.append(first, second);
    for (const p of panelsOf(leaving)) this.move(p, [at(0), at(-1)], this.start, { duration: SET_OFF_MS, easing: SET_OFF_EASE, fill: 'both' });
    for (const p of panelsOf(first)) this.move(p, [at(1), at(0)], this.start, { duration: SET_OFF_MS, easing: SET_OFF_EASE, fill: 'both' });
    const cruise = this.start + SET_OFF_MS;
    const endless = { duration: 2 * STEP_MS, iterations: Infinity };
    for (const p of panelsOf(first)) this.move(p, [{ ...at(0), offset: 0 }, { ...at(-1), offset: 0.5 }, { ...at(1), offset: 0.5 }, { ...at(0), offset: 1 }], cruise, endless);
    for (const p of panelsOf(second)) this.move(p, [at(1), at(-1)], cruise, { ...endless, fill: 'backwards' });
    this.move(shade, [{ opacity: 0 }, { opacity: 1 }], this.start, { duration: SET_OFF_MS, fill: 'both' });
    this.later(this.start, () => soundEngine.play('tomatoThrow', { gain: 0.45, rate: 0.72 }));
    this.tick(0);
  }

  /** The new room stands in the page: lets the running step end, then brakes in front of it. */
  arrive(status: HTMLElement, onLanded: () => void): void {
    const room = [...document.querySelectorAll(RIDE_PANEL)].find((p) => !this.lane.contains(p))?.parentElement;
    const { still, id } = this.ride;
    const t = now();
    if (!room || !this.passing) {
      this.move(this.lane, [{ opacity: 1 }, { opacity: 0 }], t, { duration: FADE_MS, fill: 'both' });
      this.move(status, [{}, { opacity: 0 }], t + (still ? 700 : 0), { duration: FADE_MS, fill: 'both' });
      if (room) for (const el of controlsOf(room)) this.move(el, [{ opacity: 0 }, {}], t, { duration: FADE_MS, fill: 'backwards' });
      this.later(t + FADE_MS, onLanded);
      this.later(t + 700 + FADE_MS, () => endRide(id));
      return;
    }
    this.braking = true;
    const steps = stepsBeforeBrake(t - this.start);
    const brake = this.start + SET_OFF_MS + steps * STEP_MS;
    const landed = brake + LANDED_MS;
    const braking = { duration: BRAKE_MS, easing: BRAKE_EASE };
    const [gone, unused] = steps % 2 ? [this.passing[1], this.passing[0]] : this.passing;
    for (const p of panelsOf(gone)) this.move(p, [at(0), at(-1)], brake, { ...braking, fill: 'forwards' });
    for (const p of panelsOf(unused)) this.move(p, [at(1), at(1)], brake, { duration: 1, fill: 'forwards' });
    for (const p of panelsOf(room)) this.move(p, [at(1), at(0)], brake, { ...braking, fill: 'backwards' });
    for (const stool of room.querySelectorAll('.kyoto-z-stool')) {
      const x = stool.getBoundingClientRect().left / window.innerWidth;
      const lag = STOOL_LAG_VW[0] + (STOOL_LAG_VW[1] - STOOL_LAG_VW[0]) * Math.min(1, Math.max(0, x));
      this.move(stool, [{ translate: `${lag}vw 0` }, { translate: '0 0' }], brake, { ...braking, fill: 'backwards' });
    }
    for (const el of controlsOf(room)) this.move(el, [{ opacity: 0 }, {}], landed - 220, { duration: FADE_MS, fill: 'backwards' });
    this.move(this.shade, [{ opacity: 1 }, { opacity: 0 }], brake, { duration: LANDED_MS, easing: 'ease-in-out', fill: 'forwards' });
    this.move(status, [{}, { opacity: 0 }], landed - 400, { duration: 180, fill: 'forwards' });
    this.later(brake + LANDED_MS * 0.5, () => soundEngine.play('chipBet', { gain: 0.6 }));
    this.later(landed, onLanded);
    this.later(brake + BRAKE_MS, () => endRide(id));
  }

  stop(): void {
    this.timers.forEach((id) => window.clearTimeout(id));
    this.moving.forEach((a) => a.cancel());
    this.lane.replaceChildren();
  }

  /** One soft chip tick per passing table, each a little higher, until the new one is there. */
  private tick(n: number) {
    this.later(this.start + SET_OFF_MS * 0.75 + n * STEP_MS, () => {
      if (this.braking) return;
      soundEngine.play('chipTick', { rate: 1 + 0.07 * Math.min(n, 6) });
      this.tick(n + 1);
    });
  }

  private move(el: Element, frames: Keyframe[], start: number, options: KeyframeAnimationOptions) {
    this.moving.push(play(el, frames, start, options));
  }
  private later(time: number, run: () => void) {
    this.timers.push(window.setTimeout(run, Math.max(0, time - now())));
  }
}

function statusLine(ride: Ride) {
  const facts: TableFacts | null = ride.arrival?.facts ?? null;
  if (!facts) return <span key="way">Nächster Tisch …</span>;
  return (
    <span key="table">
      Blinds <span className="tabular-nums">{fmtChips(facts.smallBlind)}</span> / <span className="tabular-nums">{fmtChips(facts.bigBlind)}</span>
      {facts.seated > 0 && <> · <span className="tabular-nums">{facts.seated}</span> am Tisch</>}
    </span>
  );
}

/** Stands around the room (App renders it first: strange tables below, light and status line above) while the camera rides to the next table (room/tableRide.ts). */
export default function TableRide({ roomCode }: { roomCode: string | null }) {
  const ride = useRide();
  const id = ride?.id;
  // Back button or lobby in the middle of the ride: it ends with the room it was going to.
  const onTheWay = !!ride && ride.to === roomCode;
  useEffect(() => {
    if (id === undefined || !onTheWay) return;
    return () => endRide(id);
  }, [id, onTheWay]);
  return ride && <RideLayer key={ride.id} ride={ride} />;
}

function RideLayer({ ride }: { ride: Ride }) {
  const root = useRef<HTMLDivElement>(null);
  const lane = useRef<HTMLDivElement>(null);
  const shade = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLParagraphElement>(null);
  const camera = useRef<Camera | null>(null);
  const first = useRef(ride);

  useLayoutEffect(() => {
    const cam = new Camera(first.current, lane.current!, shade.current!);
    camera.current = cam;
    return () => cam.stop();
  }, []);

  const arrived = !!ride.arrival;
  useLayoutEffect(() => {
    if (arrived) camera.current!.arrive(status.current!, () => root.current?.classList.add('is-landing'));
  }, [arrived]);

  return (
    <>
      <div className="table-ride-lane" ref={lane} inert aria-hidden />
      <div className="table-ride" data-qa="table-ride" ref={root}>
        <div className="table-ride-shade" ref={shade} />
        <p className="table-ride-status" role="status" ref={status}>{statusLine(ride)}</p>
      </div>
    </>
  );
}
