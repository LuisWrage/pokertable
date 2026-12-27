import { useEffect, useEffectEvent, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import { useReducedMotion } from '../../hooks/useReducedMotion';
import Icon, { type IconName } from './Icon';
import { DUR, EASE } from './motion';
import { TONE_ICON, type Tone } from './Note';
import Rim from './Rim';

const TOAST_MS = 5000;

interface Props {
  tone?: Tone;
  icon?: IconName;
  /** The rim rolls instead of an icon ("Verbinde neu …"). */
  busy?: boolean;
  /** One sentence. */
  children: ReactNode;
  /** Buttons for an answer, where the message asks something. */
  actions?: ReactNode;
  /** Called after `ms`, and when somebody presses the message away. Without it the message stays. */
  onGone?: () => void;
  ms?: number;
  qa?: string;
}

/**
 * A strip of ivory that says one sentence and leaves. Several stand in one `ui-toasts` list below the status line,
 * inside <AnimatePresence>.
 */
export default function Toast({ tone = 'info', icon, busy, children, actions, onGone, ms = TOAST_MS, qa }: Props) {
  const calm = useReducedMotion();
  const leaves = onGone !== undefined;
  const gone = useEffectEvent(() => onGone?.());
  useEffect(() => {
    if (!leaves) return;
    const t = window.setTimeout(gone, ms);
    return () => window.clearTimeout(t);
  }, [leaves, ms]);
  const line = (
    <>
      <span className={`ui-toast-mark is-${tone}`}>{busy ? <Rim flat size={20} /> : <Icon name={icon ?? TONE_ICON[tone]} size={20} />}</span>
      <span className="ui-toast-text">{children}</span>
    </>
  );
  return (
    <motion.div
      className="ui-toast on-ivory"
      role={tone === 'bad' ? 'alert' : 'status'}
      data-qa={qa}
      // Where one above it leaves, the others close up.
      layout={calm ? false : 'position'}
      transition={{ layout: { duration: DUR.move, ease: EASE.glide } }}
      initial={{ opacity: 0, y: calm ? 0 : -12 }}
      animate={{ opacity: 1, y: 0, transition: { duration: calm ? DUR.calm : DUR.enter, ease: EASE.out } }}
      exit={{ opacity: 0, y: calm ? 0 : -8, transition: { duration: calm ? DUR.calm : DUR.leave, ease: EASE.in } }}
    >
      {onGone && !actions ? (
        <button type="button" className="ui-toast-line" title="Schließen" onClick={onGone}>
          {line}
        </button>
      ) : (
        <span className="ui-toast-line">{line}</span>
      )}
      {actions && <span className="ui-toast-actions">{actions}</span>}
    </motion.div>
  );
}
