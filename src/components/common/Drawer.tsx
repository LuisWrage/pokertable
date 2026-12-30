import { useEffect, useRef, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { AnimatePresence, animate, motion, useDragControls, useIsPresent, useMotionValue, useTransform } from 'framer-motion';
import { useDialog } from '../../hooks/useDialog';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { DRAWER, FADE, SHEET } from '../../config/motion';

interface Props {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Pinned to the bottom of the panel, outside the scrolling body. */
  footer?: ReactNode;
  /** Phone layout: full-width bottom sheet (slides up, can be pulled down) instead of the right side panel. */
  sheet?: boolean;
}

/** A sheet let go this far down, as a share of its height, closes. */
const CLOSES_FROM = 1 / 3;
/** So does a flick downwards of this speed (px per second). One back up keeps it open. */
const FLICK = 500;

export default function Drawer({ open, ...rest }: Props) {
  const panelRef = useRef<HTMLElement>(null);
  useDialog(panelRef, open, rest.onClose);

  return <AnimatePresence>{open && <Panel key="panel" {...rest} panelRef={panelRef} />}</AnimatePresence>;
}

function Panel({ title, onClose, children, footer, sheet = false, panelRef }: Omit<Props, 'open'> & { panelRef: RefObject<HTMLElement | null> }) {
  /** False while it goes: then nothing on it answers a finger any more. */
  const present = useIsPresent();
  const still = useReducedMotion();
  const pulls = useDragControls();
  // One value for coming, pulling and going, so each takes over from where the other one is.
  const y = useMotionValue<number | string>(sheet && !still ? SHEET.initial.y : 0);
  // The room behind gets lighter by the share the sheet has gone down.
  const dim = useTransform(y, (at) => 1 - (typeof at === 'string' ? parseFloat(at) / 100 : at / (panelRef.current?.offsetHeight || Infinity)));
  const way = still ? FADE : sheet ? SHEET : DRAWER;
  const dimsWithSheet = sheet && !still;
  const pointerEvents = present ? undefined : 'none';

  // A sheet that goes anyway is not sent anywhere else by a finger that still lies on it.
  const held = useRef<AbortController | null>(null);
  useEffect(() => () => held.current?.abort(), [present]);

  const grab = (down: ReactPointerEvent) => {
    // The close button is no handle.
    if (!down.isPrimary || down.button !== 0 || (down.target as Element).closest('button')) return;
    pulls.start(down);
    // Framer stops whatever moves as soon as the finger is down, pulled or not, so every lift says where the sheet goes.
    // Listening after framer does, this has the last word.
    held.current?.abort();
    const heard = new AbortController();
    held.current = heard;
    const lift = (up: PointerEvent) => {
      if (up.pointerId !== down.pointerId) return;
      heard.abort();
      const at = Number(y.get());
      const speed = y.getVelocity();
      const height = panelRef.current?.offsetHeight ?? 0;
      // A cancelled pointer only ever slides back.
      const closes = up.type === 'pointerup' && at > 0 && (speed > FLICK || (speed >= 0 && at > height * CLOSES_FROM));
      if (!closes) void animate(y, 0, still ? { duration: 0 } : SHEET.animate.transition);
      else if (still) onClose();
      // Goes on from where the finger let go, and can still be caught on the way.
      else void animate(y, height, { ...SHEET.exit.transition, onComplete: onClose });
    };
    window.addEventListener('pointerup', lift, { capture: true, signal: heard.signal });
    window.addEventListener('pointercancel', lift, { capture: true, signal: heard.signal });
  };

  return (
    <>
      <motion.div
        className="hud-drawer-scrim"
        {...(dimsWithSheet ? {} : FADE)}
        style={dimsWithSheet ? { opacity: dim, pointerEvents } : { pointerEvents }}
        onClick={onClose}
      />
      <motion.aside
        className={`hud-drawer kyoto-drawer-panel${sheet ? ' is-sheet' : ''}`}
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        {...way}
        style={sheet ? { y, pointerEvents } : { pointerEvents }}
        drag={sheet ? 'y' : false}
        dragControls={pulls}
        dragListener={false}
        dragConstraints={{ top: 0 }}
        dragElastic={0}
        dragMomentum={false}
      >
        <header className="hud-drawer-head" onPointerDown={sheet ? grab : undefined}>
          {sheet && <span className="kd-grip" aria-hidden="true" />}
          <h2 className="kd-title">{title}</h2>
          <button type="button" className="kd-close" aria-label="Schließen" onClick={onClose}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
              <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
          </button>
        </header>
        <div className="hud-drawer-body">{children}</div>
        {footer && <footer className="kyoto-drawer-foot">{footer}</footer>}
      </motion.aside>
    </>
  );
}
