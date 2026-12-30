import { useId, useRef, useState, type FormEvent } from 'react';
import { motion, useIsPresent } from 'framer-motion';
import { NAME_KEY } from '../../room/roomSession';
import { deviceStore } from '../../utils/browserStorage';
import { useDialog } from '../../hooks/useDialog';
import { fmtInt } from '../../../shared/utils/format';
import { DIALOG, FADE } from '../../config/motion';

interface Props {
  seatIndex: number;
  /** Why the last try did not work ("Dieser Name sitzt schon am Tisch."). */
  problem?: string;
  startingStack: number;
  onJoin: (name: string) => void;
  onCancel: () => void;
}

export default function JoinDialog({ seatIndex, problem, startingStack, onJoin, onCancel }: Props) {
  const [name, setName] = useState(() => deviceStore.getItem(NAME_KEY) ?? '');
  const valid = name.trim().length >= 1;

  const formRef = useRef<HTMLFormElement>(null);
  const titleId = useId();
  // While it goes, the focus is back already and nothing on it answers any more.
  const present = useIsPresent();
  useDialog(formRef, present, onCancel);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onJoin(name.trim().slice(0, 16));
  };

  return (
    <motion.div className="hud-modal-scrim" onClick={onCancel} {...FADE} style={{ pointerEvents: present ? undefined : 'none' }}>
      <motion.form
        className="hud-modal"
        ref={formRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        {...DIALOG}
      >
        <h2 className="hud-modal-title" id={titleId}>Platz {seatIndex + 1}</h2>
        <p className="hud-note">
          Startstack: <span className="tabular-nums">{fmtInt(startingStack)}</span>
        </p>
        <label className="hud-label">
          <span>Dein Name</span>
          <input className="hud-field" autoFocus autoComplete="nickname" autoCapitalize="words" autoCorrect="off" enterKeyHint="go" aria-invalid={!!problem} maxLength={16} value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Lena" />
        </label>
        {problem && <p className="hud-error" role="alert">{problem} Wähle einen anderen Namen.</p>}
        <div className="hud-btn-row">
          <button type="button" className="hud-btn hud-btn--quiet" onClick={onCancel}>
            Abbrechen
          </button>
          <button type="submit" className="hud-btn hud-btn--call" disabled={!valid}>
            Platz nehmen
          </button>
        </div>
      </motion.form>
    </motion.div>
  );
}
