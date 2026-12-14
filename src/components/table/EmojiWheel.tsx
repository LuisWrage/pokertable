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
          <motion.div className="wheel-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            className="emoji-wheel"
            role="menu"
            aria-label="Emoji-Rad"
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.7 }}
            transition={{ type: 'spring', stiffness: 320, damping: 26 }}
          >
            <div className="wheel-hub">{disabled ? 'Kurz warten' : 'Emoji'}</div>
            {emojis.map((e) => {
              const rad = (e.radialDeg * Math.PI) / 180;
              const x = Math.sin(rad) * RADIUS;
              const y = -Math.cos(rad) * RADIUS;
              return (
                <motion.button
                  key={e.id}
                  type="button"
                  role="menuitem"
                  className="wheel-item"
                  style={{ x, y }}
                  disabled={disabled}
                  whileHover={{ scale: 1.14 }}
                  whileTap={{ scale: 0.92 }}
                  onClick={() => onPick(e.id)}
                  title={`${e.label} (${e.shortcut})`}
                >
                  <Sticker src={e.src} fallback={e.fallback} label={e.label} />
                  <kbd>{e.shortcut}</kbd>
                </motion.button>
              );
            })}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
