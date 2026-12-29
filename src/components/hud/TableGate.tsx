import { useEffect, useState } from 'react';
import RoomGate from './RoomGate';

interface Props {
  /** Why the server closed the connection for good. */
  fatal?: string | null;
  onRetry?: () => void;
  onLobby: () => void;
}

/** A table that needs longer than this to answer gets an explanation instead of an endless "wird geladen". */
const SLOW_AFTER_MS = 6000;

/** Everything that can stand between the player and the table: loading, no answer, closed. Always with a way back.
    A table that answers at once needs no word: the note comes in late (`is-loading`, hud.css). */
export default function TableGate({ fatal, onRetry, onLobby }: Props) {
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
      <div className={`hud-gate${loading ? ' is-loading' : ''}`} data-qa="table-gate">
        <p className="hud-note hud-note--lg" role="status">
          {fatal ?? (slow ? 'Der Tisch antwortet noch nicht …' : 'Der Tisch wird geladen …')}
        </p>
        <div className="hud-btn-row">
          {fatal && (
            <button type="button" className="hud-btn hud-btn--call" onClick={onRetry}>
              Erneut versuchen
            </button>
          )}
          <button type="button" className="hud-btn hud-btn--quiet" data-qa="gate-lobby" onClick={onLobby}>
            Zur Lobby
          </button>
        </div>
      </div>
    </RoomGate>
  );
}
