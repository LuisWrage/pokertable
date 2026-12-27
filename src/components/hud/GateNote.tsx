import { useEffect, useState } from 'react';
import Button from '../ui/Button';
import Icon from '../ui/Icon';
import Loader from '../ui/Loader';

interface Props {
  roomCode: string;
  /** Asks the table once more. Absent while the page itself is still on its way. */
  onRetry?: () => void;
  onLobby: () => void;
}

/** A table that needs longer than this to answer gets an explanation instead of an endless "wird gedeckt". */
const SLOW_AFTER_MS = 6000;

/** What is said while a table has not answered yet; after six seconds what is wrong and what helps. */
export default function GateNote({ roomCode, onRetry, onLobby }: Props) {
  const [tries, setTries] = useState(0);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(id);
  }, [tries]);

  if (!slow) return <Loader className="gate-loader">{`Tisch ${roomCode} wird gedeckt`}</Loader>;
  const again = () => {
    setSlow(false);
    setTries((n) => n + 1);
    onRetry?.();
  };
  return (
    <div className="hud-waiting is-warn" role="alert">
      <p className="hud-waiting-title">
        <Icon name="warning" size={24} />
        Der Tisch antwortet gerade nicht
      </p>
      <p className="hud-waiting-text">Wir versuchen es weiter.</p>
      <div className="ui-actions">
        {onRetry && (
          <Button kind="main" onClick={again}>
            Noch einmal
          </Button>
        )}
        <Button kind="quiet" data-qa="gate-lobby" onClick={onLobby}>
          Zur Lobby
        </Button>
      </div>
    </div>
  );
}
