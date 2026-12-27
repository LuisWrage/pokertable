import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import type { CardCode, ClientMessage } from '../../../shared/types/protocol';
import CardFace from '../common/CardFace';
import Button from '../ui/Button';
import Icon from '../ui/Icon';
import { DUR, EASE } from '../ui/motion';

interface Props {
  handId: string;
  cards: CardCode[];
  /** Hole card indices the server already tabled for the hero this hand (`shownCardIndices`). */
  shown: readonly number[];
  send: (msg: ClientMessage) => void;
  /** Called once both cards are picked: the parent closes the menu for this hand (fade-out). */
  onDone: () => void;
}

/** Decorative: the button carries the label. */
function Face({ code, className }: { code: CardCode | undefined; className: string }) {
  if (!code) return null;
  return <CardFace code={code} className={className} alt="" />;
}

/**
 * After the hand: show both cards, or only one of them. The cards speak, no words inside the buttons. A shown card leaves
 * its button flat with a check; once both lie on the felt the menu goes.
 */
export default function ShowCardsBar({ handId, cards, shown, send, onDone }: Props) {
  const [picked, setPicked] = useState<number[]>([]);
  const isShown = (i: number) => shown.includes(i) || picked.includes(i);
  const allShown = isShown(0) && isShown(1);

  // No local timer: the parent unmounts the menu as soon as the server closes the post-hand window or deals the
  // next hand (shouldShowCardRevealMenu), so it can never outlive the ended hand.

  // Both cards on the felt: let the menu fade out (exit in the parent's AnimatePresence).
  useEffect(() => {
    if (allShown) onDone();
  }, [allShown, onDone]);

  const showOne = (cardIndex: 0 | 1) => {
    if (isShown(cardIndex)) return;
    setPicked((p) => [...p, cardIndex]);
    send({ type: 'game:showCards', handId, mode: 'one', cardIndex });
  };
  const showBoth = () => {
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
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: DUR.enter, ease: EASE.out } }}
      exit={{ opacity: 0, transition: { duration: DUR.leave, ease: EASE.in } }}
    >
      <span className="kyoto-reveal-title">Zeigen</span>
      <div className="kyoto-reveal-row">
        <Button className="kyoto-reveal-btn is-both" onClick={showBoth} disabled={allShown} aria-label="Beide Karten zeigen" title="Beide Karten zeigen" data-qa="reveal-both">
          <Face code={c0} className="kyoto-reveal-card is-left" />
          <Face code={c1} className="kyoto-reveal-card is-right" />
        </Button>
        {([0, 1] as const).map((i) => (
          <Button
            key={i}
            kind="quiet"
            className={`kyoto-reveal-btn is-single${isShown(i) ? ' is-shown' : ''}`}
            onClick={() => showOne(i)}
            disabled={isShown(i)}
            aria-label={i === 0 ? 'Erste Karte zeigen' : 'Zweite Karte zeigen'}
            title="Nur diese Karte zeigen"
            data-qa={`reveal-card-${i}`}
          >
            <Face code={i === 0 ? c0 : c1} className="kyoto-reveal-card" />
            {isShown(i) && <Icon name="check" size={20} />}
          </Button>
        ))}
      </div>
    </motion.div>
  );
}
