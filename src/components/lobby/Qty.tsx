import type { ReactNode } from 'react';

interface Props {
  /** The number, already formatted ("1.500", "+46", "−15"). Set in IBM Plex Mono with tabular figures. */
  value: ReactNode;
  /** The unit word ("RP", "Chips", "Coins"). Set smaller in DM Sans Medium, 4px beside the number. */
  unit: string;
  className?: string;
  numClassName?: string;
  qa?: string;
}

/**
 * A number with its unit. The two never share one monospace string ("-16 RP" in mono leaves a full-width hole
 * before the unit): the number is mono, the unit is a smaller DM Sans word, and a 4px flex gap sets the distance.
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
