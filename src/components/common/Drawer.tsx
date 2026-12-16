import { useEffect, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

interface Props {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Pinned to the bottom of the panel, outside the scrolling body. */
  footer?: ReactNode;
  /** Phone layout: full-width bottom sheet (slides up) instead of the right side panel. */
  sheet?: boolean;
}

export default function Drawer({ open, title, onClose, children, footer, sheet = false }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="hud-drawer-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
          />
          <motion.aside
            className={`hud-drawer kyoto-drawer-panel${sheet ? ' is-sheet' : ''}`}
            role="dialog"
            aria-label={title}
            initial={sheet ? { y: '100%' } : { x: '100%' }}
            animate={sheet ? { y: 0 } : { x: 0 }}
            exit={sheet ? { y: '100%' } : { x: '100%' }}
            transition={{ type: 'tween', duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
          >
            <header className="hud-drawer-head">
              <h2>{title}</h2>
              <button type="button" className="hud-btn hud-btn--quiet hud-btn--sm" onClick={onClose}>
                Schließen
              </button>
            </header>
            <div className="hud-drawer-body">{children}</div>
            {footer && <footer className="kyoto-drawer-foot">{footer}</footer>}
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
