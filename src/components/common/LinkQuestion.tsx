import Button from '../ui/Button';
import Dialog from '../ui/Dialog';

interface Props {
  /** The link leads to another table, not to a hand or an evening. */
  toTable: boolean;
  onGo: () => void;
  onStay: () => void;
}

/** A link was opened while the player is at a table: nobody is carried away from a hand without being asked. */
export default function LinkQuestion({ toTable, onGo, onStay }: Props) {
  return (
    <Dialog
      open
      onTop
      onClose={onStay}
      qa="link-question"
      title={toTable ? 'Zum anderen Tisch wechseln?' : 'Diesen Tisch verlassen?'}
      actions={
        <>
          <Button kind="main" onClick={onStay}>
            Hier bleiben
          </Button>
          <Button kind="quiet" onClick={onGo}>
            {toTable ? 'Wechseln' : 'Link öffnen'}
          </Button>
        </>
      }
    >
      <p>Der Link führt von diesem Tisch weg. Eine laufende Hand geht ohne dich weiter.</p>
    </Dialog>
  );
}
