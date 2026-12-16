import type { CSSProperties } from 'react';
import emojis from '../../config/emojis.json';

/** Upper half fan: 8 discs over 196deg, centred straight up (never below the stool, never cut off by the dock). */
export const FAN_SPAN_DEG = 196;

export function fanUnit(i: number, count = 8): { x: number; y: number } {
  const start = -90 - FAN_SPAN_DEG / 2;
  const deg = start + (count > 1 ? (i * FAN_SPAN_DEG) / (count - 1) : FAN_SPAN_DEG / 2);
  const rad = (deg * Math.PI) / 180;
  return { x: Math.cos(rad), y: Math.sin(rad) };
}

interface Props {
  open: boolean;
  cooling: boolean;
  onPick: (emojiId: string) => void;
}

/** Phone sticker menu: a tap on the hero's own stool opens the 8 Washi stickers as a fan above it; a tap sends. */
export default function MobileStickerFan({ open, cooling, onPick }: Props) {
  return (
    <div className={`m-sticker-fan ${open ? 'is-open' : ''}`} data-qa="sticker-circles" aria-hidden={!open}>
      <div role="menu" aria-label="Sticker">
        {emojis.map((e, i) => {
          const u = fanUnit(i, emojis.length);
          const style = { '--i': i, '--ux': u.x.toFixed(4), '--uy': u.y.toFixed(4) } as CSSProperties;
          return (
            <button
              key={e.id}
              type="button"
              role="menuitem"
              tabIndex={open ? 0 : -1}
              className="m-sticker"
              data-qa="sticker-circle"
              data-sticker={e.id}
              style={style}
              disabled={cooling || !open}
              aria-label={e.label}
              onClick={(ev) => {
                ev.stopPropagation();
                onPick(e.id);
              }}
            >
              <img src={e.src} alt="" draggable={false} />
            </button>
          );
        })}
      </div>
    </div>
  );
}
