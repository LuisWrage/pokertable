import { useEffect, useRef, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import emojis from '../../config/emojis.json';
import HudIcon from './HudIcon';

interface Props {
  /** Hand-strength plate (HandReadout) while the hero holds live cards, otherwise null. */
  hand: ReactNode;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (emojiId: string) => void;
  /** Sticker cooldown running: picks are ignored for a moment. */
  cooling: boolean;
  /** Last sticker the hero sent (shown in mini format on the trigger). */
  lastStickerId: string | null;
}

/** Desktop hover-open delay, so a pointer passing by does not open the strip. */
const HOVER_OPEN_MS = 120;
const HOVER_CLOSE_MS = 260;

/**
 * Hero micro bar under the hero's hole cards: hand-strength plate + a quiet sticker trigger. One click (or a short
 * hover with a mouse) unfolds all 8 Washi Sumi stickers as one horizontal strip next to the bar (4x2 on narrow
 * screens); a pick sends at once and folds the strip away. The trigger stays put when the hero has folded.
 * Shortcuts E (toggle) and 1-8 (send) live in RoomShell.
 */
export default function HeroMicroBar({ hand, open, onOpenChange, onPick, cooling, lastStickerId }: Props) {
  const reduce = useReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);
  const hoverOpened = useRef(false);
  const last = lastStickerId ? emojis.find((e) => e.id === lastStickerId) ?? null : null;

  const clearTimer = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clearTimer, []);

  // Escape or a press anywhere outside closes the strip.
  useEffect(() => {
    if (!open) {
      hoverOpened.current = false;
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onOpenChange(false);
    };
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) onOpenChange(false);
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [open, onOpenChange]);

  const onEnter = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    clearTimer();
    if (open) return;
    timer.current = window.setTimeout(() => {
      hoverOpened.current = true;
      onOpenChange(true);
    }, HOVER_OPEN_MS);
  };
  const onLeave = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    clearTimer();
    // Only a strip that hover opened closes on leave; a clicked-open strip waits for a pick / outside press.
    if (open && hoverOpened.current) timer.current = window.setTimeout(() => onOpenChange(false), HOVER_CLOSE_MS);
  };

  return (
    <div className="kyoto-hero-bar" ref={rootRef} data-qa="hero-bar">
      <div className="kyoto-hero-bar-hand">{hand}</div>
      <div className="kyoto-hero-bar-sticker" onPointerEnter={onEnter} onPointerLeave={onLeave}>
        <button
          type="button"
          className={`kyoto-sticker-trigger ${open ? 'is-open' : ''} ${cooling ? 'is-cooling' : ''}`}
          data-qa="sticker-trigger"
          onClick={() => {
            clearTimer();
            hoverOpened.current = false;
            onOpenChange(!open);
          }}
          aria-label="Sticker senden"
          aria-haspopup="menu"
          aria-expanded={open}
          title="Sticker senden (E)"
        >
          {last ? <img src={last.src} alt="" draggable={false} /> : <HudIcon name="sticker" size={15} />}
        </button>
        <AnimatePresence>
          {open && (
            <motion.div
              className="kyoto-sticker-strip"
              role="menu"
              aria-label="Sticker"
              data-qa="sticker-strip"
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              {emojis.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  role="menuitem"
                  className="kyoto-sticker-pick"
                  disabled={cooling}
                  onClick={() => onPick(e.id)}
                  title={`${e.label} (${e.shortcut})`}
                >
                  <img src={e.src} alt={e.label} draggable={false} />
                  <span className="kyoto-sticker-key" aria-hidden="true">
                    {e.shortcut}
                  </span>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
