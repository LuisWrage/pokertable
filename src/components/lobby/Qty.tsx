import type { ReactNode } from 'react';

interface Props {
  /** The number, already formatted ("1.500", "+46", "−15"). */
  value: ReactNode;
  /** The unit word ("RP", "Chips"), smaller, 4px beside the number. */
  unit: string;
  /** Won or lost. The sign stands in `value`: the colour only underlines it. */
  tone?: 'good' | 'bad';
  /** A large amount in Hepta Slab: 24 (`l`) or 40 (`xl`, the one number of a view). */
  size?: 'l' | 'xl';
  className?: string;
  numClassName?: string;
  qa?: string;
}

/** A number with its unit. The number has tabular figures; the unit is a smaller word at a fixed distance. */
export default function Qty({ value, unit, tone, size, className, numClassName, qa }: Props) {
  const look = `${tone ? ` is-${tone}` : ''}${size ? ` is-${size}` : ''}`;
  return (
    <span className={`lc-qty${className ? ` ${className}` : ''}${look}`}>
      <span className={`lc-num${numClassName ? ` ${numClassName}` : ''}`} data-qa={qa}>
        {value}
      </span>
      <span className="lc-qty-unit">{unit}</span>
    </span>
  );
}
