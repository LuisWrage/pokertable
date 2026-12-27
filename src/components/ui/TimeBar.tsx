import { useLayoutEffect, useRef } from 'react';
import { turnProgress } from '../../utils/turnHandoff';
import { isUrgent } from '../../utils/turnTimerColor';

interface Props {
  /** When the time is up (epoch ms); null while the table is paused: the bar is full and stands still. */
  deadlineTs: number | null;
  /** The whole time that was given. */
  totalMs: number;
  className?: string;
}

/**
 * The time for an answer as a slim bar above the buttons that gets shorter evenly. The seconds stand as a number
 * elsewhere. It reads the clock of the device for every picture, by the same rule as the arc around the seat
 * (TurnTimerRing), so the two always show the same time.
 */
export default function TimeBar({ deadlineTs, totalMs, className }: Props) {
  const fill = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    let raf = 0;
    const paint = () => {
      const now = Date.now();
      const left = turnProgress(deadlineTs, totalMs / 1000, now);
      if (fill.current) {
        fill.current.style.transform = `scaleX(${left})`;
        fill.current.toggleAttribute('data-urgent', isUrgent(deadlineTs, now));
      }
      if (deadlineTs !== null && left > 0) raf = window.requestAnimationFrame(paint);
    };
    paint();
    return () => window.cancelAnimationFrame(raf);
  }, [deadlineTs, totalMs]);
  return (
    <span className={`${className ? `${className} ` : ''}ui-time`} aria-hidden="true">
      <i ref={fill} className="ui-time-fill" />
    </span>
  );
}
