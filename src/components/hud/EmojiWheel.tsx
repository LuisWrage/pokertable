import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import emojis from '../../config/emojis.json';
import Sticker from '../common/Sticker';

interface Props {
  open: boolean;
  onPick: (emojiId: string) => void;
  onClose: () => void;
  disabled: boolean;
}

const RADIUS = 112;

/** Radial 8-sticker menu on a velvet ring. */
export default function EmojiWheel({ open, onPick, onClose, disabled }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="hud-wheel-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            className="hud-wheel"
            role="menu"
            aria-label="Sticker-Rad"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.7 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26 }}
          >
            <div className="hud-wheel-ring" aria-hidden="true" />
            <div className="hud-wheel-hub">{disabled ? 'Kurz warten' : 'Sticker'}</div>
            {emojis.map((e) => {
              const rad = (e.radialDeg * Math.PI) / 180;
              const x = Math.sin(rad) * RADIUS;
              const y = -Math.cos(rad) * RADIUS;
              return (
                <motion.button
                  key={e.id}
                  type="button"
                  role="menuitem"
                  className="hud-wheel-item"
                  style={{ x, y }}
                  disabled={disabled}
                  whileHover={{ scale: 1.14 }}
                  whileTap={{ scale: 0.92 }}
                  onClick={() => onPick(e.id)}
                  title={`${e.label} (${e.shortcut})`}
                >
                  <Sticker src={e.src} fallback={e.fallback} label={e.label} />
                  <span className="hud-wheel-key tabular-nums" aria-hidden="true">
                    {e.shortcut}
                  </span>
                </motion.button>
              );
            })}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
