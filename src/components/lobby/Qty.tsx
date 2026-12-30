import type { ReactNode } from 'react';

interface Props {
  /** The number, already formatted ("1.500", "+46", "−15"), or a `CountUp`. One that runs or stands in a column takes `tabular-nums`. */
  value: ReactNode;
  /** The unit word ("RP", "Chips"). Set smaller and quieter, 4px beside the number. */
  unit: string;
  className?: string;
  numClassName?: string;
  qa?: string;
}

/**
 * A number with its unit. The two never share one string: the number and the smaller unit word are pieces of their
 * own, and a 4px flex gap sets the distance.
 */
export default function Qty({ value, unit, className, numClassName, qa }: Props) {
  return (
    <span className={`lc-qty${className ? ` ${className}` : ''}`}>
      <span className={`lc-num${numClassName ? ` ${numClassName}` : ''}`} data-qa={qa}>
        {value}
      </span>
      <span className="lc-qty-unit">{unit}</span>
    </span>
  );
}
