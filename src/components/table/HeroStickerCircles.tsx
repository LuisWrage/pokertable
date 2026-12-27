import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEmoteBar } from '../../cosmetics/loadoutStore';
import { useMenuFocus } from '../../hooks/useMenuFocus';
import {
  STICKER_SAFE_BUFFER_PX,
  StickerHoverIntent,
  computeStickerLayout,
  computeStickerRow,
  safeZonePath,
  type Rect,
  type StickerLayout,
} from '../../utils/stickerMenu';

/** The hero's name circle lifts by this much while the menu is open (seats.css .is-sticker-open). */
const SEAT_OPEN_SCALE = 1.085;

/**
 * One controller per table: the seat circle, the safe zone and every sticker report enter / leave to it, so the
 * open state survives movement between targets and table updates.
 */
export function useStickerHoverIntent(open: boolean, setOpen: (open: boolean) => void) {
  const openRef = useRef(open);
  openRef.current = open;
  const setRef = useRef(setOpen);
  setRef.current = setOpen;
  const intent = useMemo(
    () => new StickerHoverIntent({ isOpen: () => openRef.current, setOpen: (o) => setRef.current(o) }),
    [],
  );
  useEffect(() => () => intent.dispose(), [intent]);
  useEffect(() => {
    if (!open) intent.cancel();
  }, [open, intent]);
  const enter = useCallback((e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') intent.enter();
  }, [intent]);
  const leave = useCallback((e: React.PointerEvent) => {
    // Movement and layout shifts never dismiss a menu opened by a click.
    if (e.pointerType === 'mouse') intent.cancel();
  }, [intent]);
  return { intent, enter, leave };
}

type StickerHover = ReturnType<typeof useStickerHoverIntent>;

/** Seat circle centre + radius in viewport px, without the open-state lift (read back out of the transform). */
function measureSeat(anchor: HTMLElement): { cx: number; cy: number; seatR: number } | null {
  const seat = anchor.querySelector<HTMLElement>('.kyoto-seat.is-hero');
  if (!seat) return null;
  const r = seat.getBoundingClientRect();
  if (r.width === 0) return null;
  let own = 1;
  const t = getComputedStyle(seat).transform;
  if (t && t !== 'none' && typeof DOMMatrix !== 'undefined') own = Math.hypot(new DOMMatrix(t).a, new DOMMatrix(t).b) || 1;
  return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, seatR: (r.width / own / 2) * SEAT_OPEN_SCALE };
}

function dockRects(): Rect[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.kyoto-action-dock'))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
}

/** Everything the row on a phone's side must stay clear of: other stools, the own cards, the action column. */
function rowObstacles(): Rect[] {
  return Array.from(document.querySelectorAll<HTMLElement>('.kyoto-stage .kyoto-seat:not(.is-hero) .kyoto-seat-body, .kyoto-stage .pt-cards--hero .kyoto-card, .kyoto-col, .kyoto-pre'))
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width > 0 && r.height > 0)
    .map((r) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom }));
}

interface Props {
  open: boolean;
  cooling: boolean;
  onPick: (emojiId: string) => void;
  /** The hero's stool anchor (holds the seat circle). */
  anchorRef: React.RefObject<HTMLElement | null>;
  hover: StickerHover;
}

interface Placed {
  layout: StickerLayout;
  cx: number;
  cy: number;
}

/**
 * Hero-only radial sticker menu. Rendered in a portal on document.body (z-index 95, position fixed), so nothing of
 * the table (seat circle, hole cards, rail, action dock, overflow clipping) can ever cover or cut it. The 8 stickers
 * sit outside the seat circle; near the bottom edge they spread as a crown over the seat (see utils/stickerMenu.ts).
 * Behind them an invisible safe zone (stroke through all sticker centres + 22px buffer) bridges the seat, the gaps
 * between stickers and slight overshoot, so clicks between adjacent stickers remain inside the menu.
 */
export default function HeroStickerCircles({ open, cooling, onPick, anchorRef, hover }: Props) {
  const emojis = useEmoteBar();
  const [placed, setPlaced] = useState<Placed | null>(null);

  const place = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const seat = measureSeat(anchor);
    if (!seat) return;
    const size = { viewportW: window.innerWidth, viewportH: window.innerHeight };
    const row = anchor.closest('.is-mobile-landscape') ? computeStickerRow({ ...seat, ...size, obstacles: rowObstacles() }) : null;
    const layout = row ?? computeStickerLayout({
      ...seat,
      ...size,
      obstacles: dockRects(),
    });
    setPlaced({ layout, cx: seat.cx, cy: seat.cy });
  }, [anchorRef]);

  useLayoutEffect(() => {
    if (!open) return;
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  const menuRef = useRef<HTMLDivElement>(null);
  useMenuFocus(menuRef, open && !!placed);

  if (typeof document === 'undefined') return null;
  const layout = placed?.layout;
  const strokeW = layout ? layout.size + STICKER_SAFE_BUFFER_PX * 2 : 0;

  return createPortal(
    <div ref={menuRef} className={`kyoto-sticker-menu ${open && layout ? 'is-open' : ''}${layout?.mode === 'row' ? ' is-row' : ''}`} data-qa="sticker-circles" aria-hidden={!open}>
      {placed && layout && (
        <>
          <svg className="kyoto-sticker-safe" width="100%" height="100%" aria-hidden>
            <path
              d={safeZonePath(layout, 0, 0)}
              data-qa="sticker-hit"
              fill="none"
              stroke="transparent"
              strokeWidth={strokeW}
              strokeLinecap="round"
              strokeLinejoin="round"
              onPointerEnter={hover.enter}
              onPointerLeave={hover.leave}
            />
          </svg>
          <div className="kyoto-sticker-ring" role="menu" aria-label="Sticker">
            {emojis.map((e, i) => {
              const p = layout.points[i];
              if (!p) return null;
              const style = {
                '--i': i,
                left: `${p.x}px`,
                top: `${p.y}px`,
                width: `${layout.size}px`,
                height: `${layout.size}px`,
                '--from-x': `${(placed.cx - p.x).toFixed(1)}px`,
                '--from-y': `${(placed.cy - p.y).toFixed(1)}px`,
              } as React.CSSProperties;
              return (
                <div key={e.id} className="kyoto-sticker-item" style={style}>
                  <button
                    type="button"
                    role="menuitem"
                    tabIndex={open ? 0 : -1}
                    className="kyoto-sticker-circle"
                    data-qa="sticker-circle"
                    data-sticker={e.id}
                    disabled={cooling}
                    title={`${e.label} (${e.shortcut})`}
                    aria-label={e.label}
                    onPointerEnter={hover.enter}
                    onPointerLeave={hover.leave}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      hover.intent.pick();
                      onPick(e.id);
                    }}
                  >
                    <span className="kyoto-sticker-disc">
                      <img src={e.src} alt="" draggable={false} />
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}
