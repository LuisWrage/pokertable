import { useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import type { PasswordPrompt } from '../../hooks/useRoomConnection';

interface Props {
  roomCode: string;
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

/** Shown instead of the table while a password-protected room withholds its state. */
export default function PasswordGate({ roomCode, prompt, onSubmit, onLobby }: Props) {
  const [password, setPassword] = useState('');
  const note = NOTES[prompt];
  const checking = prompt === 'checking';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (checking || password.length === 0) return;
    onSubmit(password);
  };

  return (
    <motion.form
      className="hud-modal hud-modal--gate"
      onSubmit={submit}
      initial={{ opacity: 0, y: 8, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
    >
      <h2 className="hud-modal-title">Privater Tisch</h2>
      <p className="hud-note">
        <span className="tabular-nums">{roomCode}</span> ist mit einem Passwort geschützt.
      </p>
      <label className="hud-label">
        <span>Tisch-Passwort</span>
        <input className="hud-field" type="password" autoComplete="off" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
      </label>
      {note && <p className="hud-error" role="alert">{note}</p>}
      <div className="hud-btn-row">
        <button type="submit" className="hud-btn hud-btn--call" disabled={checking || password.length === 0}>
          {checking ? 'Wird geprüft …' : 'Tisch öffnen'}
        </button>
        <button type="button" className="hud-btn hud-btn--quiet" onClick={onLobby}>
          Zur Lobby
        </button>
      </div>
    </motion.form>
  );
}
