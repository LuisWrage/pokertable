import type { ReactNode } from 'react';

interface Props {
  /** The hand strength in words (HandReadout) while the hero holds live cards, otherwise null. */
  hand: ReactNode;
}

/** Below the own stool on a wide screen: what the hand is worth. */
export default function HeroMicroBar({ hand }: Props) {
  if (!hand) return null;
  return (
    <div className="kyoto-hero-bar" data-qa="hero-bar">
      <div className="kyoto-hero-bar-hand">{hand}</div>
    </div>
  );
}
