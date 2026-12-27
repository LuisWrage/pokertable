import { AnimatePresence, motion } from 'framer-motion';
import type { CardCode } from '../../../shared/types/protocol';
import { germanHandLabel } from '../../../shared/utils/handNames';
import { WIN_STEP_S } from '../../config/cardMotion';
import type { MBox } from '../../config/mobileSeatAnchors';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { placeHandName } from '../../utils/handNamePlace';
import { DUR, EASE } from '../ui/motion';
import type { ShowdownInfo } from './showdown';

interface Props {
  handId: string;
  board: CardCode[];
  showdown: ShowdownInfo;
  /** Width (px) of the stage: 100cqw. */
  stageW: number;
  /** Type size in px. */
  size: number;
  /** The board in cqw: its middle, the size of a card and the gap between two. */
  geom: { cx: number; cy: number; cardW: number; gap: number };
  /** The cloth above the board, left and right end (cqw). */
  cloth: { from: number; to: number };
  /** Hands and stools the name keeps clear of, and chips it avoids where it can (cqw). */
  cards: MBox[];
  chips: MBox[];
}

const CARD_RATIO = 196 / 140;
/** A raised card rises by this share of its height (cards.css), its frame and a little air are pixels. */
const RISE = 0.08;
const FRAME_PX = 5.5;
/** Mean width of a letter of the bold type, and the plate around the word (cards.css), in em. */
const LETTER = 0.6;
const PAD_X = 0.65;
const PLATE_H = 1.55;

/** Between many shown hands on a small phone: smaller type first, then the short form the stools use as well. */
const TIGHT = 0.82;
const SHORT: Record<string, string> = { 'Straight Flush': 'Str. Flush', 'High Card': 'Hohe Karte' };

/** What the pot was won with ("Flush"), above the cards of that hand: red for an opponent's, green for the own one. */
export default function WinningHandName({ handId, board, showdown, stageW, size, geom, cloth, cards, chips }: Props) {
  const reduce = useReducedMotion();
  const won = showdown.opponent ?? showdown.own;
  const hand = won?.hand;
  const px = 100 / stageW;
  const framed = board.map((code, i) => (won?.cards.has(code) ? i : -1)).filter((i) => i >= 0);
  const middle = framed.length ? framed.reduce((sum, i) => sum + i, 0) / framed.length : 2;
  const cardH = geom.cardW * CARD_RATIO;
  const plate = (text: string, type: number) => ({
    text,
    type,
    at: placeHandName({
      w: (text.length * LETTER + 2 * PAD_X) * type * px,
      h: PLATE_H * type * px,
      bottom: geom.cy - cardH * (0.5 + RISE) - FRAME_PX * px,
      over: geom.cx + (middle - 2) * (geom.cardW + geom.gap),
      ...cloth,
      cards,
      chips,
    }),
  });
  let name: ReturnType<typeof plate> | null = null;
  if (hand) {
    const full = germanHandLabel(hand);
    name = plate(full, size);
    if (!name.at.clear) name = plate(full, size * TIGHT);
    if (!name.at.clear) name = plate(SHORT[hand] ?? full, size * TIGHT);
  }
  return (
    <AnimatePresence>
      {name && (
        <motion.div
          key={handId}
          className="pt-at kyoto-z-hand-name"
          style={{ left: `${name.at.x}cqw`, top: `${name.at.y}cqw` }}
          initial={reduce ? { opacity: 0 } : { opacity: 0, transform: 'translateY(8px)' }}
          animate={reduce ? { opacity: 1 } : { opacity: 1, transform: 'translateY(0px)' }}
          exit={{ opacity: 0, transition: { duration: DUR.leave, ease: EASE.in } }}
          // It comes up behind the last of the cards it names.
          transition={{ duration: reduce ? DUR.calm : DUR.enter, delay: (showdown.order?.size ?? 0) * WIN_STEP_S, ease: EASE.out }}
          aria-hidden
        >
          <span className={`kyoto-hand-name${showdown.opponent ? '' : ' is-own'}`} data-qa="winning-hand" style={{ fontSize: `${name.type}px` }}>{name.text}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
