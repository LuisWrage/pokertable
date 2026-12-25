import { lazy, Suspense } from 'react';
import ErrorBoundary from './components/common/ErrorBoundary';
import RoomGate from './components/hud/RoomGate';
import TableGate from './components/hud/TableGate';
import TableSwipe from './components/hud/TableSwipe';
import Lobby from './components/lobby/Lobby';
import { useRoute } from './hooks/useRoute';
import { useSocialLink } from './hooks/useSocialLink';
import { dailyPart, eveningPart, handPart, roomPart } from './utils/appParts';

const RoomShell = lazy(roomPart.open);
const ReplayPage = lazy(handPart.open);
const EveningPage = lazy(eveningPart.open);
const DailyPage = lazy(dailyPart.open);

export default function App() {
  const { route, navigate } = useRoute();
  useSocialLink(route.name === 'room', navigate);
  return (
    <ErrorBoundary>
      <TableSwipe roomCode={route.name === 'room' ? route.roomCode : null} />
      {route.name === 'room' ? (
        <Suspense fallback={<TableGate roomCode={route.roomCode} onLobby={() => navigate('/')} />}>
          <RoomShell key={route.roomCode} roomCode={route.roomCode} inviteKey={route.inviteKey} navigate={navigate} />
        </Suspense>
      ) : route.name === 'hand' ? (
        <Suspense fallback={<RoomGate>{null}</RoomGate>}>
          <ReplayPage key={route.id} id={route.id} navigate={navigate} />
        </Suspense>
      ) : route.name === 'evening' ? (
        <Suspense fallback={<RoomGate>{null}</RoomGate>}>
          <EveningPage key={route.id} id={route.id} navigate={navigate} />
        </Suspense>
      ) : route.name === 'daily' ? (
        <Suspense fallback={<RoomGate>{null}</RoomGate>}>
          <DailyPage navigate={navigate} />
        </Suspense>
      ) : (
        <Lobby navigate={navigate} />
      )}
    </ErrorBoundary>
  );
}
