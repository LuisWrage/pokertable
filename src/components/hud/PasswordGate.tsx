import { useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';

interface Props {
  roomCode: string;
  wrong: boolean;
  onSubmit: (password: string) => void;
}

/** Shown instead of the table while a password-protected room withholds its state. */
export default function PasswordGate({ roomCode, wrong, onSubmit }: Props) {
  const [password, setPassword] = useState('');

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (password.length === 0) return;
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
      {wrong && <p className="hud-error">Das Passwort stimmt nicht.</p>}
      <div className="hud-btn-row">
        <button type="submit" className="hud-btn hud-btn--call" disabled={password.length === 0}>
          Tisch öffnen
        </button>
      </div>
    </motion.form>
  );
}
