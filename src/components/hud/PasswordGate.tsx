import { useId, useRef, useState, type FormEvent } from 'react';
import { motion, useIsPresent } from 'framer-motion';
import type { PasswordPrompt } from '../../hooks/useRoomConnection';
import { useDialog } from '../../hooks/useDialog';
import { DIALOG } from '../../config/motion';

interface Props {
  prompt: PasswordPrompt;
  onSubmit: (password: string) => void;
  onLobby: () => void;
}

const NOTES: Record<PasswordPrompt, string | null> = {
  required: null,
  checking: null,
  wrong: 'Das Passwort stimmt nicht.',
  locked: 'Zu viele falsche Versuche an diesem Tisch. Bitte warte kurz.',
};

/** In front of the bare table while a password-protected room withholds its state. */
export default function PasswordGate({ prompt, onSubmit, onLobby }: Props) {
  const [password, setPassword] = useState('');
  // While it goes, the table is there already and nothing on it answers any more.
  const present = useIsPresent();
  const note = NOTES[prompt];
  const checking = prompt === 'checking';
  // Escape does what "Zur Lobby" does. A click beside does nothing: it would leave the room by accident.
  const formRef = useRef<HTMLFormElement>(null);
  const titleId = useId();
  useDialog(formRef, present, onLobby);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (checking || password.length === 0) return;
    onSubmit(password);
  };

  return (
    <div className="hud-center-note">
      <motion.form
        className="hud-modal hud-modal--gate"
        ref={formRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onSubmit={submit}
        inert={!present}
        {...DIALOG}
      >
        <h2 className="hud-modal-title" id={titleId}>Privater Tisch</h2>
        <label className="hud-label">
          <span>Passwort</span>
          <input className="hud-field" type="password" autoComplete="off" autoCapitalize="none" autoCorrect="off" enterKeyHint="go" aria-invalid={prompt === 'wrong'} autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {note && <p className="hud-error" role="alert">{note}</p>}
        <div className="hud-btn-row">
          <button type="button" className="hud-btn hud-btn--quiet" onClick={onLobby}>
            Zur Lobby
          </button>
          <button type="submit" className="hud-btn hud-btn--call" disabled={checking || password.length === 0} aria-busy={checking}>
            {checking ? 'Wird geprüft …' : 'Beitreten'}
          </button>
        </div>
      </motion.form>
    </div>
  );
}
