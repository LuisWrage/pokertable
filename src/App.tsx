import { lazy, Suspense, useEffect } from 'react';
import ErrorBoundary from './components/common/ErrorBoundary';
import LinkQuestion from './components/common/LinkQuestion';
import RoomGate from './components/hud/RoomGate';
import TableGate from './components/hud/TableGate';
import TableSwipe from './components/hud/TableSwipe';
import Lobby from './components/lobby/Lobby';
import { useAwakeAtTable, useDeviceLinks } from './hooks/useDeviceLinks';
import { useRoute, type Route } from './hooks/useRoute';
import { useSocialLink } from './hooks/useSocialLink';
import { eveningPart, handPart, roomPart } from './utils/appParts';

const RoomShell = lazy(roomPart.open);
const ReplayPage = lazy(handPart.open);
const EveningPage = lazy(eveningPart.open);

/** What the tab of the browser and the history say. */
function titleOf(route: Route): string {
  switch (route.name) {
    case 'room': return `Tisch ${route.roomCode}, Poker Club`;
    case 'hand': return 'Geteilte Hand, Poker Club';
    case 'evening': return 'Pokerabend, Poker Club';
    case 'lobby': return 'Poker Club';
  }
}

export default function App() {
  const { route, navigate } = useRoute();
  const atTable = route.name === 'room';
  const title = titleOf(route);
  useEffect(() => {
    document.title = title;
  }, [title]);
  useSocialLink(atTable, navigate);
  useAwakeAtTable(atTable);
  const link = useDeviceLinks(route, navigate);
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
      ) : (
        <Lobby navigate={navigate} />
      )}
      {link.asked && atTable && <LinkQuestion toTable={link.asked.name === 'room'} onGo={link.go} onStay={link.stay} />}
    </ErrorBoundary>
  );
}
