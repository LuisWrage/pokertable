import { useState, type CSSProperties } from 'react';

/** From here on it is red. */
const LATE_MS = 5000;

interface Props {
  /** When the time is up (epoch ms); null while the table is paused: the bar stands still. */
  deadlineTs: number | null;
  /** The whole time that was given. */
  totalMs: number;
  className?: string;
}

function Fill({ deadlineTs, totalMs }: Props) {
  // Read once: from here on the animation runs by itself. A new deadline mounts a new bar.
  const [left] = useState(() => (deadlineTs === null ? totalMs : deadlineTs - Date.now()));
  const style = { '--time': `${totalMs}ms`, '--gone': `${left - totalMs}ms`, '--late': `${left - LATE_MS}ms` } as CSSProperties;
  return <i className={`ui-time-fill${deadlineTs === null ? ' is-paused' : ''}`} style={style} />;
}

/** The time for an answer as a slim bar above the buttons that gets shorter evenly. The seconds stand as a number elsewhere. */
export default function TimeBar({ deadlineTs, totalMs, className }: Props) {
  return (
    <span className={`${className ? `${className} ` : ''}ui-time`} aria-hidden="true">
      <Fill key={`${deadlineTs}/${totalMs}`} deadlineTs={deadlineTs} totalMs={totalMs} />
    </span>
  );
}
