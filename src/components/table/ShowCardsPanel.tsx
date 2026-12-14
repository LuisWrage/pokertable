import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import type { CardCode, ClientMessage } from '../../types/protocol';
import { cardSrc } from '../common/game';

interface Props {
  handId: string;
  cards: CardCode[];
  send: (msg: ClientMessage) => void;
  onDone: () => void;
  windowMs?: number;
}

/** Show One / Show Both / Muck after an unpaid fold-win (4s window). */
export default function ShowCardsPanel({ handId, cards, send, onDone, windowMs = 4000 }: Props) {
  const [left, setLeft] = useState(windowMs);

  useEffect(() => {
    const start = Date.now();
    const id = window.setInterval(() => {
      const rem = windowMs - (Date.now() - start);
      setLeft(Math.max(0, rem));
      if (rem <= 0) {
        window.clearInterval(id);
        onDone();
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [windowMs, onDone]);

  const pick = (mode: 'none' | 'one' | 'both', cardIndex?: 0 | 1) => {
    send({ type: 'game:showCards', handId, mode, ...(cardIndex !== undefined ? { cardIndex } : {}) });
    onDone();
  };

  return (
    <motion.div className="show-panel" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }}>
      <span className="show-title">Karten zeigen?</span>
      <div className="show-actions">
        <button className="action-btn btn-quiet show-card-btn" onClick={() => pick('one', 0)} aria-label="Erste Karte zeigen">
          <img src={cardSrc(cards[0] ?? 'AS')} alt="" /> zeigen
        </button>
        <button className="action-btn btn-quiet show-card-btn" onClick={() => pick('one', 1)} aria-label="Zweite Karte zeigen">
          <img src={cardSrc(cards[1] ?? 'AS')} alt="" /> zeigen
        </button>
        <button className="action-btn btn-brass" onClick={() => pick('both')}>Beide zeigen</button>
        <button className="action-btn btn-quiet" onClick={() => pick('none')}>Muck</button>
      </div>
      <div className="show-timer"><div style={{ width: `${(left / windowMs) * 100}%` }} /></div>
    </motion.div>
  );
}
