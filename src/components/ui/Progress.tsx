import type { CSSProperties, ReactNode } from 'react';

/** Up to this many steps each one is a field of its own. */
const FIELDS = 10;

interface Props {
  value: number;
  max: number;
  /** What is counted, for screen readers. */
  label: string;
  /** The numbers behind the bar; "2/5" when nothing is given. `null` only where they stand right beside it anyway. */
  children?: ReactNode;
  className?: string;
}

/** How far something is: real fields in their real number up to ten steps, above that one smooth bar. Green when done. */
export default function Progress({ value, max, label, children, className }: Props) {
  const now = Math.min(Math.max(value, 0), max);
  const done = max > 0 && now >= max;
  const numbers = children === undefined ? `${now}/${max}` : children;
  return (
    <div className={`${className ? `${className} ` : ''}ui-progress${done ? ' is-done' : ''}`}>
      <div className="ui-progress-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={now} aria-valuetext={`${now} von ${max}`}>
        {max <= FIELDS ? (
          Array.from({ length: max }, (_, i) => <i key={i} className={i < now ? 'is-lit' : undefined} />)
        ) : (
          <i className="ui-progress-fill" style={{ '--part': now / max } as CSSProperties} />
        )}
      </div>
      {numbers !== null && <span className="ui-progress-count num">{numbers}</span>}
    </div>
  );
}
