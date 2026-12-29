import { forwardRef, useCallback, useId, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { sliderAmount, sliderFraction, snapBetAmountUp, stepBetAmount } from '../../utils/betRounding';
import { soundEngine } from '../../audio/soundEngine';
import { feel } from '../../utils/feel';

interface Props {
  min: number;
  max: number;
  value: number;
  /** Coarse rounding step (getCoarseSliderStep). */
  step: number;
  onChange: (v: number) => void;
  /** Screen-reader text for a value (e.g. chips or BB). */
  valueText?: (v: number) => string;
  label?: string;
}

/** Second press within this window starts a fine (1-chip) drag. */
const DOUBLE_PRESS_MS = 320;
/** Fine drag: at most this many chips per pointer pixel. */
const FINE_CHIPS_PER_PX = 0.25;
/** A press this close to the thumb's centre takes hold of it. */
const MOUSE_GRIP_PX = 9;
const TOUCH_GRIP_PX = 20;
const TAP_TREMBLE_PX = 3;

interface Drag {
  pointerId: number;
  fine: boolean;
  startX: number;
  startValue: number;
  /** Distance from the thumb's centre to the pointer that took hold of it (0 for a press beside the thumb). */
  grip: number;
  left: number;
  width: number;
}

/**
 * Kyoto precision slider (replaces the native range input).
 * - Press + drag: clean values on a scale that gives small amounts more room (sliderAmount). Taking hold of the
 *   thumb itself does not change the amount, only moving it does.
 * - Double press (2nd pointerdown within 320ms) + drag: fine mode for that whole drag, 1-chip precision,
 *   relative to where the thumb was (the thumb moves slower than the pointer). Pointer capture keeps the
 *   drag alive until pointerup / pointercancel.
 * - Keyboard: ArrowLeft/Right (Down/Up) = coarse step, Shift + Arrow = 1 chip, Home / End = min / max.
 */
const KyotoPrecisionSlider = forwardRef<HTMLDivElement, Props>(function KyotoPrecisionSlider(
  { min, max, value, step, onChange, valueText, label = 'Einsatzhöhe' },
  ref,
) {
  const hintId = useId();
  const trackRef = useRef<HTMLSpanElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const lastDownRef = useRef(-Infinity);
  const valueRef = useRef(value);
  valueRef.current = value;
  const [fine, setFine] = useState(false);
  const [dragging, setDragging] = useState(false);
  // Thumb and fill glide to a new value; under a moving finger they follow one to one.
  const [following, setFollowing] = useState(false);

  const hi = Math.max(min, max);
  const span = hi - min;
  const frac = sliderFraction(value, min, hi);

  const emit = useCallback(
    (v: number) => {
      if (v !== valueRef.current) {
        valueRef.current = v;
        soundEngine.play('sliderTick');
        feel(v === min || v === hi ? 'place' : 'step');
        onChange(v);
      }
    },
    [onChange, min, hi],
  );

  const apply = useCallback(
    (clientX: number) => {
      const d = dragRef.current;
      if (!d || d.width <= 0) return;
      if (d.fine) {
        const rate = Math.min(span / d.width, FINE_CHIPS_PER_PX);
        emit(snapBetAmountUp(d.startValue + (clientX - d.startX) * rate, min, hi, step, true));
      } else {
        emit(sliderAmount((clientX - d.grip - d.left) / d.width, min, hi, step));
      }
    },
    [emit, hi, min, span, step],
  );

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const track = trackRef.current;
    if (!track) return;
    e.preventDefault(); // no text selection / scroll; focus is set by hand below
    e.currentTarget.focus({ preventScroll: true });
    const now = e.timeStamp;
    const isFine = now - lastDownRef.current <= DOUBLE_PRESS_MS;
    // A third press opens a new pair instead of chaining fine drags.
    lastDownRef.current = isFine ? -Infinity : now;
    const r = track.getBoundingClientRect();
    const fromThumb = e.clientX - (r.left + sliderFraction(valueRef.current, min, hi) * r.width);
    const onThumb = Math.abs(fromThumb) <= (e.pointerType === 'mouse' ? MOUSE_GRIP_PX : TOUCH_GRIP_PX);
    const grip = onThumb ? fromThumb : 0;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* pointer already released */
    }
    dragRef.current = { pointerId: e.pointerId, fine: isFine, startX: e.clientX, startValue: valueRef.current, grip, left: r.left, width: r.width };
    setFine(isFine);
    setDragging(true);
    setFollowing(isFine || onThumb);
    if (!isFine && !onThumb) apply(e.clientX);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (d?.pointerId !== e.pointerId) return;
    // The tremble of a tap beside the thumb does not cut its glide short.
    if (Math.abs(e.clientX - d.startX) > TAP_TREMBLE_PX) setFollowing(true);
    apply(e.clientX);
  };

  const release = () => {
    dragRef.current = null;
    setDragging(false);
    setFollowing(false);
    setFine(false);
  };

  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== e.pointerId) return;
    release();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = stepBetAmount(value, 1, min, hi, step, e.shiftKey);
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = stepBetAmount(value, -1, min, hi, step, e.shiftKey);
    else if (e.key === 'Home') next = min;
    else if (e.key === 'End') next = hi;
    if (next === null) return;
    e.preventDefault();
    emit(next);
  };

  const style = { '--frac': frac } as CSSProperties;
  return (
    <div
      ref={ref}
      className={`kyoto-pslider ${fine ? 'is-fine' : ''} ${dragging ? 'is-dragging' : ''} ${following ? 'is-following' : ''}`}
      style={style}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={hi}
      aria-valuenow={value}
      aria-valuetext={valueText ? valueText(value) : undefined}
      aria-describedby={hintId}
      title="Doppelklick + Ziehen für Feinjustierung"
      data-qa="precision-slider"
      data-fine={fine ? 'true' : 'false'}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={(e) => {
        if (dragRef.current?.pointerId === e.pointerId) release();
      }}
      onKeyDown={onKeyDown}
    >
      <span className="kyoto-pslider-track" ref={trackRef} aria-hidden>
        <span className="kyoto-pslider-bed">
          <span className="kyoto-pslider-fill" />
        </span>
        <span className="kyoto-pslider-rail">
          <span className="kyoto-pslider-thumb">
            {fine && <span className="kyoto-pslider-fine">FEIN</span>}
          </span>
        </span>
      </span>
      <span id={hintId} className="kyoto-sr-only">
        Doppelklick und Ziehen für Feinjustierung. Pfeiltasten: grober Schritt, Umschalt und Pfeil: ein Chip.
      </span>
    </div>
  );
});

export default KyotoPrecisionSlider;
