import ClubGate from '../replay/ClubGate';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import GateNote from './GateNote';
import RoomGate from './RoomGate';

interface Props {
  roomCode: string;
  /** Why the server closed the connection for good. */
  fatal?: string | null;
  onRetry?: () => void;
  onLobby: () => void;
}

/** The floor alone: while the page of the table is on its way (then LoadingTable takes over), and when there is no way in. */
export default function TableGate({ roomCode, fatal, onRetry, onLobby }: Props) {
  if (fatal) {
    return (
      <ClubGate onHome={onLobby} qa="table-gate">
        <EmptyState
          mark="seat"
          size="page"
          title={fatal.replace(/\.$/, '')}
          action={
            <div className="ui-actions">
              <Button kind="main" size="l" onClick={onRetry}>
                Noch einmal
              </Button>
              <Button kind="quiet" size="l" data-qa="gate-lobby" onClick={onLobby}>
                Zur Lobby
              </Button>
            </div>
          }
        >
          Versuch es gleich noch einmal oder such dir in der Lobby einen anderen Tisch.
        </EmptyState>
      </ClubGate>
    );
  }
  return (
    <RoomGate>
      <main className="table-gate" data-qa="table-gate">
        <h1 className="kyoto-sr-only">Tisch {roomCode}</h1>
        <GateNote roomCode={roomCode} onLobby={onLobby} />
      </main>
    </RoomGate>
  );
}
