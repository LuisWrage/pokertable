import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { soundEngine } from '../../audio/soundEngine';
import { feel } from '../../utils/feel';
import { BACK_MS, BACK_SCALE, GLIDE, controlsOf, endSwipe, holdStill, roomOnScreen, tablesOf, useSwipe, type Swipe } from '../../room/tableSwipe';

const SWIPE_MS = 620;
/** A thumb's swipe: it takes hold of the table first and lets it run out softly. */
const SWIPE_EASE = 'cubic-bezier(0.5, 0, 0.15, 1)';
/** The next table comes closer while it still runs out, so both movements read as one. */
const CLOSER_AT_MS = 380;
const CLOSER_MS = 460;
const CONTROLS_AT_MS = 480;
const FADE_MS = 280;
/** The pictures of the next table are waited for this long at most. */
const PICTURES_MS = 300;

const wait = (ms: number) => new Promise<void>((done) => window.setTimeout(done, ms));
const nextFrame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));

/** One change of tables. After `stop` nothing of it goes on. */
class TableChange {
  private readonly begun = performance.now();
  private readonly moving: Animation[] = [];
  private stopped = false;

  constructor(private readonly swipe: Swipe, private readonly left: HTMLElement) {
    left.replaceChildren(swipe.leaving);
    holdStill(swipe.leaving);
    this.move(controlsOf(swipe.leaving), [{}, { opacity: 0 }], { duration: 160, fill: 'both' });
    if (!swipe.still) this.move(tablesOf(swipe.leaving), [{}, { scale: BACK_SCALE }], { duration: BACK_MS, easing: GLIDE, fill: 'both' });
  }

  /** The new room stands in the page: its table waits below the window until it is painted, then both are swiped up. */
  async arrive(onLanded: () => void): Promise<void> {
    const room = roomOnScreen(this.left);
    const tables = room ? tablesOf(room) : [];
    const controls = room ? controlsOf(room) : [];
    const old = tablesOf(this.swipe.leaving);
    const height = window.innerHeight;
    const below = { translate: `0 ${height}px` };
    const waiting = this.move(controls, [{ opacity: 0 }, { opacity: 0 }], { duration: 1, fill: 'both' });
    waiting.push(...this.move(tables, this.swipe.still ? [{ opacity: 0 }, { opacity: 0 }] : [{ ...below, scale: BACK_SCALE }, { ...below, scale: BACK_SCALE }], { duration: 1, fill: 'both' }));

    const pictures = tables.flatMap((t) => [...t.querySelectorAll('img')]).map((img) => img.decode().catch(() => undefined));
    await Promise.all([Promise.race([Promise.all(pictures), wait(PICTURES_MS)]), wait(BACK_MS - (performance.now() - this.begun))]);
    await nextFrame();
    await nextFrame();
    if (this.stopped) return;

    let landed = FADE_MS;
    let end = FADE_MS;
    if (this.swipe.still) {
      this.move(old, [{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, fill: 'both' });
      this.move([...tables, ...controls], [{ opacity: 0 }, {}], { duration: FADE_MS, fill: 'both' });
    } else {
      const thumb = { duration: SWIPE_MS, easing: SWIPE_EASE, fill: 'both' } as const;
      this.move(old, [{ translate: '0 0' }, { translate: `0 ${-height}px` }], thumb);
      this.move(tables, [below, { translate: '0 0' }], thumb);
      this.move(tables, [{ scale: BACK_SCALE }, { scale: 1 }], { delay: CLOSER_AT_MS, duration: CLOSER_MS, easing: GLIDE, fill: 'both' });
      this.move(controls, [{ opacity: 0 }, {}], { delay: CONTROLS_AT_MS, duration: FADE_MS, fill: 'both' });
      soundEngine.play('tomatoThrow', { gain: 0.4, rate: 0.8 });
      landed = CONTROLS_AT_MS + FADE_MS / 2;
      end = CLOSER_AT_MS + CLOSER_MS;
    }
    // The controls fade in to their own opacity, so what kept them hidden has to go.
    waiting.forEach((a) => a.cancel());
    await wait(landed);
    if (this.stopped) return;
    onLanded();
    if (tables.length && !this.swipe.still) {
      soundEngine.play('chipBet', { gain: 0.45 });
      feel('place');
    }
    await wait(end - landed);
    await nextFrame();
    endSwipe(this.swipe.id);
  }

  stop(): void {
    this.stopped = true;
    this.moving.forEach((a) => a.cancel());
    this.left.replaceChildren();
  }

  private move(elements: Element[], frames: Keyframe[], options: KeyframeAnimationOptions): Animation[] {
    const started = elements.map((el) => el.animate(frames, options));
    this.moving.push(...started);
    return started;
  }
}

/** Stands around the room while it changes (App renders it first): the room that was left below, the waiting word above. */
export default function TableSwipe({ roomCode }: { roomCode: string | null }) {
  const swipe = useSwipe();
  const id = swipe?.id;
  // Back button or lobby in the middle of it: it ends with the room it was going to.
  const onTheWay = !!swipe && swipe.to === roomCode;
  useEffect(() => {
    if (id === undefined || !onTheWay) return;
    return () => endSwipe(id);
  }, [id, onTheWay]);
  return swipe && <SwipeLayer key={swipe.id} swipe={swipe} />;
}

function SwipeLayer({ swipe }: { swipe: Swipe }) {
  const left = useRef<HTMLDivElement>(null);
  const change = useRef<TableChange | null>(null);
  const first = useRef(swipe);
  const [landed, setLanded] = useState(false);

  useLayoutEffect(() => {
    const run = new TableChange(first.current, left.current!);
    change.current = run;
    return () => run.stop();
  }, []);

  const { arrived } = swipe;
  useLayoutEffect(() => {
    if (arrived) void change.current!.arrive(() => setLanded(true));
  }, [arrived]);

  return (
    <>
      <div className="table-swipe-left" ref={left} inert aria-hidden />
      <div className={`table-swipe${landed ? ' is-landing' : ''}`} data-qa="table-swipe">
        {!arrived && <p className="table-swipe-status" role="status">Nächster Tisch …</p>}
      </div>
    </>
  );
}
