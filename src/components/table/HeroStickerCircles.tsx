import { forwardRef, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import emojis from '../../config/emojis.json';

/**
 * Hero-only sticker circles: the 8 Washi Sumi stickers slide out of the right rim of the hero's own name circle
 * as single small round discs in two offset rows of four. No box, no frame, no blur.
 * Geometry (cqw of the 1440 stage, relative to the stool centre) keeps them left of the action dock.
 */
const STOOL_R = 3.7; // .kyoto-seat width 7.4cqw
const D = 2.45; // circle diameter
const GAP = 0.62;
const STEP = D + GAP;
const X0 = STOOL_R + 0.95 + D / 2;
const ROW_Y = D / 2 + 0.32;

export const STICKER_SLOTS = emojis.map((e, i) => {
  const row = i < 4 ? 0 : 1;
  const col = i % 4;
  const x = X0 + col * STEP + (row === 1 ? STEP / 2 : 0);
  const y = row === 0 ? -ROW_Y : ROW_Y;
  return { id: e.id, x, y };
});
// Stagger order: left to right by x.
const ORDER = [...STICKER_SLOTS].sort((a, b) => a.x - b.x).map((s) => s.id);
const rankOf = (id: string) => ORDER.indexOf(id);
const LAST_X = Math.max(...STICKER_SLOTS.map((s) => s.x)) + D / 2;

const EASE = [0.22, 1, 0.36, 1] as const;

/** Close delay after the pointer clearly left the zone; cancelled on re-entry. */
export const STICKER_CLOSE_MS = 140;

/** Hover intent for the hero's name circle + sticker zone: open on enter, close 140ms after leaving both. */
export function useStickerHover(open: boolean, onOpenChange: (open: boolean) => void) {
  const timer = useRef<number | null>(null);
  const cancel = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);
  const enter = useCallback(
    (e: React.PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      cancel();
      if (!open) onOpenChange(true);
    },
    [open, onOpenChange, cancel],
  );
  const leave = useCallback(
    (e: React.PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      cancel();
      timer.current = window.setTimeout(() => {
        timer.current = null;
        onOpenChange(false);
      }, STICKER_CLOSE_MS);
    },
    [onOpenChange, cancel],
  );
  return { enter, leave, cancel };
}

interface Props {
  open: boolean;
  cooling: boolean;
  onPick: (emojiId: string) => void;
  onZoneEnter: (e: React.PointerEvent) => void;
  onZoneLeave: (e: React.PointerEvent) => void;
}

const cq = (n: number) => `${n}cqw`;

const overlaps = (a: DOMRect, b: DOMRect) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

/**
 * Side of the stool the circles open to: right by default; mirrored to the left only when the right-hand zone would
 * run under the action dock, the pre-action toggles or the ranking (narrow phone landscape).
 */
function useSide(open: boolean, zone: React.RefObject<HTMLDivElement | null>): 'right' | 'left' {
  const [side, setSide] = useState<'right' | 'left'>('right');
  useLayoutEffect(() => {
    if (!open) return;
    const el = zone.current;
    const anchor = el?.parentElement;
    if (!el || !anchor) return;
    const z = el.getBoundingClientRect();
    // The circles themselves (zone minus the hover-bridge padding: 18px top / bottom, 10px stool side, 22px far side).
    const r = side === 'right'
      ? new DOMRect(z.left + 10, z.top + 18, z.width - 32, z.height - 36)
      : new DOMRect(z.left + 22, z.top + 18, z.width - 32, z.height - 36);
    const cx = anchor.getBoundingClientRect().left;
    // Right-hand rect (mirror the current one around the stool centre when it is on the left).
    const right = side === 'right' ? r : new DOMRect(2 * cx - r.right, r.top, r.width, r.height);
    const blockers = [...document.querySelectorAll('.kyoto-action-dock, .kyoto-leaderboard, .kyoto-pre')].map((b) => b.getBoundingClientRect());
    const next = blockers.some((b) => b.width > 0 && overlaps(right, b)) ? 'left' : 'right';
    if (next !== side) setSide(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return side;
}

const HeroStickerCircles = forwardRef<HTMLDivElement, Props>(function HeroStickerCircles(
  { open, cooling, onPick, onZoneEnter, onZoneLeave },
  ref,
) {
  const reduce = useReducedMotion();
  const zoneRef = useRef<HTMLDivElement | null>(null);
  const setRefs = (el: HTMLDivElement | null) => {
    zoneRef.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  };
  const side = useSide(open, zoneRef);
  const left = side === 'left';
  return (
    <div
      ref={setRefs}
      className={`kyoto-sticker-zone ${open ? 'is-open' : ''} is-${side}`}
      role="menu"
      aria-label="Sticker"
      aria-hidden={!open}
      data-qa="sticker-circles"
      // Hover bridge: 10px into the stool rim -> last sticker + 22px, 18px above / below the circles (mirrored on the left).
      style={{
        left: left ? `calc(${cq(-LAST_X)} - 22px)` : `calc(${cq(STOOL_R)} - 10px)`,
        top: `calc(${cq(-ROW_Y - D / 2)} - 18px)`,
        width: `calc(${cq(LAST_X - STOOL_R)} + 32px)`,
        height: `calc(${cq(2 * (ROW_Y + D / 2))} + 36px)`,
      }}
      onPointerEnter={onZoneEnter}
      onPointerLeave={onZoneLeave}
    >
      {emojis.map((e, i) => {
        const slot = STICKER_SLOTS[i]!;
        const rank = rankOf(e.id);
        const shown = { opacity: 1, x: '0px', scale: 1 };
        const hidden = { opacity: 0, x: left ? '18px' : '-18px', scale: 0.45 };
        return (
          <motion.button
            key={e.id}
            type="button"
            role="menuitem"
            tabIndex={open ? 0 : -1}
            className="kyoto-sticker-circle"
            data-qa="sticker-circle"
            disabled={cooling}
            title={`${e.label} (${e.shortcut})`}
            aria-label={e.label}
            style={{
              // Centre relative to the zone's origin (stool rim - 10px, top - 18px).
              left: left ? `calc(${cq(LAST_X - slot.x - D / 2)} + 22px)` : `calc(${cq(slot.x - STOOL_R - D / 2)} + 10px)`,
              top: `calc(${cq(slot.y + ROW_Y)} + 18px)`,
              width: cq(D),
              height: cq(D),
            }}
            initial={false}
            animate={open ? shown : hidden}
            transition={
              reduce
                ? { duration: 0.12 }
                : open
                  ? { duration: 0.26, ease: EASE, delay: rank * 0.028 }
                  : { duration: 0.21, ease: EASE, delay: (ORDER.length - 1 - rank) * 0.02 }
            }
            onClick={() => onPick(e.id)}
          >
            <span className="kyoto-sticker-disc">
              <img src={e.src} alt="" draggable={false} />
            </span>
          </motion.button>
        );
      })}
    </div>
  );
});

export default HeroStickerCircles;
