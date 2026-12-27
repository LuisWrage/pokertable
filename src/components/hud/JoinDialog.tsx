import { useId, useState, type FormEvent } from 'react';
import { NAME_KEY } from '../../room/roomSession';
import { deviceStore } from '../../utils/browserStorage';
import { fmtInt } from '../../../shared/utils/format';
import Button from '../ui/Button';
import Dialog from '../ui/Dialog';
import Field from '../ui/Field';

interface Props {
  seatIndex: number;
  /** Why the last try did not work ("Dieser Name sitzt schon am Tisch."). */
  problem?: string;
  startingStack: number;
  onJoin: (name: string) => void;
  onCancel: () => void;
}

/** Whoever takes a chair says how the others shall call them. */
export default function JoinDialog({ seatIndex, problem, startingStack, onJoin, onCancel }: Props) {
  const formId = useId();
  const [name, setName] = useState(() => deviceStore.getItem(NAME_KEY) ?? '');
  const valid = name.trim().length >= 1;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    onJoin(name.trim().slice(0, 16));
  };

  return (
    <Dialog
      open
      onClose={onCancel}
      className="hud-modal"
      title={`Platz ${seatIndex + 1} einnehmen`}
      actions={
        <>
          <Button kind="main" type="submit" form={formId} disabled={!valid}>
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
          label="Dein Name"
          autoFocus
          autoComplete="nickname"
          enterKeyHint="go"
          maxLength={16}
          placeholder="z. B. Lena"
          value={name}
          onChange={setName}
          hint={
            <>
              Du startest mit <span className="num">{fmtInt(startingStack)}</span> Chips.
            </>
          }
          error={problem && `${problem} Wähle einen anderen Namen.`}
        />
      </form>
    </Dialog>
  );
}
