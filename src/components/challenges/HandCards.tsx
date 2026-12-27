import type { CSSProperties } from 'react';
import { cardSrc } from '../common/game';
import { useSuitColors } from '../../cosmetics/suitColors';
import type { CardCode } from '../../../shared/types/protocol';
import { CARD_BACK_SRC } from '../../../shared/config/assets';

interface Props {
  /** null: two cards face down. */
  codes: readonly CardCode[] | null;
  /** The first `made` cards make the hand, the rest only fill it up and step back. */
  made?: number;
  /** Not won yet: the whole hand stays in the shade. */
  dark?: boolean;
}

/** The club's real cards, held like a hand. As large as their place (`--card`). */
export default function HandCards({ codes, made, dark = false }: Props) {
  const colors = useSuitColors();
  const faces = codes?.map((c, i) => ({ key: c, src: cardSrc(c, colors), side: i >= (made ?? codes.length) })) ?? [0, 1].map((i) => ({ key: `back-${i}`, src: CARD_BACK_SRC, side: false }));
  return (
    <span className={`lc-cards${faces.length === 2 ? ' is-pair' : ''}${dark ? ' is-dark' : ''}`} style={{ '--cards': faces.length } as CSSProperties} aria-hidden>
      {faces.map((f, i) => (
        <span key={f.key} className={`lc-cards-one${f.side ? ' is-side' : ''}`} style={{ '--turn': i - (faces.length - 1) / 2 } as CSSProperties}>
          <img src={f.src} width={60} height={84} alt="" draggable={false} />
        </span>
      ))}
    </span>
  );
}
