import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { NAME_KEY } from '../../room/roomSession';
import { deviceStore } from '../../utils/browserStorage';
import { keepTabInside } from '../../utils/modalOpen';
import { fmtChips } from '../common/format';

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
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
      keepTabInside(e, formRef.current);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onJoin(name.trim().slice(0, 16));
  };

  return (
    <div className="hud-modal-scrim" onClick={onCancel}>
      <motion.form
        className="hud-modal"
        ref={formRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        initial={{ opacity: 0, y: 8, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
      >
        <h2 className="hud-modal-title" id={titleId}>Platz {seatIndex + 1} einnehmen</h2>
        <p className="hud-note">
          Start-Stack: <span className="tabular-nums">{fmtChips(startingStack)}</span>
        </p>
        <label className="hud-label">
          <span>Dein Name</span>
          <input className="hud-field" autoFocus autoComplete="nickname" enterKeyHint="go" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} placeholder="z. B. Lena" />
        </label>
        {problem && <p className="hud-error" role="alert">{problem} Wähle einen anderen Namen.</p>}
        <div className="hud-btn-row">
          <button type="submit" className="hud-btn hud-btn--call" disabled={!valid}>
            Platz nehmen
          </button>
          <button type="button" className="hud-btn hud-btn--quiet" onClick={onCancel}>
            Abbrechen
          </button>
        </div>
      </motion.form>
    </div>
  );
}
