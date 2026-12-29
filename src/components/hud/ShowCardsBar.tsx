import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import type { CardCode, ClientMessage } from '../../../shared/types/protocol';
import { feel } from '../../utils/feel';
import CardFace from '../common/CardFace';
import { DUR, EASE_GLIDE } from '../../config/motion';

interface Props {
  handId: string;
  cards: CardCode[];
  /** Hole card indices the server already tabled for the hero this hand (`shownCardIndices`). */
  shown: readonly number[];
  send: (msg: ClientMessage) => void;
  /** Called once both cards are picked: the parent closes the menu for this hand (fade-out). */
  onDone: () => void;
}

/** One washi card face, decorative (the button carries the label). */
function Face({ code, className }: { code: CardCode | undefined; className: string }) {
  if (!code) return null;
  return <CardFace code={code} className={className} alt="" />;
}

/**
 * Post-hand reveal menu: a quiet "Zeigen" title over exactly three card buttons — both cards (slightly fanned pair),
 * only the first card, only the second card. A single shown card leaves its button calm and disabled with a small
 * check; once both cards are on the felt the menu fades out. No words inside the buttons: the cards speak.
 */
export default function ShowCardsBar({ handId, cards, shown, send, onDone }: Props) {
  const [picked, setPicked] = useState<number[]>([]);
  const isShown = (i: number) => shown.includes(i) || picked.includes(i);
  const allShown = isShown(0) && isShown(1);

  // No local timer: the parent unmounts the menu as soon as the server closes the post-hand window or deals the
  // next hand (shouldShowCardRevealMenu), so it can never outlive the ended hand.

  // Both cards on the felt: let the menu fade out (180ms exit in the parent's AnimatePresence).
  useEffect(() => {
    if (allShown) onDone();
  }, [allShown, onDone]);

  const showOne = (cardIndex: 0 | 1) => {
    if (isShown(cardIndex)) return;
    feel('place');
    setPicked((p) => [...p, cardIndex]);
    send({ type: 'game:showCards', handId, mode: 'one', cardIndex });
  };
  const showBoth = () => {
    feel('deal');
    setPicked([0, 1]);
    send({ type: 'game:showCards', handId, mode: 'both' });
  };

  const [c0, c1] = cards;
  return (
    <motion.div
      className="kyoto-reveal"
      role="group"
      aria-label="Karten zeigen"
      data-qa="reveal-menu"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: DUR.base } }}
      transition={{ duration: DUR.window, ease: EASE_GLIDE }}
    >
      <span className="kyoto-reveal-title">Zeigen</span>
      <div className="kyoto-reveal-row">
        <button
          type="button"
          className={`kyoto-reveal-btn is-both ${allShown ? 'is-shown' : ''}`}
          onClick={showBoth}
          disabled={allShown}
          aria-label="Beide Karten zeigen"
          title="Beide Karten zeigen"
          data-qa="reveal-both"
        >
          <span className="kyoto-reveal-lift">
            <Face code={c0} className="kyoto-reveal-card is-left" />
            <Face code={c1} className="kyoto-reveal-card is-right" />
          </span>
        </button>
        {([0, 1] as const).map((i) => (
          <button
            key={i}
            type="button"
            className={`kyoto-reveal-btn is-single ${isShown(i) ? 'is-shown' : ''}`}
            onClick={() => showOne(i)}
            disabled={isShown(i)}
            aria-label={i === 0 ? 'Erste Karte zeigen' : 'Zweite Karte zeigen'}
            title="Nur diese Karte zeigen"
            data-qa={`reveal-card-${i}`}
          >
            <span className="kyoto-reveal-lift">
              <Face code={i === 0 ? c0 : c1} className="kyoto-reveal-card" />
            </span>
            {isShown(i) && <span className="kyoto-reveal-check" aria-hidden />}
          </button>
        ))}
      </div>
    </motion.div>
  );
}
