import type { CSSProperties } from 'react';
import { useEmoteBar } from '../../cosmetics/loadoutStore';

interface TriggerProps {
  open: boolean;
  onToggle: () => void;
}

/**
 * Sticker trigger (portrait phone): its own quiet 38px button right of the hero status tile, so the tile itself
 * stays a calm, symmetric "name left, stack right" line.
 */
export function MobileStickerTrigger({ open, onToggle }: TriggerProps) {
  return (
    <button
      type="button"
      className={`m-sticker-btn ${open ? 'is-on' : ''}`}
      data-qa="sticker-trigger"
      data-sticker-zone
      aria-label={open ? 'Stickerauswahl schließen' : 'Stickerauswahl öffnen'}
      aria-haspopup="menu"
      aria-expanded={open}
      aria-controls={open ? 'm-sticker-menu' : undefined}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
    >
      <img src="/assets/emojis/cool.webp" alt="" draggable={false} />
    </button>
  );
}

interface TrayProps {
  cooling: boolean;
  onPick: (emojiId: string) => void;
  onClose: () => void;
  /** Bottom-centre anchors of the two wings (inline style of a `.pt-at`). */
  left: CSSProperties;
  right: CSSProperties;
}

/**
 * Phone sticker menu: two 2 x 2 wings on solid matte basalt in the free flanks left and right of the own hole
 * cards. Nothing of the table lies there (no opponent hand, no bet, no pot, no timer), so an open menu hides no
 * game information at 2 to 9 seats. A tap on a sticker sends it and closes the menu; the invisible click-away
 * layer behind it closes it on any tap elsewhere on the table.
 */
export default function MobileStickerTray({ cooling, onPick, onClose, left, right }: TrayProps) {
  const emojis = useEmoteBar();
  const half = Math.ceil(emojis.length / 2);
  const wing = (list: typeof emojis, side: 'left' | 'right', at: CSSProperties) => (
    <div className="pt-at m-z-tray" style={at} role="none">
      <div className={`m-tray is-${side}`} data-qa="sticker-tray" data-sticker-zone role="none">
        {list.map((e) => (
          <button
            key={e.id}
            type="button"
            role="menuitem"
            className="m-tray-item"
            data-qa="sticker-circle"
            data-sticker={e.id}
            disabled={cooling}
            aria-label={e.label}
            onClick={(ev) => {
              ev.stopPropagation();
              onPick(e.id);
            }}
          >
            <img src={e.src} alt="" draggable={false} />
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <>
      <div className="pt-at m-z-tray" style={left} aria-hidden>
        <div className="m-tray-away" data-qa="sticker-away" onPointerDown={onClose} />
      </div>
      <div
        className="m-tray-menu"
        id="m-sticker-menu"
        role="menu"
        aria-label="Sticker auswählen"
        onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}
      >
        {wing(emojis.slice(0, half), 'left', left)}
        {wing(emojis.slice(half), 'right', right)}
      </div>
    </>
  );
}
