import type { ReactNode } from 'react';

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
  text: string;
  /** Label beside the pile instead of under it (`betCompact` slots). */
  side?: boolean;
}

/** Compact hairline amount readout hanging under a street-bet pile (rendered inside the bet anchor). */
export default function BetTag({ text, side = false }: Props) {
  return (
    <span className={`kyoto-bet-amount tabular-nums${side ? ' is-side' : ''}`}>
      <AmountText text={text} />
    </span>
  );
}
