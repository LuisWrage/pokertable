import type { ReactNode } from 'react';
import { AnimatePresence } from 'framer-motion';
import type { ServerError } from '../../hooks/useRoomConnection';
import Toast from '../ui/Toast';

interface Props {
  errors: ServerError[];
  dismissError: (key: string) => void;
  /** The invite link has just been copied. */
  copied: boolean;
  /** One line about what the player just tried (staged chips below the minimum, no other table). */
  notice?: string | null;
  /** Changes when the same notice text is raised again, so it is re-announced. */
  noticeKey?: string | number;
  /** Plates of friends and parties, below everything about this table. */
  children?: ReactNode;
}

const MAX_TOASTS = 3;

/** One place under the status line for everything that comes and goes by itself. */
export default function ToastStack({ errors, dismissError, copied, notice, noticeKey, children }: Props) {
  return (
    <div className="hud-top-center ui-toasts" aria-live="polite">
      <AnimatePresence initial={false}>
        {notice && (
          <Toast key={`notice-${noticeKey ?? ''}`} tone="warn" qa="notice-toast">
            {notice}
          </Toast>
        )}
        {copied && (
          <Toast key="copied" tone="good" icon="link">
            Link kopiert
          </Toast>
        )}
        {errors.slice(-MAX_TOASTS).map((e) => (
          <Toast key={e.key} tone="bad" onGone={() => dismissError(e.key)}>
            {e.message}
          </Toast>
        ))}
      </AnimatePresence>
      {children}
    </div>
  );
}
