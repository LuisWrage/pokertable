import { useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react';
import { textHash } from '../../../shared/utils/seededRandom';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { soundEngine } from '../../audio/soundEngine';
import { feel } from '../../utils/feel';
import type { TomatoEvent } from '../../hooks/useRoomConnection';
import type { Pt } from './layout';
import { useDealLedger } from '../../utils/dealLedger';
import { THROW_ART } from '../../../shared/cosmetics/loadout';

/**
 * 2.5D tomato throw, played identically by every client at the table:
 *   1. 420ms flight on a quadratic Bezier arc (scale 0.74 -> 1.38 at the apex -> 0.96, 0..270deg spin) while a
 *      separate ground shadow runs straight over the felt and softens under the apex.
 *   2. Impact on the target's name circle: the stool shakes (180ms, +-3px), the splat bursts
 *      (0.32 -> 1.09 -> 1.0 in 140ms) and 6 juice drops jump off the rim (220ms).
 *   3. The splat sticks for 1200ms, sliding 3px down, then fades out in 360ms and unmounts.
 * Reduced motion: no flight, no shake, no drops; the splat fades in on the target circle, stays, fades out.
 */

const TOMATO_FLIGHT_MS = 420;
const TOMATO_BURST_MS = 140;
const TOMATO_STICK_MS = 1200;
const TOMATO_FADE_MS = 360;
const SHAKE_MS = 180;
const DROP_MS = 220;
const DROPS = 6;

/** Stool diameter (cqw) of the table lying down, same as .kyoto-seat. */
const STOOL_CQW = 7.4;
/** Size of the flying piece, measured in stools. */
const PROP_SCALE = 0.46;
const SPLAT_SCALE = 1.35;

/** Splat rotation in degrees, deterministic in [-28, 28]. */
function splatRotation(id: string): number {
  return ((textHash(id) % 5601) / 5600) * 56 - 28;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeInOutSine = (t: number) => -(Math.cos(Math.PI * t) - 1) / 2;
const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

interface Geometry {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Diameter of a stool in px: everything thrown is sized by it. */
  stool: number;
}

interface Props {
  events: TomatoEvent[];
  stageRef: RefObject<HTMLDivElement | null>;
  /** Stool centre (stage %) of a seat, already rotated for the viewer. */
  stoolOf: (seatIndex: number) => Pt | undefined;
  /** Stool diameter in % of the stage width, when it is not the table lying down. */
  stoolSize?: number;
  /** Sound for throw + splat (the visual is hidden anyway when effects are muted). */
  sound: boolean;
  /** The own seat: what lands there is felt. */
  ownSeat: number | null;
}

export default function TomatoThrowOverlay({ events, stageRef, stoolOf, stoolSize = STOOL_CQW, sound, ownSeat }: Props) {
  // A throw that already ran is not repeated when the phone is turned and another table takes over.
  const isFreshThrow = useDealLedger();
  return (
    <>
      {events.map((ev) => {
        if (!isFreshThrow(`throw:${ev.id}`)) return null;
        const from = stoolOf(ev.fromSeatIndex);
        const to = stoolOf(ev.targetSeatIndex);
        if (!from || !to) return null;
        return <TomatoFlight key={ev.id} ev={ev} from={from} to={to} stageRef={stageRef} stoolSize={stoolSize} sound={sound} own={ev.targetSeatIndex === ownSeat} />;
      })}
    </>
  );
}

function TomatoFlight({
  ev, from, to, stageRef, stoolSize, sound, own,
}: {
  ev: TomatoEvent;
  from: Pt;
  to: Pt;
  stageRef: RefObject<HTMLDivElement | null>;
  stoolSize: number;
  sound: boolean;
  own: boolean;
}) {
  const reduce = !!useReducedMotion();
  const motif = ev.motif ?? 'tomato';
  const art = THROW_ART[motif];
  const propRef = useRef<HTMLImageElement>(null);
  const shadowRef = useRef<HTMLSpanElement>(null);
  const splatRef = useRef<HTMLDivElement>(null);
  const dropsRef = useRef<HTMLDivElement>(null);
  const cue = useEffectEvent((name: 'tomatoThrow' | 'tomatoSplat') => {
    if (sound) soundEngine.play(name);
    if (own && name === 'tomatoSplat') feel('hit');
  });

  /** One choreography per throw. The geometry is read once, at launch. */
  const launch = useEffectEvent(() => {
    const stage = stageRef.current;
    const prop = propRef.current;
    const shadow = shadowRef.current;
    const splat = splatRef.current;
    const drops = dropsRef.current;
    if (!stage || !prop || !shadow || !splat || !drops) return;

    // Layout size, not the painted one: the phone stage may be scaled while the amount row is open.
    const rect = { width: stage.offsetWidth, height: stage.offsetHeight };
    const g: Geometry = {
      x0: (from.x / 100) * rect.width,
      y0: (from.y / 100) * rect.height,
      x1: (to.x / 100) * rect.width,
      y1: (to.y / 100) * rect.height,
      stool: (rect.width * stoolSize) / 100,
    };
    const propSize = PROP_SCALE * g.stool;
    const splatSize = SPLAT_SCALE * g.stool;
    const rot = splatRotation(ev.id);
    const anims: Animation[] = [];
    let raf = 0;
    let impactTimer = 0;

    splat.style.width = `${splatSize}px`;
    splat.style.height = `${splatSize}px`;
    splat.style.left = `${g.x1}px`;
    splat.style.top = `${g.y1}px`;
    drops.style.left = `${g.x1}px`;
    drops.style.top = `${g.y1}px`;

    const evTarget = ev.targetSeatIndex;
    const total = TOMATO_STICK_MS + TOMATO_FADE_MS;
    const at = (ms: number) => ms / total;

    const impact = () => {
      prop.style.opacity = '0';
      shadow.style.opacity = '0';
      cue('tomatoSplat');
      // Stool shake on the target's stage anchor (the seat's own transform stays untouched).
      const anchor = stage.querySelector<HTMLElement>(`[data-tomato-seat="${CSS.escape(String(evTarget))}"]`);
      if (anchor && typeof anchor.animate === 'function') {
        anims.push(
          anchor.animate(
            [
              { transform: 'translateX(0)' },
              { transform: 'translateX(-3px)', offset: 0.18 },
              { transform: 'translateX(3px)', offset: 0.4 },
              { transform: 'translateX(-1.8px)', offset: 0.62 },
              { transform: 'translateX(0.8px)', offset: 0.82 },
              { transform: 'translateX(0)' },
            ],
            { duration: SHAKE_MS, easing: 'linear' },
          ),
        );
      }
      if (typeof splat.animate !== 'function') return;
      anims.push(
        splat.animate(
          [
            { opacity: 1, transform: `translate(-50%, -50%) rotate(${rot}deg) translateY(0px) scale(0.32)`, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' },
            { opacity: 1, transform: `translate(-50%, -50%) rotate(${rot}deg) translateY(0px) scale(1.09)`, offset: at(90), easing: 'ease-out' },
            { opacity: 1, transform: `translate(-50%, -50%) rotate(${rot}deg) translateY(0px) scale(1)`, offset: at(TOMATO_BURST_MS), easing: 'linear' },
            { opacity: 1, transform: `translate(-50%, -50%) rotate(${rot}deg) translateY(3px) scale(1)`, offset: at(TOMATO_STICK_MS), easing: 'cubic-bezier(0.4, 0, 0.7, 1)' },
            { opacity: 0, transform: `translate(-50%, -50%) rotate(${rot}deg) translateY(9px) scale(0.98)` },
          ],
          { duration: total, fill: 'forwards' },
        ),
      );
      const h = textHash(ev.id);
      const r0 = splatSize * 0.36;
      Array.from(drops.children).forEach((node, i) => {
        const el = node as HTMLElement;
        const angle = (i / DROPS) * Math.PI * 2 + ((h >> (i * 3)) & 7) * 0.09;
        const reach = r0 + g.stool * (0.15 + (((h >> (i * 2)) & 3) * 0.038));
        const [cx, cy] = [Math.cos(angle), Math.sin(angle)];
        anims.push(
          el.animate(
            [
              { opacity: 1, transform: `translate(${cx * r0}px, ${cy * r0}px) scale(1)` },
              { opacity: 0, transform: `translate(${cx * reach}px, ${cy * reach}px) scale(0.5)` },
            ],
            { duration: DROP_MS, easing: 'cubic-bezier(0.1, 0.7, 0.3, 1)', fill: 'forwards' },
          ),
        );
      });
    };
    if (reduce) {
      // Calm fallback: the splat simply appears on the target circle, stays, fades.
      prop.style.opacity = '0';
      shadow.style.opacity = '0';
      if (typeof splat.animate === 'function') {
        anims.push(
          splat.animate(
            [
              { opacity: 0, transform: `translate(-50%, -50%) rotate(${rot}deg)` },
              { opacity: 1, transform: `translate(-50%, -50%) rotate(${rot}deg)`, offset: at(200) },
              { opacity: 1, transform: `translate(-50%, -50%) rotate(${rot}deg)`, offset: at(TOMATO_STICK_MS) },
              { opacity: 0, transform: `translate(-50%, -50%) rotate(${rot}deg)` },
            ],
            { duration: total, fill: 'forwards', easing: 'ease-in-out' },
          ),
        );
      }
      cue('tomatoSplat');
      return () => anims.forEach((a) => a.cancel());
    }

    // ---- Phase 1: Bezier flight (rAF) ----
    const dx = g.x1 - g.x0;
    const dy = g.y1 - g.y0;
    const dist = Math.hypot(dx, dy);
    const lift = clamp(dist * 0.28, 70, 160);
    // Control point 2x the lift above the chord midpoint: the curve's apex (t = 0.5) sits exactly `lift` above it.
    const cx = (g.x0 + g.x1) / 2;
    const cy = (g.y0 + g.y1) / 2 - lift * 2;
    const spin = dx >= 0 ? 270 : -270;
    const shadowW = propSize * 0.9;

    const place = (tRaw: number) => {
      const t = easeInOutSine(clamp(tRaw, 0, 1));
      const u = 1 - t;
      const x = u * u * g.x0 + 2 * u * t * cx + t * t * g.x1;
      const y = u * u * g.y0 + 2 * u * t * cy + t * t * g.y1;
      const half = t <= 0.5 ? easeOutCubic(t / 0.5) : 0;
      const scale = t <= 0.5 ? lerp(0.74, 1.38, half) : lerp(1.38, 0.96, (t - 0.5) / 0.5);
      prop.style.transform = `translate(${x - propSize / 2}px, ${y - propSize / 2}px) rotate(${spin * t}deg) scale(${scale})`;
      // Ground shadow: straight over the felt, softer and smaller under the apex.
      const sx = lerp(g.x0, g.x1, t);
      const sy = lerp(g.y0, g.y1, t) + propSize * 0.32;
      const height = 1 - Math.abs(t - 0.5) * 2; // 0 at the ends, 1 at the apex
      const sOpacity = t <= 0.5 ? lerp(0.45, 0.22, height) : lerp(0.52, 0.22, height);
      const sScale = lerp(1, 0.7, height);
      shadow.style.opacity = String(sOpacity);
      shadow.style.filter = `blur(${lerp(1.5, 4.5, height)}px)`;
      shadow.style.transform = `translate(${sx - shadowW / 2}px, ${sy - shadowW * 0.18}px) scale(${sScale})`;
    };

    shadow.style.width = `${shadowW}px`;
    shadow.style.height = `${shadowW * 0.36}px`;
    prop.style.width = `${propSize}px`;
    prop.style.height = `${propSize}px`;
    place(0);
    prop.style.opacity = '1';
    cue('tomatoThrow');

    const start = performance.now();
    const step = (now: number) => {
      const t = (now - start) / TOMATO_FLIGHT_MS;
      if (t >= 1) {
        place(1);
        impact();
        return;
      }
      place(t);
      raf = window.requestAnimationFrame(step);
    };
    raf = window.requestAnimationFrame(step);
    // Background tabs throttle rAF: make sure the impact still happens on time.
    impactTimer = window.setTimeout(() => {
      if (prop.style.opacity !== '0') {
        window.cancelAnimationFrame(raf);
        place(1);
        impact();
      }
    }, TOMATO_FLIGHT_MS + 120);

    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(impactTimer);
      anims.forEach((a) => a.cancel());
    };
  });
  useLayoutEffect(() => launch(), []);

  return (
    <>
      <span ref={shadowRef} className="kyoto-tomato-shadow" aria-hidden />
      <img ref={propRef} className="kyoto-tomato-prop" src={art.flight} alt="" draggable={false} aria-hidden />
      <div ref={splatRef} className="kyoto-tomato-splat" data-motif={motif} aria-hidden>
        <img src={art.impact} alt="" draggable={false} />
      </div>
      <div ref={dropsRef} className="kyoto-tomato-drops" aria-hidden>
        {/* Juice drops belong to the tomato only; other motifs land without them. */}
        {Array.from({ length: reduce || motif !== 'tomato' ? 0 : DROPS }, (_, i) => (
          <span key={i} className="kyoto-tomato-drop" />
        ))}
      </div>
    </>
  );
}
