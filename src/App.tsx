import { lazy, Suspense } from 'react';
import ErrorBoundary from './components/common/ErrorBoundary';
import TableGate from './components/hud/TableGate';
import TableRide from './components/hud/TableRide';
import Lobby from './components/lobby/Lobby';
import { useRoute } from './hooks/useRoute';
import { useSocialLink } from './hooks/useSocialLink';
import { roomPart } from './utils/appParts';

const RoomShell = lazy(roomPart.open);

export default function App() {
  const { route, navigate } = useRoute();
  useSocialLink(route.name === 'room', navigate);
  return (
    <ErrorBoundary>
      <TableRide roomCode={route.name === 'room' ? route.roomCode : null} />
      {route.name === 'room' ? (
        <Suspense fallback={<TableGate roomCode={route.roomCode} onLobby={() => navigate('/')} />}>
          <RoomShell key={route.roomCode} roomCode={route.roomCode} inviteKey={route.inviteKey} navigate={navigate} />
        </Suspense>
      ) : (
        <Lobby navigate={navigate} />
      )}
    </ErrorBoundary>
  );
}
