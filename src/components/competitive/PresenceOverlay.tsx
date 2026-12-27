import type { CompetitiveSeatState } from '../../../shared/types/protocol';
import { useNow } from '../../hooks/useNow';
import Button from '../ui/Button';
import Window from '../ui/Window';

/** Only the player who seems to be away sees it: one press says that they are here. */
export default function PresenceOverlay({ comp, onConfirm }: { comp: CompetitiveSeatState; onConfirm: () => void }) {
  const grace = comp.afkGraceDeadlineAt;
  const now = useNow(grace !== null);
  const left = grace !== null ? Math.max(0, Math.ceil((grace - now) / 1000)) : null;
  return (
    <Window
      className="table-window is-question"
      role="alertdialog"
      data-qa="presence-overlay"
      title="Bist du noch da?"
      actions={
        <Button kind="main" size="l" data-qa="confirm-presence" onClick={onConfirm} autoFocus>
          Ich bin da
        </Button>
      }
    >
      <p>
        {left !== null ? (
          <>
            Die anderen möchten deinen Platz freigeben. Du hast noch <b className="num">{left}</b> Sekunden.
          </>
        ) : (
          'Du hast zwei Hände nicht gespielt. Bis du dich meldest, wirst du automatisch gefoldet.'
        )}
      </p>
    </Window>
  );
}
