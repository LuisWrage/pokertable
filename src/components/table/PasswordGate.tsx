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
      className="modal-card password-gate"
      onSubmit={submit}
      initial={{ opacity: 0, y: 16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
    >
      <h2>Privater Tisch</h2>
      <p className="muted small">
        <span className="tabular-nums">{roomCode}</span> ist mit einem Passwort geschützt.
      </p>
      <label>
        <span>Tisch-Passwort</span>
        <input
          className="field"
          type="password"
          autoComplete="off"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {wrong && <p className="small password-error">Das Passwort stimmt nicht.</p>}
      <div className="drawer-actions">
        <button type="submit" className="action-btn btn-primary" disabled={password.length === 0}>
          Tisch öffnen
        </button>
      </div>
    </motion.form>
  );
}
