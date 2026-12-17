import type { ReactNode } from 'react';

interface Props {
  /** Hand-strength plate (HandReadout) while the hero holds live cards, otherwise null. */
  hand: ReactNode;
}

/**
 * Hero micro bar under the hero's hole cards: the hand-strength plate only. Stickers live as hover circles next
 * to the hero's own name circle (HeroStickerCircles, portal menu); shortcuts E (toggle) and 1-8 (send) live in RoomShell.
 */
export default function HeroMicroBar({ hand }: Props) {
  if (!hand) return null;
  return (
    <div className="kyoto-hero-bar" data-qa="hero-bar">
      <div className="kyoto-hero-bar-hand">{hand}</div>
    </div>
  );
}
