import { useId, useRef, useState, type FormEvent } from 'react';
import type { PasswordPrompt } from '../../hooks/useRoomConnection';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import Field from '../ui/Field';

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
  locked: 'Zu viele falsche Versuche. Warte einen Moment.',
};

/** Asked above the empty table while a password-protected room withholds its state. */
export default function PasswordGate({ roomCode, prompt, onSubmit, onLobby }: Props) {
  const formId = useId();
  const field = useRef<HTMLInputElement>(null);
  const [password, setPassword] = useState('');
  const [missing, setMissing] = useState(false);
  const checking = prompt === 'checking';

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (checking) return;
    setMissing(password.length === 0);
    if (password.length === 0) field.current?.focus();
    else onSubmit(password);
  };

  return (
    <Dialog
      open
      onClose={onLobby}
      firm
      className="hud-modal"
      title="Privater Tisch"
      actions={
        <>
          <Button kind="main" type="submit" form={formId} loading={checking}>
            Zum Tisch
          </Button>
          <Button kind="quiet" onClick={onLobby}>
            Zur Lobby
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit}>
        <Field
          ref={field}
          label="Tisch-Passwort"
          type="password"
          autoFocus
          enterKeyHint="go"
          value={password}
          onChange={(typed) => {
            setPassword(typed);
            setMissing(false);
          }}
          hint={
            <>
              Tisch <span className="num">{roomCode}</span> hat ein Passwort. Frag den, der dich eingeladen hat.
            </>
          }
          error={missing ? 'Gib das Passwort ein, dann öffnet sich der Tisch.' : NOTES[prompt]}
        />
      </form>
    </Dialog>
  );
}
