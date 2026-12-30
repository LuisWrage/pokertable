import { useId, useRef } from 'react';
import { AnimatePresence, motion, useIsPresent } from 'framer-motion';
import { useDialog } from '../../hooks/useDialog';
import { DIALOG, FADE } from '../../config/motion';

interface QuestionProps {
  /** The link leads to another table, not to a hand or an evening. */
  toTable: boolean;
  onGo: () => void;
  onStay: () => void;
}

function Question({ toTable, onGo, onStay }: QuestionProps) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // While it goes, the focus is back already and nothing on it answers any more.
  const present = useIsPresent();
  useDialog(panel, present, onStay);
  return (
    <motion.div className="hud-modal-scrim is-on-top" onClick={onStay} {...FADE} style={{ pointerEvents: present ? undefined : 'none' }}>
      <motion.div className="hud-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={panel} tabIndex={-1} onClick={(e) => e.stopPropagation()} data-qa="link-question" {...DIALOG}>
        <h2 className="hud-modal-title" id={titleId}>{toTable ? 'Zum anderen Tisch wechseln?' : 'Diesen Tisch verlassen?'}</h2>
        <p className="hud-note">Der Link führt von diesem Tisch weg. Eine laufende Hand geht ohne dich weiter.</p>
        <div className="hud-btn-row">
          <button type="button" className="hud-btn hud-btn--call" onClick={onGo}>
            {toTable ? 'Wechseln' : 'Link öffnen'}
          </button>
          <button type="button" className="hud-btn hud-btn--quiet" onClick={onStay}>
            Hier bleiben
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

/** A link was opened while the player is at a table: nobody is carried away from a hand without being asked. */
export default function LinkQuestion({ open, ...question }: QuestionProps & { open: boolean }) {
  return <AnimatePresence>{open && <Question key="link-question" {...question} />}</AnimatePresence>;
}
