import { useId, useRef, useState, type FormEvent } from 'react';
import { NAME_KEY } from '../../room/roomSession';
import { deviceStore } from '../../utils/browserStorage';
import { fmtInt } from '../../../shared/utils/format';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import Field from '../ui/Field';

interface Props {
  /** Why the last try did not work ("Dieser Name sitzt schon am Tisch."). */
  problem?: string;
  startingStack: number;
  onJoin: (name: string) => void;
  onCancel: () => void;
}

/** Whoever takes a chair says how the others shall call them. */
export default function JoinDialog({ problem, startingStack, onJoin, onCancel }: Props) {
  const formId = useId();
  const [name, setName] = useState(() => deviceStore.getItem(NAME_KEY) ?? '');
  const [missing, setMissing] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const given = name.trim();
    setMissing(!given);
    if (given) onJoin(given.slice(0, 16));
    else field.current?.focus();
  };

  return (
    <Dialog
      open
      onClose={onCancel}
      className="hud-modal"
      title="Platz nehmen"
      actions={
        <>
          <Button kind="main" type="submit" form={formId}>
            Platz nehmen
          </Button>
          <Button kind="quiet" onClick={onCancel}>
            Abbrechen
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={submit}>
        <Field
          ref={field}
          label="Dein Name"
          autoFocus
          autoComplete="nickname"
          enterKeyHint="go"
          maxLength={16}
          placeholder="z. B. Lena"
          value={name}
          onChange={(typed) => {
            setName(typed);
            setMissing(false);
          }}
          hint={
            <>
              Du startest mit <span className="num">{fmtInt(startingStack)}</span> Chips.
            </>
          }
          error={missing ? 'Schreib deinen Namen, dann kannst du dich setzen.' : problem && `${problem} Wähle einen anderen Namen.`}
        />
      </form>
    </Dialog>
  );
}
