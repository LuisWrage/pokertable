import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { roomUrl } from '../../hooks/useRoute';
import Emblem from '../common/Emblem';
import { copyText } from '../common/format';
import HudIcon from './HudIcon';

interface Props {
  roomCode: string;
  blindsLabel: string;
  onHome: () => void;
}

/** Floating top-left salon plaque: emblem, room code, blinds, copy-invite. */
export default function CornerPlaque({ roomCode, blindsLabel, onHome }: Props) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    []
  );

  const copy = async () => {
    const ok = await copyText(roomUrl(roomCode));
    if (!ok) return;
    setCopied(true);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="hud-plaque">
      <button type="button" className="hud-plaque-emblem" onClick={onHome} aria-label="Zur Lobby">
        <Emblem size={32} />
      </button>
      <div className="hud-plaque-text">
        <div className="hud-plaque-row">
          <button type="button" className="hud-plaque-code tabular-nums" onClick={() => void copy()} title="Einladungslink kopieren">
            {roomCode}
          </button>
          <button type="button" className="hud-plaque-copy" onClick={() => void copy()} aria-label="Einladungslink kopieren" title="Einladungslink kopieren">
            <HudIcon name={copied ? 'check' : 'copy'} size={14} />
          </button>
        </div>
        <div className="hud-plaque-sub">
          <span className="tabular-nums">{blindsLabel}</span>
          <span className="hud-plaque-sep" aria-hidden="true" />
          <span className="hud-plaque-tag">Casual</span>
        </div>
      </div>
      <AnimatePresence>
        {copied && (
          <motion.span
            className="hud-plaque-toast"
            role="status"
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -6 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            Kopiert!
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}
