import type { ReactNode } from 'react';

interface Props {
  /** The number, already formatted ("1.500", "+46", "−15"), or a `CountUp`. */
  value: ReactNode;
  /** The unit word ("RP", "Chips"). Set smaller and quieter, 4px beside the number. */
  unit: string;
  className?: string;
  qa?: string;
  /** A small picture in front of the number that stands for the unit; the word is then only read out. */
  mark?: ReactNode;
  /** Figures of equal width (fonts.css). */
  tabular?: boolean;
}

/**
 * A number with its unit. The two never share one string: the number and the smaller unit word are pieces of their
 * own, and a flex gap sets the distance.
 */
export default function Qty({ value, unit, className, qa, mark, tabular }: Props) {
  return (
    <span className={`lc-qty${className ? ` ${className}` : ''}`}>
      {mark}
      <span className={tabular ? 'lc-num tabular-nums' : 'lc-num'} data-qa={qa}>
        {value}
      </span>
      <span className={mark ? 'lc-qty-unit lc-visually-hidden' : 'lc-qty-unit'}>{unit}</span>
    </span>
  );
}
