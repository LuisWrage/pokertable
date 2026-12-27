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

/** From this length on an amount takes narrow letters: neighbouring bets stand 44px apart on a small phone. */
const LONG_AMOUNT = 6;

/** The amount of a street bet, on the cloth below its pile (rendered inside the bet anchor). */
export default function BetTag({ text, side = false }: Props) {
  return (
    <span className={`kyoto-bet-amount tabular-nums${side ? ' is-side' : ''}${text.length >= LONG_AMOUNT ? ' is-long' : ''}`}>
      <AmountText text={text} />
    </span>
  );
}
