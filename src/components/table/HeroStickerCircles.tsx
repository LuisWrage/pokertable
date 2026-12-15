import { useCallback, useEffect, useRef } from 'react';
import emojis from '../../config/emojis.json';

/**
 * Hero-only radial sticker orbit: the 8 Washi Sumi stickers sit as single round discs on a full circle around the
 * hero's own name circle, every 45deg clockwise from -67.5deg (about 1 o'clock), so no disc sits on 6 o'clock.
 * Rendered inside the hero's stool anchor below the stool (z 1 < stool z 2): the discs glide out from behind the
 * hinoki rim and back behind it. Radius and disc size live in CSS (--orbit-r / --orbit-d, kyoto-ingame.css).
 */
export const ORBIT_START_DEG = -67.5;
export const ORBIT_STEP_DEG = 45;

/** Unit vector of sticker i on the orbit (clockwise in screen space: +y points down). */
export function orbitUnit(i: number): { x: number; y: number; deg: number } {
  const deg = ORBIT_START_DEG + i * ORBIT_STEP_DEG;
  const rad = (deg * Math.PI) / 180;
  return { x: Math.cos(rad), y: Math.sin(rad), deg };
}

/** Close tolerance after the mouse left the outer hit circle; cancelled on immediate re-entry. */
export const STICKER_CLOSE_MS = 130;

/**
 * Mouse leave intent for the open orbit: leaving the outer hit circle (name circle + 8 discs + 20px) starts a
 * 130ms timer that collapses the ring; re-entering cancels it. Hovering never opens the menu.
 */
export function useOrbitHover(open: boolean, onOpenChange: (open: boolean) => void) {
  const timer = useRef<number | null>(null);
  const cancel = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);
  useEffect(() => {
    if (!open) cancel();
  }, [open, cancel]);
  const enter = useCallback(
    (e: React.PointerEvent) => {
      if (e.pointerType === 'mouse') cancel();
    },
    [cancel],
  );
  const leave = useCallback(
    (e: React.PointerEvent) => {
      if (e.pointerType !== 'mouse' || !open) return;
      cancel();
      timer.current = window.setTimeout(() => {
        timer.current = null;
        onOpenChange(false);
      }, STICKER_CLOSE_MS);
    },
    [open, onOpenChange, cancel],
  );
  return { enter, leave, cancel };
}

interface Props {
  open: boolean;
  cooling: boolean;
  onPick: (emojiId: string) => void;
}

const fx = (n: number) => n.toFixed(5);

export default function HeroStickerCircles({ open, cooling, onPick }: Props) {
  return (
    <div className={`kyoto-sticker-orbit ${open ? 'is-open' : ''}`} data-qa="sticker-circles" aria-hidden={!open}>
      {/* Outer hit circle: keeps the ring open while the mouse is anywhere between stool, gaps and discs. */}
      <span className="kyoto-orbit-hit" data-qa="sticker-hit" aria-hidden />
      <div className="kyoto-orbit-ring" role="menu" aria-label="Sticker">
        {emojis.map((e, i) => {
          const u = orbitUnit(i);
          const style = {
            '--i': i,
            '--ox': `calc(var(--orbit-r) * ${fx(u.x)})`,
            '--oy': `calc(var(--orbit-r) * ${fx(u.y)})`,
          } as React.CSSProperties;
          return (
            <div key={e.id} className="kyoto-orbit-item" style={style}>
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
                onClick={(ev) => {
                  ev.stopPropagation();
                  onPick(e.id);
                }}
              >
                <img src={e.src} alt="" draggable={false} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
