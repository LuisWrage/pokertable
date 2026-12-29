import { useRef, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useDialog } from '../../hooks/useDialog';
import { DUR, EASE_GLIDE } from '../../config/motion';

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
  const panelRef = useRef<HTMLElement>(null);
  useDialog(panelRef, open, onClose);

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
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={sheet ? { y: '100%' } : { x: '100%' }}
            animate={sheet ? { y: 0 } : { x: 0 }}
            exit={sheet ? { y: '100%' } : { x: '100%' }}
            transition={{ type: 'tween', duration: DUR.sheet, ease: EASE_GLIDE }}
          >
            <header className="hud-drawer-head">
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
      )}
    </AnimatePresence>
  );
}
