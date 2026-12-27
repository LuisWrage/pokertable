import { useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useDialog } from '../../hooks/useDialog';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import { DUR, EASE } from './motion';
import Window from './Window';

interface Props {
  open: boolean;
  /** The question. */
  title: ReactNode;
  /** One sentence that helps to answer it, or a short form. */
  children?: ReactNode;
  /** Two buttons at most, the yellow one first: it is the safe choice ("Hier bleiben") and has the focus. The other one is
      `quiet`, or `danger` where nothing can be undone. */
  actions?: ReactNode;
  /** Escape and a press beside the window. */
  onClose: () => void;
  /** Shows a cross at the top right. */
  closable?: boolean;
  /** A press beside the window does nothing: closing it leads away from the table. Escape still does. */
  firm?: boolean;
  /** Comes over whatever window is open already. */
  onTop?: boolean;
  className?: string;
  qa?: string;
}

/**
 * One question with the floor darkened behind it: at the bottom of a phone, where the thumb is, else in the middle.
 * It hangs on the body, so nothing it is asked from can clip it or lie over it.
 */
export default function Dialog({ open, title, children, actions, onClose, closable, firm, onTop, className, qa }: Props) {
  const panel = useRef<HTMLElement>(null);
  const calm = useReducedMotion();
  useDialog(panel, open, onClose, '.ui-actions > .is-main:not(:disabled)');
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          className={`ui-scrim is-dialog${onTop ? ' is-on-top' : ''}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1, transition: { duration: calm ? DUR.calm : DUR.enter, ease: EASE.out } }}
          exit={{ opacity: 0, transition: { duration: calm ? DUR.calm : DUR.leave, ease: EASE.in } }}
          onClick={(e) => !firm && e.target === e.currentTarget && onClose()}
        >
          <motion.div
            className="ui-dialog"
            initial={{ y: calm ? 0 : 24 }}
            animate={{ y: 0, transition: { duration: DUR.enter, ease: EASE.out } }}
            exit={{ y: calm ? 0 : 16, transition: { duration: DUR.leave, ease: EASE.in } }}
          >
            <Window title={title} actions={actions} onClose={closable ? onClose : undefined} className={className} ref={panel} role="dialog" aria-modal="true" tabIndex={-1} data-qa={qa}>
              {children}
            </Window>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
