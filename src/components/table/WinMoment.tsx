import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useReducedMotion } from 'framer-motion';
import type { WinEffectId } from '../../cosmetics/loadout';
import { PETAL_PATH as PETAL, PETAL_TONES, ensoPath, ensoSpine, ensoStreaks, goldSeam, sakuraPetals } from '../../cosmetics/winMoment';
import '../../styles/kyoto-cosmetics.css';

type VarStyle = CSSProperties & Record<`--${string}`, string | number>;

interface Props {
  effect: WinEffectId;
  /** Seconds after the state arrived (synced with the win rim, i.e. after the payout glide). */
  delay: number;
  /** Seed for the petal layout (the win event id keeps it stable for this win). */
  seed: number;
  /** Another player's win while "Effekte anderer dezent" is on. */
  subtle: boolean;
}


/**
 * The equipped win moment at the winner's stool. Lives inside the stool body (absolute, inset 0), so it can never
 * cover the board, the pot or any amount; plays once for at most 1.5 s and leaves nothing behind.
 */
export default function WinMoment({ effect, delay, seed, subtle }: Props) {
  const reduce = useReducedMotion() ?? false;
  const style: VarStyle = { '--wm-delay': `${delay}s` };
  const cls = `kyoto-win-moment is-${effect.slice('win_'.length).replace(/_/g, '-')}${subtle ? ' is-subtle' : ''}${reduce ? ' is-still' : ''}`;
  return (
    <span className={cls} style={style} data-qa="win-moment" data-effect={effect} aria-hidden>
      {effect === 'win_sakura_wind' ? <SakuraWind seed={seed} subtle={subtle} /> : effect === 'win_gold_seam' ? <GoldSeamMoment /> : <InkEnso />}
    </span>
  );
}

function SakuraWind({ seed, subtle }: { seed: number; subtle: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [geo, setGeo] = useState<{ w: number; dx: number; dy: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const box = el.getBoundingClientRect();
    const stage = el.closest('.kyoto-stage')?.getBoundingClientRect();
    let dx = 0;
    let dy = -1;
    if (stage) {
      const vx = stage.left + stage.width / 2 - (box.left + box.width / 2);
      const vy = stage.top + stage.height / 2 - (box.top + box.height / 2);
      const len = Math.hypot(vx, vy);
      if (len > 1) {
        dx = vx / len;
        dy = vy / len;
      }
    }
    setGeo({ w: box.width || 80, dx, dy });
  }, []);
  const petals = useMemo(() => (geo ? sakuraPetals(geo.dx, geo.dy, seed, subtle) : []), [geo, seed, subtle]);
  return (
    <span ref={ref} className="kyoto-wm-field" style={geo ? ({ '--w': `${geo.w}px` } as VarStyle) : undefined}>
      {petals.map((p, i) => (
        <span
          key={i}
          className="kyoto-wm-petal"
          style={{
            '--sx': p.sx, '--sy': p.sy, '--mx': p.mx, '--my': p.my, '--ex': p.ex, '--ey': p.ey,
            '--spin': `${p.spin}deg`, '--o': p.opacity, '--pd': `${p.delay}s`, '--ps': p.size,
          } as VarStyle}
        >
          <svg viewBox="0 0 24 24">
            <path d={PETAL} fill={PETAL_TONES[p.tone]} />
            <path d="M12 4.5V12" stroke="#C98C96" strokeWidth="0.8" strokeLinecap="round" opacity="0.55" />
          </svg>
        </span>
      ))}
    </span>
  );
}

const ENSO_D = ensoPath();
const ENSO_SPINE = ensoSpine();
const ENSO_STREAKS = ensoStreaks();

function InkEnso() {
  const id = useId().replace(/:/g, '');
  return (
    <svg className="kyoto-wm-enso" viewBox="0 0 100 100">
      <defs>
        <mask id={`enso-${id}`} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
          <path className="kyoto-wm-enso-reveal" d={ENSO_SPINE} pathLength={100} fill="none" stroke="#fff" strokeWidth="11" />
          {ENSO_STREAKS.map((d, i) => (
            <path key={i} d={d} fill="none" stroke="#000" strokeWidth={i === 2 ? 0.6 : 0.85} strokeLinecap="round" />
          ))}
        </mask>
      </defs>
      <path d={ENSO_D} fill="#16171B" mask={`url(#enso-${id})`} />
    </svg>
  );
}

const GOLD = goldSeam();

/** Goldnaht: the mended crack draws itself in gold along the rim, a glint runs along it, then it fades. */
function GoldSeamMoment() {
  const id = useId().replace(/:/g, '');
  const lines = [GOLD.main, ...GOLD.branches];
  return (
    <svg className="kyoto-wm-gold" viewBox="0 0 100 100">
      <defs>
        <mask id={`gold-${id}`} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
          {lines.map((d, i) => (
            <path key={i} className={`kyoto-wm-gold-reveal${i ? ' is-branch' : ''}`} d={d} pathLength={100} fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
          ))}
        </mask>
      </defs>
      <g mask={`url(#gold-${id})`} fill="none" strokeLinecap="round" strokeLinejoin="round">
        {lines.map((d, i) => <path key={`u${i}`} d={d} stroke="#2A1D0C" strokeOpacity="0.5" strokeWidth={i ? 2.2 : 2.9} />)}
        {lines.map((d, i) => <path key={`g${i}`} d={d} stroke="#D8AE62" strokeWidth={i ? 1.2 : 1.6} />)}
      </g>
      <path className="kyoto-wm-gold-glint" d={GOLD.main} pathLength={100} fill="none" stroke="#F6E7BE" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
