import emojis from '../../config/emojis.json';

/** 4 x 2 grid of 48px touch targets. */
export const TRAY_COLUMNS = 4;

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
      aria-label="Sticker senden"
      aria-haspopup="menu"
      aria-expanded={open}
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
}

/**
 * Phone sticker menu: a compact floating 4 x 2 tray on solid matte basalt, centred above the hero status tile and
 * always above the hero's hole cards (z-index 90). A tap on a sticker sends it and closes the tray; the invisible
 * click-away layer behind it closes it on any tap elsewhere on the table.
 */
export default function MobileStickerTray({ cooling, onPick, onClose }: TrayProps) {
  return (
    <>
      <div className="m-tray-away" data-qa="sticker-away" aria-hidden onPointerDown={onClose} />
      <div className="m-tray" data-qa="sticker-tray" data-sticker-zone role="menu" aria-label="Sticker">
        {emojis.map((e) => (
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
    </>
  );
}
