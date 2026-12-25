import { cardSrc } from '../common/game';
import { useSuitColors } from '../../cosmetics/suitColors';
import type { CardCode } from '../../../shared/types/protocol';
import { CARD_BACK_SRC } from '../../../shared/config/assets';
import DoneMark from './DoneMark';

interface Props {
  /** null: two cards face down. */
  codes: readonly CardCode[] | null;
  /** The first `made` cards make the hand, the rest only fill it up and step back. */
  made?: number;
  /** Not won yet: the whole hand stays in the shade. */
  dark?: boolean;
  /** Finished: a check in the lower corner. */
  done?: boolean;
}

/** A small fan of the club's real cards. */
export default function HandCards({ codes, made, dark = false, done = false }: Props) {
  const colors = useSuitColors();
  const faces = codes?.map((c, i) => ({ key: c, src: cardSrc(c, colors), side: i >= (made ?? codes.length) })) ?? [0, 1].map((i) => ({ key: `back-${i}`, src: CARD_BACK_SRC, side: false }));
  return (
    <span className={`lc-cards${dark ? ' is-dark' : ''}`} aria-hidden>
      {faces.map((f) => (
        <img key={f.key} className={f.side ? 'is-side' : undefined} src={f.src} width={30} height={42} alt="" draggable={false} />
      ))}
      {done && <DoneMark />}
    </span>
  );
}
