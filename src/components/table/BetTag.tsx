import type { CSSProperties, ReactNode } from 'react';
import type { ChipColumn } from '../../utils/chipBreakdown';

/** Renders "2,5 BB" and "1,25 Mio" with a small unit; plain chip amounts pass through. */
export function AmountText({ text }: { text: string }): ReactNode {
  const [amount, unit] = text.split(' ');
  return unit ? (
    <>
      {amount}
      <small className="kyoto-unit">{unit}</small>
    </>
  ) : (
    <>{text}</>
  );
}

interface Props {
  /** Whose bet it is, for a screen reader: everybody else sees the stool it lies at. */
  who: string;
  text: string;
  /** The pile it stands right of, as on the wide table; without it the amount stands under the pile. */
  beside?: ChipColumn[];
}

/** From this length on an amount takes narrow letters: neighbouring bets stand 44px apart on a small phone. */
const LONG_AMOUNT = 6;

/** The amount of a street bet, on the cloth at its pile (rendered inside the bet anchor). */
export default function BetTag({ who, text, beside }: Props) {
  return (
    <>
      <span className="kyoto-sr-only">{who}, Einsatz </span>
      <span
        className={`kyoto-bet-amount tabular-nums${beside ? ' is-side' : ''}${text.length >= LONG_AMOUNT ? ' is-long' : ''}`}
        style={beside && ({ '--reach': Math.max(0, ...beside.map((c) => c.offsetX)) } as CSSProperties)}
      >
        <AmountText text={text} />
      </span>
    </>
  );
}
