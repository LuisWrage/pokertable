import { useRef, type ReactNode } from 'react';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { useDialog } from '../../hooks/useDialog';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import IconButton from '../ui/IconButton';
import { DUR, EASE } from '../ui/motion';

interface Props {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Stands below the title while the rest scrolls, in the air that is there: nothing moves when it comes or goes. */
  pinned?: ReactNode;
  /** Pinned to the bottom of the panel, outside the scrolling body. */
  footer?: ReactNode;
  /** Phone layout: full-width sheet from below instead of the panel on the right. */
  sheet?: boolean;
}

/** Pulled down this far, or flicked this fast (px/s), the sheet closes. */
const PULL_PX = 96;
const FLICK = 600;

/** Darker petrol pushed over the room: Menü, Abrechnung, Host-Steuerung. */
export default function Drawer({ open, title, onClose, children, pinned, footer, sheet = false }: Props) {
  const panelRef = useRef<HTMLElement>(null);
  const pull = useDragControls();
  const calm = useReducedMotion();
  useDialog(panelRef, open, onClose);

  const away = calm ? { opacity: 0 } : sheet ? { y: '100%' } : { x: '100%' };
  const here = calm ? { opacity: 1 } : sheet ? { y: 0 } : { x: 0 };
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            className="ui-scrim is-drawer"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: calm ? DUR.calm : DUR.enter, ease: EASE.out } }}
            exit={{ opacity: 0, transition: { duration: calm ? DUR.calm : DUR.leave, ease: EASE.in } }}
            onClick={onClose}
          />
          <motion.section
            className={`ui-drawer on-deep kyoto-drawer-panel${sheet ? ' is-sheet' : ''}`}
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={title}
            initial={away}
            animate={{ ...here, transition: { duration: calm ? DUR.calm : DUR.move, ease: EASE.glide } }}
            exit={{ ...away, transition: { duration: calm ? DUR.calm : DUR.leave, ease: EASE.in } }}
            drag={sheet ? 'y' : false}
            dragControls={pull}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 1 }}
            onDragEnd={(_, { offset, velocity }) => {
              if (offset.y > PULL_PX || velocity.y > FLICK) onClose();
            }}
          >
            {sheet && <div className="ui-drawer-grip" aria-hidden="true" onPointerDown={(e) => pull.start(e)} />}
            <div className="ui-drawer-head">
              <h2 className="ui-drawer-title">{title}</h2>
              <IconButton icon="close" label="Schließen" hint="none" onClick={onClose} />
            </div>
            {pinned && <div className="ui-drawer-pinned">{pinned}</div>}
            <div className="ui-drawer-body">{children}</div>
            {footer && <div className="ui-drawer-foot">{footer}</div>}
          </motion.section>
        </>
      )}
    </AnimatePresence>
  );
}
