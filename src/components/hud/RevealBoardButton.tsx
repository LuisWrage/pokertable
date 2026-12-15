import { useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';

interface Props {
  /** Number of community cards already on the board (0..4). */
  boardLength: number;
  onReveal: () => void;
}

/**
 * "Letzte Karten aufdecken": only for the player holding the dealer button, in the post-hand window of a hand
 * that ended before the river. One click, then it fades out at once (the server allows it exactly once per hand).
 */
export default function RevealBoardButton({ boardLength, onReveal }: Props) {
  const reduce = useReducedMotion();
  const [sent, setSent] = useState(false);
  const label = boardLength === 4 ? 'Letzte Karte aufdecken' : 'Letzte Karten aufdecken';
  return (
    <motion.button
      type="button"
      className={`kyoto-rabbit-btn${sent ? ' is-sent' : ''}`}
      data-qa="reveal-board-button"
      disabled={sent}
      onClick={(e) => {
        e.stopPropagation();
        if (sent) return;
        setSent(true);
        onReveal();
      }}
      initial={reduce ? { opacity: 0 } : { opacity: 0, x: -10 }}
      animate={{ opacity: sent ? 0 : 1, x: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: sent ? 0.18 : 0.32, ease: [0.22, 1, 0.36, 1] }}
    >
      <span className="kyoto-rabbit-btn-icon" aria-hidden />
      <span>{label}</span>
    </motion.button>
  );
}
