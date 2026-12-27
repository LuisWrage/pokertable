import { useEffect, useState } from 'react';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import Loader from '../ui/Loader';
import RoomGate from './RoomGate';

interface Props {
  roomCode: string;
  /** Why the server closed the connection for good. */
  fatal?: string | null;
  onRetry?: () => void;
  onLobby: () => void;
}

/** A table that needs longer than this to answer gets an explanation instead of an endless "wird geladen". */
const SLOW_AFTER_MS = 6000;

/** Everything that can stand between the player and the table: loading, no answer, closed. Always with a way back. */
export default function TableGate({ roomCode, fatal, onRetry, onLobby }: Props) {
  const [slow, setSlow] = useState(false);
  const loading = !fatal;
  useEffect(() => {
    if (!loading) return;
    const id = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => {
      window.clearTimeout(id);
      setSlow(false);
    };
  }, [loading]);

  return (
    <RoomGate>
      <div className="table-gate" data-qa="table-gate">
        {fatal ? (
          <EmptyState
            mark="offline"
            title={fatal}
            action={
              <div className="ui-actions">
                <Button kind="main" onClick={onRetry}>
                  Erneut versuchen
                </Button>
                <Button kind="quiet" data-qa="gate-lobby" onClick={onLobby}>
                  Zur Lobby
                </Button>
              </div>
            }
          />
        ) : (
          <>
            <Loader>{slow ? 'Der Tisch antwortet gerade nicht. Wir versuchen es weiter …' : `Tisch ${roomCode} wird geladen …`}</Loader>
            <Button kind="quiet" data-qa="gate-lobby" onClick={onLobby}>
              Zur Lobby
            </Button>
          </>
        )}
      </div>
    </RoomGate>
  );
}
