import { useEffect, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import type { ServerError } from '../../hooks/useRoomConnection';
import { DUR } from '../../config/motion';

interface Props {
  /** No table yet. A connection lost at the table is told in the status line, in place of a turn that may be over. */
  connecting: boolean;
  errors: ServerError[];
  dismissError: (key: string) => void;
  /** Neutral confirmation (e.g. invite link copied, staged chips below the minimum), shown first in the stack. */
  notice?: string | null;
  /** Changes when the same notice text is raised again, so it is re-announced. */
  noticeKey?: string | number;
  /** Plates of friends and parties, below everything about this table. */
  children?: ReactNode;
}

const TOAST_MS = 5000;
const MAX_TOASTS = 3;

function Toast({ err, onDismiss }: { err: ServerError; onDismiss: (key: string) => void }) {
  useEffect(() => {
    const id = window.setTimeout(() => onDismiss(err.key), TOAST_MS);
    return () => window.clearTimeout(id);
  }, [err.key, onDismiss]);
  return (
    <motion.button
      type="button"
      layout
      className="hud-toast"
      onClick={() => onDismiss(err.key)}
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ duration: DUR.window }}
    >
      {err.message}
    </motion.button>
  );
}

/** Top-centre stack: notice, connection plate plus up to 3 error toasts (auto-dismiss after 5 s). */
export default function ToastStack({ connecting, errors, dismissError, notice, noticeKey, children }: Props) {
  const shown = errors.slice(-MAX_TOASTS);
  return (
    <div className="hud-top-center" aria-live="polite">
      {notice && (
        <div className="kyoto-toast" key={noticeKey} data-qa="notice-toast">
          {notice}
        </div>
      )}
      {connecting && <div className="hud-conn">Verbinde mit dem Tisch …</div>}
      <AnimatePresence initial={false}>
        {shown.map((e) => (
          <Toast key={e.key} err={e} onDismiss={dismissError} />
        ))}
      </AnimatePresence>
      {children}
    </div>
  );
}
