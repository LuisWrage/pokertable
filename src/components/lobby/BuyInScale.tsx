import { feel } from '../../utils/feel';
import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { fmtInt } from '../../../shared/utils/format';

interface Props {
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
}

/** Buy-in for a 0..1 position on the scale, snapped to whole steps (one big blind) and kept inside the range. */
export function snapBuyIn(min: number, max: number, step: number, fraction: number): number {
  if (max <= min) return min;
  const f = Math.min(1, Math.max(0, fraction));
  const raw = min + (max - min) * f;
  const s = Math.max(1, step);
  const snapped = min + Math.round((raw - min) / s) * s;
  return Math.min(max, Math.max(min, snapped));
}

export function buyInStops(min: number, max: number, step: number): Array<{ id: 'min' | 'half' | 'max'; label: string; value: number; fraction: number }> {
  return [
    { id: 'min', label: 'Min', value: min, fraction: 0 },
    { id: 'half', label: 'Mitte', value: snapBuyIn(min, max, step, 0.5), fraction: 0.5 },
    { id: 'max', label: 'Max', value: max, fraction: 1 },
  ];
}

/**
 * Tactile buy-in scale instead of a browser range input: a round hollow with three stop points (Min, Mitte, Max) and a
 * light drop on it. Drag anywhere on it, click a stop, or use the arrow keys (role="slider").
 */
export default function BuyInScale({ min, max, step, value, onChange, disabled = false }: Props) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  // Under a moving finger the drop keeps up with it; a tap or a key lets it glide.
  const [following, setFollowing] = useState(false);
  const span = max - min;
  const fraction = span > 0 ? Math.min(1, Math.max(0, (value - min) / span)) : 1;
  const off = disabled || span <= 0;

  const fromPointer = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const next = snapBuyIn(min, max, step, (clientX - rect.left) / rect.width);
    if (next === value) return;
    feel(next === min || next === max ? 'place' : 'step');
    onChange(next);
  };

  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (off) return;
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    fromPointer(e.clientX);
  };
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    setFollowing(true);
    fromPointer(e.clientX);
  };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    dragging.current = false;
    setFollowing(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (off) return;
    const big = step * 5;
    let next: number;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = value + step;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = value - step;
    else if (e.key === 'PageUp') next = value + big;
    else if (e.key === 'PageDown') next = value - big;
    else if (e.key === 'Home') next = min;
    else if (e.key === 'End') next = max;
    else return;
    e.preventDefault();
    onChange(Math.min(max, Math.max(min, next)));
  };

  return (
    <div className={`lc-scale${off ? ' is-off' : ''}${following ? ' is-dragging' : ''}`} data-qa="buyin-scale" style={{ '--frac': fraction } as CSSProperties}>
      <div
        ref={trackRef}
        className="lc-scale-track"
        role="slider"
        tabIndex={off ? -1 : 0}
        aria-label="Buy-In"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${fmtInt(value)} Chips`}
        aria-disabled={off}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={onKey}
      >
        <span className="lc-scale-line">
          <span className="lc-scale-fill" />
        </span>
        <span className="lc-scale-tick" style={{ left: '0%' }} />
        <span className="lc-scale-tick" style={{ left: '50%' }} />
        <span className="lc-scale-tick" style={{ left: '100%' }} />
        <span className="lc-scale-way">
          <span className="lc-scale-marker" />
        </span>
      </div>
      <div className="lc-scale-stops">
        {buyInStops(min, max, step).map((s) => (
          <button
            type="button"
            key={s.id}
            className={`lc-scale-stop is-${s.id}${value === s.value ? ' is-active' : ''}`}
            disabled={off}
            onClick={() => {
              if (s.value !== value) feel('step');
              onChange(s.value);
            }}
          >
            <span>{s.label}</span>
            <span className="lc-num">{fmtInt(s.value)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
