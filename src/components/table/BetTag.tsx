import type { ReactNode } from 'react';

/** Renders "2,5 BB" with a small unit; plain chip amounts pass through. */
export function AmountText({ text }: { text: string }): ReactNode {
  if (text.endsWith(' BB')) {
    return (
      <>
        {text.slice(0, -3)}
        <small className="kyoto-unit">BB</small>
      </>
    );
  }
  return <>{text}</>;
}

interface Props {
  text: string;
}

/** Compact hairline amount readout hanging under a street-bet pile (rendered inside the bet anchor). */
export default function BetTag({ text }: Props) {
  return (
    <span className="kyoto-bet-amount tabular-nums">
      <AmountText text={text} />
    </span>
  );
}
