import type { ReactNode } from 'react';
import type { BetTagSide } from './layout';

/** Renders "2,5 BB" with a small unit; plain chip amounts pass through. */
export function AmountText({ text }: { text: string }): ReactNode {
  if (text.endsWith(' BB')) {
    return (
      <>
        {text.slice(0, -3)}
        <small className="pt-unit">BB</small>
      </>
    );
  }
  return <>{text}</>;
}

interface Props {
  text: string;
  side: BetTagSide;
}

/** Brass amount plaque attached to a street-bet pile. Rendered inside the bet anchor. */
export default function BetTag({ text, side }: Props) {
  return (
    <span className={`pt-tag pt-tag--${side} tabular-nums`}>
      <AmountText text={text} />
    </span>
  );
}
