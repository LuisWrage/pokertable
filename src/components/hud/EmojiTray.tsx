import { useEffect } from 'react';
import emojis from '../../config/emojis.json';

interface Props {
  open: boolean;
  onPick: (emojiId: string) => void;
  onClose: () => void;
  disabled: boolean;
}

/** 4x2 architectural tray with all 8 Washi Sumi stickers (keys 1-8). */
export default function EmojiTray({ open, onPick, onClose, disabled }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <>
      <div className="kyoto-emoji-scrim" onClick={onClose} />
      <div className="kyoto-emoji-tray" role="menu" aria-label="Sticker">
        {emojis.map((e) => (
          <button
            key={e.id}
            type="button"
            role="menuitem"
            className="kyoto-emoji-btn"
            disabled={disabled}
            onClick={() => onPick(e.id)}
            title={`${e.label} (${e.shortcut})`}
          >
            <img src={e.src} alt={e.label} draggable={false} />
            <span className="kyoto-emoji-key" aria-hidden="true">
              {e.shortcut}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
