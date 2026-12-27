import { useId, useState, type FormEvent } from 'react';
import type { PasswordPrompt } from '../../hooks/useRoomConnection';
import Button from '../ui/Button';
import Field from '../ui/Field';
import Window from '../ui/Window';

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
  const formId = useId();
  const [password, setPassword] = useState('');
  const note = NOTES[prompt];
  const checking = prompt === 'checking';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (checking || password.length === 0) return;
    onSubmit(password);
  };

  return (
    <Window
      className="hud-modal"
      title="Privater Tisch"
      actions={
        <>
          <Button kind="main" type="submit" form={formId} disabled={password.length === 0} loading={checking}>
            Tisch öffnen
          </Button>
          <Button kind="quiet" onClick={onLobby}>
            Zur Lobby
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit}>
        <Field
          label="Tisch-Passwort"
          type="password"
          autoFocus
          enterKeyHint="go"
          value={password}
          onChange={setPassword}
          hint={
            <>
              Tisch <span className="num">{roomCode}</span> ist mit einem Passwort geschützt.
            </>
          }
          error={note}
        />
      </form>
    </Window>
  );
}
