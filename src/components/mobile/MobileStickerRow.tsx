import { tick } from '#platform/phone';
import { useEffect, useImperativeHandle, useRef, useState, type PointerEvent as ReactPointerEvent, type Ref, type RefObject } from 'react';
import { motion, useIsPresent, type Variants } from 'framer-motion';
import { useMenuFocus } from '../../hooks/useMenuFocus';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { useEmoteBar } from '../../cosmetics/loadoutStore';
import {
  FLIGHT_MS, LANDED_FADE_MS, LANDED_HOLD_MS, ROW_GAP_PX, ROW_H_PX, ROW_TILT, rowWidth, stickerAt, swellAt,
} from '../../utils/stickerRow';
import Icon from '../ui/Icon';
import { DUR } from '../ui/motion';

/** What the trigger tells the open row while the finger that opened it is still down. */
export interface StickerRowHandle {
  track: (x: number, y: number) => void;
  /** The finger let go: sends the sticker it holds, if any. */
  release: (x: number, y: number) => void;
  cancel: () => void;
}

/** Hold this long (or move this far) on the trigger, and the row opens under the same finger. */
const HOLD_MS = 180;
const SLIDE_PX = 10;
/** A second tap that was meant for the trigger never lands on a sticker that has just arrived. */
const TAP_GUARD_MS = 240;

interface TriggerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  row: RefObject<StickerRowHandle | null>;
}

/**
 * Sticker trigger (portrait phone): a bare line icon right of the own stool, like the icons in the top line. A tap
 * opens and closes the row; press and slide picks a sticker in one movement.
 */
export function MobileStickerTrigger({ open, onOpenChange, row }: TriggerProps) {
  const press = useRef<{ id: number; x: number; y: number; timer: number; sliding: boolean } | null>(null);
  const swallowClick = useRef(false);
  const end = () => {
    if (press.current) window.clearTimeout(press.current.timer);
    press.current = null;
  };
  useEffect(() => end, []);
  const slide = () => {
    const p = press.current;
    if (!p || p.sliding) return;
    p.sliding = true;
    swallowClick.current = true;
    onOpenChange(true);
  };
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
      onPointerDown={(e) => {
        swallowClick.current = false;
        if (open || !e.isPrimary) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        press.current = { id: e.pointerId, x: e.clientX, y: e.clientY, sliding: false, timer: window.setTimeout(slide, HOLD_MS) };
      }}
      onPointerMove={(e) => {
        const p = press.current;
        if (!p || p.id !== e.pointerId) return;
        if (!p.sliding && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLIDE_PX) slide();
        // Only a finger that has left the trigger is choosing; resting on it just opened the row.
        if (p.sliding && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLIDE_PX) row.current?.track(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        const p = press.current;
        end();
        if (p?.sliding && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLIDE_PX) row.current?.release(e.clientX, e.clientY);
      }}
      onPointerCancel={() => {
        end();
        row.current?.cancel();
      }}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation();
        if (swallowClick.current) {
          swallowClick.current = false;
          return;
        }
        onOpenChange(!open);
      }}
    >
      <span className="m-sticker-face"><Icon name="face" size={24} /></span>
      <span className="m-sticker-close"><Icon name="close" size={24} /></span>
    </button>
  );
}

interface RowProps {
  cooling: boolean;
  onPick: (emojiId: string) => void;
  /** The sent sticker has reached its spot at the table. */
  onLand: () => void;
  ref?: Ref<StickerRowHandle>;
}

interface Start {
  /** Trigger centre relative to the row's left edge and centre line (px). */
  x: number;
  y: number;
  width: number;
  /** Way of a sent sticker from the row's centre line up to its spot beside the own cards, and its size there. */
  land: { x: number; y: number; size: number };
}

/** Where the stickers come from and go to: measured once, before the row takes its place. */
function measureStart(count: number): Start {
  const zone = document.querySelector('.m-dock-zone')?.getBoundingClientRect();
  const vw = window.innerWidth;
  const width = rowWidth(vw - 4, count);
  const left = (vw - width) / 2;
  const line = (zone?.top ?? window.innerHeight - 70) - ROW_GAP_PX - ROW_H_PX / 2;
  const mid = (sel: string) => {
    const r = document.querySelector(sel)?.getBoundingClientRect();
    return r ? { x: r.left + r.width / 2 - left, y: r.top + r.height / 2 - line, size: r.width } : { x: width / 2, y: 0, size: 0 };
  };
  const { x, y } = mid('[data-qa="sticker-trigger"]');
  return { x, y, width, land: mid('[data-sticker-land]') };
}

const OUT = [0.22, 1, 0.36, 1] as const;
/** The table's own curve while it makes room (--ease-lift), and its head start: the own stool has to leave the line first. */
const LIFT = [0.4, 0, 0.2, 1] as const;
const HEAD_START_S = 0.09;
const FAN_S = 0.38;
/** Size of a sticker in the row (.m-sticker-art). */
const ART_PX = 40;

/**
 * The phone's sticker menu: one line of bare stickers above the action buttons. No tray, no box; the table lifts
 * by the height of the line (`useStageLift`), so the open menu covers nothing of the game at 2 to 9 seats.
 *
 * The stickers fan out of the trigger on a curve and come to rest slightly tilted. Under a finger they swell like
 * a wave, so the chosen one is visible beside the thumb; letting go sends it, letting go off the line sends
 * nothing. The sent sticker flies to its place at the table while the others fade, and the table sticker takes over
 * there unseen (`MobileStickerBubble`).
 */
export default function MobileStickerRow({ cooling, onPick, onLand, ref }: RowProps) {
  const emojis = useEmoteBar();
  const reduce = useReducedMotion();
  const n = emojis.length;
  const [start] = useState(() => measureStart(n));
  const rowRef = useRef<HTMLDivElement>(null);
  useMenuFocus(rowRef, useIsPresent());
  /** The first frame that shows the row. It opens where the trigger just was, so the second half of a double tap lands on it. */
  const shownAt = useRef(Infinity);
  useEffect(() => {
    const frame = requestAnimationFrame((t) => { shownAt.current = t; });
    return () => cancelAnimationFrame(frame);
  }, []);
  const held = useRef<number | null>(null);
  const finger = useRef<number | null>(null);
  /** A finger or the mouse is at work: its choice is made on release, the click that follows says nothing new. */
  const pointed = useRef(false);
  const landed = useRef(false);

  const paint = (x: number | null, active: number | null) => {
    const row = rowRef.current;
    if (!row) return;
    const box = row.getBoundingClientRect();
    row.querySelectorAll<HTMLElement>('.m-sticker-art').forEach((el, i) => {
      const s = x === null || active === null ? 1 : swellAt(box, n, i, x);
      el.style.transform = s === 1 ? '' : `translateY(${(-(s - 1) * 46).toFixed(1)}px) scale(${s.toFixed(3)})`;
      el.parentElement?.classList.toggle('is-held', i === active);
    });
  };
  const track = (x: number, y: number) => {
    const row = rowRef.current;
    if (!row || cooling) return;
    const i = stickerAt(row.getBoundingClientRect(), n, x, y);
    if (i !== null && i !== held.current) tick();
    held.current = i;
    paint(x, i);
  };
  const cancel = () => {
    finger.current = null;
    held.current = null;
    paint(null, null);
  };
  const pick = (i: number | null) => {
    const e = i === null ? undefined : emojis[i];
    if (!e || cooling) return;
    onPick(e.id);
  };
  const release = (x: number, y: number) => {
    track(x, y);
    const i = held.current;
    cancel();
    pick(i);
  };
  useImperativeHandle(ref, () => ({ track, release, cancel }));

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointed.current = true;
    if (!e.isPrimary || performance.now() - shownAt.current < TAP_GUARD_MS) return;
    finger.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    track(e.clientX, e.clientY);
  };

  const slot = start.width / Math.max(1, n);
  const variantsOf = (i: number): Variants => {
    const cx = (i + 0.5) * slot;
    const tilt = ROW_TILT[i % ROW_TILT.length] ?? 0;
    if (reduce) return { from: { opacity: 0 }, rest: { opacity: 1, rotate: tilt, transition: { duration: DUR.calm } }, gone: { opacity: 0, transition: { duration: DUR.calm } } };
    // The nearest sticker leaves the trigger first.
    const delay = HEAD_START_S + (Math.abs(cx - start.x) / slot) * 0.018;
    return {
      from: { opacity: 0, x: start.x - cx, y: start.y, scale: 0.5, rotate: tilt * 6 },
      rest: {
        opacity: 1, x: 0, y: 0, scale: 1, rotate: tilt,
        // Down and sideways run on two curves of one length: the way is an arc, not a straight line.
        transition: {
          delay, duration: FAN_S, ease: LIFT,
          y: { delay, duration: FAN_S, ease: OUT },
          opacity: { delay, duration: DUR.snap },
        },
      },
      gone: (picked: string | null) =>
        picked === emojis[i]?.id
          ? {
              x: start.land.x - cx, y: start.land.y, scale: (start.land.size || ART_PX) / ART_PX, rotate: 0, opacity: 0,
              transition: {
                duration: FLIGHT_MS / 1000, ease: OUT,
                y: { duration: FLIGHT_MS / 1000, ease: [0.4, 0, 0.2, 1] },
                opacity: { delay: (FLIGHT_MS + LANDED_HOLD_MS) / 1000, duration: LANDED_FADE_MS / 1000 },
              },
            }
          : { y: 12, scale: 0.86, opacity: 0, transition: { duration: DUR.release, ease: LIFT } },
    };
  };

  return (
    <motion.div
      ref={rowRef}
      className={`m-sticker-row${cooling ? ' is-cooling' : ''}`}
      id="m-sticker-menu"
      role="menu"
      aria-label="Sticker auswählen"
      data-qa="sticker-tray"
      data-sticker-zone
      style={{ width: start.width, height: ROW_H_PX }}
      initial="from"
      animate="rest"
      exit="gone"
      onPointerDown={onDown}
      onPointerMove={(e) => { if (finger.current === e.pointerId) track(e.clientX, e.clientY); }}
      onPointerUp={(e) => { if (finger.current === e.pointerId) release(e.clientX, e.clientY); }}
      onPointerCancel={cancel}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const all = [...e.currentTarget.querySelectorAll<HTMLElement>('button')];
        all[(all.indexOf(document.activeElement as HTMLElement) + step + all.length) % all.length]?.focus();
      }}
    >
      {emojis.map((e, i) => (
        <motion.button
          key={e.id}
          type="button"
          role="menuitem"
          className="m-sticker-item"
          data-qa="sticker-circle"
          data-sticker={e.id}
          disabled={cooling}
          aria-label={e.label}
          variants={variantsOf(i)}
          onUpdate={({ y }) => {
            // Only the sent sticker ever gets up there (the finger's swell moves the picture inside).
            if (landed.current || Number(y) > start.land.y + 0.5) return;
            landed.current = true;
            onLand();
          }}
          onClick={(ev) => {
            // The way in for keyboard and screen reader.
            if (ev.detail === 0 || !pointed.current) pick(i);
          }}
        >
          <img className="m-sticker-art" src={e.src} alt="" draggable={false} />
        </motion.button>
      ))}
    </motion.div>
  );
}
