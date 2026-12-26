import { useId, useRef } from 'react';
import { useDialog } from '../../hooks/useDialog';

interface Props {
  /** The link leads to another table, not to a hand or an evening. */
  toTable: boolean;
  onGo: () => void;
  onStay: () => void;
}

/** A link was opened while the player is at a table: nobody is carried away from a hand without being asked. */
export default function LinkQuestion({ toTable, onGo, onStay }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useDialog(panel, true, onStay);
  return (
    <div className="hud-modal-scrim is-on-top" onClick={onStay}>
      <div className="hud-modal" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={panel} tabIndex={-1} onClick={(e) => e.stopPropagation()} data-qa="link-question">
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
      </div>
    </div>
  );
}
