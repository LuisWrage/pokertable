import type { ComponentProps } from 'react';
import { useSuitColors } from '../../cosmetics/suitColors';
import type { CardCode } from '../../../shared/types/protocol';
import { cardSrc } from './game';

/** The open side of a card, in the colours this player has chosen. */
export default function CardFace({ code, alt, ...img }: Omit<ComponentProps<'img'>, 'src'> & { code: CardCode; alt: string }) {
  return <img {...img} src={cardSrc(code, useSuitColors())} alt={alt} draggable={false} />;
}
