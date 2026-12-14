import { forwardRef, type CSSProperties } from 'react';

interface Props {
  min: number;
  max: number;
  value: number;
  onChange: (v: number) => void;
}

/** Hairline hinoki range slider (native input, so keyboard and a11y behaviour stay intact). */
const BetSlider = forwardRef<HTMLInputElement, Props>(function BetSlider({ min, max, value, onChange }, ref) {
  const span = Math.max(1, max - min);
  const fill = Math.min(100, Math.max(0, ((value - min) / span) * 100));
  return (
    <input
      ref={ref}
      className="kyoto-slider"
      type="range"
      min={min}
      max={Math.max(min, max)}
      step={1}
      value={value}
      style={{ '--fill': `${fill}%` } as CSSProperties}
      onChange={(e) => onChange(Number(e.target.value))}
      aria-label="Einsatzhöhe"
    />
  );
});

export default BetSlider;
